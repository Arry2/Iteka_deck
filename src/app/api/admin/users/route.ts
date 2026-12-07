import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { ApiError, assertOwner, auth, jsonError, readJson, toInt } from "@/lib/api-helpers";
import { getPlatformUsers } from "@/lib/queries";
import { deleteUser, planUserDeletion } from "@/lib/owner-actions";

export const dynamic = "force-dynamic";

/** Platform owner: every account on the platform. */
export async function GET() {
  try {
    const session = await auth();
    assertOwner(session);
    return NextResponse.json({ users: await getPlatformUsers() });
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * Platform owner: suspend / reactivate an account, or change its PLATFORM
 * role (user | owner). Plans belong to organisations — change those from the
 * organisation list instead.
 */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    assertOwner(session);
    const body = await readJson<{ userId?: number | string; isBlocked?: boolean; role?: string }>(request);
    const userId = toInt(body.userId, 0);
    if (userId <= 0) throw new ApiError("Invalid user id.", 400, "bad_request");
    if (userId === session.user.id) throw new ApiError("You can't change your own account here.", 400, "validation");

    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (!target) throw new ApiError("User not found.", 404, "not_found");

    const patch: Partial<typeof users.$inferInsert> = {};
    if (typeof body.isBlocked === "boolean") patch.isBlocked = body.isBlocked;
    if (body.role === "owner" || body.role === "user") patch.role = body.role;
    if (Object.keys(patch).length === 0) throw new ApiError("Nothing to update.", 422, "validation");

    await db.update(users).set(patch).where(eq(users.id, userId));
    // A suspended account is signed out everywhere immediately.
    if (patch.isBlocked) await db.delete(sessions).where(eq(sessions.userId, userId));

    return NextResponse.json({ ok: true, ...patch });
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * Platform owner: delete an account for good. Without `confirm: true` it only
 * returns what would happen (companies deleted with it, companies handed over).
 */
export async function DELETE(request: Request) {
  try {
    const session = await auth();
    assertOwner(session);
    const body = await readJson<{ userId?: number | string; confirm?: boolean }>(request);
    const userId = toInt(body.userId, 0);
    if (userId <= 0) throw new ApiError("Invalid user id.", 400, "bad_request");
    if (body.confirm !== true) {
      const { orgIdsToDelete: _ids, handovers: _h, ...preview } = await planUserDeletion(userId, session.user.id);
      void _ids;
      void _h;
      return NextResponse.json({ ok: true, preview });
    }
    return NextResponse.json({ ok: true, deleted: await deleteUser(userId, session.user.id) });
  } catch (error) {
    return jsonError(error);
  }
}
