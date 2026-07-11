"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState } from "react";

import { AvailableModelsSection } from "@/components/settings/available-models-section";
import { ImageRetentionSection } from "@/components/settings/image-retention-section";
import { ModelSnapshotSelect } from "@/components/settings/model-snapshot-select";
import { ResponseSettingsEffectivePreview } from "@/components/settings/response-settings-effective-preview";
import { ResponsesSettingsSection } from "@/components/settings/responses-settings-section";
import { Button } from "@/components/ui/button";
import type { AttachmentStorageUsage } from "@/lib/attachments";
import type { ImageRetentionSetting } from "@/lib/openai/user-settings";
import {
  createResponseSettingsDraft,
  createResponseSettingsDraftBySnapshot,
  isResponseSettingsDraftApplied,
  validateResponseSettingsDraft,
  type ResponseSettingsBySnapshot,
  type ResponseSettingsDraftBySnapshot,
  type ResponseSettingsFieldErrors,
} from "@/lib/openai/response-settings";
import type { Gpt4oSnapshotLabel } from "@/types/chat";

type ModelSettingsPanelProps = {
  imageRetention: ImageRetentionSetting;
  onImageRetentionApply: (
    setting: ImageRetentionSetting,
  ) => Promise<{ error: string | null }>;
  onOpenChange: (open: boolean) => void;
  onResponseSettingsApply: (
    snapshot: Gpt4oSnapshotLabel,
    settings: ResponseSettingsBySnapshot[Gpt4oSnapshotLabel],
  ) => Promise<{ error: string | null }>;
  onSelectedSnapshotChange: (snapshot: Gpt4oSnapshotLabel) => void;
  open: boolean;
  responseSettingsBySnapshot: ResponseSettingsBySnapshot;
  selectedSnapshot: Gpt4oSnapshotLabel;
  storageUsage: AttachmentStorageUsage;
};

export function ModelSettingsPanel({
  imageRetention,
  onImageRetentionApply,
  onOpenChange,
  onResponseSettingsApply,
  onSelectedSnapshotChange,
  open,
  responseSettingsBySnapshot,
  selectedSnapshot,
  storageUsage,
}: ModelSettingsPanelProps) {
  const [draftSettingsBySnapshot, setDraftSettingsBySnapshot] =
    useState<ResponseSettingsDraftBySnapshot>(() =>
      createResponseSettingsDraftBySnapshot(responseSettingsBySnapshot),
    );
  const [responseSettingsErrors, setResponseSettingsErrors] =
    useState<ResponseSettingsFieldErrors>({});
  const [responseSettingsStatus, setResponseSettingsStatus] = useState<
    "error" | "idle" | "saved" | "saving"
  >("idle");
  const selectedAppliedResponseSettings =
    responseSettingsBySnapshot[selectedSnapshot];
  const selectedDraftResponseSettings =
    draftSettingsBySnapshot[selectedSnapshot];
  const responseSettingsDirty = !isResponseSettingsDraftApplied(
    selectedDraftResponseSettings,
    selectedAppliedResponseSettings,
    selectedSnapshot,
  );
  const hasAnyUnsavedResponseSettings = Object.entries(
    draftSettingsBySnapshot,
  ).some(
    ([snapshot, draft]) =>
      !isResponseSettingsDraftApplied(
        draft,
        responseSettingsBySnapshot[snapshot as Gpt4oSnapshotLabel],
        snapshot as Gpt4oSnapshotLabel,
      ),
  );

  function handlePanelOpenChange(nextOpen: boolean) {
    if (!nextOpen && hasAnyUnsavedResponseSettings) {
      const shouldDiscard = window.confirm(
        "未保存の変更があります。破棄して閉じますか？",
      );

      if (!shouldDiscard) {
        return;
      }
    }

    onOpenChange(nextOpen);
  }

  function handleSelectedSnapshotChange(snapshot: Gpt4oSnapshotLabel) {
    setResponseSettingsErrors({});
    setResponseSettingsStatus("idle");
    onSelectedSnapshotChange(snapshot);
  }

  function handleResponseSettingsDraftChange(
    draft: ResponseSettingsDraftBySnapshot[Gpt4oSnapshotLabel],
  ) {
    setDraftSettingsBySnapshot((current) => ({
      ...current,
      [selectedSnapshot]: draft,
    }));
    setResponseSettingsErrors({});
    setResponseSettingsStatus("idle");
  }

  function handleResponseSettingsDiscard() {
    setDraftSettingsBySnapshot((current) => ({
      ...current,
      [selectedSnapshot]: createResponseSettingsDraft(
        selectedAppliedResponseSettings,
      ),
    }));
    setResponseSettingsErrors({});
    setResponseSettingsStatus("idle");
  }

  async function handleResponseSettingsSave() {
    const result = validateResponseSettingsDraft(
      selectedDraftResponseSettings,
      selectedSnapshot,
    );

    if (result.error || !result.settings) {
      setResponseSettingsErrors(result.fieldErrors);
      setResponseSettingsStatus("idle");
      return;
    }

    setResponseSettingsErrors({});
    setResponseSettingsStatus("saving");

    const saveResult = await onResponseSettingsApply(
      selectedSnapshot,
      result.settings,
    );

    setResponseSettingsStatus(saveResult.error ? "error" : "saved");
  }

  return (
    <Dialog.Root open={open} onOpenChange={handlePanelOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[120] bg-background/75 backdrop-blur-sm" />
        <Dialog.Content className="fixed inset-x-2 top-2 z-[130] flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl outline-none md:inset-x-auto md:left-1/2 md:w-[min(52rem,calc(100vw-2rem))] md:-translate-x-1/2">
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/70 p-4">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-semibold leading-7">
                設定 &gt; モデル
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm leading-6 text-muted-foreground">
                OpenAI Responses
                APIで開発者が調整できるパラメータを、日本語の解説付きで設定できます。設定はスナップショットごとにアカウントへ保存されます。
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                aria-label="設定を閉じる"
                className="shrink-0 rounded-xl"
                size="icon"
                title="閉じる"
                variant="ghost"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="message-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <section className="rounded-2xl border border-border/70 bg-card/70 p-3">
              <h2 className="text-sm font-semibold leading-6">選択中モデル</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                チャット上部、メッセージ送信、回答の再生成で同じモデルを使います。設定はモデルごとに分かれています。
              </p>
              <ModelSnapshotSelect
                buttonClassName="mt-3 w-full"
                menuClassName="w-full"
                onSelectedSnapshotChange={handleSelectedSnapshotChange}
                selectedSnapshot={selectedSnapshot}
              />
            </section>
            <AvailableModelsSection />
            <ResponsesSettingsSection
              dirty={responseSettingsDirty}
              draftSettings={selectedDraftResponseSettings}
              fieldErrors={responseSettingsErrors}
              onDiscard={handleResponseSettingsDiscard}
              onDraftSettingsChange={handleResponseSettingsDraftChange}
              onSave={() => void handleResponseSettingsSave()}
              saveStatus={responseSettingsStatus}
              selectedSnapshot={selectedSnapshot}
            />
            <ResponseSettingsEffectivePreview
              appliedSettings={selectedAppliedResponseSettings}
              dirty={responseSettingsDirty}
              selectedSnapshot={selectedSnapshot}
            />
            <ImageRetentionSection
              imageRetention={imageRetention}
              onImageRetentionApply={onImageRetentionApply}
              storageUsage={storageUsage}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
