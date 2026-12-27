// Save as src/app/api/owner/notifications/route.ts
import { NextResponse } from "next/server";
import { db } from "@/lib/notifications";

// REPLACE with your login check: return true only for the platform owner.
// It returns false until then, so nobody can read the notifications.
async function isPlatformOwner(): Promise<boolean> {
  return false;
}

const denied = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });

export async function GET() {
  if (!(await isPlatformOwner())) return denied();
  const items = await db.ownerNotification.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return NextResponse.json(items);
}

export async function PATCH() {
  if (!(await isPlatformOwner())) return denied();
  await db.ownerNotification.updateMany({ where: { readAt: null }, data: { readAt: new Date() } });
  return NextResponse.json({ ok: true });
}
