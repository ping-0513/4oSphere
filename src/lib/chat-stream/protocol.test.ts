import { describe, expect, it } from "vitest";

import {
  encodeStreamEvent,
  readStreamEvents,
  type ChatStreamEvent,
} from "@/lib/chat-stream/protocol";

function streamFromChunks(chunks: string[]) {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }

      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const events: ChatStreamEvent[] = [];

  for await (const event of readStreamEvents(stream)) {
    events.push(event);
  }

  return events;
}

const SAMPLE_EVENTS: ChatStreamEvent[] = [
  {
    type: "meta",
    turnId: "turn-1",
    turnIndex: 0,
    userMessageId: "msg-1",
    variantId: "variant-1",
    variantIndex: 0,
  },
  { type: "delta", text: "こんにちは" },
  { type: "delta", text: "\n\n改行を含むテキスト" },
  {
    type: "done",
    status: "completed",
    inputTokens: 10,
    outputTokens: 20,
    latencyMs: 1234,
  },
  { type: "title", title: "テストの挨拶" },
];

describe("chat stream SSE protocol", () => {
  it("round-trips all event types through one stream", async () => {
    const encoded = SAMPLE_EVENTS.map(encodeStreamEvent).join("");
    const events = await collect(streamFromChunks([encoded]));

    expect(events).toEqual(SAMPLE_EVENTS);
  });

  it("handles chunk boundaries in the middle of events", async () => {
    const encoded = SAMPLE_EVENTS.map(encodeStreamEvent).join("");
    // Split into tiny chunks so events straddle reads (multi-byte safe:
    // split the string, not the bytes).
    const chunks: string[] = [];

    for (let index = 0; index < encoded.length; index += 7) {
      chunks.push(encoded.slice(index, index + 7));
    }

    const events = await collect(streamFromChunks(chunks));

    expect(events).toEqual(SAMPLE_EVENTS);
  });

  it("preserves delta text containing the event separator sequence", async () => {
    const tricky: ChatStreamEvent = {
      type: "delta",
      text: "line1\n\nline2\nevent: fake\ndata: {}",
    };
    const events = await collect(
      streamFromChunks([encodeStreamEvent(tricky)]),
    );

    expect(events).toEqual([tricky]);
  });

  it("ignores malformed frames instead of throwing", async () => {
    const events = await collect(
      streamFromChunks([
        "event: delta\ndata: {broken json}\n\n",
        ": comment frame\n\n",
        encodeStreamEvent({ type: "error", message: "x" }),
      ]),
    );

    expect(events).toEqual([{ type: "error", message: "x" }]);
  });
});
