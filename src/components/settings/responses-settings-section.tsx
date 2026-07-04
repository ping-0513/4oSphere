"use client";

import { LoaderCircle, Plus, RotateCcw, Save, Trash2, Undo2 } from "lucide-react";

import { SettingsHelpPopover } from "@/components/settings/settings-help-popover";
import { Button } from "@/components/ui/button";
import {
  EXCLUDED_SETTINGS,
  FIXED_SETTINGS,
  SETTING_HELP,
  type EditableSettingHelp,
} from "@/lib/openai/setting-help";
import {
  getMaxOutputTokensLimit,
  MAX_METADATA_PAIRS,
  MAX_RESPONSE_INSTRUCTIONS_CHARACTERS,
  MAX_TEMPERATURE,
  MAX_TOP_P,
  MIN_MAX_OUTPUT_TOKENS,
  MIN_TEMPERATURE,
  MIN_TOP_P,
  supportsJsonSchemaFormat,
  type ResponseSettingsDraft,
  type ResponseSettingsFieldErrors,
} from "@/lib/openai/response-settings";
import type { Gpt4oSnapshotLabel } from "@/types/chat";

type ResponsesSettingsSectionProps = {
  dirty: boolean;
  draftSettings: ResponseSettingsDraft;
  fieldErrors: ResponseSettingsFieldErrors;
  onDiscard: () => void;
  onDraftSettingsChange: (settings: ResponseSettingsDraft) => void;
  onSave: () => void;
  saveStatus: "error" | "idle" | "saved" | "saving";
  selectedSnapshot: Gpt4oSnapshotLabel;
};

function countCharacters(value: string) {
  return Array.from(value).length;
}

function HelpList({ help }: { help: EditableSettingHelp }) {
  return (
    <dl className="mt-2 grid gap-1 text-xs leading-5 text-muted-foreground">
      <div>
        <dt className="inline font-medium text-foreground">これは何？ </dt>
        <dd className="inline">{help.what}</dd>
      </div>
      <div>
        <dt className="inline font-medium text-foreground">
          変えるとどうなる？{" "}
        </dt>
        <dd className="inline">{help.effect}</dd>
      </div>
      <div>
        <dt className="inline font-medium text-foreground">いつ使う？ </dt>
        <dd className="inline">{help.whenToUse}</dd>
      </div>
      <div>
        <dt className="inline font-medium text-foreground">おすすめ </dt>
        <dd className="inline">{help.recommendation}</dd>
      </div>
      <div>
        <dt className="inline font-medium text-foreground">注意 </dt>
        <dd className="inline">{help.risk}</dd>
      </div>
    </dl>
  );
}

function SettingCard({
  children,
  help,
  label,
  number,
}: {
  children: React.ReactNode;
  help: EditableSettingHelp;
  label: string;
  number: string;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card/60 p-3">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium leading-6 text-foreground">
              {number}. {label}
            </p>
            <span className="rounded-full border border-emerald-400/35 bg-emerald-400/10 px-2 py-1 text-[11px] font-medium leading-none text-emerald-300">
              保存すると生成に使われます
            </span>
          </div>
          <HelpList help={help} />
        </div>
        <SettingsHelpPopover
          detailDescription={`${help.what} ${help.risk}`}
          label={label}
          shortDescription={help.what}
        />
      </div>
      {children}
    </div>
  );
}

function SectionTitle({
  children,
  description,
}: {
  children: string;
  description?: string;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold leading-6 text-foreground">
        {children}
      </h3>
      {description ? (
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {description}
        </p>
      ) : null}
    </div>
  );
}

const inputClassName =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/30";
const selectClassName =
  "mt-2 h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";

function ErrorOrHint({
  error,
  hint,
}: {
  error?: string;
  hint: string;
}) {
  return (
    <p
      className={
        error
          ? "mt-1 text-xs leading-5 text-destructive"
          : "mt-1 text-xs leading-5 text-muted-foreground"
      }
      role={error ? "alert" : undefined}
    >
      {error ?? hint}
    </p>
  );
}

export function ResponsesSettingsSection({
  dirty,
  draftSettings,
  fieldErrors,
  onDiscard,
  onDraftSettingsChange,
  onSave,
  saveStatus,
  selectedSnapshot,
}: ResponsesSettingsSectionProps) {
  const maxOutputTokensLimit = getMaxOutputTokensLimit(selectedSnapshot);
  const jsonSchemaSupported = supportsJsonSchemaFormat(selectedSnapshot);
  const saving = saveStatus === "saving";

  function update(next: Partial<ResponseSettingsDraft>) {
    onDraftSettingsChange({ ...draftSettings, ...next });
  }

  const optionalNumbersUseApiDefaults =
    !draftSettings.specifyMaxOutputTokens &&
    !draftSettings.specifyTemperature &&
    !draftSettings.specifyTopP;

  return (
    <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/5 p-3">
      <div className="sticky top-0 z-20 -mx-3 -mt-3 rounded-t-xl border-b border-border/70 bg-background/95 p-3 shadow-sm backdrop-blur">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p
              aria-live="polite"
              className={
                saveStatus === "error"
                  ? "text-sm font-medium text-destructive"
                  : dirty
                    ? "text-sm font-medium text-amber-300"
                    : "text-sm font-medium text-emerald-300"
              }
            >
              {saving
                ? "保存中..."
                : saveStatus === "error"
                  ? "保存に失敗しました"
                  : dirty
                    ? "未保存の変更があります"
                    : "保存済み（アカウント設定）"}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              アカウントに保存され、別の端末でも同じ設定が使われます。次回送信・次回再生成から反映されます。
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap gap-2 sm:justify-end">
            <Button
              className="h-9 min-w-0 rounded-xl"
              disabled={!dirty || saving}
              onClick={onDiscard}
              size="sm"
              type="button"
              variant="outline"
            >
              <Undo2 aria-hidden="true" className="size-4" />
              変更を破棄
            </Button>
            <Button
              className="h-9 min-w-0 rounded-xl"
              disabled={!dirty || saving}
              onClick={onSave}
              size="sm"
              type="button"
              variant="default"
            >
              {saving ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin"
                />
              ) : (
                <Save aria-hidden="true" className="size-4" />
              )}
              設定を保存
            </Button>
          </div>
        </div>
      </div>

      <section className="space-y-3">
        <SectionTitle description="AIへの指示と、回答の生成に直接影響する基本パラメータです。">
          基本設定
        </SectionTitle>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/45 px-3 py-2">
          <p className="text-xs leading-5 text-muted-foreground">
            任意の数値設定（最大出力トークン・temperature・top_p）をまとめて未指定へ戻します。
          </p>
          <Button
            className="h-9 rounded-xl"
            disabled={optionalNumbersUseApiDefaults}
            onClick={() =>
              update({
                maxOutputTokens: "",
                specifyMaxOutputTokens: false,
                specifyTemperature: false,
                specifyTopP: false,
                temperature: "",
                topP: "",
              })
            }
            size="sm"
            type="button"
            variant="outline"
          >
            <RotateCcw aria-hidden="true" className="size-4" />
            APIデフォルトへ戻す
          </Button>
        </div>

        <SettingCard
          help={SETTING_HELP.developerInstructions}
          label="instructions（開発者指示）"
          number="1"
        >
          <textarea
            aria-invalid={Boolean(fieldErrors.developerInstructions)}
            className="mt-2 min-h-24 w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive"
            onChange={(event) =>
              update({ developerInstructions: event.target.value })
            }
            placeholder="このチャットでAIに必ず守らせたい方針を入力"
            value={draftSettings.developerInstructions}
          />
          <div className="mt-1 flex items-start justify-between gap-3 text-xs leading-5">
            <ErrorOrHint
              error={fieldErrors.developerInstructions}
              hint="保存するまで送信には反映されません。"
            />
            <span className="shrink-0 text-muted-foreground">
              {countCharacters(
                draftSettings.developerInstructions,
              ).toLocaleString()}{" "}
              / {MAX_RESPONSE_INSTRUCTIONS_CHARACTERS.toLocaleString()}
            </span>
          </div>
        </SettingCard>

        <SettingCard
          help={SETTING_HELP.customUserInstructions}
          label="カスタム指示"
          number="2"
        >
          <textarea
            aria-invalid={Boolean(fieldErrors.customUserInstructions)}
            className="mt-2 min-h-24 w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive"
            onChange={(event) =>
              update({ customUserInstructions: event.target.value })
            }
            placeholder="回答の好み、口調、前提条件などを入力"
            value={draftSettings.customUserInstructions}
          />
          <div className="mt-1 flex items-start justify-between gap-3 text-xs leading-5">
            <ErrorOrHint
              error={fieldErrors.customUserInstructions}
              hint="開発者指示と区切ってinstructionsへ合成されます。"
            />
            <span className="shrink-0 text-muted-foreground">
              {countCharacters(
                draftSettings.customUserInstructions,
              ).toLocaleString()}{" "}
              / {MAX_RESPONSE_INSTRUCTIONS_CHARACTERS.toLocaleString()}
            </span>
          </div>
        </SettingCard>

        <SettingCard
          help={SETTING_HELP.maxOutputTokens}
          label="max_output_tokens（最大出力トークン）"
          number="3"
        >
          <label className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-sm">
            <span>値を指定する（OFFでAPIデフォルト）</span>
            <input
              checked={draftSettings.specifyMaxOutputTokens}
              className="size-4 accent-primary"
              onChange={(event) =>
                update({
                  maxOutputTokens: event.target.checked
                    ? draftSettings.maxOutputTokens
                    : "",
                  specifyMaxOutputTokens: event.target.checked,
                })
              }
              type="checkbox"
            />
          </label>
          <input
            aria-invalid={Boolean(fieldErrors.maxOutputTokens)}
            className={`${inputClassName} mt-2`}
            disabled={!draftSettings.specifyMaxOutputTokens}
            max={maxOutputTokensLimit}
            min={MIN_MAX_OUTPUT_TOKENS}
            onChange={(event) =>
              update({ maxOutputTokens: event.target.value })
            }
            step={1}
            type="number"
            value={draftSettings.maxOutputTokens}
          />
          <ErrorOrHint
            error={fieldErrors.maxOutputTokens}
            hint={`範囲: ${MIN_MAX_OUTPUT_TOKENS} - ${maxOutputTokensLimit.toLocaleString()}（${selectedSnapshot}の上限）`}
          />
        </SettingCard>

        <SettingCard
          help={SETTING_HELP.temperature}
          label="temperature（温度サンプリング）"
          number="4"
        >
          <label className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-sm">
            <span>値を指定する（OFFでAPIデフォルト）</span>
            <input
              checked={draftSettings.specifyTemperature}
              className="size-4 accent-primary"
              onChange={(event) =>
                update({
                  specifyTemperature: event.target.checked,
                  temperature: event.target.checked
                    ? draftSettings.temperature
                    : "",
                })
              }
              type="checkbox"
            />
          </label>
          <input
            aria-invalid={Boolean(fieldErrors.temperature)}
            className={`${inputClassName} mt-2`}
            disabled={!draftSettings.specifyTemperature}
            max={MAX_TEMPERATURE}
            min={MIN_TEMPERATURE}
            onChange={(event) => update({ temperature: event.target.value })}
            step={0.1}
            type="number"
            value={draftSettings.temperature}
          />
          <ErrorOrHint
            error={fieldErrors.temperature}
            hint={`範囲: ${MIN_TEMPERATURE} - ${MAX_TEMPERATURE}`}
          />
        </SettingCard>

        <SettingCard
          help={SETTING_HELP.topP}
          label="top_p（候補範囲）"
          number="5"
        >
          <label className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-sm">
            <span>値を指定する（OFFでAPIデフォルト）</span>
            <input
              checked={draftSettings.specifyTopP}
              className="size-4 accent-primary"
              onChange={(event) =>
                update({
                  specifyTopP: event.target.checked,
                  topP: event.target.checked ? draftSettings.topP : "",
                })
              }
              type="checkbox"
            />
          </label>
          <input
            aria-invalid={Boolean(fieldErrors.topP)}
            className={`${inputClassName} mt-2`}
            disabled={!draftSettings.specifyTopP}
            max={MAX_TOP_P}
            min={MIN_TOP_P}
            onChange={(event) => update({ topP: event.target.value })}
            step={0.05}
            type="number"
            value={draftSettings.topP}
          />
          <ErrorOrHint
            error={fieldErrors.topP}
            hint={`範囲: ${MIN_TOP_P} - ${MAX_TOP_P}`}
          />
        </SettingCard>
      </section>

      <section className="space-y-3">
        <SectionTitle description="回答の出力形式（Structured Outputs / JSONモード）を指定します。">
          出力形式
        </SectionTitle>
        <SettingCard
          help={SETTING_HELP.textFormat}
          label="text.format（応答形式）"
          number="6"
        >
          <select
            className={selectClassName}
            onChange={(event) =>
              update({
                textFormatType: event.target
                  .value as ResponseSettingsDraft["textFormatType"],
              })
            }
            value={draftSettings.textFormatType}
          >
            <option value="unset">未指定（APIデフォルト: text）</option>
            <option value="text">text（通常のテキスト）</option>
            <option value="json_object">
              json_object（JSONモード・旧方式）
            </option>
            <option disabled={!jsonSchemaSupported} value="json_schema">
              json_schema（Structured Outputs）
              {jsonSchemaSupported ? "" : " — 4o-0513では使えません"}
            </option>
          </select>
          {draftSettings.textFormatType === "json_schema" ? (
            <div className="mt-3 space-y-2 rounded-lg border border-border/70 bg-background/45 p-3">
              <label className="block text-xs font-medium text-muted-foreground">
                スキーマ名（半角英数・_・-、64文字以内）
                <input
                  className={`${inputClassName} mt-1`}
                  onChange={(event) =>
                    update({ jsonSchemaName: event.target.value })
                  }
                  placeholder="my_response_schema"
                  value={draftSettings.jsonSchemaName}
                />
              </label>
              <label className="block text-xs font-medium text-muted-foreground">
                JSONスキーマ本体
                <textarea
                  className="mt-1 min-h-32 w-full resize-y rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs leading-5 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
                  onChange={(event) =>
                    update({ jsonSchemaBody: event.target.value })
                  }
                  placeholder='{"type":"object","properties":{},"required":[],"additionalProperties":false}'
                  spellCheck={false}
                  value={draftSettings.jsonSchemaBody}
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-sm">
                <span>strict（スキーマへ厳密に従わせる・推奨）</span>
                <input
                  checked={draftSettings.jsonSchemaStrict}
                  className="size-4 accent-primary"
                  onChange={(event) =>
                    update({ jsonSchemaStrict: event.target.checked })
                  }
                  type="checkbox"
                />
              </label>
            </div>
          ) : null}
          <ErrorOrHint
            error={fieldErrors.textFormat}
            hint="通常のチャット利用では未指定のままにしてください。"
          />
        </SettingCard>
      </section>

      <section className="space-y-3">
        <SectionTitle description="コンテキストや処理階層など、動作に関わる高度な設定です。">
          Advanced
        </SectionTitle>
        <SettingCard
          help={SETTING_HELP.truncation}
          label="truncation（コンテキスト切り詰め）"
          number="7"
        >
          <select
            className={selectClassName}
            onChange={(event) =>
              update({
                truncation: event.target
                  .value as ResponseSettingsDraft["truncation"],
              })
            }
            value={draftSettings.truncation}
          >
            <option value="unset">未指定（APIデフォルト: disabled）</option>
            <option value="auto">auto（超過時に古い履歴から自動削除）</option>
            <option value="disabled">disabled（超過時はエラー）</option>
          </select>
          <ErrorOrHint
            error={fieldErrors.truncation}
            hint="長い会話でコンテキスト超過エラーを避けたい場合にautoを使います。"
          />
        </SettingCard>
        <SettingCard
          help={SETTING_HELP.serviceTier}
          label="service_tier（サービス階層）"
          number="8"
        >
          <select
            className={selectClassName}
            onChange={(event) =>
              update({
                serviceTier: event.target
                  .value as ResponseSettingsDraft["serviceTier"],
              })
            }
            value={draftSettings.serviceTier}
          >
            <option value="unset">未指定（APIデフォルト: auto）</option>
            <option value="auto">auto</option>
            <option value="default">default（標準処理）</option>
            <option value="priority">
              priority（優先処理・追加課金/契約）
            </option>
          </select>
          <ErrorOrHint
            error={fieldErrors.serviceTier}
            hint="flex / scale はgpt-4o向けの提供対象外のため選択肢にありません。"
          />
        </SettingCard>
      </section>

      <section className="space-y-3">
        <SectionTitle description="開発者向けの識別子・キャッシュ・メタデータ設定です。通常は未指定で使います。">
          Developer
        </SectionTitle>
        <SettingCard
          help={SETTING_HELP.promptCacheKey}
          label="prompt_cache_key（プロンプトキャッシュキー）"
          number="9"
        >
          <input
            aria-invalid={Boolean(fieldErrors.promptCacheKey)}
            className={`${inputClassName} mt-2`}
            onChange={(event) =>
              update({ promptCacheKey: event.target.value })
            }
            placeholder="空欄で未指定"
            value={draftSettings.promptCacheKey}
          />
          <ErrorOrHint
            error={fieldErrors.promptCacheKey}
            hint="空欄のままなら送信されません。"
          />
        </SettingCard>
        <SettingCard
          help={SETTING_HELP.promptCacheRetention}
          label="prompt_cache_retention（キャッシュ保持）"
          number="10"
        >
          <select
            className={selectClassName}
            onChange={(event) =>
              update({
                promptCacheRetention: event.target
                  .value as ResponseSettingsDraft["promptCacheRetention"],
              })
            }
            value={draftSettings.promptCacheRetention}
          >
            <option value="unset">未指定（APIデフォルト: in_memory）</option>
            <option value="in_memory">in_memory</option>
            <option value="24h">24h（最大24時間保持）</option>
          </select>
          <ErrorOrHint error={undefined} hint="通常は未指定で問題ありません。" />
        </SettingCard>
        <SettingCard
          help={SETTING_HELP.safetyIdentifier}
          label="safety_identifier（安全識別子）"
          number="11"
        >
          <input
            aria-invalid={Boolean(fieldErrors.safetyIdentifier)}
            className={`${inputClassName} mt-2`}
            onChange={(event) =>
              update({ safetyIdentifier: event.target.value })
            }
            placeholder="空欄で未指定（ハッシュ化した値を推奨）"
            value={draftSettings.safetyIdentifier}
          />
          <ErrorOrHint
            error={fieldErrors.safetyIdentifier}
            hint="氏名・メールアドレスなど個人を特定できる値は入れないでください。"
          />
        </SettingCard>
        <SettingCard
          help={SETTING_HELP.metadata}
          label="metadata（メタデータ）"
          number="12"
        >
          <div className="mt-2 space-y-2">
            {draftSettings.metadataPairs.map((pair, index) => (
              <div className="flex items-center gap-2" key={index}>
                <input
                  aria-label={`メタデータのキー ${index + 1}`}
                  className={inputClassName}
                  onChange={(event) =>
                    update({
                      metadataPairs: draftSettings.metadataPairs.map(
                        (entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, key: event.target.value }
                            : entry,
                      ),
                    })
                  }
                  placeholder="キー"
                  value={pair.key}
                />
                <input
                  aria-label={`メタデータの値 ${index + 1}`}
                  className={inputClassName}
                  onChange={(event) =>
                    update({
                      metadataPairs: draftSettings.metadataPairs.map(
                        (entry, entryIndex) =>
                          entryIndex === index
                            ? { ...entry, value: event.target.value }
                            : entry,
                      ),
                    })
                  }
                  placeholder="値"
                  value={pair.value}
                />
                <Button
                  aria-label="この行を削除"
                  className="size-9 shrink-0 rounded-xl"
                  onClick={() =>
                    update({
                      metadataPairs: draftSettings.metadataPairs.filter(
                        (_, entryIndex) => entryIndex !== index,
                      ),
                    })
                  }
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              className="h-9 rounded-xl"
              disabled={
                draftSettings.metadataPairs.length >= MAX_METADATA_PAIRS
              }
              onClick={() =>
                update({
                  metadataPairs: [
                    ...draftSettings.metadataPairs,
                    { key: "", value: "" },
                  ],
                })
              }
              size="sm"
              type="button"
              variant="outline"
            >
              <Plus aria-hidden="true" className="size-4" />
              行を追加（最大{MAX_METADATA_PAIRS}件）
            </Button>
          </div>
          <ErrorOrHint
            error={fieldErrors.metadata}
            hint="空の行は保存時に無視されます。"
          />
        </SettingCard>
      </section>

      <section className="space-y-3">
        <SectionTitle description="安全設計のため値を固定しているパラメータです。隠さず理由つきで表示しています。">
          固定設定
        </SectionTitle>
        {FIXED_SETTINGS.map((row) => (
          <div
            className="flex min-w-0 flex-col gap-2 rounded-xl border border-blue-400/25 bg-blue-400/5 px-3 py-2 sm:flex-row sm:items-start sm:justify-between"
            key={row.name}
          >
            <div className="min-w-0">
              <p className="text-sm font-medium leading-6 text-foreground">
                {row.name}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {row.reason}
              </p>
            </div>
            <span className="h-fit shrink-0 rounded-full border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground">
              {row.value}
            </span>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <SectionTitle description="Responses APIには存在するものの、理由があって現在は設定できないパラメータの一覧です。">
          対象外のAPIパラメータと理由
        </SectionTitle>
        {EXCLUDED_SETTINGS.map((row) => (
          <div
            className="rounded-xl border border-zinc-400/25 bg-zinc-400/5 px-3 py-2"
            key={row.name}
          >
            <p className="text-sm font-medium leading-6 text-foreground">
              {row.name}
            </p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {row.reason}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}
