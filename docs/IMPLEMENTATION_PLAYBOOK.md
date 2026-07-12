# 未実装機能の実装手順書（次に作るモデルへ）

これは docs/ARCHITECTURE.md の §7 ロードマップを「実際に作るときの手順」に落とした
プレイブックです。あなた（次にこのリポジトリで作業するAI/人間）が、構想の意図を
誤解せず・二度手間なく着工できることが目的です。

## 共通ルール（全機能に適用）

1. 着工前に `docs/ARCHITECTURE.md` の §2（データフロー）と §8（約束事）を読む
2. **却下済みの設計を再提案しない**（§7c に理由つきで記録あり）
3. DB変更は新しいマイグレーションファイルを追加（既存ファイルは書き換えない）。
   RPCとappコードは同じコミットでペア変更
4. 仕上げのゲート: `npm run verify`（lint+tsc+vitest）と `npm run build` を緑に。
   新ロジックにはテストを足す（`src/**/*.test.ts`、書き方は既存4本を踏襲）
5. README（英語）と本ドキュメント群（日本語）を実装に合わせて更新
6. オーナーは日本語話者。確認質問は日本語で、選択肢つきで短く

## 実装の推奨順序

```
A. 発言番号アンカー        … DB変更なし・半日規模。ウォームアップに最適
B. チャット番号＋クロス参照 … 小さいマイグレーション1本
C. 役割つき参加者＋@メンション … マルチモデルの土台（まずOpenAIモデル間で）
D. チャットコピー/ブランチ  … Bの番号系とCの土台の上に
E. マルチプロバイダ(Anthropic等) … Cの抽象化を流用
F. 4o-firstレビューループ   … C+Eの上に。§7cの本命
G. 小物: コスト表示 / メッセージ編集 / Web検索 / 音声入力
```

---

## A. 発言番号アンカー（>>N 参照）

**意図**: 全発言に控えめな連番。マルチモデル会話で「誰が言ったか」を番号で追える。
**DB変更: 不要** — `message_turns.turn_index` が既に連番（0始まり）。

手順:
1. `listVisibleChatMessages`（src/lib/messages.ts）は turnIndex を既に返している。
   `message-list.tsx` のタイムスタンプ行に `#16` のような薄い表示を追加
   （ユーザー発言・AI発言とも同じターン番号。表示は「ターン番号」で統一する）
2. 表示ON/OFF は `user_settings` ペイロードに `showTurnNumbers: boolean` を追加
   （`user-settings.ts` の parse に1フィールド足すだけ。マイグレーション不要）
3. コンポーザーで `>>16` をパース → 送信時に該当ターンの内容を引用ブロックとして
   モデル入力に注入（stream route の入力構築部。ユーザー表示にも引用チップを出す）
4. テスト: パーサ（`>>16` `>>1 >>2` 混在、存在しない番号）と入力注入

落とし穴: turn_index はターン単位（ユーザー発言+AI応答のペア）。「発言単位」の番号が
欲しいか、ターン単位でよいかはオーナーに確認（おそらくターン単位でよい）。

## B. チャット番号＋クロス参照（1-16）

**意図**: チャットにも番号。`1-16` で「チャット1のターン16」を別チャットから参照。

手順:
1. マイグレーション: `chats.chat_number int` を追加し、per-user 連番を採番
   （`create_chat` 系の処理で `max(chat_number)+1`。既存行にも一括採番）。
   既存の `create_user_message_turn` は触らない
2. サイドバーとヘッダーに番号を薄く表示（`chat-list-row.tsx` / `chat-header.tsx`）
3. コンポーザーで `1-16` 形式をパース → サーバーで所有権チェックの上、
   該当チャットのターンを引用として入力注入（Aの引用機構を流用）
4. テスト: 採番の一意性はRPC内で `for update` ロック、パーサはユニットテスト

落とし穴: 削除済みチャットの番号は欠番のまま詰めない（参照の安定性優先）。

## C. 役割つき参加者＋@メンション（開発会議の土台）

**意図**: チャット=会議、モデル=役割つき参加者（§7b）。まずOpenAIモデル間で。

手順:
1. マイグレーション: `chat_participants` テーブル
   `(id, chat_id, user_id, model_snapshot text, display_name text,
    role_instructions text, sort_order int, created_at, deleted_at)` + RLS。
   `assistant_response_variants` に participant_id 列を足すか、
   selected_model_snapshot で足りるかは設計時に判断（役割が同モデル複数なら列が必要）
2. UI: チャット設定（既存のリネームダイアログ周辺）に参加者管理
   （追加/名前/役割文/並び順）。デフォルトは参加者1名=現行動作と完全互換にする
3. コンポーザーで `@名前` をパース → stream route へ `participantId` を渡し、
   そのモデル＋役割instructionsで応答（instructions合成は
   `composeResponseInstructions` に役割セクションを1つ足す）
4. メンションなし時の挙動はオーナーに確認（案: 最後に応答した参加者/デフォルト参加者）
5. 「全員に聞く」は participant ごとに stream リクエストを並走
   （useChatStream を複数インスタンス化するか、キュー実行が簡単）。
   1ターンに複数モデルのvariantをぶら下げる場合、turn_active_variants が
   1つしか差せない制約に注意 → 表示は全variant・履歴に入るのはactiveのみ、
   という現行ルールを維持するのが安全（§7bに記載済み）

## D. チャットコピー/ブランチ

**意図**: 「チャット8を8-1としてコピー」「ターン12から分岐」。平行世界実験。

手順:
1. RPC `copy_chat(p_chat_id, p_up_to_turn_index int | null)`:
   chats 行を複製（chat_number は「8-1」表示用に `branched_from_chat_id` と
   `branch_index` を持たせる方が安全。番号文字列を作らない）、
   message_turns / user_messages / active variant を行コピー、
   コピー元ターンを `branch_from_turn_id` に記録（**この列は予約済み・未使用**）
2. 添付の扱いはオーナーに確認: Storageオブジェクトを複製するか、同じパスを
   参照共有するか（参照共有なら片方の削除で両方消える点を明示する必要あり）
3. UI: チャットメニューに「コピー」、各ターンのアクションに「ここから分岐」
4. テスト: コピー後の turn_index 連続性、variantのactive選択の複製

## E. マルチプロバイダ（Anthropic等）

§6c のレシピが正。要点だけ:
- `selected_model_snapshot` をプロバイダ横断ラベルへ拡張（DB CHECK制約の張り替え）
- `src/lib/anthropic/`（client / stream ラッパー）を新設し stream route で分岐。
  SSEプロトコル（protocol.ts）とクライアントは無変更で済むはず
- 画像は base64 data URL 方式なので Anthropic の image content block に変換可能
- プロバイダ別のパラメータ台帳（api-surface 相当）と差分検知テストを必ず対で作る
- キーは server-only env。モデルIDはハードコード前に実在確認（設定パネルの一覧機能）

## F. 4o-first レビューループ（§7c の本命）

**必読: §7c。却下案（人格移植/brain→voiceリライト）を絶対に再提案しない。**

手順:
1. 前提: C（役割）と、レビュアーにするモデルの追加（E or OpenAI上位モデルなら§6a）
2. stream route の完了処理後にレビューフェーズを追加:
   レビュアー（reasoning系パラメータはこのフェーズ限定で解禁）に
   「事実誤認・論理の穴・見落としのみ指摘。なければ LGTM とだけ返す」
   指示で非ストリーム呼び出し
3. LGTM → 何もしない。指摘あり → 4oに「初稿＋指摘」を渡して修正版を生成し、
   `save`ではなく**同ターンの新variantとして積んでactiveを切替**
   （`start_assistant_response`/`finalize` がそのまま使える）
4. 指摘内容は settings_snapshot か metadata 列に保存し、UIで開閉表示
5. SSEに `event: review`（status: reviewing / lgtm / revised）を追加して
   「🔍 レビュー中…」表示。初稿は普通に読み始められることが重要（待たせない）
6. 設定: レビューON/OFF・レビュアーのモデル・自動修正 or 指摘表示のみ、を
   `user_settings` に追加
7. テスト: レビュー指示文のパース（LGTM判定）、variant積み増しのフロー

## G. 小物

- **コスト表示**: `estimated_cost` 列は準備済み（現状null）。モデル別単価表を
  `src/lib/openai/pricing.ts` に置き、finalize 時に usage から計算して渡す。
  単価は変わるので「取得日」をコメントに残し、UI表示は「概算」と明記
- **メッセージ編集・再送信**: `user_messages.edit_of_message_id` /
  `resend_of_message_id` 列が予約済み。Dのブランチ機構とセットで設計するのが自然
- **Web検索**: `message_web_search_refs` テーブル準備済み。tools解禁が前提なので
  api-surface 台帳の tools 分類変更＋安全設計（外部アクセス）をオーナーと合意してから
- **音声入力**: コンポーザーのマイクボタンは無効化のまま存置してある。
  Web Speech API（クライアント）から始めるのが軽い

---

## オーナーの好みメモ（判断に迷ったらここ）

- 「全部の設定に触れたい」派。機能を間引くなら理由を明示して選択肢を残す
- 本物志向: モデルの人格を偽装する設計はNG（§7c参照）。話者の同一性を大事にする
- 遊び心と実益の両立を好む（ブランチ=実験ツールでもありオモチャでもある）
- 番号・参照など「性能が高くないモデルでも迷子にならない」配慮を評価する
- 確認するときは日本語で、推奨案つきの選択肢形式が答えやすい
