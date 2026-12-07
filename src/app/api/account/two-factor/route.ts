import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requestMeta, verifyPassword } from "@/lib/auth";
import { twoFactorSetupRequired } from "@/lib/security-policy";
import { ApiError, auth, jsonError, logActivity, rateLimit, readJson } from "@/lib/api-helpers";
import { sendSecurityAlert } from "@/lib/notifications";
import { openSecret, sealSecret } from "@/lib/secret-box";
import { describeDevice } from "@/lib/security-log";
import { generateTotpSecret, otpauthUri, verifyTotp } from "@/lib/totp";
import { checkTotp, generateRecoveryCodes, recoveryCodesLeft, verifySecondFactor } from "@/lib/two-factor";

export const dynamic = "force-dynamic";

type Body = { action?: "start" | "confirm" | "regenerate"; password?: string; code?: string };

async function loadUser(id: number) {
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!user) throw new ApiError("Account not found.", 404, "not_found");
  return user;
}

function requirePassword(user: { passwordHash: string }, password: unknown) {
  if (typeof password !== "string" || !verifyPassword(password, user.passwordHash)) {
    throw new ApiError("Your password is incorrect.", 403, "invalid_credentials");
  }
}

async function alert(user: { email: string; name: string }, kind: "two_factor_enabled" | "two_factor_disabled") {
  const { ip, userAgent } = await requestMeta();
  await sendSecurityAlert({ to: user.email, name: user.name, kind, ip, device: describeDevice(userAgent), when: new Date() }).catch(
    () => {},
  );
}

/** Current 2FA status for the signed-in user. */
export async function GET() {
  try {
    const session = await auth();
    const user = await loadUser(session.user.id);
    return NextResponse.json({
      enabled: Boolean(user.totpEnabledAt),
      enabledAt: user.totpEnabledAt,
      recoveryCodesLeft: user.totpEnabledAt ? recoveryCodesLeft(user.recoveryCodes) : 0,
    });
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * start      { password }        → new secret + QR code (not active yet)
 * confirm    { code }            → activates 2FA, returns recovery codes once
 * regenerate { password, code }  → replaces recovery codes
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    await rateLimit(`2fa:${session.user.id}`, 20, 15 * 60_000);
    const body = await readJson<Body>(request);
    const user = await loadUser(session.user.id);

    if (body.action === "start") {
      if (user.totpEnabledAt) throw new ApiError("Two-factor authentication is already on.", 409, "conflict");
      requirePassword(user, body.password);
      const secret = generateTotpSecret();
      await db
        .update(users)
        .set({ totpSecret: sealSecret(secret), totpLastStep: null, recoveryCodes: null })
        .where(eq(users.id, user.id));
      const uri = otpauthUri(secret, user.email);
      const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
      return NextResponse.json({ secret: secret.replace(/(.{4})/g, "$1 ").trim(), otpauthUri: uri, qr });
    }

    if (body.action === "confirm") {
      if (user.totpEnabledAt) throw new ApiError("Two-factor authentication is already on.", 409, "conflict");
      const secret = openSecret(user.totpSecret);
      if (!secret) throw new ApiError("Start the setup again.", 409, "setup_missing");
      const step = verifyTotp(secret, String(body.code ?? ""));
      if (step === null) {
        throw new ApiError("That code isn't right. Make sure your phone's clock is set automatically.", 422, "invalid_code");
      }
      const { codes, stored } = generateRecoveryCodes();
      await db
        .update(users)
        .set({ totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: stored })
        .where(eq(users.id, user.id));
      await logActivity(session.org.id, user.id, user.name, "enabled", "security", "Turned on two-factor authentication");
      await alert(user, "two_factor_enabled");
      return NextResponse.json({ ok: true, recoveryCodes: codes });
    }

    if (body.action === "regenerate") {
      if (!user.totpEnabledAt) throw new ApiError("Two-factor authentication is off.", 409, "conflict");
      requirePassword(user, body.password);
      if (!(await checkTotp(user, String(body.code ?? "")))) {
        throw new ApiError("Enter a current code from your authenticator app.", 422, "invalid_code");
      }
      const { codes, stored } = generateRecoveryCodes();
      await db.update(users).set({ recoveryCodes: stored }).where(eq(users.id, user.id));
      return NextResponse.json({ ok: true, recoveryCodes: codes });
    }

    throw new ApiError("Unknown action.", 400, "bad_request");
  } catch (error) {
    return jsonError(error);
  }
}

/** Turns 2FA off. Body: { password, code } — code may be a recovery code. */
export async function DELETE(request: Request) {
  try {
    const session = await auth();
    await rateLimit(`2fa:${session.user.id}`, 20, 15 * 60_000);
    const body = await readJson<Body>(request);
    const user = await loadUser(session.user.id);
    if (!user.totpEnabledAt) throw new ApiError("Two-factor authentication is already off.", 409, "conflict");
    if (twoFactorSetupRequired({ ...session, user: { ...session.user, twoFactorEnabled: false } })) {
      throw new ApiError(
        "Two-factor authentication is required for your role and can't be turned off. You can create new recovery codes or move it to a new phone instead.",
        403,
        "two_factor_required",
      );
    }
    requirePassword(user, body.password);
    if (!(await verifySecondFactor(user, String(body.code ?? "")))) {
      throw new ApiError("Enter a current code from your authenticator app, or a recovery code.", 422, "invalid_code");
    }
    await db
      .update(users)
      .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null })
      .where(eq(users.id, user.id));
    await logActivity(session.org.id, user.id, user.name, "disabled", "security", "Turned off two-factor authentication");
    await alert(user, "two_factor_disabled");
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
