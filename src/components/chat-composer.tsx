"use client";

import { Mic } from "lucide-react";
import { useState } from "react";

import { AttachmentPicker, type PendingImage } from "@/components/attachment-picker";
import { MessageComposerForm } from "@/components/message-composer-form";
import { Button } from "@/components/ui/button";

type ChatComposerProps = {
  busy: boolean;
  onSend: (content: string, images: PendingImage[]) => Promise<boolean>;
  onStop: () => void;
  streamError: string | null;
  streaming: boolean;
};

export function ChatComposer({
  busy,
  onSend,
  onStop,
  streamError,
  streaming,
}: ChatComposerProps) {
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  async function handleSend(content: string) {
    setAttachmentError(null);

    const accepted = await onSend(content, pendingImages);

    if (accepted) {
      // Preview URL ownership moves to the stream overlay, which revokes
      // them once the persisted message replaces the optimistic bubble.
      setPendingImages([]);
    }

    return accepted;
  }

  return (
    <footer className="shrink-0 border-t border-border/70 bg-background/90 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur md:px-6">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <AttachmentPicker
            disabled={busy}
            onError={setAttachmentError}
            onPendingImagesChange={setPendingImages}
            pendingImages={pendingImages}
          />
          <Button
            aria-label="音声入力はまだ利用できません"
            className="rounded-2xl"
            disabled
            size="icon"
            title="音声入力はまだ利用できません"
            variant="outline"
          >
            <Mic aria-hidden="true" className="size-4" />
          </Button>
          {!pendingImages.length ? (
            <p className="ml-1 text-xs leading-5 text-muted-foreground">
              画像はメッセージと一緒に送信できます（最大4枚）。
            </p>
          ) : null}
        </div>
        <MessageComposerForm
          busy={busy}
          onSend={handleSend}
          onStop={onStop}
          streamError={streamError ?? attachmentError}
          streaming={streaming}
        />
      </div>
    </footer>
  );
}
