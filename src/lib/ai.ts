import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiUsage, organizations } from "@/db/schema";
import { ApiError, rateLimit, startOfMonthUtc } from "@/lib/api-helpers";
import type { SessionContext } from "@/lib/auth";
import { asPlanId, PLANS, type PlanId } from "@/lib/plans";
import { GROQ_DEFAULT_MODEL, groqCall } from "@/lib/ai-groq";

/**
 * AI features. Two providers, same features:
 *
 *   GROQ_API_KEY       Groq (console.groq.com), has a free plan. Default model qwen/qwen3.8-27b
 *   ANTHROPIC_API_KEY  Claude (console.anthropic.com), paid. Default model claude-haiku-5-5
 *   AI_PROVIDER        optional: "groq" or "anthropic" when both keys are set (default: Claude)
 *   AI_MODEL           optional: another model of the chosen provider
 *   AI_FAKE=1          tests only: canned answers, no key, no network. Ignored on the live site.
 *
 * Only Pro and Business companies get them, with a monthly allowance per plan
 * (PLANS[plan].limits.aiPerMonth). One question, one receipt check, one written
 * description or one website-chat answer counts as one use, however many
 * steps it takes behind the scenes. Every use is logged in `ai_usage` with its
 * token count, so the platform owner can see the cost.
 *
 * Safety: the AI never gets database access. It can only call the read-only
 * functions each feature hands it, and those functions filter by the
 * company's id from the session (or the website's own company), so it can't
 * see other companies' data however the question is worded.
 */

export type AiFeature = "assistant" | "proof" | "writer" | "storefront";

export type AiProviderName = "anthropic" | "groq" | "fake";

export function aiProvider(): AiProviderName | null {
  const anthropicKey = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const groqKey = Boolean(process.env.GROQ_API_KEY?.trim());
  const wanted = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (wanted === "groq" && groqKey) return "groq";
  if (wanted === "anthropic" && anthropicKey) return "anthropic";
  if (anthropicKey) return "anthropic";
  if (groqKey) return "groq";
  // Test answers never run on the live site, even if AI_FAKE is set there by mistake.
  if (
    process.env.AI_FAKE?.trim() === "1" &&
    process.env.VERCEL_ENV !== "production"
  )
    return "fake";
  return null;
}

export function aiModel() {
  const provider = aiProvider();
  if (provider === "fake") return "fake";
  return (
    process.env.AI_MODEL?.trim() ||
    (provider === "groq" ? GROQ_DEFAULT_MODEL : "claude-haiku-5-5")
  );
}

/** Groq's free plan allows only a few thousand tokens a minute: keep requests small. */
const lean = () => aiProvider() === "groq";

export const aiEnabled = () => aiProvider() !== null;

let client: Anthropic | null = null;
function anthropic() {
  client ??= new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY?.trim(),
    maxRetries: 2,
    timeout: 60_000,
  });
  return client;
}

/** One AI use in progress: who pays for it and the tokens it has used. */
export type AiRun = {
  orgId: number;
  userId: number | null;
  feature: AiFeature;
  inputTokens: number;
  outputTokens: number;
};

/** AI uses this month for a company. */
export async function aiUsedThisMonth(orgId: number) {
  const [row] = await db
    .select({ value: count() })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.organizationId, orgId),
        gte(aiUsage.createdAt, startOfMonthUtc()),
      ),
    );
  return Number(row?.value ?? 0);
}

export async function aiAllowance(orgId: number, plan: PlanId) {
  const limit = PLANS[plan].limits.aiPerMonth;
  const used = await aiUsedThisMonth(orgId);
  return { used, limit, left: Math.max(0, limit - used) };
}

const OFF_MESSAGE =
  "AI isn't switched on for Itekadeck yet. The platform owner needs to add an AI key.";

/** Checks plan, monthly allowance and speed limit for a signed-in user. */
export async function startAi(
  session: SessionContext,
  feature: AiFeature,
): Promise<AiRun> {
  if (!aiEnabled()) throw new ApiError(OFF_MESSAGE, 503, "ai_off");
  const orgId = session.org?.id ?? 0;
  if (!orgId)
    throw new ApiError(
      "You are not a member of any organisation yet.",
      403,
      "no_org",
    );
  const owner = session.entitlements.isOwner;
  if (!owner && !session.entitlements.modules.ai) {
    throw new ApiError(
      `AI features come with the Pro and Business plans. You're on ${session.entitlements.planName}. Upgrade to use them.`,
      402,
      "plan_upgrade",
    );
  }
  if (!owner) {
    const { used, limit } = await aiAllowance(orgId, session.entitlements.plan);
    if (used >= limit) {
      throw new ApiError(
        `Your company has used all ${limit.toLocaleString("en-US")} AI answers for this month. They start again on the 1st.`,
        429,
        "ai_limit",
      );
    }
  }
  await rateLimit(`ai:user:${session.user.id}`, 40, 10 * 60_000);
  return {
    orgId,
    userId: session.user.id,
    feature,
    inputTokens: 0,
    outputTokens: 0,
  };
}

/** The same checks for a company's public website (no signed-in user). */
export async function startAiForCompany(
  orgId: number,
  planRaw: string,
  feature: AiFeature,
): Promise<AiRun | null> {
  if (!aiEnabled()) return null;
  const plan = asPlanId(planRaw);
  if (!PLANS[plan].modules.ai) return null;
  const { used, limit } = await aiAllowance(orgId, plan);
  if (used >= limit) return null;
  return { orgId, userId: null, feature, inputTokens: 0, outputTokens: 0 };
}

/** Logs one finished use (also after an error, so tokens are never lost). */
export async function finishAi(run: AiRun) {
  // Stopped before reaching the AI (nothing to read, bad input): not a use.
  if (!run.inputTokens && !run.outputTokens) return;
  await db.insert(aiUsage).values({
    organizationId: run.orgId,
    feature: run.feature,
    userId: run.userId,
    model: aiModel(),
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
  });
}

export type AiTool = Anthropic.Messages.Tool;
export type AiMessage = Anthropic.Messages.MessageParam;
export type AiContent = Anthropic.Messages.ContentBlockParam;

type AskParams = {
  system: string;
  messages: AiMessage[];
  tools?: AiTool[];
  /** Force this tool (structured answers). */
  forceTool?: string;
  maxTokens?: number;
};

/** One call to the AI (Claude or Groq). Adds the tokens used to the run. */
export async function aiCall(
  run: AiRun,
  params: AskParams,
): Promise<Anthropic.Messages.Message> {
  const provider = aiProvider();
  const message =
    provider === "fake"
      ? fakeCall(params)
      : provider === "groq"
        ? await groqCall({ model: aiModel(), ...params })
        : await anthropic().messages.create({
            model: aiModel(),
            max_tokens: params.maxTokens ?? 1024,
            system: params.system,
            messages: params.messages,
            ...(params.tools?.length ? { tools: params.tools } : {}),
            ...(params.forceTool
              ? {
                  tool_choice: {
                    type: "tool" as const,
                    name: params.forceTool,
                  },
                }
              : {}),
          });
  run.inputTokens += message.usage?.input_tokens ?? 0;
  run.outputTokens += message.usage?.output_tokens ?? 0;
  return message;
}

export type ToolRunner = (
  name: string,
  input: Record<string, unknown>,
) => Promise<unknown>;

/**
 * Lets Claude call the given read-only tools until it has an answer.
 * Returns the final text. At most `maxSteps` rounds.
 */
export async function aiConversation(
  run: AiRun,
  params: {
    system: string;
    messages: AiMessage[];
    tools: AiTool[];
    runTool: ToolRunner;
    maxSteps?: number;
    maxTokens?: number;
  },
): Promise<{ text: string; toolsUsed: string[] }> {
  const messages = [...params.messages];
  const toolsUsed: string[] = [];
  const maxSteps = Math.min(params.maxSteps ?? 6, lean() ? 4 : 6);
  for (let step = 0; step < maxSteps; step++) {
    const last = step === maxSteps - 1;
    const reply = await aiCall(run, {
      system: params.system,
      messages,
      tools: last ? undefined : params.tools,
      maxTokens: params.maxTokens,
    });
    const calls = reply.content.filter(
      (b): b is Anthropic.Messages.ToolUseBlock => b.type === "tool_use",
    );
    if (!calls.length || reply.stop_reason !== "tool_use") {
      return { text: textOf(reply), toolsUsed };
    }
    messages.push({ role: "assistant", content: reply.content as AiContent[] });
    const results: Anthropic.Messages.ToolResultBlockParam[] = [];
    for (const call of calls) {
      toolsUsed.push(call.name);
      let content: string;
      let isError = false;
      try {
        const out = await params.runTool(
          call.name,
          (call.input ?? {}) as Record<string, unknown>,
        );
        content = JSON.stringify(out ?? null).slice(0, lean() ? 5_000 : 24_000);
      } catch (error) {
        isError = true;
        content =
          error instanceof ApiError ? error.message : "That lookup failed.";
        if (!(error instanceof ApiError))
          console.error("[ai] tool", call.name, error);
      }
      results.push({
        type: "tool_result",
        tool_use_id: call.id,
        content,
        ...(isError ? { is_error: true } : {}),
      });
    }
    messages.push({ role: "user", content: results });
  }
  return {
    text: "Sorry, that took too many steps. Please ask in a simpler way.",
    toolsUsed,
  };
}

export function textOf(message: Anthropic.Messages.Message) {
  return message.content
    .filter((b): b is Anthropic.Messages.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

export function toolInputOf(
  message: Anthropic.Messages.Message,
  name: string,
): Record<string, unknown> | null {
  const block = message.content.find(
    (b): b is Anthropic.Messages.ToolUseBlock =>
      b.type === "tool_use" && b.name === name,
  );
  return block ? ((block.input ?? {}) as Record<string, unknown>) : null;
}

/** A stored photo (base64) as an image block for Claude. */
export function imageBlock(mime: string, base64: string): AiContent | null {
  const type = (
    {
      "image/jpeg": "image/jpeg",
      "image/png": "image/png",
      "image/webp": "image/webp",
      "image/gif": "image/gif",
    } as const
  )[mime as "image/png"];
  if (!type) return null;
  return {
    type: "image",
    source: { type: "base64", media_type: type, data: base64 },
  };
}

/** Friendly message when Claude itself fails (bad key, outage, overload). */
export function aiFailure(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const status = (error as { status?: number })?.status;
  console.error(
    "[ai]",
    status ?? "",
    error instanceof Error ? error.message : error,
  );
  const keyName =
    aiProvider() === "groq" ? "GROQ_API_KEY" : "ANTHROPIC_API_KEY";
  if (status === 401 || status === 403)
    return new ApiError(
      `The AI key isn't valid. The platform owner needs to check ${keyName}.`,
      503,
      "ai_key",
    );
  if (status === 429 || status === 529 || status === 503)
    return new ApiError(
      aiProvider() === "groq"
        ? "The AI has reached its limit for now (free plan). Try again in a minute, or tomorrow if it keeps saying this."
        : "The AI is busy right now. Try again in a minute.",
      503,
      "ai_busy",
    );
  return new ApiError(
    "The AI couldn't answer just now. Try again in a moment.",
    503,
    "ai_error",
  );
}

/* ------------------------------------------------------------------ */
/* Fake provider for automated tests (AI_FAKE=1)                       */
/* ------------------------------------------------------------------ */

let fakeId = 0;
function fakeMessage(
  content: Anthropic.Messages.ContentBlock[],
  stop: Anthropic.Messages.StopReason,
): Anthropic.Messages.Message {
  return {
    id: `fake_${++fakeId}`,
    type: "message",
    role: "assistant",
    model: "fake",
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
  } as unknown as Anthropic.Messages.Message;
}

function lastUserText(messages: AiMessage[]) {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return "";
  if (typeof last.content === "string") return last.content;
  return last.content.map((b) => (b.type === "text" ? b.text : "")).join(" ");
}

/** Picks a tool by keyword so tests exercise the real lookups. */
function fakeCall(params: AskParams): Anthropic.Messages.Message {
  const last = params.messages[params.messages.length - 1];
  const textBlock = (text: string) =>
    ({ type: "text", text, citations: null }) as Anthropic.Messages.TextBlock;
  const toolBlock = (name: string, input: Record<string, unknown>) =>
    ({
      type: "tool_use",
      id: `toolu_fake_${++fakeId}`,
      name,
      input,
    }) as Anthropic.Messages.ToolUseBlock;

  if (params.forceTool) {
    const all = params.messages
      .map((m) =>
        typeof m.content === "string"
          ? m.content
          : m.content.map((b) => (b.type === "text" ? b.text : "")).join(" "),
      )
      .join(" ");
    const field = (label: string) =>
      all.match(new RegExp(`${label}:\\s*([^\\n]+)`, "i"))?.[1]?.trim() ?? "";
    if (params.forceTool === "receipt_reading") {
      const amount = all
        .match(/(?:RWF|FRW|USD|\$)\s?([\d,]+(?:\.\d+)?)/i)?.[1]
        ?.replace(/,/g, "");
      const id = all.match(
        /(?:transaction id|txn id|financial transaction id|ref(?:erence)?)[:\s]+([A-Z0-9]{6,})/i,
      )?.[1];
      return fakeMessage(
        [
          toolBlock("receipt_reading", {
            readable: Boolean(amount || id),
            amount: amount ? Number(amount) : null,
            currency: null,
            transaction_id: id ?? null,
            paid_at: null,
            payer_name: null,
            recipient: null,
            notes: "Fake reading for tests.",
          }),
        ],
        "tool_use",
      );
    }
    if (params.forceTool === "description") {
      const name = field("Name") || "this item";
      return fakeMessage(
        [
          toolBlock("description", {
            description: `${name}: a dependable choice, ready when you are. (fake)`,
          }),
        ],
        "tool_use",
      );
    }
    return fakeMessage([toolBlock(params.forceTool, {})], "tool_use");
  }

  const isToolResult =
    last &&
    last.role === "user" &&
    Array.isArray(last.content) &&
    last.content.some((b) => b.type === "tool_result");
  if (isToolResult && Array.isArray(last.content)) {
    const out = last.content
      .map((b) =>
        b.type === "tool_result"
          ? typeof b.content === "string"
            ? b.content
            : ""
          : "",
      )
      .join(" ")
      .slice(0, 600);
    return fakeMessage([textBlock(`Here is what I found: ${out}`)], "end_turn");
  }
  const question = lastUserText(params.messages).toLowerCase();
  const tools = params.tools ?? [];
  const rules: [RegExp, string, Record<string, unknown>][] = [
    [
      /low stock|running (?:out|low)|restock/,
      "stock_status",
      { filter: "low" },
    ],
    [/owe|unpaid|balance|debt/, "unpaid_balances", {}],
    [/best|top|most sold/, "top_products", { period: "this_month" }],
    [
      /vehicle|car|fleet|hire|available/,
      tools.some((t) => t.name === "fleet_status")
        ? "fleet_status"
        : "list_vehicles",
      {},
    ],
    [
      /track|order status|my order/,
      "track_order",
      {
        reference: question.match(/\b(?:so|inv|bk|ord|web)-[\w-]+/i)?.[0] ?? "",
        phone: question.match(/\+?\d{9,}/)?.[0] ?? "",
      },
    ],
    [
      /product|price|sell|stock|have/,
      tools.some((t) => t.name === "search_products")
        ? "search_products"
        : "find_products",
      { query: "" },
    ],
    [
      /sale|revenue|sold|money|today|week|month/,
      "sales_summary",
      { period: "this_month" },
    ],
  ];
  for (const [re, name, input] of rules) {
    if (re.test(question) && tools.some((t) => t.name === name))
      return fakeMessage([toolBlock(name, input)], "tool_use");
  }
  return fakeMessage(
    [
      textBlock(
        "Hello! (fake AI) Ask me about your sales, stock, customers or hires.",
      ),
    ],
    "end_turn",
  );
}

/** Platform owner's view: AI use this month across all companies, and an estimated cost. */
export async function aiPlatformUsage() {
  const since = startOfMonthUtc();
  const rows = await db
    .select({
      orgId: aiUsage.organizationId,
      name: organizations.name,
      uses: sql<number>`count(*)`,
      input: sql<number>`coalesce(sum(${aiUsage.inputTokens}), 0)`,
      output: sql<number>`coalesce(sum(${aiUsage.outputTokens}), 0)`,
    })
    .from(aiUsage)
    .leftJoin(organizations, eq(organizations.id, aiUsage.organizationId))
    .where(gte(aiUsage.createdAt, since))
    .groupBy(aiUsage.organizationId, organizations.name)
    .orderBy(desc(sql`count(*)`));
  const uses = rows.reduce((s, r) => s + Number(r.uses), 0);
  const input = rows.reduce((s, r) => s + Number(r.input), 0);
  const output = rows.reduce((s, r) => s + Number(r.output), 0);
  // Published prices for the default Claude model (USD per million tokens); Groq free plan costs nothing; others: tokens only.
  const model = aiModel();
  const provider = aiProvider();
  const price =
    provider === "groq"
      ? { input: 0, output: 0 }
      : model === "claude-haiku-5-5"
        ? { input: 0.1, output: 0.5 }
        : null;
  return {
    enabled: aiEnabled(),
    provider,
    model,
    uses,
    inputTokens: input,
    outputTokens: output,
    estimatedUsd: price
      ? Math.round(
          ((input / 1e6) * price.input + (output / 1e6) * price.output) * 100,
        ) / 100
      : null,
    topCompanies: rows
      .slice(0, 5)
      .map((r) => ({ name: r.name ?? `#${r.orgId}`, uses: Number(r.uses) })),
  };
}
