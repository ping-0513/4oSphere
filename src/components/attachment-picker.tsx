"use client";

import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  compressImageFile,
  ImageCompressionError,
  MAX_IMAGES_PER_MESSAGE,
  type CompressedImage,
} from "@/lib/images/compress-image";

export type PendingImage = {
  id: string;
  image: CompressedImage;
  previewUrl: string;
};

type AttachmentPickerProps = {
  disabled: boolean;
  onError: (message: string | null) => void;
  onPendingImagesChange: (images: PendingImage[]) => void;
  pendingImages: PendingImage[];
};

export function AttachmentPicker({
  disabled,
  onError,
  onPendingImagesChange,
  pendingImages,
}: AttachmentPickerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [preparing, setPreparing] = useState(false);

  async function handleFilesSelected(files: FileList | null) {
    if (!files?.length) {
      return;
    }

    const availableSlots = MAX_IMAGES_PER_MESSAGE - pendingImages.length;

    if (files.length > availableSlots) {
      onError(`画像は1メッセージに${MAX_IMAGES_PER_MESSAGE}枚までです。`);
      return;
    }

    setPreparing(true);
    onError(null);

    const added: PendingImage[] = [];

    try {
      for (const file of Array.from(files)) {
        const image = await compressImageFile(file);

        added.push({
          id: crypto.randomUUID(),
          image,
          previewUrl: URL.createObjectURL(image.blob),
        });
      }

      onPendingImagesChange([...pendingImages, ...added]);
    } catch (error) {
      for (const entry of added) {
        URL.revokeObjectURL(entry.previewUrl);
      }

      onError(
        error instanceof ImageCompressionError
          ? error.message
          : "画像を準備できませんでした。",
      );
    } finally {
      setPreparing(false);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function removePendingImage(id: string) {
    const target = pendingImages.find((entry) => entry.id === id);

    if (target) {
      URL.revokeObjectURL(target.previewUrl);
    }

    onPendingImagesChange(pendingImages.filter((entry) => entry.id !== id));
  }

  return (
    <>
      <input
        accept="image/*"
        className="hidden"
        multiple
        onChange={(event) => void handleFilesSelected(event.target.files)}
        ref={fileInputRef}
        type="file"
      />
      <Button
        aria-label="画像を添付"
        className="rounded-2xl"
        disabled={
          disabled ||
          preparing ||
          pendingImages.length >= MAX_IMAGES_PER_MESSAGE
        }
        onClick={() => fileInputRef.current?.click()}
        size="icon"
        title="画像を添付（送信時にアップロードされます）"
        type="button"
        variant="outline"
      >
        {preparing ? (
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
        ) : (
          <ImagePlus aria-hidden="true" className="size-4" />
        )}
      </Button>
      {pendingImages.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {pendingImages.map((entry) => (
            <div className="relative" key={entry.id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
              <img
                alt={entry.image.originalName || "添付画像"}
                className="size-14 rounded-xl border border-border/70 object-cover"
                src={entry.previewUrl}
              />
              <button
                aria-label="この画像を取り消す"
                className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full border border-border bg-background text-muted-foreground shadow hover:text-foreground"
                disabled={disabled}
                onClick={() => removePendingImage(entry.id)}
                title="この画像を取り消す"
                type="button"
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
