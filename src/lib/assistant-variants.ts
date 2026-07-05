import type { SupabaseClient } from "@supabase/supabase-js";

import { listVisibleChatMessages } from "@/lib/messages";
import type { ConversationMessage } from "@/types/chat";

export class AssistantVariantError extends Error {
  constructor() {
    super("この回答は現在操作できません。");
  }
}

export async function getLatestTurnRegenerationContext(
  supabase: SupabaseClient,
  turnId: string,
  userId: string,
) {
  const { data: targetTurn, error: targetTurnError } = await supabase
    .from("message_turns")
    .select("id,chat_id,turn_index")
    .eq("id", turnId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();

  if (targetTurnError || !targetTurn) {
    throw new AssistantVariantError();
  }

  const [{ data: chat }, { data: latestTurn, error: latestTurnError }] =
    await Promise.all([
      supabase
        .from("chats")
        .select("id")
        .eq("id", targetTurn.chat_id)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .maybeSingle(),
      supabase
        .from("message_turns")
        .select("id,turn_index")
        .eq("chat_id", targetTurn.chat_id)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("turn_index", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  if (
    !chat ||
    latestTurnError ||
    !latestTurn ||
    latestTurn.id !== targetTurn.id
  ) {
    throw new AssistantVariantError();
  }

  const messages = await listVisibleChatMessages(supabase, targetTurn.chat_id);
  const targetUserMessage = messages.find(
    (message) => message.turnId === turnId && message.role === "user",
  );

  // A completed assistant response is not required: regeneration must also
  // recover turns whose previous attempt was cancelled or failed.
  if (!targetUserMessage) {
    throw new AssistantVariantError();
  }

  const conversation = messages
    .filter(
      (message) =>
        message.turnIndex < targetTurn.turn_index ||
        (message.turnId === turnId && message.role === "user"),
    )
    .map((message) => {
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

  return {
    chatId: targetTurn.chat_id,
    conversation,
  };
}

export async function setActiveAssistantResponseVariant(
  supabase: SupabaseClient,
  turnId: string,
  assistantResponseVariantId: string,
) {
  const { data, error } = await supabase.rpc(
    "set_active_assistant_response_variant",
    {
      p_assistant_response_variant_id: assistantResponseVariantId,
      p_turn_id: turnId,
    },
  );

  if (error || typeof data !== "string") {
    throw new AssistantVariantError();
  }

  return data;
}
