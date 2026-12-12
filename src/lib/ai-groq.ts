import "server-only";

import type Anthropic from "@anthropic-ai/sdk";

/**
 * Groq (console.groq.com) behind the same interface as Claude.
 *
 * The AI features are written against Claude's message format. This file
 * translates a request to Groq's OpenAI-style chat format and the answer
 * back, so the features don't need to know which provider runs them.
 *
 * Default model: qwen/qwen3.8-27b. On Groq it supports tool calls and
 * image input (receipt photos, product photos), and it's on the free plan.
 * Its "thinking" is switched off: faster, and fewer tokens against the
 * free plan's per-minute limit.
 */

// GROQ_BASE_URL: only for tests against a local stand-in server.
const ENDPOINT = `${(process.env.GROQ_BASE_URL?.trim() || "https://api.groq.com/openai/v1").replace(/\/$/, "")}/chat/completions`;
export const GROQ_DEFAULT_MODEL = "qwen/qwen3.8-27b";

type Params = {
  model: string;
  system: string;
  messages: Anthropic.Messages.MessageParam[];
  tools?: Anthropic.Messages.Tool[];
  forceTool?: string;
  maxTokens?: number;
};

type OpenAiPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };
type OpenAiMessage =
  | { role: "system" | "user"; content: string | OpenAiPart[] }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: {
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

export class GroqError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryAfter: number | null,
  ) {
    super(message);
  }
}

function toOpenAi(params: Params): OpenAiMessage[] {
  const out: OpenAiMessage[] = [{ role: "system", content: params.system }];
  for (const m of params.messages) {
    if (typeof m.content === "string") {
      out.push({ role: m.role, content: m.content } as OpenAiMessage);
      continue;
    }
    if (m.role === "assistant") {
      const text = m.content
        .map((b) => (b.type === "text" ? b.text : ""))
        .join("\n")
        .trim();
      const calls = m.content
        .filter(
          (b): b is Anthropic.Messages.ToolUseBlockParam =>
            b.type === "tool_use",
        )
        .map((b) => ({
          id: b.id,
          type: "function" as const,
          function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
        }));
      out.push({
        role: "assistant",
        content: text || null,
        ...(calls.length ? { tool_calls: calls } : {}),
      });
      continue;
    }
    // User turn: tool results become "tool" messages; text and images become one user message.
    const parts: OpenAiPart[] = [];
    for (const b of m.content) {
      if (b.type === "tool_result") {
        const content =
          typeof b.content === "string"
            ? b.content
            : (b.content ?? [])
                .map((c) => (c.type === "text" ? c.text : ""))
                .join("\n");
        out.push({
          role: "tool",
          tool_call_id: b.tool_use_id,
          content: b.is_error ? `Error: ${content}` : content,
        });
      } else if (b.type === "text") parts.push({ type: "text", text: b.text });
      else if (b.type === "image" && b.source.type === "base64")
        parts.push({
          type: "image_url",
          image_url: {
            url: `data:${b.source.media_type};base64,${b.source.data}`,
          },
        });
    }
    if (parts.length)
      out.push({
        role: "user",
        content:
          parts.length === 1 && parts[0]!.type === "text"
            ? parts[0]!.text
            : parts,
      });
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post(body: Record<string, unknown>) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.GROQ_API_KEY?.trim()}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(55_000),
  });
  const text = await res.text();
  if (!res.ok) {
    const retry = Number(res.headers.get("retry-after"));
    let message = text.slice(0, 300);
    try {
      message =
        (JSON.parse(text) as { error?: { message?: string } }).error?.message ??
        message;
    } catch {
      /* not JSON */
    }
    throw new GroqError(
      message,
      res.status,
      Number.isFinite(retry) && retry > 0 ? retry : null,
    );
  }
  return JSON.parse(text) as {
    choices: {
      message: {
        content: string | null;
        tool_calls?: {
          id: string;
          function: { name: string; arguments: string };
        }[];
      };
      finish_reason: string;
    }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
}

export async function groqCall(
  params: Params,
): Promise<Anthropic.Messages.Message> {
  const body: Record<string, unknown> = {
    model: params.model,
    messages: toOpenAi(params),
    max_completion_tokens: params.maxTokens ?? 1024,
    temperature: 0.3,
    ...(params.tools?.length
      ? {
          tools: params.tools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description ?? "",
              parameters: t.input_schema,
            },
          })),
          tool_choice: params.forceTool ? "required" : "auto",
        }
      : {}),
  };
  // Qwen: no visible thinking. (Other models reject these settings; then we send without them.)
  const reasoning = /qwen/i.test(params.model)
    ? { reasoning_effort: "none", reasoning_format: "hidden" }
    : {};

  let data: Awaited<ReturnType<typeof post>> | null = null;
  let useReasoning = Object.keys(reasoning).length > 0;
  let waited = false;
  for (let attempt = 0; attempt < 3 && !data; attempt++) {
    try {
      data = await post({ ...body, ...(useReasoning ? reasoning : {}) });
    } catch (error) {
      if (!(error instanceof GroqError)) throw error;
      if (
        error.status === 400 &&
        useReasoning &&
        /reasoning/i.test(error.message)
      ) {
        useReasoning = false;
        continue;
      }
      // Free plan: per-minute limit. Wait a little once if Groq says it's short.
      if (
        error.status === 429 &&
        !waited &&
        error.retryAfter !== null &&
        error.retryAfter <= 8
      ) {
        waited = true;
        await sleep(error.retryAfter * 1000 + 250);
        continue;
      }
      throw error;
    }
  }
  if (!data) throw new GroqError("No answer from Groq.", 502, null);

  const choice = data.choices?.[0];
  const content: Anthropic.Messages.ContentBlock[] = [];
  const text = (choice?.message?.content ?? "")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .trim();
  if (text)
    content.push({
      type: "text",
      text,
      citations: null,
    } as Anthropic.Messages.TextBlock);
  for (const call of choice?.message?.tool_calls ?? []) {
    let input: Record<string, unknown> = {};
    try {
      input = JSON.parse(call.function.arguments || "{}") as Record<
        string,
        unknown
      >;
    } catch {
      /* bad JSON from the model: call with no arguments */
    }
    content.push({
      type: "tool_use",
      id: call.id,
      name: call.function.name,
      input,
    } as Anthropic.Messages.ToolUseBlock);
  }
  const usedTools = content.some((b) => b.type === "tool_use");
  return {
    id: `groq_${Date.now()}`,
    type: "message",
    role: "assistant",
    model: params.model,
    content,
    stop_reason: usedTools
      ? "tool_use"
      : choice?.finish_reason === "length"
        ? "max_tokens"
        : "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: data.usage?.prompt_tokens ?? 0,
      output_tokens: data.usage?.completion_tokens ?? 0,
    },
  } as unknown as Anthropic.Messages.Message;
}
