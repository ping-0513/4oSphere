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
export const MIN_IMAGE_RETENTION_DAYS = 1;
export const MAX_IMAGE_RETENTION_DAYS = 365;
export const DEFAULT_IMAGE_RETENTION_DAYS = 30;

// keep: never auto-delete. after_send: delete right after the message is
// sent and answered. days: delete images older than `days`.
export type ImageRetentionMode = "after_send" | "days" | "keep";

export type ImageRetentionSetting = {
  days: number;
  mode: ImageRetentionMode;
};

export type UserSettingsPayload = {
  imageRetention: ImageRetentionSetting;
  // Internal throttle timestamp for the scheduled cleanup; not user-edited.
  lastImageCleanupAt: string | null;
  responseSettingsBySnapshot: ResponseSettingsBySnapshot;
  schemaVersion: number;
  selectedSnapshot: Gpt4oSnapshotLabel;
};

export function createDefaultUserSettings(): UserSettingsPayload {
  return {
    imageRetention: { days: DEFAULT_IMAGE_RETENTION_DAYS, mode: "keep" },
    lastImageCleanupAt: null,
    responseSettingsBySnapshot: createDefaultResponseSettingsBySnapshot(),
    schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
    selectedSnapshot: DEFAULT_GPT_4O_SNAPSHOT,
  };
}

export function parseImageRetentionSetting(
  value: unknown,
): ImageRetentionSetting | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;

  if (
    record.mode !== "keep" &&
    record.mode !== "after_send" &&
    record.mode !== "days"
  ) {
    return null;
  }

  const days =
    typeof record.days === "number" && Number.isInteger(record.days)
      ? record.days
      : DEFAULT_IMAGE_RETENTION_DAYS;

  if (days < MIN_IMAGE_RETENTION_DAYS || days > MAX_IMAGE_RETENTION_DAYS) {
    return null;
  }

  return { days, mode: record.mode };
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

  const imageRetention = parseImageRetentionSetting(record.imageRetention);

  if (imageRetention) {
    defaults.imageRetention = imageRetention;
  }

  if (typeof record.lastImageCleanupAt === "string") {
    defaults.lastImageCleanupAt = record.lastImageCleanupAt;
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
