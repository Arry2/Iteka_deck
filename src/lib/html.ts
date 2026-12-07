/** Escapes text for safe interpolation into HTML (emails, server strings). */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** First name for greetings, escaped. */
export function firstName(name: string) {
  return escapeHtml(name.trim().split(/\s+/)[0] || "there");
}
