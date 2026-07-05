import { notFound } from "next/navigation";
import { after } from "next/server";

import { AppShell } from "@/components/app-shell";
import { LoginPanel } from "@/components/auth/login-panel";
import {
  getAttachmentStorageUsage,
  runScheduledImageCleanup,
  withAttachmentSignedUrls,
} from "@/lib/attachments-server";
import { getAuthenticatedAppContext } from "@/lib/auth";
import { getVisibleChatById, listVisibleChats } from "@/lib/chats";
import { listVisibleChatMessages } from "@/lib/messages";
import { loadUserSettings } from "@/lib/openai/user-settings";

export const dynamic = "force-dynamic";

type ChatPageProps = {
  params: Promise<{
    chatId: string;
  }>;
};

export default async function ChatPage({ params }: ChatPageProps) {
  const { chatId } = await params;
  const auth = await getAuthenticatedAppContext();

  if (auth.status !== "authenticated") {
    return (
      <LoginPanel
        authError={false}
        supabaseConfigured={auth.status !== "unconfigured"}
      />
    );
  }

  const [chats, currentChat, userSettings, storageUsage] = await Promise.all([
    listVisibleChats(auth.supabase),
    getVisibleChatById(auth.supabase, chatId),
    loadUserSettings(auth.supabase),
    getAttachmentStorageUsage(auth.supabase),
  ]);

  if (!currentChat) {
    notFound();
  }

  if (userSettings.imageRetention.mode === "days") {
    after(() => runScheduledImageCleanup(auth.supabase, userSettings));
  }

  const messages = await withAttachmentSignedUrls(
    auth.supabase,
    await listVisibleChatMessages(auth.supabase, currentChat.id),
  );

  return (
    <AppShell
      chats={chats}
      currentChat={currentChat}
      initialUserSettings={userSettings}
      messages={messages}
      profile={auth.profile}
      storageUsage={storageUsage}
    />
  );
}
