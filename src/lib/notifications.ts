// Save as src/lib/notifications.ts
import { PrismaClient } from "@prisma/client";

export const db = new PrismaClient(); // use your existing client if you have one

export async function notifyOwner(n: {
  type: "BUSINESS_REGISTERED" | "PAYMENT_SUCCESS" | "PAYMENT_FAILED" | "PLAN_EXPIRING";
  title: string;
  message: string;
  eventKey: string;
}) {
  try {
    await db.ownerNotification.upsert({
      where: { eventKey: n.eventKey },
      create: n,
      update: {},
    });
  } catch (error) {
    // a notification problem must not break registration or payment
    console.error("Owner notification failed", error);
  }
}
