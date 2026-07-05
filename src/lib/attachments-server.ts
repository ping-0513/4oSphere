import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ResponseInput,
  ResponseInputContent,
} from "openai/resources/responses/responses";

import {
  CHAT_ATTACHMENTS_BUCKET,
  type AttachmentStorageUsage,
} from "@/lib/attachments";
import {
  USER_SETTINGS_SCHEMA_VERSION,
  type UserSettingsPayload,
} from "@/lib/openai/user-settings";
import type { ConversationMessage, PersistedChatMessage } from "@/types/chat";

const CLEANUP_THROTTLE_MS = 60 * 60 * 1000;

const SIGNED_URL_TTL_SECONDS = 60 * 60;

// Adds short-lived signed thumbnail URLs to the user-message attachments of a
// loaded conversation. Failures leave signedUrl null; the UI then shows a
// placeholder instead of the image.
export async function withAttachmentSignedUrls(
  supabase: SupabaseClient,
  messages: PersistedChatMessage[],
): Promise<PersistedChatMessage[]> {
  const storagePaths = messages.flatMap((message) =>
    message.role === "user"
      ? message.attachments
          .filter((attachment) => !attachment.deleted)
          .map((attachment) => attachment.storagePath)
      : [],
  );

  if (!storagePaths.length) {
    return messages;
  }

  const { data, error } = await supabase.storage
    .from(CHAT_ATTACHMENTS_BUCKET)
    .createSignedUrls(storagePaths, SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    return messages;
  }

  const signedUrlByPath = new Map(
    data
      .filter((entry) => entry.signedUrl && entry.path)
      .map((entry) => [entry.path as string, entry.signedUrl]),
  );

  return messages.map((message) =>
    message.role === "user" && message.attachments.length
      ? {
          ...message,
          attachments: message.attachments.map((attachment) => ({
            ...attachment,
            signedUrl: signedUrlByPath.get(attachment.storagePath) ?? null,
          })),
        }
      : message,
  );
}

// Downloads one stored image and returns it as a base64 data URL for the
// Responses API input_image part. Returns null when the object is gone
// (deleted or retention-cleaned) so callers can fall back to text-only.
export async function downloadAttachmentAsDataUrl(
  supabase: SupabaseClient,
  storagePath: string,
  mimeType: string,
): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(CHAT_ATTACHMENTS_BUCKET)
    .download(storagePath);

  if (error || !data) {
    return null;
  }

  const buffer = Buffer.from(await data.arrayBuffer());

  return `data:${mimeType};base64,${buffer.toString("base64")}`;
}

// Builds the multimodal Responses API input for a conversation. Images are
// re-downloaded from Storage and inlined as base64 data URLs so no storage
// URL is ever sent to OpenAI; missing objects degrade to text-only.
export async function buildResponseInputWithImages(
  supabase: SupabaseClient,
  conversation: ConversationMessage[],
): Promise<ResponseInput> {
  const input: ResponseInput = [];

  for (const message of conversation) {
    if (message.role !== "user" || !message.attachments?.length) {
      input.push({ role: message.role, content: message.contentRaw });
      continue;
    }

    const content: ResponseInputContent[] = [
      { type: "input_text", text: message.contentRaw },
    ];

    for (const attachment of message.attachments) {
      const dataUrl = await downloadAttachmentAsDataUrl(
        supabase,
        attachment.storagePath,
        attachment.mimeType,
      );

      if (dataUrl) {
        content.push({
          type: "input_image",
          detail: "auto",
          image_url: dataUrl,
        });
      }
    }

    input.push({ role: "user", content });
  }

  return input;
}

// Removes the Storage objects and soft-deletes the attachment rows. Message
// text is never touched; thumbnails degrade to a deleted-image placeholder.
export async function removeAttachments(
  supabase: SupabaseClient,
  attachments: { id: string; storagePath: string }[],
) {
  if (!attachments.length) {
    return;
  }

  await supabase.storage
    .from(CHAT_ATTACHMENTS_BUCKET)
    .remove(attachments.map((attachment) => attachment.storagePath));

  await supabase
    .from("attachments")
    .update({ deleted_at: new Date().toISOString() })
    .in(
      "id",
      attachments.map((attachment) => attachment.id),
    );
}

// Deletes the just-sent images right after generation when the user's
// retention mode is "after_send".
export async function removeAttachmentsByPaths(
  supabase: SupabaseClient,
  storagePaths: string[],
) {
  if (!storagePaths.length) {
    return;
  }

  const { data } = await supabase
    .from("attachments")
    .select("id,storage_path")
    .in("storage_path", storagePaths)
    .is("deleted_at", null);

  await removeAttachments(
    supabase,
    ((data ?? []) as { id: string; storage_path: string }[]).map((row) => ({
      id: row.id,
      storagePath: row.storage_path,
    })),
  );
}

export async function getAttachmentStorageUsage(
  supabase: SupabaseClient,
): Promise<AttachmentStorageUsage> {
  const { data, error } = await supabase
    .from("attachments")
    .select("byte_size")
    .is("deleted_at", null)
    .limit(10000);

  if (error || !data) {
    return { count: 0, totalBytes: 0 };
  }

  return {
    count: data.length,
    totalBytes: (data as { byte_size: number | null }[]).reduce(
      (total, row) => total + (row.byte_size ?? 0),
      0,
    ),
  };
}

// Best-effort scheduled cleanup for the "days" retention mode. Runs from
// authenticated page loads (Next after()) and is throttled to once per hour
// via the lastImageCleanupAt timestamp in the settings payload; there is no
// cron in this deployment model.
export async function runScheduledImageCleanup(
  supabase: SupabaseClient,
  settings: UserSettingsPayload,
) {
  if (settings.imageRetention.mode !== "days") {
    return;
  }

  const lastRun = settings.lastImageCleanupAt
    ? Date.parse(settings.lastImageCleanupAt)
    : 0;

  if (Number.isFinite(lastRun) && Date.now() - lastRun < CLEANUP_THROTTLE_MS) {
    return;
  }

  try {
    const deadline = new Date(
      Date.now() - settings.imageRetention.days * 24 * 60 * 60 * 1000,
    ).toISOString();
    const { data } = await supabase
      .from("attachments")
      .select("id,storage_path")
      .is("deleted_at", null)
      .lt("created_at", deadline)
      .limit(200);
    const expired = (
      (data ?? []) as { id: string; storage_path: string | null }[]
    ).flatMap((row) =>
      row.storage_path ? [{ id: row.id, storagePath: row.storage_path }] : [],
    );

    await removeAttachments(supabase, expired);
    await supabase.rpc("save_user_settings", {
      p_payload: {
        imageRetention: settings.imageRetention,
        lastImageCleanupAt: new Date().toISOString(),
        responseSettingsBySnapshot: settings.responseSettingsBySnapshot,
        schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
        selectedSnapshot: settings.selectedSnapshot,
      },
      p_schema_version: USER_SETTINGS_SCHEMA_VERSION,
    });
  } catch {
    // Cleanup is best-effort; the next page load retries.
  }
}
