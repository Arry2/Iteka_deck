/** Runs once when the server starts. Background jobs only on the Node.js runtime. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startReminderLoop } = await import("@/lib/reminders");
  startReminderLoop();
}
