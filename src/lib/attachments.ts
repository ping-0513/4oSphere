import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { CompressedImage } from "@/lib/images/compress-image";

export const CHAT_ATTACHMENTS_BUCKET = "chat-attachments";

export type AttachmentStorageUsage = {
  count: number;
  totalBytes: number;
};

// Descriptor sent to POST /api/chat/stream after the browser uploaded the
// object; the RPC re-validates every field before inserting attachment rows.
export type AttachmentDescriptor = {
  storagePath: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  originalName: string | null;
};

export class AttachmentUploadError extends Error {
  constructor() {
    super("画像のアップロードに失敗しました。");
  }
}

function fileExtensionFor(mimeType: CompressedImage["mimeType"]) {
  return mimeType === "image/webp" ? "webp" : "jpg";
}

export async function uploadChatImages(
  userId: string,
  chatId: string,
  images: CompressedImage[],
): Promise<AttachmentDescriptor[]> {
  const supabase = createSupabaseBrowserClient();
  const descriptors: AttachmentDescriptor[] = [];

  for (const image of images) {
    const storagePath = `${userId}/${chatId}/${crypto.randomUUID()}.${fileExtensionFor(image.mimeType)}`;
    const { error } = await supabase.storage
      .from(CHAT_ATTACHMENTS_BUCKET)
      .upload(storagePath, image.blob, {
        cacheControl: "3600",
        contentType: image.mimeType,
        upsert: false,
      });

    if (error) {
      throw new AttachmentUploadError();
    }

    descriptors.push({
      byteSize: image.byteSize,
      height: image.height,
      mimeType: image.mimeType,
      originalName: image.originalName || null,
      storagePath,
      width: image.width,
    });
  }

  return descriptors;
}
