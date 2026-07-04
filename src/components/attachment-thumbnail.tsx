"use client";

import { ImageOff } from "lucide-react";

import type { MessageAttachment } from "@/types/chat";

type AttachmentThumbnailProps = {
  attachment: MessageAttachment;
};

export function AttachmentThumbnail({ attachment }: AttachmentThumbnailProps) {
  if (!attachment.signedUrl) {
    return (
      <div
        className="grid size-24 place-items-center rounded-2xl border border-border/70 bg-background/40 text-muted-foreground"
        title="画像を表示できません（削除済みか、読み込みに失敗しました）"
      >
        <ImageOff aria-hidden="true" className="size-5" />
      </div>
    );
  }

  return (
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
  );
}
