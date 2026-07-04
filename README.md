# 4oSphere

4oSphere is the GPT-4o-only edition of the web chat app described in
`docs/PROJECT_SPEC.md`.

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

## Verification

```powershell
npm run lint
npm run typecheck
npm run build
npm run verify
```

`npm run verify` runs the minimal lint and typecheck gate. Run
`npm run build` separately for production build verification.
