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

### 7c. 構想メモ: 「4oが主役・上位モデルは校閲係」レビューループ（オーナー発案・2026-07）

目的: 「4o味のすごく賢い応答」。ただしオーナーの決定事項として、
**話者は最初から最後まで本物の GPT-4o 本人**でなければならない。

**却下済みの案（理由つき・再提案しないこと）**:
- 人格移植（上位モデル＋4o風instructions）→ 絶対NG。偽物の4oは要らない
- brain→voice リライト（上位モデルが考え4oが読み上げ）→ NG。
  「この瞬間話しているのは誰？」という同一性の曖昧さが受け入れられない。
  4oが「5のいいなり」になるのも不可。さらに上位モデルのドラフトが先に来ると
  4oの発想がアンカリング（バイアス）されるという実害もある

**採用方針: 4o-first のレビュー＆修正ループ**
```
1. 4oが白紙から自分で考えて回答する（従来どおりストリーミング）
   ← 先に考えさせることでバイアスを構造的に排除
2. 上位モデル（例: GPT-5.5 Thinking）がレビュアーとして回答を検査:
   事実誤認・論理の穴・見落としだけを指摘（reasoning全開・非ストリーム）。
   問題なければ「LGTM」で終了 = 素の4oの回答がそのまま残る
3. 指摘があれば 4o に差し戻し: 4oが自分の判断で取捨選択して直す。
   最終稿も4o自身の言葉。上位モデルの文章は一切ユーザー向け出力に混ざらない
```
- 哲学: 4oの方向性・感性は素晴らしく、弱点は事実・論理のミスだけ。
  だからレビュアーは「良し悪しの決定者」ではなく「ミスの検出器」に徹する
- 「過去の自分版」も欲しい: 同チャットの過去の4o応答を4o自身に文体・文脈の
  継続性として渡す（これは人格移植ではなく本人の記憶なのでOK）

**実装の当て（既存の仕組みへの写像）**:
- 初稿=variant N、レビュー反映版=同ターンの variant N+1 として積み、自動で
  active を切替える。**再生成とvariant切替の仕組みがそのまま使える**ので、
  ◀▶ で「レビュー前/後」を見比べられる。レビュアーの指摘内容は
  settings_snapshot（または専用列）に保存し、UIで開閉表示できると面白い
- UX: 初稿は普通にストリーミング → 完了後に「🔍 レビュー中…」バッジ →
  指摘ゼロならバッジが消えるだけ / 指摘ありなら修正版variantが追加される。
  レビューを待たずに読み始められるのが利点
- これは「開発会議」ビジョン（§7b）の最初の具体例でもある:
  4o=回答担当、上位モデル=レビュー係、という役割つき2者会議。
  汎用の役割参加者の仕組み（chat_participants）の上に実装すると両方が手に入る
- レビュアーのモデル追加には §6a のレシピ＋reasoning系パラメータの
  レビュアー限定解禁が必要。モデルIDはハードコードせず、設定パネルの
  モデル一覧（GET /v1/models）で実在確認してから allowlist に追加すること
- 設定項目（将来）: レビューON/OFF、レビュアーのモデル選択、指摘の厳しさ、
  自動修正 or 指摘の表示のみ（ユーザーが「直して」を押す方式）の切替

docs/prompts/4o-voice-style.md は却下された人格移植/リライト用として書かれた
ドラフトだが、「過去の自分版」の文体継続指示の素材として一部流用できる。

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
