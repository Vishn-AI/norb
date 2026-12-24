import { handleOpsIntelRequest } from "../../src/core/ops-intel/routes.js";

export async function onRequest({ request, env }) {
  // Stateless evidence-backed investigation routes run on the Pages Function directly.
  // All other API paths continue to proxy to the SESHA_API Worker / Durable Object service binding.
  const local = await handleOpsIntelRequest(request);
  if (local) return local;

  if (!env || !env.SESHA_API) {
    return new Response(JSON.stringify({ error: "Sesha backend service binding is not configured." }), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
    });
  }
  return env.SESHA_API.fetch(request);
}
