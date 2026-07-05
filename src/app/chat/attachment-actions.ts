"use server";

import { removeAttachments } from "@/lib/attachments-server";
import { getVerifiedUserId } from "@/lib/auth";
import { isUuid } from "@/lib/chats";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const DELETE_ERROR = "画像を削除できませんでした。";

export type DeleteAttachmentState = {
  error: string | null;
  success: boolean;
};

// Deletes one image: removes the Storage object and soft-deletes the
// attachments row. The message text is kept; the thumbnail becomes a
// deleted-image placeholder.
export async function deleteAttachmentAction(
  attachmentId: string,
): Promise<DeleteAttachmentState> {
  if (typeof attachmentId !== "string" || !isUuid(attachmentId)) {
    return { error: DELETE_ERROR, success: false };
  }

  const supabase = await createSupabaseServerClient();
  const userId = await getVerifiedUserId(supabase);

  if (!userId) {
    return { error: "ログインが必要です。", success: false };
  }

  const { data, error } = await supabase
    .from("attachments")
    .select("id,storage_path")
    .eq("id", attachmentId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error || !data?.storage_path) {
    return { error: DELETE_ERROR, success: false };
  }

  try {
    await removeAttachments(supabase, [
      { id: data.id, storagePath: data.storage_path },
    ]);
  } catch {
    return { error: DELETE_ERROR, success: false };
  }

  return { error: null, success: true };
}
