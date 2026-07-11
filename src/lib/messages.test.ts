import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { listVisibleChatMessages } from "@/lib/messages";

type TableRows = Record<string, unknown[]>;

// Minimal thenable query-builder stub: every filter method returns itself and
// awaiting it resolves the table's fixture rows.
function createSupabaseStub(rows: TableRows) {
  return {
    from(table: string) {
      const builder = {
        select: () => builder,
        eq: () => builder,
        is: () => builder,
        in: () => builder,
        order: () => builder,
        then: (
          resolve: (value: { data: unknown[]; error: null }) => unknown,
        ) => resolve({ data: rows[table] ?? [], error: null }),
      };

      return builder;
    },
  } as unknown as SupabaseClient;
}

const BASE_ROWS: TableRows = {
  message_turns: [
    { id: "turn-1", turn_index: 0, created_at: "2026-07-01T00:00:00Z" },
  ],
  user_messages: [
    {
      id: "um-1",
      turn_id: "turn-1",
      content_raw: "こんにちは",
      created_at: "2026-07-01T00:00:00Z",
    },
  ],
  turn_active_variants: [],
  assistant_response_variants: [],
  attachments: [],
};

describe("listVisibleChatMessages", () => {
  it("falls back to the newest visible variant when the active pointer references an invisible one", async () => {
    const supabase = createSupabaseStub({
      ...BASE_ROWS,
      // Active pointer references a variant that is not in the visible set
      // (e.g. still 'streaming' after a crash, or 'failed').
      turn_active_variants: [
        { turn_id: "turn-1", assistant_response_variant_id: "arv-dead" },
      ],
      assistant_response_variants: [
        {
          id: "arv-1",
          turn_id: "turn-1",
          variant_index: 0,
          content_raw: "最初の回答",
          status: "completed",
          api_model_id: "gpt-4o-2024-11-20",
          input_tokens: 1,
          output_tokens: 2,
          estimated_cost: null,
          latency_ms: 100,
          created_at: "2026-07-01T00:01:00Z",
        },
        {
          id: "arv-2",
          turn_id: "turn-1",
          variant_index: 1,
          content_raw: "二番目の回答",
          status: "completed",
          api_model_id: "gpt-4o-2024-11-20",
          input_tokens: 1,
          output_tokens: 2,
          estimated_cost: null,
          latency_ms: 100,
          created_at: "2026-07-01T00:02:00Z",
        },
      ],
    });
    const messages = await listVisibleChatMessages(supabase, "chat-1");
    const assistant = messages.find((message) => message.role === "assistant");

    expect(assistant?.id).toBe("arv-2");
    expect(assistant?.contentRaw).toBe("二番目の回答");
  });

  it("maps a cancelled active variant with its status", async () => {
    const supabase = createSupabaseStub({
      ...BASE_ROWS,
      turn_active_variants: [
        { turn_id: "turn-1", assistant_response_variant_id: "arv-1" },
      ],
      assistant_response_variants: [
        {
          id: "arv-1",
          turn_id: "turn-1",
          variant_index: 0,
          content_raw: "途中まで",
          status: "cancelled",
          api_model_id: "gpt-4o-2024-11-20",
          input_tokens: null,
          output_tokens: null,
          estimated_cost: null,
          latency_ms: 900,
          created_at: "2026-07-01T00:01:00Z",
        },
      ],
    });
    const messages = await listVisibleChatMessages(supabase, "chat-1");
    const assistant = messages.find((message) => message.role === "assistant");

    expect(assistant).toMatchObject({
      contentRaw: "途中まで",
      status: "cancelled",
    });
  });

  it("renders the user message alone when a turn has no visible variant", async () => {
    const supabase = createSupabaseStub({
      ...BASE_ROWS,
      turn_active_variants: [
        { turn_id: "turn-1", assistant_response_variant_id: "arv-dead" },
      ],
    });
    const messages = await listVisibleChatMessages(supabase, "chat-1");

    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe("user");
  });

  it("joins image attachments onto user messages, marking deleted ones", async () => {
    const supabase = createSupabaseStub({
      ...BASE_ROWS,
      attachments: [
        {
          id: "att-1",
          user_message_id: "um-1",
          storage_path: "user/chat/a.webp",
          mime_type: "image/webp",
          byte_size: 1000,
          metadata: { width: 100, height: 50 },
          created_at: "2026-07-01T00:00:00Z",
          deleted_at: null,
        },
        {
          id: "att-2",
          user_message_id: "um-1",
          storage_path: "user/chat/b.webp",
          mime_type: "image/webp",
          byte_size: 2000,
          metadata: null,
          created_at: "2026-07-01T00:00:00Z",
          deleted_at: "2026-07-02T00:00:00Z",
        },
      ],
    });
    const messages = await listVisibleChatMessages(supabase, "chat-1");
    const user = messages[0];

    if (user.role !== "user") {
      throw new Error("expected a user message");
    }

    expect(user.attachments).toHaveLength(2);
    expect(user.attachments[0]).toMatchObject({
      id: "att-1",
      deleted: false,
      width: 100,
      height: 50,
    });
    expect(user.attachments[1]).toMatchObject({ id: "att-2", deleted: true });
  });
});
