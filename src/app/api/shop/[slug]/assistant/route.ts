import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { ApiError, clientIp, jsonError, rateLimit, readJson } from "@/lib/api-helpers";
import { aiConversation, aiFailure, finishAi, startAiForCompany, type AiMessage } from "@/lib/ai";
import { storefrontSystemPrompt, storefrontTools } from "@/lib/ai-storefront";
import { loadStorefront } from "@/lib/shop";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Params = { params: Promise<{ slug: string }> };

/** POST { messages: [{ role, text }] } — the AI helper on a company's website. */
export async function POST(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop) throw new ApiError("Not found.", 404, "not_found");
    if (!shop.aiHelper) throw new ApiError("The chat helper isn't available here.", 404, "not_found");
    const ip = clientIp(request);
    await rateLimit(`shop:ai:${ip}`, 20, 10 * 60_000);
    await rateLimit(`shop:ai-org:${shop.org.id}`, 300, 60 * 60_000);
    const body = await readJson<{ messages?: unknown }>(request);
    const messages = cleanHistory(body.messages);
    const contact = [shop.phone, shop.email].filter(Boolean).join(" or ");
    const [org] = await db.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, shop.org.id)).limit(1);
    const run = await startAiForCompany(shop.org.id, org?.plan ?? "free", "storefront");
    if (!run) {
      return NextResponse.json({ answer: `Sorry, our chat helper is resting for now.${contact ? ` Please contact us on ${contact}.` : ""}` });
    }
    const { tools, run: runTool } = storefrontTools(shop, ip);
    try {
      const { text } = await aiConversation(run, { system: storefrontSystemPrompt(shop), messages, tools, runTool, maxSteps: 5, maxTokens: 700 });
      return NextResponse.json({ answer: text || `Sorry, I couldn't answer that.${contact ? ` Please contact us on ${contact}.` : ""}` });
    } catch (error) {
      throw aiFailure(error);
    } finally {
      await finishAi(run);
    }
  } catch (error) {
    return jsonError(error);
  }
}

function cleanHistory(raw: unknown): AiMessage[] {
  if (!Array.isArray(raw) || !raw.length) throw new ApiError("Type a question first.", 422, "validation");
  const out: AiMessage[] = [];
  for (const m of raw.slice(-12)) {
    const role = (m as { role?: unknown })?.role === "assistant" ? "assistant" : "user";
    const text = String((m as { text?: unknown })?.text ?? "").trim().slice(0, 1000);
    if (!text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === role) prev.content = `${prev.content}\n\n${text}`;
    else if (out.length || role === "user") out.push({ role, content: text });
  }
  if (!out.length || out[out.length - 1].role !== "user") throw new ApiError("Type a question first.", 422, "validation");
  return out;
}
