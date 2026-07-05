"use client";

import { LoaderCircle, Save } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { AttachmentStorageUsage } from "@/lib/attachments";
import {
  MAX_IMAGE_RETENTION_DAYS,
  MIN_IMAGE_RETENTION_DAYS,
  type ImageRetentionSetting,
} from "@/lib/openai/user-settings";

type ImageRetentionSectionProps = {
  imageRetention: ImageRetentionSetting;
  onImageRetentionApply: (
    setting: ImageRetentionSetting,
  ) => Promise<{ error: string | null }>;
  storageUsage: AttachmentStorageUsage;
};

function formatBytes(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const MODE_OPTIONS: {
  description: string;
  label: string;
  value: ImageRetentionSetting["mode"];
}[] = [
  {
    description:
      "画像を自動では削除しません。各画像の削除ボタンからいつでも手動で削除できます。",
    label: "ずっと保存する",
    value: "keep",
  },
  {
    description:
      "送信して回答が終わった直後に画像を削除します。履歴を開き直すと画像は「削除済み」表示になり、再生成はテキストのみで行われます。",
    label: "送信後すぐ削除する",
    value: "after_send",
  },
  {
    description:
      "指定した日数より古い画像を、アプリを開いたときに自動で削除します（1時間に1回まで）。",
    label: "一定日数で自動削除する",
    value: "days",
  },
];

export function ImageRetentionSection({
  imageRetention,
  onImageRetentionApply,
  storageUsage,
}: ImageRetentionSectionProps) {
  const [mode, setMode] = useState(imageRetention.mode);
  const [days, setDays] = useState(String(imageRetention.days));
  const [status, setStatus] = useState<"error" | "idle" | "saved" | "saving">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const dirty =
    mode !== imageRetention.mode ||
    (mode === "days" && days !== String(imageRetention.days));

  async function handleSave() {
    const parsedDays = Number(days);

    if (
      mode === "days" &&
      (!Number.isInteger(parsedDays) ||
        parsedDays < MIN_IMAGE_RETENTION_DAYS ||
        parsedDays > MAX_IMAGE_RETENTION_DAYS)
    ) {
      setError(
        `日数は${MIN_IMAGE_RETENTION_DAYS}から${MAX_IMAGE_RETENTION_DAYS}の整数で指定してください。`,
      );
      return;
    }

    setError(null);
    setStatus("saving");

    const result = await onImageRetentionApply({
      days: mode === "days" ? parsedDays : imageRetention.days,
      mode,
    });

    if (result.error) {
      setError(result.error);
      setStatus("error");
    } else {
      setStatus("saved");
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-border/70 bg-card/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold leading-6">画像の保存と自動削除</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            送信した画像はSupabase
            Storageに保存されます。容量を節約したい場合は自動削除を設定してください。削除してもメッセージ本文は残ります。
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-background/60 px-3 py-2 text-right">
          <p className="text-xs text-muted-foreground">現在の使用量</p>
          <p className="text-sm font-semibold text-foreground">
            {formatBytes(storageUsage.totalBytes)}
            <span className="ml-1 text-xs font-normal text-muted-foreground">
              / {storageUsage.count}枚
            </span>
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {MODE_OPTIONS.map((option) => (
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 ${
              mode === option.value
                ? "border-primary/50 bg-primary/10"
                : "border-border/70 bg-background/45"
            }`}
            key={option.value}
          >
            <input
              checked={mode === option.value}
              className="mt-1 size-4 accent-primary"
              name="image-retention-mode"
              onChange={() => {
                setMode(option.value);
                setStatus("idle");
              }}
              type="radio"
              value={option.value}
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium leading-6 text-foreground">
                {option.label}
              </span>
              <span className="block text-xs leading-5 text-muted-foreground">
                {option.description}
              </span>
              {option.value === "days" && mode === "days" ? (
                <span className="mt-2 flex items-center gap-2 text-sm">
                  <input
                    aria-label="自動削除までの日数"
                    className="h-9 w-24 rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
                    max={MAX_IMAGE_RETENTION_DAYS}
                    min={MIN_IMAGE_RETENTION_DAYS}
                    onChange={(event) => {
                      setDays(event.target.value);
                      setStatus("idle");
                    }}
                    step={1}
                    type="number"
                    value={days}
                  />
                  日より古い画像を削除
                </span>
              ) : null}
            </span>
          </label>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          aria-live="polite"
          className={
            error
              ? "text-xs font-medium text-destructive"
              : status === "saved"
                ? "text-xs font-medium text-emerald-300"
                : "text-xs text-muted-foreground"
          }
        >
          {error ??
            (status === "saved"
              ? "保存しました。"
              : dirty
                ? "未保存の変更があります。"
                : "アカウントに保存され、全端末に適用されます。")}
        </p>
        <Button
          className="h-9 rounded-xl"
          disabled={!dirty || status === "saving"}
          onClick={() => void handleSave()}
          size="sm"
          type="button"
          variant="default"
        >
          {status === "saving" ? (
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <Save aria-hidden="true" className="size-4" />
          )}
          保持設定を保存
        </Button>
      </div>
    </section>
  );
}
