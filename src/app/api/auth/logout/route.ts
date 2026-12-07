import { NextResponse } from "next/server";
import { destroySession } from "@/lib/auth";

export async function POST() {
  try {
    await destroySession();
  } catch (error) {
    console.warn("[auth] logout cleanup failed:", error instanceof Error ? error.message : error);
  }
  return NextResponse.json({ ok: true });
}
