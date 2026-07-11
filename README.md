# 4oSphere

4oSphere is a streaming AI chat web app (Next.js + Supabase + OpenAI
Responses API). It started as a GPT-4o-only edition; multi-provider support
is now on the roadmap. See `docs/ARCHITECTURE.md` for the current
architecture map, change recipes, and roadmap — it supersedes the older
`docs/PROJECT_SPEC.md` where they conflict.

## Phase 0 foundation

This repository currently contains the Next.js, TypeScript, Tailwind CSS,
component, linting, formatting, environment, Supabase Auth wiring, chat routing,
chat creation, chat list loading, chat rename and soft delete, user-message
persistence, non-streaming GPT-4o assistant responses, and the Phase 1 app
shell.

## Local setup

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Set these public Supabase values in `.env.local`:

```text
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is preferred. The legacy
`NEXT_PUBLIC_SUPABASE_ANON_KEY` remains supported as a fallback for existing
local environments.

Do not put Supabase service-role keys or private provider secrets in public
client environment variables.

Set the server-only OpenAI API key in `.env.local`:

```text
OPENAI_API_KEY=
```

Do not prefix the OpenAI API key with `NEXT_PUBLIC_`. It is read only by
server-side helpers and must not be exposed to browser code.

## Google OAuth setup

Google login also requires repo-external provider configuration:

- Enable the Google provider in the Supabase Dashboard.
- Create a Google Cloud OAuth web client and copy its client ID and client
  secret into the Supabase Google provider settings.
- Add the local callback URL to the Supabase redirect allow list:
  `http://localhost:3000/auth/callback`.
- After deployment, add the production callback URL as well:
  `https://<your-production-domain>/auth/callback`.

The app exchanges the OAuth callback code at `/auth/callback`, refreshes
Supabase Auth cookies through the Next.js proxy, and upserts the signed-in user
into the existing `profiles` table.

## Chat routing

Authenticated users can create chats from the sidebar. Each New chat action
creates a new `chats` row and redirects to `/chat/{chatId}`. The root `/` route
does not automatically open an existing chat.

Chat lists and direct chat loads only read rows where `deleted_at is null`.
Deleted chats are hidden from the list and direct deleted-chat URLs return the
same not-found behavior as missing or inaccessible chats.

Authenticated users can rename their own visible chats and soft-delete them
from the desktop sidebar or mobile drawer. Chat deletion only sets
`chats.deleted_at`; the app does not grant or use hard-delete operations.

The Phase 2E migration adds database checks that reject whitespace-only chat
titles and titles longer than 40 characters. It intentionally does not rewrite
existing data, so applying it can fail if existing rows violate those rules.

User messages are saved through the authenticated-only
`create_user_message_turn` RPC. The RPC uses `auth.uid()`, respects RLS, creates
the message turn and user message atomically, and updates the chat ordering
timestamp.

Assistant responses stream token-by-token. Send and regenerate share the
`POST /api/chat/stream` route handler, which authenticates the user, persists
the user message (for send), then calls the OpenAI Responses API with
`stream: true` and forwards `output_text` deltas to the browser as SSE events.
Persistence is two-phase through authenticated-only RPCs: `start_assistant_response`
inserts a `status='streaming'` variant and points the turn's active variant at
it, and `finalize_assistant_response` transitions the row to `completed`,
`cancelled`, or `failed` when the stream ends. OpenAI response storage stays
disabled with `store: false`; the Supabase database remains the conversation
source of truth.

The composer's send button becomes a stop button while streaming. Stopping
aborts the request; if any text has streamed, the partial response is saved
with `status='cancelled'` and rendered with a 「生成を停止しました」 badge, and
the turn can be regenerated. Rows left in `streaming` by a crashed server are
closed as `failed` (after 3 minutes) the next time a generation starts on that
turn, and the message list falls back to the newest visible variant when the
active pointer references an invisible one.

After the first user message and assistant response are saved, the server makes
a best-effort title-generation request with the fixed
`gpt-4o-2024-11-20` snapshot. It only updates a visible chat whose raw database
title is still `New chat`, so a manual rename is not overwritten. Generated
titles are rejected unless they are a single safe line of at most 40
characters. A title-generation failure does not fail the saved conversation.

Image retention is configurable per account in Settings: keep forever
(default), delete right after send, or auto-delete images older than N days
(1–365). The days mode runs as a best-effort cleanup from authenticated page
loads (Next.js `after()`), throttled to once per hour via a timestamp in the
settings payload — no cron is required. Every thumbnail also has a manual
delete button. Deleting an image removes the Storage object and soft-deletes
the attachments row; the message text is kept and the thumbnail becomes a
「削除済み」 placeholder. Regenerating a turn whose images were deleted falls
back to text-only input. The settings panel shows the current storage usage
(total bytes and image count).

Images can be attached to a message (up to 4). The browser downscales each
image to at most 2048px on the long edge and re-encodes it as WebP (JPEG
fallback, ~3 MB cap), stripping original metadata, then uploads it to the
private `chat-attachments` Storage bucket under `{userId}/{chatId}/{uuid}`.
Storage RLS restricts read/insert/delete to paths whose first folder equals
`auth.uid()`. The message and its attachment rows are persisted atomically via
the `create_user_message_turn_with_attachments` RPC, which re-validates the
path prefix, MIME type, and byte size. When calling OpenAI, the server
re-downloads each image with the user's own RLS-scoped client and inlines it
as a base64 `input_image` data URL — no storage URL is ever sent to OpenAI —
and regenerate sees the same images. Thumbnails in the message list use
short-lived signed URLs generated at page load; a deleted or missing object
degrades to a placeholder and text-only model input. A message body is still
required (image-only sends are not supported).

User edit, tools, and title-regeneration UI remain deferred.

Regeneration appends an `assistant_response_variants` row to the same turn and
atomically selects it; it does not create another user message or message
turn. Regeneration no longer requires a completed active response, so a
cancelled or failed attempt can be retried. Until branch/edit/resend support
exists, regenerate and variant switching are intentionally limited to the
latest visible turn.

The Settings > Model panel exposes, with plain-Japanese guidance (what it is /
what changes / when to use / recommendation / risk), every Responses API
parameter that is meaningful for the gpt-4o chat path and wires each one into
the actual request: the snapshot (`model`), `instructions` (developer +
custom-instruction composition), `temperature`, `top_p`, `max_output_tokens`
(per-snapshot ceiling: 4,096 for 4o-0513, 16,384 for 4o-0806/1120),
`truncation`, `text.format` (text / json_object / json_schema with a strict
schema editor; json_schema is shown disabled for 4o-0513), `service_tier`
(auto/default/priority; flex and scale are excluded as not offered for
gpt-4o), `prompt_cache_key`, `prompt_cache_retention`, `safety_identifier`,
and `metadata` (up to 16 pairs). Optional values start unset and are only sent
after the user explicitly sets them; otherwise the OpenAI API default applies.

Fixed values (`store:false`, `stream:true`, `tools:[]`, `tool_choice:'none'`,
`parallel_tool_calls` unused) are displayed as read-only rows with their
reasons, and API parameters that are intentionally not exposed
(`top_logprobs`, `background`, `previous_response_id`/`conversation`,
`reasoning.*`/`text.verbosity`, `prompt`, `include`/`stream_options`, `user`,
`moderation`/`context_management`, and the Chat-Completions-only sampling
penalties) are listed in the panel with the exact reason for each.

The settings panel also fetches the live model catalog from the OpenAI API
(GET /v1/models, cached for an hour) on demand, marking which models the
app's generation allowlist can use. And an automated drift check
(`src/lib/openai/api-surface.test.ts`) parses the installed openai SDK type
definitions and fails `npm run verify` whenever an SDK update introduces
Responses API parameters that have not yet been classified in the coverage
ledger (`src/lib/openai/api-surface.ts`), so new API options cannot be
silently missed.

Settings are stored per account in the `user_settings` table (single
versioned jsonb payload, one row per user, RLS-scoped, written via the
`save_user_settings` RPC) and load on every page view, so they survive
logout and apply across devices. The selected snapshot is persisted too.
The parameters used for a generated response are written to
`assistant_response_variants.settings_snapshot` with schema version 3. Title
generation keeps its fixed prompt and model and does not use these settings.
The panel also shows a Japanese summary of the applied settings used by the
next send or regenerate; it never displays API keys, instruction contents,
user-message contents, or conversation-history contents.

## Applying database migrations

The migrations in `supabase/migrations/` must be applied in filename order to
the Supabase project before deploying. Phase 4 adds three new migrations:

- `20260704090000_phase4a_streaming_assistant_response.sql` — streaming RPCs
- `20260704120000_phase4b_chat_image_attachments.sql` — `chat-attachments`
  bucket, storage policies, attachment RPC
- `20260704150000_phase4c_user_settings.sql` — `user_settings` table + RPC

Apply them with `supabase db push` (Supabase CLI) or by pasting each file into
the Dashboard SQL editor in order.

## Verification

```powershell
npm run lint
npm run typecheck
npm run test
npm run build
npm run verify
```

`npm run verify` runs lint, typecheck, and the vitest unit tests. Run
`npm run build` separately for production build verification. The unit tests
cover the settings validation/request mapping (`response-settings.test.ts`),
the persisted settings payload parsing (`user-settings.test.ts`), the SSE
stream protocol round-trip (`protocol.test.ts`), and the conversation read
path including the active-variant fallback and attachment joining
(`messages.test.ts`).

### 動作確認チェックリスト（要 OPENAI_API_KEY / Supabase 環境）

1. 送信すると回答が文字単位でストリーミング表示される。■ボタンで停止すると
   途中までの回答が「生成を停止しました」バッジ付きで保存され、リロード後も
   表示され、再生成できる。
2. 初回の送信後にチャットタイトルが自動生成される（手動リネーム済みの場合は
   上書きされない）。
3. 画像を添付して送信するとサムネイルが表示され、モデルが画像の内容に言及
   する。再生成でも画像の文脈が維持される。
4. 設定 > モデル で各パラメータ（temperature、text.format、service_tier、
   metadata など）を変更して保存すると、次の送信で生成された回答の
   `assistant_response_variants.settings_snapshot` に反映される。設定は
   ログアウト・別ブラウザでも維持される。不正値は日本語エラーになる。
5. 画像の保持設定: 「送信後すぐ削除」で送信すると回答完了後に画像が削除済み
   表示になる。「一定日数で自動削除」では期限切れ画像がページ再読込時に削除
   される（1時間スロットル）。サムネイルの削除ボタンで個別削除でき、本文は
   残る。設定画面の使用量表示が減少する。
