import { NextResponse } from "next/server";
import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { currentSessionToken, destroyOtherSessions, hashSessionToken } from "@/lib/auth";
import { auth, jsonError } from "@/lib/api-helpers";
import { describeDevice, recentLoginEvents } from "@/lib/security-log";

export const dynamic = "force-dynamic";

/** The caller's active sessions and recent sign-in activity. */
export async function GET() {
  try {
    const session = await auth();
    const current = await currentSessionToken();
    const currentHash = current ? hashSessionToken(current) : "";
    const rows = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, session.user.id), gt(sessions.expiresAt, new Date())))
      .orderBy(desc(sessions.createdAt));
    return NextResponse.json({
      sessions: rows.map((s) => ({
        current: s.token === currentHash,
        device: describeDevice(s.userAgent),
        ip: s.ip,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
      })),
      events: await recentLoginEvents(session.user.id, 20),
    });
  } catch (error) {
    return jsonError(error);
  }
}

/** Signs out every other device. */
export async function DELETE() {
  try {
    const session = await auth();
    const current = await currentSessionToken();
    await destroyOtherSessions(session.user.id, current ?? undefined);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
