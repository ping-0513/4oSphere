import { GPT_4O_MODEL_OPTIONS } from "@/lib/openai/models";
import type { Gpt4oSnapshotLabel, JsonValue } from "@/types/chat";

export const MAX_RESPONSE_INSTRUCTIONS_CHARACTERS = 8000;
export const MIN_MAX_OUTPUT_TOKENS = 16;
export const MIN_TEMPERATURE = 0;
export const MAX_TEMPERATURE = 2;
export const MIN_TOP_P = 0;
export const MAX_TOP_P = 1;
export const MAX_IDENTIFIER_CHARACTERS = 256;
export const MAX_METADATA_PAIRS = 16;
export const MAX_METADATA_KEY_CHARACTERS = 64;
export const MAX_METADATA_VALUE_CHARACTERS = 512;
export const MAX_JSON_SCHEMA_CHARACTERS = 16000;
export const RESPONSE_SETTINGS_SCHEMA_VERSION = 3;

// Per-snapshot output-token ceilings (OpenAI model reference).
export const MAX_OUTPUT_TOKENS_BY_SNAPSHOT: Record<Gpt4oSnapshotLabel, number> =
  {
    "4o-0513": 4096,
    "4o-0806": 16384,
    "4o-1120": 16384,
  };

// gpt-4o-2024-05-13 predates Structured Outputs.
export const JSON_SCHEMA_UNSUPPORTED_SNAPSHOTS: readonly Gpt4oSnapshotLabel[] =
  ["4o-0513"];

export type ResponseTruncation = "auto" | "disabled";
export type ResponseServiceTier = "auto" | "default" | "priority";
export type ResponsePromptCacheRetention = "24h" | "in_memory";

export type ResponseTextFormatSetting =
  | { type: "json_object" }
  | {
      type: "json_schema";
      name: string;
      schema: Record<string, unknown>;
      strict: boolean;
    }
  | { type: "text" };

// Every field except the instruction texts is nullable; null means "do not
// send this parameter and let the OpenAI API default apply".
export type ResponseSettings = {
  customUserInstructions: string;
  developerInstructions: string;
  maxOutputTokens: number | null;
  metadata: Record<string, string> | null;
  promptCacheKey: string | null;
  promptCacheRetention: ResponsePromptCacheRetention | null;
  safetyIdentifier: string | null;
  serviceTier: ResponseServiceTier | null;
  temperature: number | null;
  textFormat: ResponseTextFormatSetting | null;
  topP: number | null;
  truncation: ResponseTruncation | null;
};

export type ResponseSettingsBySnapshot = Record<
  Gpt4oSnapshotLabel,
  ResponseSettings
>;

export const DEFAULT_RESPONSE_SETTINGS = {
  customUserInstructions: "",
  developerInstructions: "",
  maxOutputTokens: null,
  metadata: null,
  promptCacheKey: null,
  promptCacheRetention: null,
  safetyIdentifier: null,
  serviceTier: null,
  temperature: null,
  textFormat: null,
  topP: null,
  truncation: null,
} satisfies ResponseSettings;

export type MetadataPairDraft = { key: string; value: string };

export type ResponseSettingsDraft = {
  customUserInstructions: string;
  developerInstructions: string;
  jsonSchemaBody: string;
  jsonSchemaName: string;
  jsonSchemaStrict: boolean;
  maxOutputTokens: string;
  metadataPairs: MetadataPairDraft[];
  promptCacheKey: string;
  promptCacheRetention: "unset" | ResponsePromptCacheRetention;
  safetyIdentifier: string;
  serviceTier: "unset" | ResponseServiceTier;
  specifyMaxOutputTokens: boolean;
  specifyTemperature: boolean;
  specifyTopP: boolean;
  temperature: string;
  textFormatType: "unset" | ResponseTextFormatSetting["type"];
  topP: string;
  truncation: "unset" | ResponseTruncation;
};

export type ResponseSettingsDraftBySnapshot = Record<
  Gpt4oSnapshotLabel,
  ResponseSettingsDraft
>;

export type ResponseSettingsFieldErrors = Partial<
  Record<
    | "customUserInstructions"
    | "developerInstructions"
    | "maxOutputTokens"
    | "metadata"
    | "promptCacheKey"
    | "safetyIdentifier"
    | "serviceTier"
    | "temperature"
    | "textFormat"
    | "topP"
    | "truncation",
    string
  >
>;

export type ResponseSettingsValidationResult =
  | { error: null; settings: ResponseSettings }
  | { error: string; settings: null };

export type ResponseSettingsDraftValidationResult =
  | {
      error: null;
      fieldErrors: ResponseSettingsFieldErrors;
      settings: ResponseSettings;
    }
  | {
      error: string;
      fieldErrors: ResponseSettingsFieldErrors;
      settings: null;
    };

function copyResponseSettings(settings: ResponseSettings): ResponseSettings {
  return {
    ...settings,
    metadata: settings.metadata ? { ...settings.metadata } : null,
    textFormat:
      settings.textFormat?.type === "json_schema"
        ? { ...settings.textFormat, schema: { ...settings.textFormat.schema } }
        : settings.textFormat,
  };
}

export function createDefaultResponseSettingsBySnapshot(): ResponseSettingsBySnapshot {
  return Object.fromEntries(
    GPT_4O_MODEL_OPTIONS.map((option) => [
      option.label,
      copyResponseSettings(DEFAULT_RESPONSE_SETTINGS),
    ]),
  ) as ResponseSettingsBySnapshot;
}

export function createResponseSettingsDraft(
  settings: ResponseSettings,
): ResponseSettingsDraft {
  return {
    customUserInstructions: settings.customUserInstructions,
    developerInstructions: settings.developerInstructions,
    jsonSchemaBody:
      settings.textFormat?.type === "json_schema"
        ? JSON.stringify(settings.textFormat.schema, null, 2)
        : "",
    jsonSchemaName:
      settings.textFormat?.type === "json_schema"
        ? settings.textFormat.name
        : "",
    jsonSchemaStrict:
      settings.textFormat?.type === "json_schema"
        ? settings.textFormat.strict
        : true,
    maxOutputTokens:
      settings.maxOutputTokens === null ? "" : String(settings.maxOutputTokens),
    metadataPairs: settings.metadata
      ? Object.entries(settings.metadata).map(([key, value]) => ({
          key,
          value,
        }))
      : [],
    promptCacheKey: settings.promptCacheKey ?? "",
    promptCacheRetention: settings.promptCacheRetention ?? "unset",
    safetyIdentifier: settings.safetyIdentifier ?? "",
    serviceTier: settings.serviceTier ?? "unset",
    specifyMaxOutputTokens: settings.maxOutputTokens !== null,
    specifyTemperature: settings.temperature !== null,
    specifyTopP: settings.topP !== null,
    temperature:
      settings.temperature === null ? "" : String(settings.temperature),
    textFormatType: settings.textFormat?.type ?? "unset",
    topP: settings.topP === null ? "" : String(settings.topP),
    truncation: settings.truncation ?? "unset",
  };
}

export function createResponseSettingsDraftBySnapshot(
  settingsBySnapshot: ResponseSettingsBySnapshot,
): ResponseSettingsDraftBySnapshot {
  return Object.fromEntries(
    GPT_4O_MODEL_OPTIONS.map((option) => [
      option.label,
      createResponseSettingsDraft(settingsBySnapshot[option.label]),
    ]),
  ) as ResponseSettingsDraftBySnapshot;
}

function countCharacters(value: string) {
  return Array.from(value).length;
}

function readNumber(value: unknown) {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    return Number(value);
  }

  return Number.NaN;
}

function validateInstructions(value: string, label: string) {
  if (countCharacters(value) > MAX_RESPONSE_INSTRUCTIONS_CHARACTERS) {
    return `${label}は${MAX_RESPONSE_INSTRUCTIONS_CHARACTERS.toLocaleString()}文字以内で入力してください。`;
  }

  return null;
}

function validateIdentifier(value: string, label: string) {
  if (countCharacters(value) > MAX_IDENTIFIER_CHARACTERS) {
    return `${label}は${MAX_IDENTIFIER_CHARACTERS}文字以内で入力してください。`;
  }

  if (/[\r\n]/u.test(value)) {
    return `${label}に改行は使えません。`;
  }

  return null;
}

function validateMetadataEntries(entries: [string, string][]) {
  if (entries.length > MAX_METADATA_PAIRS) {
    return `メタデータは${MAX_METADATA_PAIRS}件までです。`;
  }

  const seenKeys = new Set<string>();

  for (const [key, value] of entries) {
    if (!key.trim()) {
      return "メタデータのキーを入力してください。";
    }

    if (countCharacters(key) > MAX_METADATA_KEY_CHARACTERS) {
      return `メタデータのキーは${MAX_METADATA_KEY_CHARACTERS}文字以内です。`;
    }

    if (countCharacters(value) > MAX_METADATA_VALUE_CHARACTERS) {
      return `メタデータの値は${MAX_METADATA_VALUE_CHARACTERS}文字以内です。`;
    }

    if (seenKeys.has(key)) {
      return "メタデータのキーが重複しています。";
    }

    seenKeys.add(key);
  }

  return null;
}

function validateJsonSchemaName(name: string) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) {
    return "スキーマ名は半角英数・アンダースコア・ハイフンで64文字以内にしてください。";
  }

  return null;
}

function parseJsonSchemaBody(body: string) {
  if (countCharacters(body) > MAX_JSON_SCHEMA_CHARACTERS) {
    return { error: "JSONスキーマが長すぎます。", schema: null };
  }

  try {
    const parsed = JSON.parse(body) as unknown;

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {
        error: "JSONスキーマはオブジェクトで指定してください。",
        schema: null,
      };
    }

    return { error: null, schema: parsed as Record<string, unknown> };
  } catch {
    return { error: "JSONスキーマを解析できませんでした。", schema: null };
  }
}

export function supportsJsonSchemaFormat(snapshot: Gpt4oSnapshotLabel) {
  return !JSON_SCHEMA_UNSUPPORTED_SNAPSHOTS.includes(snapshot);
}

export function getMaxOutputTokensLimit(snapshot: Gpt4oSnapshotLabel) {
  return MAX_OUTPUT_TOKENS_BY_SNAPSHOT[snapshot];
}

export function validateResponseSettingsDraft(
  draft: ResponseSettingsDraft,
  snapshot: Gpt4oSnapshotLabel,
): ResponseSettingsDraftValidationResult {
  const fieldErrors: ResponseSettingsFieldErrors = {};
  const maxOutputTokensLimit = getMaxOutputTokensLimit(snapshot);
  const developerInstructionsError = validateInstructions(
    draft.developerInstructions,
    "開発者指示",
  );
  const customUserInstructionsError = validateInstructions(
    draft.customUserInstructions,
    "カスタム指示",
  );

  if (developerInstructionsError) {
    fieldErrors.developerInstructions = developerInstructionsError;
  }

  if (customUserInstructionsError) {
    fieldErrors.customUserInstructions = customUserInstructionsError;
  }

  const maxOutputTokens = readNumber(draft.maxOutputTokens);

  if (
    draft.specifyMaxOutputTokens &&
    (!Number.isInteger(maxOutputTokens) ||
      maxOutputTokens < MIN_MAX_OUTPUT_TOKENS ||
      maxOutputTokens > maxOutputTokensLimit)
  ) {
    fieldErrors.maxOutputTokens = `最大出力トークンは${MIN_MAX_OUTPUT_TOKENS}から${maxOutputTokensLimit.toLocaleString()}の整数で指定してください。`;
  }

  const temperature = readNumber(draft.temperature);

  if (
    draft.specifyTemperature &&
    (!Number.isFinite(temperature) ||
      temperature < MIN_TEMPERATURE ||
      temperature > MAX_TEMPERATURE)
  ) {
    fieldErrors.temperature = `温度サンプリングは${MIN_TEMPERATURE}から${MAX_TEMPERATURE}の範囲で指定してください。`;
  }

  const topP = readNumber(draft.topP);

  if (
    draft.specifyTopP &&
    (!Number.isFinite(topP) || topP < MIN_TOP_P || topP > MAX_TOP_P)
  ) {
    fieldErrors.topP = `top_pは${MIN_TOP_P}から${MAX_TOP_P}の範囲で指定してください。`;
  }

  let textFormat: ResponseTextFormatSetting | null = null;

  if (draft.textFormatType === "text") {
    textFormat = { type: "text" };
  } else if (draft.textFormatType === "json_object") {
    textFormat = { type: "json_object" };
  } else if (draft.textFormatType === "json_schema") {
    if (!supportsJsonSchemaFormat(snapshot)) {
      fieldErrors.textFormat =
        "json_schema（Structured Outputs）は4o-0513では使えません。";
    } else {
      const nameError = validateJsonSchemaName(draft.jsonSchemaName);
      const schemaResult = parseJsonSchemaBody(draft.jsonSchemaBody);

      if (nameError) {
        fieldErrors.textFormat = nameError;
      } else if (schemaResult.error || !schemaResult.schema) {
        fieldErrors.textFormat = schemaResult.error ?? "JSONスキーマが不正です。";
      } else {
        textFormat = {
          type: "json_schema",
          name: draft.jsonSchemaName,
          schema: schemaResult.schema,
          strict: draft.jsonSchemaStrict,
        };
      }
    }
  }

  const promptCacheKey = draft.promptCacheKey.trim();
  const promptCacheKeyError = validateIdentifier(
    promptCacheKey,
    "prompt_cache_key",
  );

  if (promptCacheKeyError) {
    fieldErrors.promptCacheKey = promptCacheKeyError;
  }

  const safetyIdentifier = draft.safetyIdentifier.trim();
  const safetyIdentifierError = validateIdentifier(
    safetyIdentifier,
    "safety_identifier",
  );

  if (safetyIdentifierError) {
    fieldErrors.safetyIdentifier = safetyIdentifierError;
  }

  const metadataEntries = draft.metadataPairs
    .filter((pair) => pair.key.trim() || pair.value.trim())
    .map((pair): [string, string] => [pair.key.trim(), pair.value]);
  const metadataError = validateMetadataEntries(metadataEntries);

  if (metadataError) {
    fieldErrors.metadata = metadataError;
  }

  const firstError = Object.values(fieldErrors)[0] ?? null;

  if (firstError) {
    return { error: firstError, fieldErrors, settings: null };
  }

  return {
    error: null,
    fieldErrors,
    settings: {
      customUserInstructions: draft.customUserInstructions,
      developerInstructions: draft.developerInstructions,
      maxOutputTokens: draft.specifyMaxOutputTokens
        ? Number(draft.maxOutputTokens)
        : null,
      metadata: metadataEntries.length
        ? Object.fromEntries(metadataEntries)
        : null,
      promptCacheKey: promptCacheKey || null,
      promptCacheRetention:
        draft.promptCacheRetention === "unset"
          ? null
          : draft.promptCacheRetention,
      safetyIdentifier: safetyIdentifier || null,
      serviceTier: draft.serviceTier === "unset" ? null : draft.serviceTier,
      temperature: draft.specifyTemperature ? Number(draft.temperature) : null,
      textFormat,
      topP: draft.specifyTopP ? Number(draft.topP) : null,
      truncation: draft.truncation === "unset" ? null : draft.truncation,
    },
  };
}

// Parses an untrusted settings value (request body or persisted payload) into
// a validated ResponseSettings for the given snapshot.
export function validateResponseSettings(
  value: unknown,
  snapshot: Gpt4oSnapshotLabel,
): ResponseSettingsValidationResult {
  if (typeof value !== "object" || value === null) {
    return { error: "応答生成設定を読み取れませんでした。", settings: null };
  }

  const record = value as Record<string, unknown>;
  const draft = createResponseSettingsDraft(DEFAULT_RESPONSE_SETTINGS);

  if (typeof record.developerInstructions === "string") {
    draft.developerInstructions = record.developerInstructions;
  }

  if (typeof record.customUserInstructions === "string") {
    draft.customUserInstructions = record.customUserInstructions;
  }

  if (record.maxOutputTokens !== undefined && record.maxOutputTokens !== null) {
    draft.specifyMaxOutputTokens = true;
    draft.maxOutputTokens = String(record.maxOutputTokens);
  }

  if (record.temperature !== undefined && record.temperature !== null) {
    draft.specifyTemperature = true;
    draft.temperature = String(record.temperature);
  }

  if (record.topP !== undefined && record.topP !== null) {
    draft.specifyTopP = true;
    draft.topP = String(record.topP);
  }

  if (record.truncation === "auto" || record.truncation === "disabled") {
    draft.truncation = record.truncation;
  } else if (record.truncation !== undefined && record.truncation !== null) {
    return { error: "truncationの値が不正です。", settings: null };
  }

  if (
    record.serviceTier === "auto" ||
    record.serviceTier === "default" ||
    record.serviceTier === "priority"
  ) {
    draft.serviceTier = record.serviceTier;
  } else if (record.serviceTier !== undefined && record.serviceTier !== null) {
    return { error: "service_tierの値が不正です。", settings: null };
  }

  if (
    record.promptCacheRetention === "in_memory" ||
    record.promptCacheRetention === "24h"
  ) {
    draft.promptCacheRetention = record.promptCacheRetention;
  } else if (
    record.promptCacheRetention !== undefined &&
    record.promptCacheRetention !== null
  ) {
    return { error: "prompt_cache_retentionの値が不正です。", settings: null };
  }

  if (typeof record.promptCacheKey === "string") {
    draft.promptCacheKey = record.promptCacheKey;
  }

  if (typeof record.safetyIdentifier === "string") {
    draft.safetyIdentifier = record.safetyIdentifier;
  }

  if (record.metadata !== undefined && record.metadata !== null) {
    if (typeof record.metadata !== "object" || Array.isArray(record.metadata)) {
      return { error: "metadataの値が不正です。", settings: null };
    }

    draft.metadataPairs = Object.entries(
      record.metadata as Record<string, unknown>,
    ).map(([key, entryValue]) => ({
      key,
      value: typeof entryValue === "string" ? entryValue : String(entryValue),
    }));
  }

  const textFormat = record.textFormat as
    | { type?: unknown; name?: unknown; schema?: unknown; strict?: unknown }
    | null
    | undefined;

  if (textFormat !== undefined && textFormat !== null) {
    if (textFormat.type === "text" || textFormat.type === "json_object") {
      draft.textFormatType = textFormat.type;
    } else if (textFormat.type === "json_schema") {
      draft.textFormatType = "json_schema";
      draft.jsonSchemaName =
        typeof textFormat.name === "string" ? textFormat.name : "";
      draft.jsonSchemaBody = JSON.stringify(textFormat.schema ?? null);
      draft.jsonSchemaStrict = textFormat.strict !== false;
    } else {
      return { error: "text.formatの値が不正です。", settings: null };
    }
  }

  const result = validateResponseSettingsDraft(draft, snapshot);

  if (result.error || !result.settings) {
    return {
      error: result.error ?? "応答生成設定を読み取れませんでした。",
      settings: null,
    };
  }

  return { error: null, settings: result.settings };
}

export function areResponseSettingsEqual(
  left: ResponseSettings,
  right: ResponseSettings,
) {
  return (
    JSON.stringify(createResponseSettingsSnapshot(left)) ===
      JSON.stringify(createResponseSettingsSnapshot(right)) &&
    left.developerInstructions === right.developerInstructions &&
    left.customUserInstructions === right.customUserInstructions
  );
}

export function isResponseSettingsDraftApplied(
  draft: ResponseSettingsDraft,
  applied: ResponseSettings,
  snapshot: Gpt4oSnapshotLabel,
) {
  const validation = validateResponseSettingsDraft(draft, snapshot);

  return Boolean(
    validation.settings &&
      areResponseSettingsEqual(validation.settings, applied),
  );
}

export function composeResponseInstructions(settings: ResponseSettings) {
  const sections: string[] = [];
  const developerInstructions = settings.developerInstructions.trim();
  const customUserInstructions = settings.customUserInstructions.trim();

  if (developerInstructions) {
    sections.push(`[Developer instructions]\n${developerInstructions}`);
  }

  if (customUserInstructions) {
    sections.push(`[Custom user instructions]\n${customUserInstructions}`);
  }

  return sections.length ? sections.join("\n\n") : undefined;
}

// The optional request parameters actually sent to the Responses API for one
// generation. Only explicitly set values appear; everything else stays on the
// OpenAI default. Spread into responses.create() by the stream module.
export function buildOptionalResponseRequestParams(settings: ResponseSettings) {
  return {
    ...(settings.maxOutputTokens === null
      ? {}
      : { max_output_tokens: settings.maxOutputTokens }),
    ...(settings.metadata === null ? {} : { metadata: settings.metadata }),
    ...(settings.promptCacheKey === null
      ? {}
      : { prompt_cache_key: settings.promptCacheKey }),
    ...(settings.promptCacheRetention === null
      ? {}
      : { prompt_cache_retention: settings.promptCacheRetention }),
    ...(settings.safetyIdentifier === null
      ? {}
      : { safety_identifier: settings.safetyIdentifier }),
    ...(settings.serviceTier === null
      ? {}
      : { service_tier: settings.serviceTier }),
    ...(settings.temperature === null
      ? {}
      : { temperature: settings.temperature }),
    ...(settings.textFormat === null
      ? {}
      : {
          text: {
            format:
              settings.textFormat.type === "json_schema"
                ? {
                    type: "json_schema" as const,
                    name: settings.textFormat.name,
                    schema: settings.textFormat.schema,
                    strict: settings.textFormat.strict,
                  }
                : { type: settings.textFormat.type },
          },
        }),
    ...(settings.topP === null ? {} : { top_p: settings.topP }),
    ...(settings.truncation === null
      ? {}
      : { truncation: settings.truncation }),
  };
}

// Recorded on every generated variant (settings_snapshot, schema v3): exactly
// what was sent, plus the fixed execution-mode values.
export function createResponseSettingsSnapshot(
  settings: ResponseSettings,
): JsonValue {
  return {
    api: "responses",
    customUserInstructions: settings.customUserInstructions,
    developerInstructions: settings.developerInstructions,
    instructionsComposition: "developer_plus_custom_user",
    ...(settings.maxOutputTokens === null
      ? {}
      : { maxOutputTokens: settings.maxOutputTokens }),
    ...(settings.metadata === null ? {} : { metadata: settings.metadata }),
    ...(settings.promptCacheKey === null
      ? {}
      : { promptCacheKey: settings.promptCacheKey }),
    ...(settings.promptCacheRetention === null
      ? {}
      : { promptCacheRetention: settings.promptCacheRetention }),
    ...(settings.safetyIdentifier === null
      ? {}
      : { safetyIdentifier: settings.safetyIdentifier }),
    ...(settings.serviceTier === null
      ? {}
      : { serviceTier: settings.serviceTier }),
    schemaVersion: RESPONSE_SETTINGS_SCHEMA_VERSION,
    store: false,
    stream: true,
    ...(settings.temperature === null
      ? {}
      : { temperature: settings.temperature }),
    ...(settings.textFormat === null
      ? {}
      : { textFormat: settings.textFormat as unknown as JsonValue }),
    toolChoice: "none",
    tools: [],
    ...(settings.topP === null ? {} : { topP: settings.topP }),
    ...(settings.truncation === null
      ? {}
      : { truncation: settings.truncation }),
  };
}

// Serializes settings for the stream request body / persisted payload.
export function serializeResponseSettings(settings: ResponseSettings) {
  return copyResponseSettings(settings);
}
