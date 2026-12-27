import { NextResponse } from "next/server";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { auth, jsonError, readJson, requireOrg, toInt } from "@/lib/api-helpers";
import { markRead } from "@/lib/notify";

export const dynamic = "force-dynamic";

/** GET — the signed-in staff member's own notifications in the current company. */
export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const mine = and(eq(notifications.organizationId, orgId), eq(notifications.userId, session.user.id));
    const [items, unread] = await Promise.all([
      db
        .select({ id: notifications.id, kind: notifications.kind, title: notifications.title, body: notifications.body, link: notifications.link, readAt: notifications.readAt, createdAt: notifications.createdAt })
        .from(notifications)
        .where(mine)
        .orderBy(desc(notifications.createdAt))
        .limit(40),
      db.select({ value: count() }).from(notifications).where(and(mine, isNull(notifications.readAt))),
    ]);
    return NextResponse.json({ notifications: items, unread: Number(unread[0]?.value ?? 0) });
  } catch (error) {
    return jsonError(error);
  }
}

/** POST { ids?: number[] } — mark some (or all) of your own notifications read. */
export async function POST(request: Request) {
  try {
    const session = await auth();
    requireOrg(session);
    const body = await readJson<{ ids?: unknown }>(request);
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => toInt(v, 0)).filter((v) => v > 0) : "all";
    await markRead({ userId: session.user.id }, ids);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
