import { describe, expect, it } from "vitest";

import {
  buildOptionalResponseRequestParams,
  composeResponseInstructions,
  createDefaultResponseSettingsBySnapshot,
  createResponseSettingsDraft,
  createResponseSettingsSnapshot,
  DEFAULT_RESPONSE_SETTINGS,
  validateResponseSettings,
  validateResponseSettingsDraft,
  type ResponseSettingsDraft,
} from "@/lib/openai/response-settings";

function defaultDraft(): ResponseSettingsDraft {
  return createResponseSettingsDraft(DEFAULT_RESPONSE_SETTINGS);
}

describe("validateResponseSettingsDraft", () => {
  it("accepts the default draft and produces default settings", () => {
    const result = validateResponseSettingsDraft(defaultDraft(), "4o-1120");

    expect(result.error).toBeNull();
    expect(result.settings).toEqual(DEFAULT_RESPONSE_SETTINGS);
  });

  it("rejects out-of-range temperature", () => {
    const draft = defaultDraft();

    draft.specifyTemperature = true;
    draft.temperature = "2.5";

    const result = validateResponseSettingsDraft(draft, "4o-1120");

    expect(result.settings).toBeNull();
    expect(result.fieldErrors.temperature).toBeTruthy();
  });

  it("applies per-snapshot max_output_tokens ceilings", () => {
    const draft = defaultDraft();

    draft.specifyMaxOutputTokens = true;
    draft.maxOutputTokens = "5000";

    expect(
      validateResponseSettingsDraft(draft, "4o-0806").settings
        ?.maxOutputTokens,
    ).toBe(5000);
    expect(
      validateResponseSettingsDraft(draft, "4o-0513").fieldErrors
        .maxOutputTokens,
    ).toBeTruthy();

    draft.maxOutputTokens = "20000";
    expect(
      validateResponseSettingsDraft(draft, "4o-0806").fieldErrors
        .maxOutputTokens,
    ).toBeTruthy();
  });

  it("rejects json_schema on 4o-0513 but accepts it on 4o-1120", () => {
    const draft = defaultDraft();

    draft.textFormatType = "json_schema";
    draft.jsonSchemaName = "my_schema";
    draft.jsonSchemaBody = '{"type":"object","additionalProperties":false}';

    expect(
      validateResponseSettingsDraft(draft, "4o-0513").fieldErrors.textFormat,
    ).toBeTruthy();

    const accepted = validateResponseSettingsDraft(draft, "4o-1120");

    expect(accepted.error).toBeNull();
    expect(accepted.settings?.textFormat).toEqual({
      type: "json_schema",
      name: "my_schema",
      schema: { type: "object", additionalProperties: false },
      strict: true,
    });
  });

  it("rejects an invalid json schema name or body", () => {
    const draft = defaultDraft();

    draft.textFormatType = "json_schema";
    draft.jsonSchemaName = "日本語の名前";
    draft.jsonSchemaBody = "{}";
    expect(
      validateResponseSettingsDraft(draft, "4o-1120").fieldErrors.textFormat,
    ).toBeTruthy();

    draft.jsonSchemaName = "ok_name";
    draft.jsonSchemaBody = "{not json";
    expect(
      validateResponseSettingsDraft(draft, "4o-1120").fieldErrors.textFormat,
    ).toBeTruthy();

    draft.jsonSchemaBody = "[1,2,3]";
    expect(
      validateResponseSettingsDraft(draft, "4o-1120").fieldErrors.textFormat,
    ).toBeTruthy();
  });

  it("validates metadata pairs (duplicates, blanks, limits)", () => {
    const draft = defaultDraft();

    draft.metadataPairs = [
      { key: "a", value: "1" },
      { key: "a", value: "2" },
    ];
    expect(
      validateResponseSettingsDraft(draft, "4o-1120").fieldErrors.metadata,
    ).toBeTruthy();

    draft.metadataPairs = [{ key: "", value: "x" }];
    expect(
      validateResponseSettingsDraft(draft, "4o-1120").fieldErrors.metadata,
    ).toBeTruthy();

    draft.metadataPairs = Array.from({ length: 17 }, (_, index) => ({
      key: `k${index}`,
      value: "v",
    }));
    expect(
      validateResponseSettingsDraft(draft, "4o-1120").fieldErrors.metadata,
    ).toBeTruthy();

    draft.metadataPairs = [
      { key: "env", value: "prod" },
      { key: "", value: "" },
    ];

    const accepted = validateResponseSettingsDraft(draft, "4o-1120");

    expect(accepted.settings?.metadata).toEqual({ env: "prod" });
  });

  it("rejects identifiers with newlines and trims empty ones to null", () => {
    const draft = defaultDraft();

    draft.safetyIdentifier = "user\nhash";
    expect(
      validateResponseSettingsDraft(draft, "4o-1120").fieldErrors
        .safetyIdentifier,
    ).toBeTruthy();

    draft.safetyIdentifier = "   ";
    draft.promptCacheKey = "";

    const accepted = validateResponseSettingsDraft(draft, "4o-1120");

    expect(accepted.settings?.safetyIdentifier).toBeNull();
    expect(accepted.settings?.promptCacheKey).toBeNull();
  });
});

describe("validateResponseSettings (untrusted payload parsing)", () => {
  it("parses a full valid payload", () => {
    const result = validateResponseSettings(
      {
        customUserInstructions: "丁寧に",
        developerInstructions: "常に日本語",
        maxOutputTokens: 1024,
        metadata: { env: "test" },
        promptCacheKey: "cache-1",
        promptCacheRetention: "24h",
        safetyIdentifier: "hash-1",
        serviceTier: "priority",
        temperature: 0.7,
        textFormat: { type: "json_object" },
        topP: 0.9,
        truncation: "auto",
      },
      "4o-1120",
    );

    expect(result.error).toBeNull();
    expect(result.settings).toMatchObject({
      maxOutputTokens: 1024,
      metadata: { env: "test" },
      promptCacheRetention: "24h",
      serviceTier: "priority",
      temperature: 0.7,
      textFormat: { type: "json_object" },
      topP: 0.9,
      truncation: "auto",
    });
  });

  it("rejects invalid enum values", () => {
    expect(
      validateResponseSettings({ truncation: "sometimes" }, "4o-1120").error,
    ).toBeTruthy();
    expect(
      validateResponseSettings({ serviceTier: "flex" }, "4o-1120").error,
    ).toBeTruthy();
    expect(
      validateResponseSettings({ textFormat: { type: "yaml" } }, "4o-1120")
        .error,
    ).toBeTruthy();
    expect(
      validateResponseSettings({ promptCacheRetention: "7d" }, "4o-1120")
        .error,
    ).toBeTruthy();
  });

  it("treats an empty object as defaults", () => {
    const result = validateResponseSettings({}, "4o-1120");

    expect(result.error).toBeNull();
    expect(result.settings).toEqual(DEFAULT_RESPONSE_SETTINGS);
  });
});

describe("buildOptionalResponseRequestParams", () => {
  it("sends nothing for default settings", () => {
    expect(
      buildOptionalResponseRequestParams(DEFAULT_RESPONSE_SETTINGS),
    ).toEqual({});
  });

  it("maps every set field to the API parameter names", () => {
    const params = buildOptionalResponseRequestParams({
      ...DEFAULT_RESPONSE_SETTINGS,
      maxOutputTokens: 512,
      metadata: { a: "b" },
      promptCacheKey: "key",
      promptCacheRetention: "in_memory",
      safetyIdentifier: "sid",
      serviceTier: "default",
      temperature: 0.3,
      textFormat: {
        type: "json_schema",
        name: "s",
        schema: { type: "object" },
        strict: false,
      },
      topP: 0.5,
      truncation: "auto",
    });

    expect(params).toEqual({
      max_output_tokens: 512,
      metadata: { a: "b" },
      prompt_cache_key: "key",
      prompt_cache_retention: "in_memory",
      safety_identifier: "sid",
      service_tier: "default",
      temperature: 0.3,
      text: {
        format: {
          type: "json_schema",
          name: "s",
          schema: { type: "object" },
          strict: false,
        },
      },
      top_p: 0.5,
      truncation: "auto",
    });
  });
});

describe("snapshot and instructions", () => {
  it("records schema version 3 with fixed execution values", () => {
    const snapshot = createResponseSettingsSnapshot(DEFAULT_RESPONSE_SETTINGS);

    expect(snapshot).toMatchObject({
      api: "responses",
      schemaVersion: 3,
      store: false,
      stream: true,
      toolChoice: "none",
      tools: [],
    });
  });

  it("composes developer and custom instructions with section labels", () => {
    expect(composeResponseInstructions(DEFAULT_RESPONSE_SETTINGS)).toBe(
      undefined,
    );
    expect(
      composeResponseInstructions({
        ...DEFAULT_RESPONSE_SETTINGS,
        customUserInstructions: "短く",
        developerInstructions: "日本語で",
      }),
    ).toBe("[Developer instructions]\n日本語で\n\n[Custom user instructions]\n短く");
  });

  it("creates defaults for every snapshot", () => {
    const bySnapshot = createDefaultResponseSettingsBySnapshot();

    expect(Object.keys(bySnapshot).sort()).toEqual([
      "4o-0513",
      "4o-0806",
      "4o-1120",
    ]);
  });
});
