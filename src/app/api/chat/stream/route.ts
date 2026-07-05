import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import {
  getLatestTurnRegenerationContext,
} from "@/lib/assistant-variants";
import type { AttachmentDescriptor } from "@/lib/attachments";
import {
  buildResponseInputWithImages,
  removeAttachmentsByPaths,
} from "@/lib/attachments-server";
import { getVerifiedUserId } from "@/lib/auth";
import {
  encodeStreamEvent,
  type ChatStreamEvent,
  type ChatStreamRequestBody,
} from "@/lib/chat-stream/protocol";
import {
  isUuid,
  isVisibleChatUsingInitialTitle,
  updateInitialChatTitle,
} from "@/lib/chats";
import { validateUserMessageContent } from "@/lib/message-validation";
import {
  createUserMessageTurn,
  finalizeAssistantResponse,
  listConversationMessages,
  MessagePersistenceError,
  startAssistantResponse,
} from "@/lib/messages";
import { hasOpenAiApiKey } from "@/lib/openai/client";
import { generateChatTitle } from "@/lib/openai/generate-chat-title";
import { getGpt4oApiModelId, isGpt4oSnapshotLabel } from "@/lib/openai/models";
import {
  createResponseSettingsSnapshot,
  validateResponseSettings,
  type ResponseSettings,
} from "@/lib/openai/response-settings";
import { loadUserSettings } from "@/lib/openai/user-settings";
import {
  getAbortedPartialContent,
  streamAssistantResponse,
} from "@/lib/openai/stream-assistant-response";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ConversationMessage, Gpt4oSnapshotLabel } from "@/types/chat";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const GENERIC_ERROR = "応答を生成できませんでした。";

type PreparedGeneration = {
  chatId: string;
  conversation: ConversationMessage[];
  isFirstTurn: boolean;
  turnId: string;
  turnIndex: number;
  userMessageContent: string;
  userMessageId: string | null;
};

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

const MAX_ATTACHMENTS_PER_MESSAGE = 4;
const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

// Re-validates client-provided attachment descriptors. The RPC enforces the
// same rules again inside the transaction; this keeps errors early and typed.
function parseAttachmentDescriptors(
  value: unknown,
  userId: string,
): AttachmentDescriptor[] | null {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value) || value.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    return null;
  }

  const descriptors: AttachmentDescriptor[] = [];

  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) {
      return null;
    }

    const record = entry as Record<string, unknown>;
    const storagePath = record.storagePath;
    const mimeType = record.mimeType;
    const byteSize = record.byteSize;

    if (
      typeof storagePath !== "string" ||
      !storagePath.startsWith(`${userId}/`) ||
      storagePath.includes("..") ||
      typeof mimeType !== "string" ||
      !ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType) ||
      typeof byteSize !== "number" ||
      !Number.isInteger(byteSize) ||
      byteSize <= 0 ||
      byteSize > MAX_ATTACHMENT_BYTES
    ) {
      return null;
    }

    descriptors.push({
      byteSize,
      height: typeof record.height === "number" ? record.height : null,
      mimeType,
      originalName:
        typeof record.originalName === "string"
          ? record.originalName.slice(0, 200)
          : null,
      storagePath,
      width: typeof record.width === "number" ? record.width : null,
    });
  }

  return descriptors;
}

async function prepareSend(
  supabase: SupabaseClient,
  chatId: string,
  content: string,
  attachments: AttachmentDescriptor[],
): Promise<PreparedGeneration> {
  const result = await createUserMessageTurn(
    supabase,
    chatId,
    content,
    attachments,
  );
  const conversation = await listConversationMessages(supabase, chatId);

  return {
    chatId,
    conversation,
    isFirstTurn: result.turn_index === 0,
    turnId: result.turn_id,
    turnIndex: result.turn_index,
    userMessageContent: content,
    userMessageId: result.user_message_id,
  };
}

async function prepareRegenerate(
  supabase: SupabaseClient,
  turnId: string,
  userId: string,
): Promise<PreparedGeneration> {
  const context = await getLatestTurnRegenerationContext(
    supabase,
    turnId,
    userId,
  );

  return {
    chatId: context.chatId,
    conversation: context.conversation,
    isFirstTurn: false,
    turnId,
    turnIndex: -1,
    userMessageContent: "",
    userMessageId: null,
  };
}

async function tryGenerateInitialChatTitle(
  supabase: SupabaseClient,
  chatId: string,
  userId: string,
  firstUserMessage: string,
) {
  try {
    if (!(await isVisibleChatUsingInitialTitle(supabase, chatId, userId))) {
      return null;
    }

    const title = await generateChatTitle(firstUserMessage);

    await updateInitialChatTitle(supabase, chatId, userId, title);

    return title;
  } catch {
    // Title generation is best-effort and must not fail a saved conversation.
    return null;
  }
}

export async function POST(request: Request) {
  let body: ChatStreamRequestBody;

  try {
    body = (await request.json()) as ChatStreamRequestBody;
  } catch {
    return errorResponse("リクエストを読み取れませんでした。", 400);
  }

  const { mode, chatId, content, turnId, selectedSnapshot } = body;

  if (
    (mode !== "send" && mode !== "regenerate") ||
    typeof chatId !== "string" ||
    !isUuid(chatId) ||
    typeof selectedSnapshot !== "string" ||
    !isGpt4oSnapshotLabel(selectedSnapshot)
  ) {
    return errorResponse("リクエスト内容が正しくありません。", 400);
  }

  if (mode === "send") {
    if (typeof content !== "string") {
      return errorResponse("メッセージを入力してください。", 400);
    }

    const validationError = validateUserMessageContent(content);

    if (validationError) {
      return errorResponse(validationError, 400);
    }
  } else if (typeof turnId !== "string" || !isUuid(turnId)) {
    return errorResponse("リクエスト内容が正しくありません。", 400);
  }

  const settingsResult = validateResponseSettings(
    body.settings ?? {},
    selectedSnapshot,
  );

  if (settingsResult.error || !settingsResult.settings) {
    return errorResponse(
      settingsResult.error ?? "応答生成設定を読み取れませんでした。",
      400,
    );
  }

  const responseSettings: ResponseSettings = settingsResult.settings;

  if (!hasOpenAiApiKey()) {
    return errorResponse("OpenAI APIが設定されていません。", 503);
  }

  const supabase = await createSupabaseServerClient();
  const userId = await getVerifiedUserId(supabase);

  if (!userId) {
    return errorResponse("ログインが必要です。", 401);
  }

  const attachments = parseAttachmentDescriptors(
    (body as { attachments?: unknown }).attachments,
    userId,
  );

  if (attachments === null || (mode === "regenerate" && attachments.length)) {
    return errorResponse("画像の指定が正しくありません。", 400);
  }

  const snapshot: Gpt4oSnapshotLabel = selectedSnapshot;
  const apiModelId = getGpt4oApiModelId(snapshot);
  // "delete right after send" retention: resolved before streaming so the
  // cleanup can run in the stream's final step.
  let deleteAttachmentsAfterSend = false;

  if (attachments.length) {
    const userSettings = await loadUserSettings(supabase);

    deleteAttachmentsAfterSend =
      userSettings.imageRetention.mode === "after_send";
  }

  let prepared: PreparedGeneration;
  let variantId: string;
  let variantIndex: number;

  try {
    prepared =
      mode === "send"
        ? await prepareSend(supabase, chatId, content as string, attachments)
        : await prepareRegenerate(supabase, turnId as string, userId);

    const started = await startAssistantResponse(supabase, {
      apiModelId,
      selectedSnapshot: snapshot,
      settingsSnapshot: createResponseSettingsSnapshot(responseSettings),
      turnId: prepared.turnId,
    });

    variantId = started.variantId;
    variantIndex = started.variantIndex;
  } catch (error) {
    if (error instanceof MessagePersistenceError) {
      return errorResponse(error.message, error.code === "unavailable" ? 409 : 400);
    }

    return errorResponse(GENERIC_ERROR, 500);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;

      function emit(event: ChatStreamEvent) {
        if (closed) {
          return;
        }

        try {
          controller.enqueue(encoder.encode(encodeStreamEvent(event)));
        } catch {
          // The client may already be gone (e.g. after Stop). Persisting the
          // final state below matters more than delivering this event.
          closed = true;
        }
      }

      async function finalize(
        params: Parameters<typeof finalizeAssistantResponse>[1],
      ) {
        try {
          await finalizeAssistantResponse(supabase, params);

          return true;
        } catch {
          return false;
        }
      }

      emit({
        type: "meta",
        turnId: prepared.turnId,
        turnIndex: prepared.turnIndex,
        userMessageId: prepared.userMessageId,
        variantId,
        variantIndex,
      });

      const startedAt = performance.now();

      try {
        const input = await buildResponseInputWithImages(
          supabase,
          prepared.conversation,
        );
        const result = await streamAssistantResponse({
          apiModelId,
          input,
          onDelta: (text) => emit({ type: "delta", text }),
          responseSettings,
          signal: request.signal,
        });

        await finalize({
          contentRaw: result.contentRaw,
          inputTokens: result.inputTokens,
          latencyMs: result.latencyMs,
          outputTokens: result.outputTokens,
          status: "completed",
          variantId,
        });

        emit({
          type: "done",
          status: "completed",
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          latencyMs: result.latencyMs,
        });

        if (mode === "send" && prepared.isFirstTurn) {
          const title = await tryGenerateInitialChatTitle(
            supabase,
            prepared.chatId,
            userId,
            prepared.userMessageContent,
          );

          if (title) {
            emit({ type: "title", title });
          }
        }
      } catch (error) {
        const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
        const partialContent = getAbortedPartialContent(error);

        if (partialContent !== null && partialContent.trim()) {
          // Stopped by the user with some text already streamed: keep the
          // partial response as a cancelled variant.
          await finalize({
            contentRaw: partialContent,
            inputTokens: null,
            latencyMs,
            outputTokens: null,
            status: "cancelled",
            variantId,
          });
          emit({
            type: "done",
            status: "cancelled",
            inputTokens: null,
            outputTokens: null,
            latencyMs,
          });
        } else {
          await finalize({
            contentRaw: "",
            inputTokens: null,
            latencyMs,
            outputTokens: null,
            status: "failed",
            variantId,
          });
          emit({
            type: "done",
            status: "failed",
            inputTokens: null,
            outputTokens: null,
            latencyMs,
          });
          emit({ type: "error", message: GENERIC_ERROR });
        }
      }

      if (deleteAttachmentsAfterSend) {
        try {
          await removeAttachmentsByPaths(
            supabase,
            attachments.map((attachment) => attachment.storagePath),
          );
        } catch {
          // Best-effort; the days-mode cleanup or manual delete can catch up.
        }
      }

      if (!closed) {
        closed = true;

        try {
          controller.close();
        } catch {
          // Already errored or cancelled.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      "Content-Type": "text/event-stream; charset=utf-8",
      Connection: "keep-alive",
    },
  });
}
