import type { SupabaseClient } from "@supabase/supabase-js";

import type { AttachmentDescriptor } from "@/lib/attachments";
import type {
  AssistantResponseVariantRow,
  AttachmentRow,
  ConversationMessage,
  MessageAttachment,
  PersistedChatMessage,
  StartedAssistantResponse,
  TurnActiveVariantRow,
  UserMessageInsertResult,
  UserMessageRow,
} from "@/types/chat";

type MessageQueryError = {
  code?: string | null;
  message?: string | null;
};

export class MessagePersistenceError extends Error {
  code: "blank" | "too_long" | "unavailable" | "unknown";

  constructor(code: MessagePersistenceError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

function normalizeMessageError(error: MessageQueryError) {
  if (error.message?.includes("message_blank")) {
    return new MessagePersistenceError(
      "blank",
      "メッセージを入力してください。",
    );
  }

  if (error.message?.includes("message_too_long") || error.code === "22001") {
    return new MessagePersistenceError("too_long", "メッセージが長すぎます。");
  }

  if (
    error.message?.includes("chat_not_available") ||
    error.message?.includes("not_authenticated") ||
    error.code === "42501" ||
    error.code === "P0002"
  ) {
    return new MessagePersistenceError(
      "unavailable",
      "このチャットにメッセージを保存できません。",
    );
  }

  return new MessagePersistenceError(
    "unknown",
    "メッセージを保存できませんでした。",
  );
}

export async function createUserMessageTurn(
  supabase: SupabaseClient,
  chatId: string,
  contentRaw: string,
  attachments: AttachmentDescriptor[] = [],
) {
  const { data, error } = attachments.length
    ? await supabase.rpc("create_user_message_turn_with_attachments", {
        p_attachments: attachments,
        p_chat_id: chatId,
        p_content_raw: contentRaw,
      })
    : await supabase.rpc("create_user_message_turn", {
        p_chat_id: chatId,
        p_content_raw: contentRaw,
      });

  if (error) {
    throw normalizeMessageError(error);
  }

  const result = data?.[0] as UserMessageInsertResult | undefined;

  if (!result) {
    throw new MessagePersistenceError(
      "unknown",
      "メッセージを保存できませんでした。",
    );
  }

  return result;
}

export type StartAssistantResponseParams = {
  turnId: string;
  apiModelId: string;
  selectedSnapshot: string;
  settingsSnapshot: unknown;
};

export async function startAssistantResponse(
  supabase: SupabaseClient,
  params: StartAssistantResponseParams,
): Promise<StartedAssistantResponse> {
  const { data, error } = await supabase.rpc("start_assistant_response", {
    p_api_model_id: params.apiModelId,
    p_selected_model_snapshot: params.selectedSnapshot,
    p_settings_snapshot: params.settingsSnapshot,
    p_turn_id: params.turnId,
  });
  const result = data?.[0] as
    | { assistant_response_variant_id: string; variant_index: number }
    | undefined;

  if (error || !result) {
    if (error?.message?.includes("generation_in_progress")) {
      throw new MessagePersistenceError(
        "unavailable",
        "この回答は現在生成中です。完了を待ってから操作してください。",
      );
    }

    throw new MessagePersistenceError(
      "unavailable",
      "応答の生成を開始できませんでした。",
    );
  }

  return {
    variantId: result.assistant_response_variant_id,
    variantIndex: result.variant_index,
  };
}

export type FinalizeAssistantResponseParams = {
  variantId: string;
  contentRaw: string;
  status: "cancelled" | "completed" | "failed";
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number | null;
};

export async function finalizeAssistantResponse(
  supabase: SupabaseClient,
  params: FinalizeAssistantResponseParams,
) {
  const { data, error } = await supabase.rpc("finalize_assistant_response", {
    p_assistant_response_variant_id: params.variantId,
    p_content_raw: params.contentRaw,
    p_input_tokens: params.inputTokens,
    p_latency_ms: params.latencyMs,
    p_output_tokens: params.outputTokens,
    p_status: params.status,
  });

  if (error || typeof data !== "string") {
    throw new MessagePersistenceError(
      "unknown",
      "応答の保存に失敗しました。",
    );
  }

  return data;
}

export async function listVisibleChatMessages(
  supabase: SupabaseClient,
  chatId: string,
) {
  const [
    { data: turns, error: turnsError },
    { data: messages, error: messagesError },
    { data: activeVariants, error: activeVariantsError },
    { data: assistantVariants, error: assistantVariantsError },
    { data: attachments, error: attachmentsError },
  ] = await Promise.all([
    supabase
      .from("message_turns")
      .select("id,turn_index,created_at")
      .eq("chat_id", chatId)
      .is("deleted_at", null)
      .order("turn_index", { ascending: true }),
    supabase
      .from("user_messages")
      .select("id,turn_id,content_raw,created_at")
      .eq("chat_id", chatId)
      .is("deleted_at", null),
    supabase
      .from("turn_active_variants")
      .select("turn_id,assistant_response_variant_id")
      .eq("chat_id", chatId),
    supabase
      .from("assistant_response_variants")
      .select(
        "id,turn_id,variant_index,content_raw,status,api_model_id,input_tokens,output_tokens,estimated_cost,latency_ms,created_at",
      )
      .eq("chat_id", chatId)
      .in("status", ["completed", "cancelled"])
      .is("deleted_at", null),
    // Deleted attachments stay in the result (marked deleted) so the message
    // can show a deleted-image placeholder instead of silently losing them.
    supabase
      .from("attachments")
      .select(
        "id,user_message_id,storage_path,mime_type,byte_size,metadata,created_at,deleted_at",
      )
      .eq("chat_id", chatId)
      .eq("kind", "image"),
  ]);

  if (
    turnsError ||
    messagesError ||
    activeVariantsError ||
    assistantVariantsError ||
    attachmentsError
  ) {
    throw new Error("Failed to load messages.");
  }

  const attachmentsByUserMessageId = new Map<string, MessageAttachment[]>();

  for (const attachment of (attachments ?? []) as (Pick<
    AttachmentRow,
    | "id"
    | "user_message_id"
    | "storage_path"
    | "mime_type"
    | "byte_size"
    | "deleted_at"
  > & { metadata: { width?: number; height?: number } | null })[]) {
    if (!attachment.user_message_id || !attachment.storage_path) {
      continue;
    }

    const list =
      attachmentsByUserMessageId.get(attachment.user_message_id) ?? [];

    list.push({
      id: attachment.id,
      storagePath: attachment.storage_path,
      mimeType: attachment.mime_type ?? "image/webp",
      byteSize: attachment.byte_size,
      width: attachment.metadata?.width ?? null,
      height: attachment.metadata?.height ?? null,
      signedUrl: null,
      deleted: attachment.deleted_at !== null,
    });
    attachmentsByUserMessageId.set(attachment.user_message_id, list);
  }

  const messagesByTurnId = new Map(
    (
      (messages ?? []) as Pick<
        UserMessageRow,
        "id" | "turn_id" | "content_raw" | "created_at"
      >[]
    ).map((message) => [message.turn_id, message]),
  );
  const activeVariantIdsByTurnId = new Map(
    (
      (activeVariants ?? []) as Pick<
        TurnActiveVariantRow,
        "turn_id" | "assistant_response_variant_id"
      >[]
    ).map((activeVariant) => [
      activeVariant.turn_id,
      activeVariant.assistant_response_variant_id,
    ]),
  );
  const assistantVariantsById = new Map(
    (
      (assistantVariants ?? []) as Pick<
        AssistantResponseVariantRow,
        | "id"
        | "turn_id"
        | "variant_index"
        | "content_raw"
        | "status"
        | "api_model_id"
        | "input_tokens"
        | "output_tokens"
        | "estimated_cost"
        | "latency_ms"
        | "created_at"
      >[]
    ).map((variant) => [variant.id, variant]),
  );
  const assistantVariantsByTurnId = new Map<
    string,
    { id: string; variantIndex: number }[]
  >();

  for (const variant of assistantVariantsById.values()) {
    const variants = assistantVariantsByTurnId.get(variant.turn_id) ?? [];

    variants.push({ id: variant.id, variantIndex: variant.variant_index });
    assistantVariantsByTurnId.set(variant.turn_id, variants);
  }

  for (const variants of assistantVariantsByTurnId.values()) {
    variants.sort((a, b) => a.variantIndex - b.variantIndex);
  }

  const latestTurnIndex = Math.max(
    -1,
    ...(turns ?? []).map((turn) => turn.turn_index),
  );

  return (turns ?? []).flatMap((turn) => {
    const message = messagesByTurnId.get(turn.id);

    if (!message) {
      return [];
    }

    const result: PersistedChatMessage[] = [
      {
        id: message.id,
        role: "user",
        turnId: turn.id,
        turnIndex: turn.turn_index,
        contentRaw: message.content_raw,
        createdAt: message.created_at,
        attachments: attachmentsByUserMessageId.get(message.id) ?? [],
      },
    ];

    const activeVariantId = activeVariantIdsByTurnId.get(turn.id);
    // The active pointer can reference a variant that is not visible (still
    // streaming after a crash, or failed). Fall back to the newest visible
    // variant so the turn still shows its latest good response.
    const turnVariants = assistantVariantsByTurnId.get(turn.id) ?? [];
    const fallbackVariantId = turnVariants.length
      ? turnVariants[turnVariants.length - 1].id
      : null;
    const activeVariant =
      (activeVariantId ? assistantVariantsById.get(activeVariantId) : null) ??
      (fallbackVariantId ? assistantVariantsById.get(fallbackVariantId) : null);

    if (activeVariant?.api_model_id) {
      result.push({
        id: activeVariant.id,
        role: "assistant",
        turnId: turn.id,
        turnIndex: turn.turn_index,
        contentRaw: activeVariant.content_raw,
        createdAt: activeVariant.created_at,
        status: activeVariant.status === "cancelled" ? "cancelled" : "completed",
        apiModelId: activeVariant.api_model_id,
        inputTokens: activeVariant.input_tokens,
        outputTokens: activeVariant.output_tokens,
        estimatedCost: activeVariant.estimated_cost,
        latencyMs: activeVariant.latency_ms,
        isLatestTurn: turn.turn_index === latestTurnIndex,
        variantIndex: activeVariant.variant_index,
        variants: assistantVariantsByTurnId.get(turn.id) ?? [],
      });
    }

    return result;
  });
}

export async function listConversationMessages(
  supabase: SupabaseClient,
  chatId: string,
) {
  const messages = await listVisibleChatMessages(supabase, chatId);

  return messages.map((message) => {
    const liveAttachments =
      message.role === "user"
        ? message.attachments.filter((attachment) => !attachment.deleted)
        : [];

    return {
      role: message.role,
      contentRaw: message.contentRaw,
      ...(liveAttachments.length
        ? {
            attachments: liveAttachments.map((attachment) => ({
              mimeType: attachment.mimeType,
              storagePath: attachment.storagePath,
            })),
          }
        : {}),
    } satisfies ConversationMessage;
  });
}
