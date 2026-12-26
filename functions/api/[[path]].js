export async function onRequest({ request, env }) {
  if (!env || !env.SESHA_API) {
    return new Response(JSON.stringify({ error: "Sesha backend service binding is not configured." }), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
    });
  }
  return env.SESHA_API.fetch(request);
}
