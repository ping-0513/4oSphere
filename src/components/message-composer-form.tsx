"use client";

import { useState, type FormEvent } from "react";
import { LoaderCircle, Send, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  countMessageCharacters,
  MAX_USER_MESSAGE_CHARACTERS,
  validateUserMessageContent,
} from "@/lib/message-validation";

type MessageComposerFormProps = {
  busy: boolean;
  onSend: (content: string) => Promise<boolean>;
  onStop: () => void;
  streamError: string | null;
  streaming: boolean;
};

export function MessageComposerForm({
  busy,
  onSend,
  onStop,
  streamError,
  streaming,
}: MessageComposerFormProps) {
  const [content, setContent] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const characterCount = countMessageCharacters(content);
  const validationError = validateUserMessageContent(content);
  const liveValidationError =
    characterCount > MAX_USER_MESSAGE_CHARACTERS ? validationError : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (streaming) {
      onStop();
      return;
    }

    if (busy) {
      return;
    }

    const error = validateUserMessageContent(content);

    if (error) {
      setClientError(error);
      return;
    }

    setClientError(null);

    const accepted = await onSend(content);

    if (accepted) {
      setContent("");
    }
  }

  const displayedError = clientError ?? liveValidationError ?? streamError;

  return (
    <form onSubmit={handleSubmit}>
      <div className="rounded-3xl border border-input/80 bg-card/70 p-2 shadow-sm shadow-black/10 backdrop-blur focus-within:border-ring/70 focus-within:ring-2 focus-within:ring-ring/25">
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <label className="sr-only" htmlFor="message-composer">
              メッセージ
            </label>
            <textarea
              aria-describedby="message-composer-status"
              className="max-h-[220px] min-h-20 w-full resize-none overflow-y-auto rounded-2xl bg-transparent px-3 py-2 text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground"
              id="message-composer"
              onChange={(event) => {
                setContent(event.target.value);
                setClientError(null);
              }}
              placeholder="メッセージを入力..."
              rows={2}
              value={content}
            />
          </div>
          <Button
            aria-label={
              streaming
                ? "生成を停止"
                : busy
                  ? "メッセージを送信中"
                  : "メッセージを送信"
            }
            className="mb-1 shrink-0 rounded-2xl"
            disabled={!streaming && (busy || Boolean(validationError))}
            size="icon"
            title={streaming ? "生成を停止" : "メッセージを送信"}
            type="submit"
            variant={streaming ? "outline" : "default"}
          >
            {streaming ? (
              <Square aria-hidden="true" className="size-4 fill-current" />
            ) : busy ? (
              <LoaderCircle
                aria-hidden="true"
                className="size-4 animate-spin"
              />
            ) : (
              <Send aria-hidden="true" className="size-4" />
            )}
          </Button>
        </div>
        <div
          className="flex items-start justify-between gap-3 px-3 pb-1 text-xs leading-5"
          id="message-composer-status"
        >
          <p
            className={
              displayedError ? "text-destructive" : "text-muted-foreground"
            }
            role={displayedError ? "alert" : undefined}
          >
            {displayedError ??
              (streaming
                ? "生成中です。■ボタンで停止できます。"
                : "選択中の4oスナップショットで応答を生成します。")}
          </p>
          <span
            className={
              characterCount > MAX_USER_MESSAGE_CHARACTERS
                ? "shrink-0 text-destructive"
                : "shrink-0 text-muted-foreground"
            }
          >
            {characterCount.toLocaleString()} /{" "}
            {MAX_USER_MESSAGE_CHARACTERS.toLocaleString()}
          </span>
        </div>
      </div>
    </form>
  );
}
