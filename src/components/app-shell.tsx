"use client";

import { useCallback, useEffect, useState } from "react";

import { saveUserSettingsAction } from "@/app/chat/settings-actions";
import { AppSidebar } from "@/components/app-sidebar";
import type { PendingImage } from "@/components/attachment-picker";
import { ChatComposer } from "@/components/chat-composer";
import { ChatHeader } from "@/components/chat-header";
import { MessageList } from "@/components/message-list";
import { MobileDrawer } from "@/components/mobile-drawer";
import { ModelSettingsPanel } from "@/components/settings/model-settings-panel";
import {
  uploadChatImages,
  type AttachmentDescriptor,
  type AttachmentStorageUsage,
} from "@/lib/attachments";
import { getChatDisplayTitle } from "@/lib/chat-display";
import { useChatStream } from "@/lib/chat-stream/use-chat-stream";
import type { ResponseSettings } from "@/lib/openai/response-settings";
import {
  USER_SETTINGS_SCHEMA_VERSION,
  type ImageRetentionSetting,
  type UserSettingsPayload,
} from "@/lib/openai/user-settings";
import type { AuthenticatedProfile } from "@/types/auth";
import type {
  ChatListItem,
  CurrentChat,
  Gpt4oSnapshotLabel,
  PersistedChatMessage,
} from "@/types/chat";

type AppShellProps = {
  chats: ChatListItem[];
  currentChat: CurrentChat | null;
  initialUserSettings: UserSettingsPayload;
  messages: PersistedChatMessage[];
  profile: AuthenticatedProfile;
  storageUsage: AttachmentStorageUsage;
};

export function AppShell({
  chats,
  currentChat,
  initialUserSettings,
  messages,
  profile,
  storageUsage,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedSnapshot, setSelectedSnapshot] = useState(
    initialUserSettings.selectedSnapshot,
  );
  const [responseSettingsBySnapshot, setResponseSettingsBySnapshot] = useState(
    () => initialUserSettings.responseSettingsBySnapshot,
  );
  const selectedResponseSettings = responseSettingsBySnapshot[selectedSnapshot];
  const chatStream = useChatStream({
    responseSettings: selectedResponseSettings,
    selectedSnapshot,
  });
  const { reconcile } = chatStream;

  useEffect(() => {
    reconcile(messages);
  }, [messages, reconcile]);

  const [uploadError, setUploadError] = useState<string | null>(null);
  const handleSend = useCallback(
    async (content: string, images: PendingImage[]) => {
      if (!currentChat) {
        return false;
      }

      setUploadError(null);

      let descriptors: AttachmentDescriptor[] = [];

      if (images.length) {
        try {
          descriptors = await uploadChatImages(
            profile.id,
            currentChat.id,
            images.map((entry) => entry.image),
          );
        } catch {
          setUploadError("画像のアップロードに失敗しました。");

          return false;
        }
      }

      return chatStream.send(
        currentChat.id,
        content,
        descriptors,
        images.map((entry) => entry.previewUrl),
      );
    },
    [chatStream, currentChat, profile.id],
  );
  const handleRegenerate = useCallback(
    (turnId: string) => {
      if (currentChat) {
        void chatStream.regenerate(currentChat.id, turnId);
      }
    },
    [chatStream, currentChat],
  );

  const openSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);
  const handleSettingsOpenChange = useCallback((open: boolean) => {
    setSettingsOpen(open);
  }, []);
  const persistUserSettings = useCallback(
    (
      bySnapshot: typeof responseSettingsBySnapshot,
      snapshot: Gpt4oSnapshotLabel,
    ) =>
      saveUserSettingsAction(
        JSON.stringify({
          responseSettingsBySnapshot: bySnapshot,
          schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
          selectedSnapshot: snapshot,
        }),
      ),
    [],
  );
  const handleResponseSettingsApply = useCallback(
    async (snapshot: Gpt4oSnapshotLabel, settings: ResponseSettings) => {
      const next = { ...responseSettingsBySnapshot, [snapshot]: settings };

      try {
        const result = await persistUserSettings(next, selectedSnapshot);

        if (!result.success) {
          return { error: result.error ?? "設定を保存できませんでした。" };
        }
      } catch {
        return { error: "設定を保存できませんでした。" };
      }

      setResponseSettingsBySnapshot(next);

      return { error: null };
    },
    [persistUserSettings, responseSettingsBySnapshot, selectedSnapshot],
  );
  const handleSelectedSnapshotChange = useCallback(
    (snapshot: Gpt4oSnapshotLabel) => {
      setSelectedSnapshot(snapshot);
      // Persist the model choice quietly; a failure only loses the
      // cross-device preference, not the in-page selection.
      void persistUserSettings(responseSettingsBySnapshot, snapshot).catch(
        () => undefined,
      );
    },
    [persistUserSettings, responseSettingsBySnapshot],
  );
  const [imageRetention, setImageRetention] = useState(
    initialUserSettings.imageRetention,
  );
  const handleImageRetentionApply = useCallback(
    async (setting: ImageRetentionSetting) => {
      try {
        const result = await saveUserSettingsAction(
          JSON.stringify({
            imageRetention: setting,
            responseSettingsBySnapshot,
            schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
            selectedSnapshot,
          }),
        );

        if (!result.success) {
          return { error: result.error ?? "設定を保存できませんでした。" };
        }
      } catch {
        return { error: "設定を保存できませんでした。" };
      }

      setImageRetention(setting);

      return { error: null };
    },
    [responseSettingsBySnapshot, selectedSnapshot],
  );

  return (
    <main className="flex h-dvh min-h-dvh overflow-hidden bg-background text-foreground">
      <AppSidebar
        chats={chats}
        className="hidden md:flex"
        currentChatId={currentChat?.id ?? null}
        onSettingsClick={openSettings}
        profile={profile}
      />
      <MobileDrawer
        chats={chats}
        currentChatId={currentChat?.id ?? null}
        onOpenChange={setDrawerOpen}
        onSettingsClick={openSettings}
        open={drawerOpen}
        profile={profile}
      />
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <ChatHeader
          currentChatTitle={
            currentChat ? getChatDisplayTitle(currentChat.title) : null
          }
          onMenuClick={() => setDrawerOpen(true)}
          onSelectedSnapshotChange={handleSelectedSnapshotChange}
          selectedSnapshot={selectedSnapshot}
        />
        <MessageList
          currentChat={currentChat}
          messages={messages}
          onRegenerate={handleRegenerate}
          stream={chatStream.state}
        />
        {currentChat ? (
          <ChatComposer
            busy={chatStream.state.phase !== "idle"}
            onSend={handleSend}
            onStop={chatStream.stop}
            streamError={chatStream.state.error ?? uploadError}
            streaming={
              chatStream.state.phase === "streaming" ||
              chatStream.state.phase === "starting"
            }
          />
        ) : null}
      </section>
      {settingsOpen ? (
        <ModelSettingsPanel
          imageRetention={imageRetention}
          onImageRetentionApply={handleImageRetentionApply}
          onOpenChange={handleSettingsOpenChange}
          onResponseSettingsApply={handleResponseSettingsApply}
          onSelectedSnapshotChange={handleSelectedSnapshotChange}
          open={settingsOpen}
          responseSettingsBySnapshot={responseSettingsBySnapshot}
          selectedSnapshot={selectedSnapshot}
          storageUsage={storageUsage}
        />
      ) : null}
    </main>
  );
}
