import { after } from "next/server";

import { AppShell } from "@/components/app-shell";
import { LoginPanel } from "@/components/auth/login-panel";
import {
  getAttachmentStorageUsage,
  runScheduledImageCleanup,
} from "@/lib/attachments-server";
import { getAuthenticatedAppContext } from "@/lib/auth";
import { listVisibleChats } from "@/lib/chats";
import { loadUserSettings } from "@/lib/openai/user-settings";

export const dynamic = "force-dynamic";

type HomeProps = {
  searchParams: Promise<{
    auth_error?: string;
  }>;
};

export default async function Home({ searchParams }: HomeProps) {
  const params = await searchParams;
  const auth = await getAuthenticatedAppContext();

  if (auth.status !== "authenticated") {
    return (
      <LoginPanel
        authError={params.auth_error === "1"}
        supabaseConfigured={auth.status !== "unconfigured"}
      />
    );
  }

  const [chats, userSettings, storageUsage] = await Promise.all([
    listVisibleChats(auth.supabase),
    loadUserSettings(auth.supabase),
    getAttachmentStorageUsage(auth.supabase),
  ]);

  if (userSettings.imageRetention.mode === "days") {
    after(() => runScheduledImageCleanup(auth.supabase, userSettings));
  }

  return (
    <AppShell
      chats={chats}
      currentChat={null}
      initialUserSettings={userSettings}
      messages={[]}
      profile={auth.profile}
      storageUsage={storageUsage}
    />
  );
}
