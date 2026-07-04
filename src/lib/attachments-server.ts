import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ResponseInput,
  ResponseInputContent,
} from "openai/resources/responses/responses";

import { CHAT_ATTACHMENTS_BUCKET } from "@/lib/attachments";
import type { ConversationMessage, PersistedChatMessage } from "@/types/chat";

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
      ? message.attachments.map((attachment) => attachment.storagePath)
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
