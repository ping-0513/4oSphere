"use server";

import { getVerifiedUserId } from "@/lib/auth";
import { createOpenAiClient, hasOpenAiApiKey } from "@/lib/openai/client";
import { GPT_4O_MODEL_OPTIONS } from "@/lib/openai/models";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const LIST_ERROR = "モデル一覧を取得できませんでした。";
const CACHE_TTL_MS = 60 * 60 * 1000;

export type AvailableModel = {
  id: string;
  // Unix seconds when OpenAI published the model.
  created: number;
  // True when this app's generation allowlist can actually use it.
  usableInApp: boolean;
};

export type ListAvailableModelsState = {
  error: string | null;
  fetchedAt: string | null;
  models: AvailableModel[];
};

// Module-scope cache: the model catalog changes rarely and this avoids
// hitting the OpenAI API on every settings-panel open.
let cache: { fetchedAt: number; models: AvailableModel[] } | null = null;

// Fetches the live model catalog from the OpenAI API (GET /v1/models).
// Display-only: generation stays restricted to the app's allowlist until a
// model is deliberately added (see docs/ARCHITECTURE.md for the recipe).
export async function listAvailableModelsAction(): Promise<ListAvailableModelsState> {
  const supabase = await createSupabaseServerClient();
  const userId = await getVerifiedUserId(supabase);

  if (!userId) {
    return { error: "ログインが必要です。", fetchedAt: null, models: [] };
  }

  if (!hasOpenAiApiKey()) {
    return {
      error: "OpenAI APIが設定されていません。",
      fetchedAt: null,
      models: [],
    };
  }

  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return {
      error: null,
      fetchedAt: new Date(cache.fetchedAt).toISOString(),
      models: cache.models,
    };
  }

  try {
    const client = createOpenAiClient();
    const usableIds = new Set<string>(
      GPT_4O_MODEL_OPTIONS.map((option) => option.apiModelId),
    );
    const models: AvailableModel[] = [];

    for await (const model of client.models.list()) {
      models.push({
        id: model.id,
        created: model.created,
        usableInApp: usableIds.has(model.id),
      });
    }

    models.sort((left, right) => right.created - left.created);
    cache = { fetchedAt: Date.now(), models };

    return {
      error: null,
      fetchedAt: new Date(cache.fetchedAt).toISOString(),
      models,
    };
  } catch {
    return { error: LIST_ERROR, fetchedAt: null, models: [] };
  }
}
