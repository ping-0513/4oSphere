// The single source of truth for how each Responses API create-parameter is
// handled by this app. The api-surface.test.ts drift check parses the
// installed openai SDK type definitions and fails when a parameter appears
// here without existing in the SDK, or exists in the SDK without being
// classified here — so an SDK update automatically surfaces new parameters
// that need a decision.

export type ApiParamHandling =
  // Editable from Settings and sent with the request when set.
  | "editable"
  // Deliberately not exposed; the reason lives in EXCLUDED_SETTINGS
  // (src/lib/openai/setting-help.ts).
  | "excluded"
  // Pinned to a fixed value by design; shown read-only in Settings.
  | "fixed"
  // Supported by the API but deferred; the reason lives in EXCLUDED_SETTINGS.
  | "deferred"
  // Constructed internally per request; not a user setting.
  | "internal";

export const RESPONSE_CREATE_PARAM_COVERAGE: Record<string, ApiParamHandling> =
  {
    background: "excluded",
    context_management: "excluded",
    conversation: "excluded",
    include: "excluded",
    input: "internal",
    instructions: "editable",
    max_output_tokens: "editable",
    metadata: "editable",
    model: "editable",
    moderation: "excluded",
    parallel_tool_calls: "fixed",
    previous_response_id: "excluded",
    prompt: "deferred",
    prompt_cache_key: "editable",
    prompt_cache_retention: "editable",
    reasoning: "excluded",
    safety_identifier: "editable",
    service_tier: "editable",
    store: "fixed",
    stream: "fixed",
    stream_options: "excluded",
    temperature: "editable",
    text: "editable",
    tool_choice: "fixed",
    tools: "fixed",
    top_logprobs: "deferred",
    top_p: "editable",
    truncation: "editable",
    user: "excluded",
  };
