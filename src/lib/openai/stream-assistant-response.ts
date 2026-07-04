import "server-only";

import type { ResponseInput } from "openai/resources/responses/responses";

import { createOpenAiClient } from "@/lib/openai/client";
import {
  composeResponseInstructions,
  type ResponseSettings,
} from "@/lib/openai/response-settings";
import type { ConversationMessage, Gpt4oApiModelId } from "@/types/chat";

export class AssistantStreamAbortedError extends Error {
  constructor() {
    super("Assistant response stream was aborted.");
  }
}

export class AssistantStreamFailedError extends Error {
  constructor() {
    super("Assistant response stream failed.");
  }
}

export type AssistantStreamResult = {
  contentRaw: string;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
};

type StreamAssistantResponseParams = {
  apiModelId: Gpt4oApiModelId;
  messages: ConversationMessage[];
  onDelta: (text: string) => void;
  responseSettings: ResponseSettings;
  signal: AbortSignal;
};

function toResponseInput(messages: ConversationMessage[]): ResponseInput {
  return messages.map((message) => ({
    role: message.role,
    content: message.contentRaw,
  }));
}

function isAbortError(error: unknown) {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error &&
      (error.name === "AbortError" || error.name === "APIUserAbortError"))
  );
}

// Streams one assistant response and forwards each text delta to onDelta.
// Throws AssistantStreamAbortedError when the caller's signal fires so the
// route can persist the partial text with status 'cancelled'.
export async function streamAssistantResponse({
  apiModelId,
  messages,
  onDelta,
  responseSettings,
  signal,
}: StreamAssistantResponseParams): Promise<AssistantStreamResult> {
  const client = createOpenAiClient();
  const startedAt = performance.now();
  const instructions = composeResponseInstructions(responseSettings);
  let contentRaw = "";
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let completed = false;

  try {
    const stream = await client.responses.create(
      {
        input: toResponseInput(messages),
        instructions,
        ...(responseSettings.maxOutputTokens === null
          ? {}
          : { max_output_tokens: responseSettings.maxOutputTokens }),
        model: apiModelId,
        store: false,
        stream: true,
        ...(responseSettings.temperature === null
          ? {}
          : { temperature: responseSettings.temperature }),
        tool_choice: "none",
        tools: [],
        ...(responseSettings.topP === null
          ? {}
          : { top_p: responseSettings.topP }),
      },
      { signal },
    );

    for await (const event of stream) {
      if (event.type === "response.output_text.delta") {
        contentRaw += event.delta;
        onDelta(event.delta);
      } else if (event.type === "response.completed") {
        completed = true;
        inputTokens = event.response.usage?.input_tokens ?? null;
        outputTokens = event.response.usage?.output_tokens ?? null;
      } else if (
        event.type === "response.failed" ||
        event.type === "response.incomplete" ||
        event.type === "error"
      ) {
        throw new AssistantStreamFailedError();
      }
    }
  } catch (error) {
    if (isAbortError(error) || signal.aborted) {
      const abortedError = new AssistantStreamAbortedError();

      throw Object.assign(abortedError, { partialContent: contentRaw });
    }

    throw error instanceof AssistantStreamFailedError
      ? error
      : new AssistantStreamFailedError();
  }

  if (!completed || !contentRaw.trim()) {
    throw new AssistantStreamFailedError();
  }

  return {
    contentRaw: contentRaw.trim(),
    inputTokens,
    outputTokens,
    latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
  };
}

export function getAbortedPartialContent(error: unknown) {
  if (error instanceof AssistantStreamAbortedError) {
    const partial = (error as { partialContent?: unknown }).partialContent;

    return typeof partial === "string" ? partial : "";
  }

  return null;
}
