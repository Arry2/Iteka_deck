import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { updateReturning } from "@/db/crud";
import {
  ApiError,
  auth,
  clientIp,
  jsonError,
  logActivity,
  optionalString,
  rateLimit,
  readJson,
  requireString,
} from "@/lib/api-helpers";
import { validateNewPassword } from "@/lib/password-policy";
import { currentSessionToken, destroyOtherSessions, hashPassword, requestMeta, verifyPassword } from "@/lib/auth";
import { sendSecurityAlert } from "@/lib/notifications";
import { describeDevice } from "@/lib/security-log";

export const dynamic = "force-dynamic";

type Body = {
  name?: string;
  jobTitle?: string;
  phone?: string;
  currentPassword?: string;
  newPassword?: string;
};

/**
 * Updates the caller's profile and/or password. Profile fields are only
 * touched when `name` is present, so the password form can post on its own.
 */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    const body = await readJson<Body>(request);
    const patch: Partial<typeof users.$inferInsert> = {};

    if (body.name !== undefined) {
      patch.name = requireString(body.name, "Name", 160);
      patch.jobTitle = optionalString(body.jobTitle, 120);
      patch.phone = optionalString(body.phone, 40);
    }

    const changingPassword = Boolean(body.newPassword);
    if (changingPassword) {
      await rateLimit(`pw:${session.user.id}:${clientIp(request)}`, 10, 15 * 60_000);
      const newPassword = String(body.newPassword);
      const [row] = await db
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, session.user.id))
        .limit(1);
      if (!row || !verifyPassword(String(body.currentPassword ?? ""), row.passwordHash)) {
        throw new ApiError("Your current password is incorrect.", 403, "invalid_credentials");
      }
      // Policy is checked only after the current password is confirmed.
      await validateNewPassword(newPassword, { email: session.user.email, name: session.user.name }, "New password");
      patch.passwordHash = hashPassword(newPassword);
      patch.passwordChangedAt = new Date();
    }

    if (Object.keys(patch).length === 0) {
      throw new ApiError("Nothing to update.", 422, "validation");
    }

    const updated = await updateReturning(users, session.user.id, patch);
    if (!updated) throw new ApiError("Account not found.", 404, "not_found");

    if (changingPassword) {
      // Sign out every other device that knew the old password, and tell the owner.
      const token = await currentSessionToken();
      await destroyOtherSessions(session.user.id, token ?? undefined);
      const { ip, userAgent } = await requestMeta();
      await sendSecurityAlert({
        to: updated.email,
        name: updated.name,
        kind: "password_changed",
        ip,
        device: describeDevice(userAgent),
        when: new Date(),
      }).catch(() => {});
    }

    await logActivity(
      session.org.id,
      session.user.id,
      updated.name,
      "updated",
      "profile",
      changingPassword ? "Changed password" : "Updated profile details",
    );
    return NextResponse.json({
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        jobTitle: updated.jobTitle,
        phone: updated.phone,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
