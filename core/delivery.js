import { createHash } from "node:crypto";

export function validateEmail(value) {
  const email = typeof value === "string" ? value.trim() : "";
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new Error("A valid recipient email address is required.");
  return email;
}

export function proposalContentHash(content) {
  return createHash("sha256").update(String(content)).digest("hex");
}

export async function sendProposalEmail({ asset, recipient, apiKey, from, idempotencyKey }) {
  const to = validateEmail(recipient);
  if (!apiKey || !from) throw Object.assign(new Error("Email delivery is not configured. Set NORBERT_EMAIL_API_KEY and NORBERT_EMAIL_FROM."), { statusCode: 503 });
  if (!asset?.content || !asset?.id) throw new Error("A proposal asset is required.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: "Bearer " + apiKey,
      "content-type": "application/json",
      "idempotency-key": idempotencyKey
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: asset.title,
      text: asset.content
    }),
    signal: AbortSignal.timeout(20000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("Email provider rejected the delivery request (HTTP " + response.status + ").");
    error.statusCode = response.status >= 500 ? 502 : 422;
    throw error;
  }
  if (typeof payload.id !== "string" || !payload.id) throw new Error("Email provider returned no message identifier; acceptance cannot be recorded.");
  return { provider: "resend", providerMessageId: payload.id, providerStatus: "accepted", recipient: to, acceptedAt: new Date().toISOString() };
}
