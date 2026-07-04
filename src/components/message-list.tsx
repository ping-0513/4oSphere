"use client";

import { LoaderCircle, RefreshCw, Square } from "lucide-react";
import { useEffect, useRef } from "react";

import { createChatAction } from "@/app/chat/actions";
import { AssistantMessageActions } from "@/components/assistant-message-actions";
import { AttachmentThumbnail } from "@/components/attachment-thumbnail";
import { MarkdownMessage } from "@/components/markdown-message";
import { NewChatForm } from "@/components/new-chat-submit-button";
import { Button } from "@/components/ui/button";
import type { ChatStreamState } from "@/lib/chat-stream/use-chat-stream";
import { cn } from "@/lib/utils";
import type { CurrentChat, PersistedChatMessage } from "@/types/chat";

type MessageListProps = {
  currentChat: CurrentChat | null;
  messages: PersistedChatMessage[];
  onRegenerate: (turnId: string) => void;
  stream: ChatStreamState;
};

const timestampFormatter = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Tokyo",
});

function CancelledBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
      <Square aria-hidden="true" className="size-2.5 fill-current" />
      生成を停止しました
    </span>
  );
}

export function MessageList({
  currentChat,
  messages,
  onRegenerate,
  stream,
}: MessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const streamActive = stream.phase !== "idle";
  const autoScrollKey = `${messages.length}:${stream.partialText.length}:${stream.phase}`;

  useEffect(() => {
    const container = scrollContainerRef.current;

    if (!container) {
      return;
    }

    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;

    // Keep following the stream only while the user is already near the
    // bottom, so scrolling up to read earlier turns is not hijacked.
    if (distanceFromBottom < 160 || stream.phase === "starting") {
      container.scrollTop = container.scrollHeight;
    }
  }, [autoScrollKey, stream.phase]);

  if (!currentChat) {
    return (
      <MessageEmptyState
        description="新しいチャットを作成するか、サイドバーから選択してください。"
        showCreateChat
        title="チャットが選択されていません"
      />
    );
  }

  if (!messages.length && !streamActive) {
    return (
      <MessageEmptyState
        description="最初のユーザーメッセージを入力してください。"
        title="このチャットにはまだメッセージがありません"
      />
    );
  }

  // While a regenerate streams, the turn's previous response is visually
  // replaced by the streaming bubble appended below.
  const visibleMessages =
    streamActive && stream.mode === "regenerate" && stream.turnId
      ? messages.filter(
          (message) =>
            !(
              message.role === "assistant" && message.turnId === stream.turnId
            ),
        )
      : messages;
  // Safeguard against one duplicated frame between router.refresh() landing
  // and the reconcile effect clearing the overlay.
  const showLocalUserMessage =
    streamActive &&
    stream.mode === "send" &&
    stream.localUserMessage !== null &&
    !(
      stream.userMessageId &&
      messages.some((message) => message.id === stream.userMessageId)
    );
  const showStreamingBubble =
    streamActive &&
    !(
      stream.variantId &&
      messages.some(
        (message) =>
          message.role === "assistant" && message.id === stream.variantId,
      )
    );
  const lastMessage = visibleMessages[visibleMessages.length - 1];
  const showInterruptedRetry =
    !streamActive && lastMessage?.role === "user" && Boolean(lastMessage);

  return (
    <div
      aria-label="メッセージ一覧"
      className="message-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-8"
      ref={scrollContainerRef}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-6">
        {visibleMessages.map((message) => (
          <article
            className={cn(
              "w-fit max-w-[88%] md:max-w-[78%]",
              message.role === "user" && "ml-auto max-w-[78%] md:max-w-[70%]",
            )}
            key={message.id}
          >
            {message.role === "user" && message.attachments.length ? (
              <div className="mb-1.5 flex flex-wrap justify-end gap-2">
                {message.attachments.map((attachment) => (
                  <AttachmentThumbnail
                    attachment={attachment}
                    key={attachment.id}
                  />
                ))}
              </div>
            ) : null}
            <div
              className={cn(
                "rounded-3xl border px-4 py-3 shadow-sm backdrop-blur",
                message.role === "user"
                  ? "border-primary/20 bg-primary/78 text-primary-foreground shadow-primary/10"
                  : "border-border/70 bg-card/75 text-card-foreground shadow-black/10",
              )}
            >
              <div className="text-sm leading-6">
                <MarkdownMessage content={message.contentRaw} />
              </div>
            </div>
            <div
              className={cn(
                "mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground",
                message.role === "user" && "justify-end text-right",
              )}
            >
              <span>
                {timestampFormatter.format(new Date(message.createdAt))}
              </span>
              {message.role === "assistant" ? (
                <>
                  <span>{message.apiModelId}</span>
                  {message.inputTokens !== null &&
                  message.outputTokens !== null ? (
                    <span>
                      {message.inputTokens.toLocaleString()} in /{" "}
                      {message.outputTokens.toLocaleString()} out
                    </span>
                  ) : null}
                  {message.latencyMs !== null ? (
                    <span>{message.latencyMs.toLocaleString()} ms</span>
                  ) : null}
                  {message.status === "cancelled" ? <CancelledBadge /> : null}
                </>
              ) : null}
            </div>
            {message.role === "assistant" && message.isLatestTurn ? (
              <AssistantMessageActions
                activeVariantId={message.id}
                disabled={streamActive}
                onRegenerate={onRegenerate}
                turnId={message.turnId}
                variants={message.variants}
              />
            ) : null}
          </article>
        ))}
        {showLocalUserMessage ? (
          <article className="ml-auto w-fit max-w-[78%] md:max-w-[70%]">
            {stream.localImagePreviews.length ? (
              <div className="mb-1.5 flex flex-wrap justify-end gap-2">
                {stream.localImagePreviews.map((previewUrl) => (
                  // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                  <img
                    alt="送信中の画像"
                    className="max-h-48 max-w-full rounded-2xl border border-border/50 object-cover"
                    key={previewUrl}
                    src={previewUrl}
                  />
                ))}
              </div>
            ) : null}
            <div className="rounded-3xl border border-primary/20 bg-primary/78 px-4 py-3 text-primary-foreground shadow-sm shadow-primary/10 backdrop-blur">
              <div className="whitespace-pre-wrap text-sm leading-6">
                {stream.localUserMessage}
              </div>
            </div>
          </article>
        ) : null}
        {showStreamingBubble ? (
          <article className="w-fit max-w-[88%] md:max-w-[78%]">
            <div className="rounded-3xl border border-border/70 bg-card/75 px-4 py-3 text-card-foreground shadow-sm shadow-black/10 backdrop-blur">
              {stream.partialText ? (
                <div className="text-sm leading-6">
                  <MarkdownMessage content={stream.partialText} />
                </div>
              ) : (
                <div className="flex items-center gap-2 text-sm leading-6 text-muted-foreground">
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 animate-spin"
                  />
                  {stream.phase === "starting" ? "送信中..." : "生成中..."}
                </div>
              )}
            </div>
          </article>
        ) : null}
        {showInterruptedRetry && lastMessage ? (
          <div className="flex items-center gap-2">
            <p className="text-xs leading-5 text-muted-foreground">
              この送信にはまだ回答がありません。
            </p>
            <Button
              className="h-8 rounded-xl px-2.5"
              onClick={() => onRegenerate(lastMessage.turnId)}
              size="sm"
              type="button"
              variant="outline"
            >
              <RefreshCw aria-hidden="true" className="size-4" />
              回答を生成
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

type MessageEmptyStateProps = {
  description: string;
  showCreateChat?: boolean;
  title: string;
};

function MessageEmptyState({
  description,
  showCreateChat = false,
  title,
}: MessageEmptyStateProps) {
  return (
    <div
      aria-label="メッセージ一覧"
      className="message-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-8"
    >
      <div className="mx-auto grid h-full w-full max-w-3xl place-items-center">
        <div className="w-full max-w-sm text-center">
          <h1 className="text-xl font-semibold leading-8">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {description}
          </p>
          {showCreateChat ? (
            <NewChatForm
              action={createChatAction}
              buttonClassName="mx-auto mt-5 w-auto justify-center px-5"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
