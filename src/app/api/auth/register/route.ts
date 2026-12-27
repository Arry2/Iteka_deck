import { notifyOwner } from "@/lib/notify";
import { NextResponse } from "next/server";
import { serializeProducts } from "@/lib/access";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import { hashPassword } from "@/lib/auth";
import { validateNewPassword } from "@/lib/password-policy";
import { issueVerificationToken } from "@/lib/verification";
import { createOrganisationForUser, ensureSeeded } from "@/lib/seed";
import {
  ApiError,
  clientIp,
  jsonError,
  normaliseEmail,
  optionalString,
  rateLimit,
  readJson,
  requireString,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

type Body = { name?: string; email?: string; phone?: string; password?: string; company?: string; products?: string[] };

export async function POST(request: Request) {
  try {
    await ensureSeeded();
    await rateLimit(`register:${clientIp(request)}`, 5, 15 * 60_000);
    const body = await readJson<Body>(request);
    const name = requireString(body.name, "Name", 160);
    const email = normaliseEmail(body.email);
    const password = await validateNewPassword(body.password, { email, name });
    const company = optionalString(body.company, 160) ?? `${name.split(/\s+/)[0]}'s Workspace`;
    // The phone and email used to sign up become the company's contact details
    // (website, invoices). The company can change them any time in Settings.
    const phone = optionalString(body.phone, 40);
    if (phone && !/^\+?[\d\s().-]{7,20}$/.test(phone)) {
      throw new ApiError("Enter a valid phone number, e.g. 0785193454.", 422, "validation");
    }

    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing) {
      throw new ApiError("An account with that email already exists. Sign in or reset your password.", 409, "conflict");
    }

    // User, organisation, membership, settings and subscription are created together.
    const created = await withTransaction(async (tx) => {
      const user = await insertReturning(
        users,
        { name, email, phone, passwordHash: hashPassword(password), role: "user", jobTitle: "Owner", accent: "indigo" },
        tx,
      );
      const products = serializeProducts(Array.isArray(body.products) ? body.products.map(String) : []);
      await createOrganisationForUser(user.id, company, { exec: tx, products, contact: { phone, email } });
      return user;
    });

    // Email verification is required before the account can sign in.
    const mail = await issueVerificationToken(created.id, email, name);
    await notifyOwner({ kind: "new_business", title: "New business registered", body: `${company} (${email})`, link: "/dashboard/admin" });
    return NextResponse.json({
      ok: true,
      verificationRequired: true,
      email,
      mailMode: mail.status,
      delivered: mail.delivered,
    });
  } catch (error) {
    return jsonError(error);
  }
}
