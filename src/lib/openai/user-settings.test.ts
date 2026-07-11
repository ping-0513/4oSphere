import { describe, expect, it } from "vitest";

import { DEFAULT_RESPONSE_SETTINGS } from "@/lib/openai/response-settings";
import {
  createDefaultUserSettings,
  parseImageRetentionSetting,
  parseUserSettingsPayload,
} from "@/lib/openai/user-settings";

describe("parseUserSettingsPayload", () => {
  it("falls back to defaults for garbage input", () => {
    expect(parseUserSettingsPayload(null)).toEqual(
      createDefaultUserSettings(),
    );
    expect(parseUserSettingsPayload("x")).toEqual(createDefaultUserSettings());
    expect(parseUserSettingsPayload(42)).toEqual(createDefaultUserSettings());
  });

  it("keeps valid fields and drops invalid ones independently", () => {
    const parsed = parseUserSettingsPayload({
      imageRetention: { days: 7, mode: "days" },
      lastImageCleanupAt: "2026-07-01T00:00:00.000Z",
      responseSettingsBySnapshot: {
        "4o-1120": { ...DEFAULT_RESPONSE_SETTINGS, temperature: 0.5 },
        "4o-0806": { temperature: 99 }, // invalid → default for this snapshot
      },
      selectedSnapshot: "4o-0806",
    });

    expect(parsed.selectedSnapshot).toBe("4o-0806");
    expect(parsed.imageRetention).toEqual({ days: 7, mode: "days" });
    expect(parsed.lastImageCleanupAt).toBe("2026-07-01T00:00:00.000Z");
    expect(parsed.responseSettingsBySnapshot["4o-1120"].temperature).toBe(0.5);
    expect(parsed.responseSettingsBySnapshot["4o-0806"]).toEqual(
      DEFAULT_RESPONSE_SETTINGS,
    );
  });

  it("ignores an unknown snapshot label", () => {
    const parsed = parseUserSettingsPayload({ selectedSnapshot: "gpt-5" });

    expect(parsed.selectedSnapshot).toBe(
      createDefaultUserSettings().selectedSnapshot,
    );
  });
});

describe("parseImageRetentionSetting", () => {
  it("accepts the three modes with valid days", () => {
    expect(parseImageRetentionSetting({ mode: "keep" })?.mode).toBe("keep");
    expect(parseImageRetentionSetting({ mode: "after_send" })?.mode).toBe(
      "after_send",
    );
    expect(parseImageRetentionSetting({ days: 30, mode: "days" })).toEqual({
      days: 30,
      mode: "days",
    });
  });

  it("rejects invalid modes and out-of-range days", () => {
    expect(parseImageRetentionSetting({ mode: "weekly" })).toBeNull();
    expect(parseImageRetentionSetting({ days: 0, mode: "days" })).toBeNull();
    expect(parseImageRetentionSetting({ days: 366, mode: "days" })).toBeNull();
    expect(parseImageRetentionSetting(null)).toBeNull();
  });
});
