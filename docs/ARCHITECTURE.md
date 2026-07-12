# 4oSphere アーキテクチャガイド

このドキュメントは、次にこのリポジトリへ参加する開発者（人間・AIエージェント問わず）が
迷わず作業を始められるようにするための地図です。2026-07 の全面再構築後の構成を説明します。
古い `docs/PROJECT_SPEC.md` / `docs/IMPLEMENTATION_PLAN.md` と矛盾する場合は本書が優先です。

## 1. これは何のアプリか

Next.js 16 (App Router) + Supabase (Auth/Postgres/Storage) + OpenAI Responses API の
チャットWebアプリ。UIは日本語・ダークテーマ。オーナーの要望の核は次の3つ:

1. 安定した最小コア: ストリーミング会話・画像送信・再生成・停止
2. APIで開発者が触れるパラメータを **全部** UIから触れて、日本語解説がつくこと
3. UIからなんでもできる利便性（画像の自動/手動削除、使用量表示 など）

**方向性の変更（2026-07 オーナー承認済み）**: 当初は GPT-4o 専用だったが、
マルチプロバイダ化（Anthropic 等の他社モデル追加、@メンションでモデル切替、
1チャット複数モデル会話）が正式なロードマップになった。§7 参照。

## 2. データフロー（最重要）

```
[ブラウザ]
  MessageComposerForm → useChatStream.send()
    ├─ 画像あり: compressImageFile() → uploadChatImages() → Supabase Storage
    └─ POST /api/chat/stream  { mode, chatId, content, attachments, selectedSnapshot, settings }
[サーバー: src/app/api/chat/stream/route.ts]
  認証(getVerifiedUserId) → 入力検証
  → RPC create_user_message_turn(_with_attachments)   … ユーザー発言を保存
  → RPC start_assistant_response                      … status='streaming' の variant を作成
  → buildResponseInputWithImages()                    … DB履歴+画像(base64)からAPI入力を構築
  → OpenAI responses.create({stream:true})            … SSEで delta を中継
  → RPC finalize_assistant_response                   … completed/cancelled/failed で確定
  → (初回ターンのみ) generateChatTitle                … ベストエフォート
[ブラウザ]
  useChatStream が SSE(meta/delta/done/title/error) を解釈
  → 楽観的オーバーレイ表示 → router.refresh() → サーバーデータと照合してオーバーレイ破棄
```

- 会話の source of truth は常に Supabase DB。OpenAI 側には保存しない（store:false 固定）。
- 再生成も同じルート（mode:"regenerate"）。ユーザー発言は増えず variant が増える。
- 停止ボタン → fetch abort → サーバーが部分テキストを status='cancelled' で保存。
- サーバークラッシュで 'streaming' のまま残った行は、次回 start 時に3分経過で failed に畳む。
  読み込み側にも「アクティブ variant が不可視なら最新の可視 variant へフォールバック」がある。

## 3. ディレクトリ地図

| パス | 役割 |
|---|---|
| `src/app/api/chat/stream/route.ts` | 生成の心臓部。送信/再生成/停止/after_send削除 |
| `src/app/chat/*-actions.ts` | サーバーアクション（チャット管理・variant切替・設定保存・添付削除・モデル一覧） |
| `src/lib/chat-stream/protocol.ts` | SSEイベント型とエンコーダ/パーサ（クライアント/サーバー共用） |
| `src/lib/chat-stream/use-chat-stream.ts` | クライアントの状態機械（楽観的オーバーレイ・reconcile） |
| `src/lib/openai/response-settings.ts` | 設定スキーマ・検証・APIリクエストマッピング・settings_snapshot(v3) |
| `src/lib/openai/setting-help.ts` | 全パラメータの日本語解説＋固定/除外の理由（UI表示の元データ） |
| `src/lib/openai/api-surface.ts` | Responses API パラメータの取扱い台帳（下記の差分検知が参照） |
| `src/lib/openai/user-settings.ts` | user_settings ペイロードの解析/デフォルト（画像保持設定含む） |
| `src/lib/openai/models.ts` | 生成に使える許可済みモデル一覧（allowlist） |
| `src/lib/openai/stream-assistant-response.ts` | OpenAIストリームのラッパー（abort/失敗判定） |
| `src/lib/messages.ts` | 会話の読み書き（RPCラッパー・可視メッセージ構築・フォールバック） |
| `src/lib/assistant-variants.ts` | 再生成コンテキスト構築・variant切替 |
| `src/lib/attachments.ts` / `attachments-server.ts` | 画像アップロード（クライアント）/ base64化・署名URL・削除・使用量・自動クリーンアップ（サーバー） |
| `src/lib/images/compress-image.ts` | クライアント画像圧縮（2048px・WebP/JPEG・約3MB上限） |
| `src/components/settings/*` | 設定UI（パネル本体・全パラメータフォーム・プレビュー・画像保持・モデル一覧） |
| `supabase/migrations/*` | スキーマとRPC。**appコードとRPCは常にペアで変更する** |

## 4. DBの要点

テーブル: `profiles` / `chats` / `message_turns` / `user_messages` /
`assistant_response_variants`（status: streaming→completed/cancelled/failed、
settings_snapshot jsonb、モデルIDにCHECK制約あり）/ `turn_active_variants` /
`attachments` / `user_settings`（1ユーザー1行のjsonbペイロード）/
`message_web_search_refs`（未使用・将来のWeb検索用）。

原則:
- 全テーブル RLS + soft delete（`deleted_at`）。ハードデリートはStorageオブジェクトのみ。
- 書き込みは security invoker の RPC 経由（`auth.uid()` で所有権導出）。読み込みは直接 select。
- 適用は `supabase/migrations/` をファイル名順に `supabase db push` か SQLエディタで。

**注意: `assistant_response_variants` の `api_model_id` / `selected_model_snapshot` には
CHECK制約があり、`start_assistant_response` RPC内にも同じ許可リスト検証がある。
モデルを増やす時はここを必ず両方変える（§6のレシピ参照）。**

## 5. 自動化されている「最新API情報の追従」

1. **モデル一覧の自動取得**: 設定パネルの「APIで利用可能なモデル一覧」は
   `listAvailableModelsAction`（GET /v1/models、1時間キャッシュ）で実際のAPIから取得する。
   表示専用。生成に使えるのは allowlist のみ（会話履歴の整合性のため意図的）。
2. **パラメータの差分検知**: `src/lib/openai/api-surface.test.ts` が **インストール済み
   openai SDK の型定義**から `ResponseCreateParamsBase` の全パラメータを抽出し、
   台帳 `api-surface.ts` と突き合わせる。`npm update openai` で新パラメータが増えると
   テストが落ちて名前を列挙する。→ 対応を決めて台帳に分類を追加し、editable なら
   設定UI＋`setting-help.ts` の解説、excluded/deferred なら理由を追記する。
   これが「勝手に項目が増えても黙って漏れない」仕組み。

## 6. よくある変更のレシピ

### 6a. OpenAIモデル（スナップショット）を追加する
1. マイグレーション: `assistant_response_variants` の2つのCHECK制約を新モデル込みで張り替え、
   `start_assistant_response` / `save_regenerated_assistant_response` 内の許可リストも更新
2. `src/lib/openai/models.ts` の `GPT_4O_MODEL_OPTIONS` に追加（型 `Gpt4oSnapshotLabel` / `Gpt4oApiModelId` は `src/types/chat.ts`）
3. `response-settings.ts` の `MAX_OUTPUT_TOKENS_BY_SNAPSHOT`（上限）と
   `JSON_SCHEMA_UNSUPPORTED_SNAPSHOTS`（Structured Outputs対応可否）に行を追加
4. `npm run verify` で型エラーが出た残り箇所を潰す（Record型が漏れを検出してくれる）

### 6b. APIパラメータを新たに公開する
1. `api-surface.ts` の分類を `editable` へ変更（または追加）
2. `response-settings.ts`: ResponseSettings型 → Draft型 → validate（draft/payload両方）→
   `buildOptionalResponseRequestParams` → `createResponseSettingsSnapshot` の5点セット
3. `setting-help.ts` に日本語解説（what/effect/whenToUse/recommendation/risk）
4. `responses-settings-section.tsx` にUIコントロール、`response-settings-effective-preview.tsx` に行
5. `response-settings.test.ts` にテスト追加

### 6c. 他社プロバイダ（例: Anthropic）を追加する ← ロードマップ本命
方針だけ先に決めてある。実装時は計画を立ててから:
- モデルIDの抽象化: `selected_model_snapshot` をプロバイダ横断のラベルに拡張
  （DB制約の張り替えが必要。`api_model_id` のCHECKをプロバイダ別に）
- `src/lib/openai/` と並列に `src/lib/anthropic/`（client / stream ラッパー）を作り、
  stream route でプロバイダ分岐。SSEプロトコル（protocol.ts）は共通のまま
- 設定はスナップショット別に既に分離済みなので、プロバイダ固有パラメータは
  プロバイダ別の設定スキーマ＋台帳（api-surface相当）を追加
- キーは `ANTHROPIC_API_KEY`（server-only、NEXT_PUBLIC禁止）
- 画像は base64 data URL 方式なので Anthropic の image content block にそのまま変換可能

### 6d. @メンションでモデル切替 / マルチモデル会話
- 1ターンに複数モデルの variant をぶら下げるのは現スキーマで表現可能
  （variant に api_model_id が付いている）。「どのモデルへの発話か」は
  コンポーザーでメンションをパースして stream route へ渡す
- 複数モデル同時応答は stream route を複数回呼ぶ（クライアント側で並走）案が簡単。
  turn_active_variants が1つしか差せない点だけ設計判断が必要（例: 表示は全variant、
  履歴に入るのはactiveのみ、という現ルールを維持）

## 7. ロードマップ（オーナー確認済みの優先順）

1. 実環境での動作確認と不具合修正（オーナーがマイグレーション適用後）
2. @メンションによる応答モデル切替（まずはOpenAIモデル間）
3. Anthropic API 対応（6cのレシピ）→ 1チャットで他社モデル混在
4. その先の候補: メッセージ編集・再送信、コスト表示（estimated_cost列は準備済み・現状null）、
   Web検索（message_web_search_refsテーブル準備済み）、音声入力

### 7b. 構想メモ: 「開発会議」ビジョン（オーナー発案・2026-07）

マルチモデル化の到達点イメージ。実装時はここを読んでから計画を立てること。

**(1) チャット＝会議、モデル＝役割つき参加者**
- チャットに「目的/性格」（例: 開発会議、ブレスト、雑談）を持たせ、参加モデルごとに
  役割を設定する（例: Claude=PM係、GPT=セキュリティレビュー係、Grok=何でも突っ込む係）
- 実装の当て: 役割＝チャット×モデル単位の instructions。現在の設定は
  スナップショット別に分離済みなので、`chat_participants` 的なテーブル
  （chat_id, model_id, role_name, role_instructions）を足すのが自然。
  仕事用（役割分担レビュー）にも遊び用（キャラ雑談）にも同じ仕組みで対応できる

**(2) 発言番号（アンカー参照）**
- 全発言に控えめな連番を表示（非表示切替可）。2ちゃんのアンカーのように
  「>>22」で発言を参照できる。名前が飛び交うマルチモデル会話では、
  性能が高くないモデルでも番号なら追跡しやすい、という狙い
- 実装の当て: **`message_turns.turn_index` が既に全ターンの連番を持っている**。
  UIに出す＋コンポーザーで `>>N` をパースして該当発言を文脈として明示注入するだけ

**(3) チャット番号とクロス参照**
- チャット自体にも番号を振り（存在感薄めに表示）、`1-16`（チャット1の16番）の形式で
  別チャットの発言を呼び出して参照できる
- 実装の当て: chats に per-user の連番列（chat_number）を追加するマイグレーション。
  参照解決はサーバー側で所有権チェックの上、該当発言を引用として入力に注入

**(4) チャットのコピー/ブランチ**
- 「チャット8を8'としてコピー」→ 同じ会議を複数の平行世界で走らせる
  （1つ目は平和に、2つ目は炎上させ、3つ目は放置、など）。途中の発言からの分岐も
- 実装の当て: **`message_turns.parent_turn_id` / `branch_from_turn_id` が予約済み（未使用）**。
  まずは「指定ターンまでを新チャットへ複製」（行コピー方式）が簡単で、
  コピー元を `branch_from_turn_id` に記録しておけば由来を辿れる。
  チャット番号は `8-1`（8からの派生1）のような表示にする

### 7c. 構想メモ: 「4oの口当たり × 賢い脳」パイプライン（オーナー発案・2026-07）

目的: 応答の中身（推論力）は上位モデル（例: GPT-5.5 Thinking）、話し方・人格は
GPT-4o のまま、という「4o味のすごく賢いモデル」を作る。

**推奨アーキテクチャ: 二段構え（brain → voice）を基本に、モードを設定で切替**

- モードA「人格移植」: 上位モデル1回呼び出し＋「4oの話し方仕様書」instructions。
  安い・速いが再現度は中程度。仕様書の要素分解: 共感から入る/絵文字適度/断定を
  柔らかく/会話体優先/ノリの良さ/長さの体感
- モードB「二段構え」（本命）:
  1. brain: 上位モデルに会話履歴＋ユーザー発言を渡し、内容ドラフトを非ストリーミング生成
     （reasoning系パラメータはこの段でのみ使用。4oは拒否するので分岐必須）
  2. voice: GPT-4o に「以下の内容を、これまでのあなたの話し方で伝えて」と
     ドラフト＋直近の自分の応答例を渡してリライト、これを従来どおりSSEストリーミング
  - コスト約2倍・脳の思考時間ぶん初動が遅い。settings_snapshot に brainModel /
    voiceModel の両方を記録すること
- モードC「文体few-shot」: モードAに、同チャットの過去4o応答を文体見本として添付
- モードD「ルーター」: 通常は4o、難問だけ brain 起動（@メンション機能とセットで実現）

**実装の当て（stream route は既に ①準備→②ストリーミング→③確定 の構造）**:
- ①の後に brain フェーズ（非ストリーム呼び出し）を挿入し、②の voice ストリームへ
  ドラフトを渡すだけで骨格は成立する。SSEプロトコル変更は不要
  （必要なら event: phase {"brain"|"voice"} を足して「考え中…」表示を出し分け）
- brain モデルの追加には §6a のモデル追加レシピ（DB CHECK制約の張り替え）と、
  api-surface 台帳で excluded にしている reasoning.* / text.verbosity の
  「brainフェーズ限定で editable 化」が必要
- brain フェーズのドラフトは assistant_response_variants.settings_snapshot か
  metadata 列に保存しておくと、後から「脳の素の出力」と「4o化後」を比較できて面白い

**注意**: モデルID（GPT-5.5 Thinking の正式ID等）はハードコードせず、設定パネルの
モデル一覧（GET /v1/models）で実在を確認してから allowlist に追加すること。

## 8. 作業時の約束事（AGENTS.md の要約＋実務上の注意）

- 検証ゲート: `npm run verify`（eslint + tsc + vitest）と `npm run build` を緑にしてからコミット
- テストは `src/**/*.test.ts`（vitest、`@` エイリアスと `server-only` スタブは `vitest.config.ts` 参照）
- 秘密情報（APIキー・署名URL・instructions本文）をログ・タイトル・スナップショットに出さない
- 「全部の設定に触れたい」がオーナーの核心的要望。設定を勝手に間引かない。
  外す場合は必ず理由をUI（setting-help.ts の EXCLUDED_SETTINGS）とPRに明記
- DBは soft delete 原則。既存マイグレーションファイルは書き換えず、新しいファイルを足す
- UI文言は日本語。コード・コミットメッセージは英語
- 実APIキーが無い環境では: verify/build/テスト＋起動スモークテスト
  （環境変数なしで200＋未設定パネル表示）まで行い、実通信の確認手順をREADMEに残す
