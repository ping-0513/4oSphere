// Shared SSE protocol for POST /api/chat/stream. The route encodes events with
// encodeStreamEvent; the client consumes them with readStreamEvents. EventSource
// cannot POST, so the client parses the SSE frames from a fetch body itself.

export type ChatStreamRequestMode = "regenerate" | "send";

import type { AttachmentDescriptor } from "@/lib/attachments";

export type ChatStreamRequestBody = {
  mode: ChatStreamRequestMode;
  chatId: string;
  content?: string;
  turnId?: string;
  attachments?: AttachmentDescriptor[];
  selectedSnapshot: string;
  settings: unknown;
};

export type ChatStreamFinalStatus = "cancelled" | "completed" | "failed";

export type ChatStreamEvent =
  | {
      type: "meta";
      turnId: string;
      turnIndex: number;
      userMessageId: string | null;
      variantId: string;
      variantIndex: number;
    }
  | { type: "delta"; text: string }
  | {
      type: "done";
      status: ChatStreamFinalStatus;
      inputTokens: number | null;
      outputTokens: number | null;
      latencyMs: number | null;
    }
  | { type: "title"; title: string }
  | { type: "error"; message: string };

export function encodeStreamEvent(event: ChatStreamEvent) {
  const { type, ...payload } = event;

  return `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function parseStreamEvent(rawEvent: string): ChatStreamEvent | null {
  let eventType = "";
  const dataLines: string[] = [];

  for (const line of rawEvent.split("\n")) {
    if (line.startsWith("event:")) {
      eventType = line.slice("event:".length).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trimStart());
    }
  }

  if (!eventType || !dataLines.length) {
    return null;
  }

  try {
    const payload = JSON.parse(dataLines.join("\n"));

    return { type: eventType, ...payload } as ChatStreamEvent;
  } catch {
    return null;
  }
}

export async function* readStreamEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      buffered += decoder.decode(value, { stream: true });

      let separatorIndex = buffered.indexOf("\n\n");

      while (separatorIndex !== -1) {
        const rawEvent = buffered.slice(0, separatorIndex);

        buffered = buffered.slice(separatorIndex + 2);

        const event = parseStreamEvent(rawEvent);

        if (event) {
          yield event;
        }

        separatorIndex = buffered.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
