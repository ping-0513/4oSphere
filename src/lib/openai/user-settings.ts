import type { SupabaseClient } from "@supabase/supabase-js";

import {
  DEFAULT_GPT_4O_SNAPSHOT,
  GPT_4O_MODEL_OPTIONS,
  isGpt4oSnapshotLabel,
} from "@/lib/openai/models";
import {
  createDefaultResponseSettingsBySnapshot,
  validateResponseSettings,
  type ResponseSettingsBySnapshot,
} from "@/lib/openai/response-settings";
import type { Gpt4oSnapshotLabel } from "@/types/chat";

export const USER_SETTINGS_SCHEMA_VERSION = 3;

export type UserSettingsPayload = {
  responseSettingsBySnapshot: ResponseSettingsBySnapshot;
  schemaVersion: number;
  selectedSnapshot: Gpt4oSnapshotLabel;
};

export function createDefaultUserSettings(): UserSettingsPayload {
  return {
    responseSettingsBySnapshot: createDefaultResponseSettingsBySnapshot(),
    schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
    selectedSnapshot: DEFAULT_GPT_4O_SNAPSHOT,
  };
}

// Lenient parse: any invalid or missing part falls back to its default so an
// older payload version never locks the user out of their settings.
export function parseUserSettingsPayload(value: unknown): UserSettingsPayload {
  const defaults = createDefaultUserSettings();

  if (typeof value !== "object" || value === null) {
    return defaults;
  }

  const record = value as Record<string, unknown>;

  if (
    typeof record.selectedSnapshot === "string" &&
    isGpt4oSnapshotLabel(record.selectedSnapshot)
  ) {
    defaults.selectedSnapshot = record.selectedSnapshot;
  }

  const bySnapshot = record.responseSettingsBySnapshot;

  if (typeof bySnapshot === "object" && bySnapshot !== null) {
    for (const option of GPT_4O_MODEL_OPTIONS) {
      const parsed = validateResponseSettings(
        (bySnapshot as Record<string, unknown>)[option.label],
        option.label,
      );

      if (parsed.settings) {
        defaults.responseSettingsBySnapshot[option.label] = parsed.settings;
      }
    }
  }

  return defaults;
}

export async function loadUserSettings(
  supabase: SupabaseClient,
): Promise<UserSettingsPayload> {
  const { data, error } = await supabase
    .from("user_settings")
    .select("payload")
    .maybeSingle();

  if (error || !data) {
    return createDefaultUserSettings();
  }

  return parseUserSettingsPayload(data.payload);
}
