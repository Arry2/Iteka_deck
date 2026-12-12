import { NextResponse } from "next/server";
import { ApiError, auth, jsonError, readJson, requireOrg } from "@/lib/api-helpers";
import { aiAllowance, aiConversation, aiFailure, finishAi, startAi, type AiMessage } from "@/lib/ai";
import { assistantSystemPrompt, assistantTools } from "@/lib/ai-assistant";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST { messages: [{ role: "user" | "assistant", text }] } — the business assistant. */
export async function POST(request: Request) {
  try {
    const session = await auth();
    requireOrg(session);
    const body = await readJson<{ messages?: unknown }>(request);
    const messages = cleanHistory(body.messages);
    const run = await startAi(session, "assistant");
    const { tools, run: runTool } = assistantTools(session);
    try {
      const { text, toolsUsed } = await aiConversation(run, {
        system: assistantSystemPrompt(session, tools.map((t) => t.name)),
        messages,
        tools,
        runTool,
        maxTokens: 1200,
      });
      return NextResponse.json({
        answer: text || "I couldn't find an answer to that.",
        toolsUsed,
        allowance: session.entitlements.isOwner ? null : await aiAllowance(run.orgId, session.entitlements.plan).then((a) => ({ ...a, used: a.used + 1, left: Math.max(0, a.left - 1) })),
      });
    } catch (error) {
      throw aiFailure(error);
    } finally {
      await finishAi(run);
    }
  } catch (error) {
    return jsonError(error);
  }
}

/** The chat so far, as sent by the page: plain text turns only, last one from the user. */
function cleanHistory(raw: unknown): AiMessage[] {
  if (!Array.isArray(raw) || !raw.length) throw new ApiError("Ask a question first.", 422, "validation");
  const turns = raw
    .slice(-16)
    .map((m) => ({ role: (m as { role?: unknown })?.role === "assistant" ? "assistant" : "user", text: String((m as { text?: unknown })?.text ?? "").trim().slice(0, 2000) }) as const)
    .filter((m) => m.text);
  // Claude needs user/assistant turns to alternate, starting with the user.
  const out: AiMessage[] = [];
  for (const t of turns) {
    const prev = out[out.length - 1];
    if (prev && prev.role === t.role) prev.content = `${prev.content}\n\n${t.text}`;
    else if (out.length || t.role === "user") out.push({ role: t.role, content: t.text });
  }
  if (!out.length || out[out.length - 1].role !== "user") throw new ApiError("Ask a question first.", 422, "validation");
  return out;
}
