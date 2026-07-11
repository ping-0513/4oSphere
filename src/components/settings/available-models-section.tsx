"use client";

import { LoaderCircle, RefreshCw, Search } from "lucide-react";
import { useState } from "react";

import {
  listAvailableModelsAction,
  type ListAvailableModelsState,
} from "@/app/chat/model-list-actions";
import { Button } from "@/components/ui/button";

const dateFormatter = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "medium",
  timeZone: "Asia/Tokyo",
});

// Live model catalog fetched from GET /v1/models on demand. Display-only:
// generation stays on the app's allowlist until a model is deliberately
// added (docs/ARCHITECTURE.md has the recipe).
export function AvailableModelsSection() {
  const [state, setState] = useState<ListAvailableModelsState | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");

  async function handleFetch() {
    setLoading(true);

    try {
      setState(await listAvailableModelsAction());
    } catch {
      setState({
        error: "モデル一覧を取得できませんでした。",
        fetchedAt: null,
        models: [],
      });
    } finally {
      setLoading(false);
    }
  }

  const normalizedQuery = query.trim().toLowerCase();
  const visibleModels = (state?.models ?? []).filter(
    (model) => !normalizedQuery || model.id.includes(normalizedQuery),
  );

  return (
    <section className="space-y-3 rounded-2xl border border-border/70 bg-card/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold leading-6">
            APIで利用可能なモデル一覧（自動取得）
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            OpenAI APIのモデルカタログ（GET /v1/models）をその場で取得します。
            これは情報表示のみで、チャット生成に使えるのは上の選択肢にある
            許可済みモデルだけです（会話履歴の整合性を守るため、追加は明示的な
            対応が必要です）。
          </p>
        </div>
        <Button
          className="h-9 rounded-xl"
          disabled={loading}
          onClick={() => void handleFetch()}
          size="sm"
          type="button"
          variant="outline"
        >
          {loading ? (
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <RefreshCw aria-hidden="true" className="size-4" />
          )}
          {state ? "再取得" : "一覧を取得"}
        </Button>
      </div>

      {state?.error ? (
        <p className="text-xs font-medium text-destructive" role="alert">
          {state.error}
        </p>
      ) : null}

      {state && !state.error ? (
        <>
          <div className="flex h-10 items-center gap-2 rounded-xl border border-input bg-background px-3">
            <Search
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
            <input
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="モデルIDで絞り込み（例: gpt-4o）"
              type="search"
              value={query}
            />
            <span className="shrink-0 text-xs text-muted-foreground">
              {visibleModels.length} / {state.models.length}件
            </span>
          </div>
          <ul className="message-scrollbar grid max-h-64 gap-1 overflow-y-auto pr-1">
            {visibleModels.map((model) => (
              <li
                className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/45 px-3 py-1.5 text-xs"
                key={model.id}
              >
                <span className="min-w-0 break-all font-mono text-foreground">
                  {model.id}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                  {dateFormatter.format(new Date(model.created * 1000))}
                  {model.usableInApp ? (
                    <span className="rounded-full border border-emerald-400/35 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                      このアプリで利用可
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {state.fetchedAt ? (
            <p className="text-xs text-muted-foreground">
              取得時刻: {new Date(state.fetchedAt).toLocaleString("ja-JP")}
              （1時間キャッシュ）
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
