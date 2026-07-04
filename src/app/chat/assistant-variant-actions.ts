"use server";

import { revalidatePath } from "next/cache";

import { setActiveAssistantResponseVariant } from "@/lib/assistant-variants";
import type { AssistantVariantActionState } from "@/lib/assistant-variant-action-state";
import { getVerifiedUserId } from "@/lib/auth";
import { isUuid } from "@/lib/chats";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const VARIANT_ACTION_ERROR = "この回答は現在操作できません。";

export async function switchActiveAssistantVariantAction(
  formData: FormData,
): Promise<AssistantVariantActionState> {
  const turnId = formData.get("turnId");
  const assistantResponseVariantId = formData.get("assistantResponseVariantId");

  if (
    typeof turnId !== "string" ||
    !isUuid(turnId) ||
    typeof assistantResponseVariantId !== "string" ||
    !isUuid(assistantResponseVariantId)
  ) {
    return { error: VARIANT_ACTION_ERROR, success: false };
  }

  const supabase = await createSupabaseServerClient();
  const userId = await getVerifiedUserId(supabase);

  if (!userId) {
    return { error: VARIANT_ACTION_ERROR, success: false };
  }

  try {
    const chatId = await setActiveAssistantResponseVariant(
      supabase,
      turnId,
      assistantResponseVariantId,
    );
    revalidatePath(`/chat/${chatId}`);

    return { error: null, success: true };
  } catch {
    return { error: VARIANT_ACTION_ERROR, success: false };
  }
}
