"use client";

import { ImageOff, LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { deleteAttachmentAction } from "@/app/chat/attachment-actions";
import type { MessageAttachment } from "@/types/chat";

type AttachmentThumbnailProps = {
  attachment: MessageAttachment;
};

export function AttachmentThumbnail({ attachment }: AttachmentThumbnailProps) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (
      deleting ||
      !window.confirm(
        "この画像を削除しますか？メッセージ本文は残りますが、画像は元に戻せません。",
      )
    ) {
      return;
    }

    setDeleting(true);
    setError(null);

    try {
      const result = await deleteAttachmentAction(attachment.id);

      if (result.success) {
        router.refresh();
      } else {
        setError(result.error);
        setDeleting(false);
      }
    } catch {
      setError("画像を削除できませんでした。");
      setDeleting(false);
    }
  }

  if (attachment.deleted || !attachment.signedUrl) {
    return (
      <div
        className="grid size-24 place-items-center rounded-2xl border border-border/70 bg-background/40 text-muted-foreground"
        title={
          attachment.deleted
            ? "画像は削除されました"
            : "画像を表示できません（読み込みに失敗しました）"
        }
      >
        <div className="grid place-items-center gap-1 text-center">
          <ImageOff aria-hidden="true" className="size-5" />
          {attachment.deleted ? (
            <span className="px-1 text-[10px] leading-3">削除済み</span>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <a
        className="block overflow-hidden rounded-2xl border border-border/50"
        href={attachment.signedUrl}
        rel="noreferrer"
        target="_blank"
        title="画像を新しいタブで開く"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
        <img
          alt="添付画像"
          className="max-h-48 max-w-full object-cover"
          height={attachment.height ?? undefined}
          loading="lazy"
          src={attachment.signedUrl}
          width={attachment.width ?? undefined}
        />
      </a>
      <button
        aria-label="この画像を削除"
        className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full border border-border bg-background/90 text-muted-foreground shadow backdrop-blur hover:text-destructive"
        disabled={deleting}
        onClick={() => void handleDelete()}
        title="この画像を削除（メッセージ本文は残ります）"
        type="button"
      >
        {deleting ? (
          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
        ) : (
          <Trash2 aria-hidden="true" className="size-3.5" />
        )}
      </button>
      {error ? (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
