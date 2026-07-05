"use server";

import { getVerifiedUserId } from "@/lib/auth";
import { isGpt4oSnapshotLabel } from "@/lib/openai/models";
import {
  serializeResponseSettings,
  validateResponseSettings,
} from "@/lib/openai/response-settings";
import {
  loadUserSettings,
  parseImageRetentionSetting,
  USER_SETTINGS_SCHEMA_VERSION,
} from "@/lib/openai/user-settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Gpt4oSnapshotLabel } from "@/types/chat";

const SAVE_ERROR = "設定を保存できませんでした。";

export type SaveUserSettingsState = {
  error: string | null;
  success: boolean;
};

// Persists the whole settings payload for the signed-in account. The client
// sends its full ResponseSettingsBySnapshot; every snapshot entry is
// re-validated server-side before the RPC upsert.
export async function saveUserSettingsAction(
  payloadJson: string,
): Promise<SaveUserSettingsState> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(payloadJson);
  } catch {
    return { error: SAVE_ERROR, success: false };
  }

  if (typeof parsed !== "object" || parsed === null) {
    return { error: SAVE_ERROR, success: false };
  }

  const record = parsed as Record<string, unknown>;
  const selectedSnapshot = record.selectedSnapshot;

  if (
    typeof selectedSnapshot !== "string" ||
    !isGpt4oSnapshotLabel(selectedSnapshot)
  ) {
    return { error: SAVE_ERROR, success: false };
  }

  const bySnapshot = record.responseSettingsBySnapshot;

  if (typeof bySnapshot !== "object" || bySnapshot === null) {
    return { error: SAVE_ERROR, success: false };
  }

  const validatedBySnapshot: Record<string, unknown> = {};

  for (const [snapshot, settings] of Object.entries(
    bySnapshot as Record<string, unknown>,
  )) {
    if (!isGpt4oSnapshotLabel(snapshot)) {
      continue;
    }

    const result = validateResponseSettings(
      settings,
      snapshot as Gpt4oSnapshotLabel,
    );

    if (result.error || !result.settings) {
      return { error: result.error ?? SAVE_ERROR, success: false };
    }

    validatedBySnapshot[snapshot] = serializeResponseSettings(result.settings);
  }

  const supabase = await createSupabaseServerClient();
  const userId = await getVerifiedUserId(supabase);

  if (!userId) {
    return { error: "ログインが必要です。", success: false };
  }

  // The panel does not manage the cleanup throttle timestamp; keep the
  // stored one so saving settings does not reset the cleanup schedule.
  const currentSettings = await loadUserSettings(supabase);
  const imageRetention =
    parseImageRetentionSetting(record.imageRetention) ??
    currentSettings.imageRetention;

  const { error } = await supabase.rpc("save_user_settings", {
    p_payload: {
      imageRetention,
      lastImageCleanupAt: currentSettings.lastImageCleanupAt,
      responseSettingsBySnapshot: validatedBySnapshot,
      schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
      selectedSnapshot,
    },
    p_schema_version: USER_SETTINGS_SCHEMA_VERSION,
  });

  if (error) {
    return { error: SAVE_ERROR, success: false };
  }

  return { error: null, success: true };
}
