/** Formats an ISO date as "YYYY-MM-DD HH:mm" (UTC) to keep lines short. */
export function shortDate(iso) {
  return iso ? iso.slice(0, 16).replace("T", " ") : "?";
}

export function formatAddress(emailAddress) {
  if (!emailAddress) return "unknown";
  const { name, address } = emailAddress;
  if (name && address && name !== address) return `${name} <${address}>`;
  return address || name || "unknown";
}

export function oneLine(text, max) {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** One compact line per message: handle | status | date | from | subject | preview. */
export function formatMessageLine(handle, message) {
  return [
    handle,
    message.isRead ? "read" : "UNREAD",
    shortDate(message.receivedDateTime),
    formatAddress(message.from?.emailAddress),
    oneLine(message.subject || "(no subject)", 120),
    oneLine(message.bodyPreview, 100),
  ].join(" | ");
}

/** Collapses blank lines and trailing spaces, then truncates. */
export function cleanBody(text, maxChars) {
  const clean = (text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return clean.length > maxChars ? `${clean.slice(0, maxChars)}\n[truncated]` : clean;
}
