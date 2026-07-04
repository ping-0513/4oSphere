"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type { AttachmentDescriptor } from "@/lib/attachments";
import {
  readStreamEvents,
  type ChatStreamFinalStatus,
  type ChatStreamRequestBody,
} from "@/lib/chat-stream/protocol";
import type { ResponseSettings } from "@/lib/openai/response-settings";
import type { Gpt4oSnapshotLabel, PersistedChatMessage } from "@/types/chat";

const GENERIC_STREAM_ERROR = "応答を生成できませんでした。";
const NETWORK_STREAM_ERROR = "通信に失敗しました。接続を確認してください。";

export type ChatStreamPhase = "finishing" | "idle" | "starting" | "streaming";

export type ChatStreamState = {
  phase: ChatStreamPhase;
  mode: "regenerate" | "send" | null;
  chatId: string | null;
  localUserMessage: string | null;
  localImagePreviews: string[];
  partialText: string;
  turnId: string | null;
  userMessageId: string | null;
  variantId: string | null;
  doneStatus: ChatStreamFinalStatus | null;
  error: string | null;
};

const IDLE_STATE: ChatStreamState = {
  phase: "idle",
  mode: null,
  chatId: null,
  localUserMessage: null,
  localImagePreviews: [],
  partialText: "",
  turnId: null,
  userMessageId: null,
  variantId: null,
  doneStatus: null,
  error: null,
};

type UseChatStreamParams = {
  responseSettings: ResponseSettings;
  selectedSnapshot: Gpt4oSnapshotLabel;
};

function containsVariant(messages: PersistedChatMessage[], variantId: string) {
  return messages.some(
    (message) =>
      message.role === "assistant" &&
      (message.id === variantId ||
        message.variants.some((variant) => variant.id === variantId)),
  );
}

// Owns one in-flight generation: POSTs to /api/chat/stream, applies SSE events
// to local state, and reconciles the optimistic overlay against the
// server-rendered message list after router.refresh().
export function useChatStream({
  responseSettings,
  selectedSnapshot,
}: UseChatStreamParams) {
  const router = useRouter();
  const [state, setState] = useState<ChatStreamState>(IDLE_STATE);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const stoppedRef = useRef(false);
  const previewUrlsRef = useRef<string[]>([]);

  const releasePreviews = useCallback(() => {
    for (const url of previewUrlsRef.current) {
      URL.revokeObjectURL(url);
    }

    previewUrlsRef.current = [];
  }, []);

  const consume = useCallback(
    async (body: ReadableStream<Uint8Array>, mode: "regenerate" | "send") => {
      let sawDone = false;

      try {
        for await (const event of readStreamEvents(body)) {
          if (event.type === "meta") {
            setState((current) => ({
              ...current,
              phase: "streaming",
              turnId: event.turnId,
              userMessageId: event.userMessageId,
              variantId: event.variantId,
            }));
          } else if (event.type === "delta") {
            setState((current) => ({
              ...current,
              partialText: current.partialText + event.text,
            }));
          } else if (event.type === "done") {
            sawDone = true;

            if (event.status === "failed" && mode === "regenerate") {
              // A failed regenerate changes nothing server-side, so a refresh
              // cannot reconcile the overlay. Drop it immediately.
              busyRef.current = false;
              releasePreviews();
              setState({ ...IDLE_STATE, error: GENERIC_STREAM_ERROR });
            } else {
              setState((current) => ({
                ...current,
                phase: "finishing",
                doneStatus: event.status,
                error: event.status === "failed" ? GENERIC_STREAM_ERROR : null,
              }));
              router.refresh();
            }
          } else if (event.type === "title") {
            router.refresh();
          } else if (event.type === "error") {
            setState((current) => ({
              ...current,
              error: event.message || GENERIC_STREAM_ERROR,
            }));
          }
        }
      } catch {
        // Reader aborted (Stop button) or the connection dropped.
      }

      if (sawDone) {
        return;
      }

      const stopped = stoppedRef.current;

      stoppedRef.current = false;

      setState((current) => {
        if (current.phase === "idle") {
          return current;
        }

        if (stopped && current.partialText.trim()) {
          // The server finalizes the partial as cancelled in the background;
          // refresh below (twice, in case finalize wins the race late).
          return { ...current, phase: "finishing", doneStatus: "cancelled" };
        }

        busyRef.current = false;
        releasePreviews();

        return {
          ...IDLE_STATE,
          error: stopped ? null : NETWORK_STREAM_ERROR,
        };
      });

      window.setTimeout(() => router.refresh(), 800);
      window.setTimeout(() => router.refresh(), 2500);
    },
    [releasePreviews, router],
  );

  const start = useCallback(
    async (
      body: Omit<ChatStreamRequestBody, "selectedSnapshot" | "settings">,
      localUserMessage: string | null,
      localImagePreviews: string[] = [],
    ) => {
      if (busyRef.current) {
        return false;
      }

      busyRef.current = true;
      stoppedRef.current = false;
      previewUrlsRef.current = localImagePreviews;

      const controller = new AbortController();

      abortRef.current = controller;
      setState({
        ...IDLE_STATE,
        phase: "starting",
        mode: body.mode,
        chatId: body.chatId,
        localUserMessage,
        localImagePreviews,
      });

      let response: Response;

      try {
        response = await fetch("/api/chat/stream", {
          body: JSON.stringify({
            ...body,
            selectedSnapshot,
            settings: responseSettings,
          } satisfies ChatStreamRequestBody),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });
      } catch {
        busyRef.current = false;
        releasePreviews();
        setState({ ...IDLE_STATE, error: NETWORK_STREAM_ERROR });

        return false;
      }

      if (!response.ok || !response.body) {
        let message = GENERIC_STREAM_ERROR;

        try {
          const payload = (await response.json()) as { error?: string };

          if (payload.error) {
            message = payload.error;
          }
        } catch {
          // Keep the generic message.
        }

        busyRef.current = false;
        releasePreviews();
        setState({ ...IDLE_STATE, error: message });
        router.refresh();

        return false;
      }

      void consume(response.body, body.mode);

      return true;
    },
    [consume, releasePreviews, responseSettings, router, selectedSnapshot],
  );

  const send = useCallback(
    (
      chatId: string,
      content: string,
      attachments: AttachmentDescriptor[] = [],
      imagePreviews: string[] = [],
    ) =>
      start({ mode: "send", chatId, content, attachments }, content, imagePreviews),
    [start],
  );

  const regenerate = useCallback(
    (chatId: string, turnId: string) =>
      start({ mode: "regenerate", chatId, turnId }, null),
    [start],
  );

  const stop = useCallback(() => {
    if (!busyRef.current) {
      return;
    }

    stoppedRef.current = true;
    abortRef.current?.abort();
  }, []);

  // Called whenever the server-rendered messages prop changes. Drops the
  // optimistic overlay once the refreshed data contains the streamed result.
  const reconcile = useCallback((messages: PersistedChatMessage[]) => {
    setState((current) => {
      if (current.phase !== "finishing") {
        return current;
      }

      const found =
        current.doneStatus === "failed"
          ? Boolean(
              current.userMessageId &&
                messages.some(
                  (message) => message.id === current.userMessageId,
                ),
            )
          : Boolean(
              current.variantId && containsVariant(messages, current.variantId),
            );

      if (!found) {
        return current;
      }

      busyRef.current = false;
      releasePreviews();

      return { ...IDLE_STATE, error: current.error };
    });
  }, [releasePreviews]);

  const clearError = useCallback(() => {
    setState((current) =>
      current.error === null ? current : { ...current, error: null },
    );
  }, []);

  return { clearError, reconcile, regenerate, send, state, stop };
}
