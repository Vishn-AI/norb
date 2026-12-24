import test from "node:test";
import assert from "node:assert/strict";
import { handleOpsIntelRequest } from "../src/core/ops-intel/routes.js";
import { onRequest } from "../functions/api/[[path]].js";
import { fetchPublicPage } from "../src/core/ops-intel/web-fetch.js";

const post = (path, body) => new Request("https://sesha.pages.dev" + path, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body)
});

test("GET /api/investigations/capabilities returns contracts and honest connector status", async () => {
  const res = await handleOpsIntelRequest(new Request("https://sesha.pages.dev/api/investigations/capabilities"));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.workers.length, 10);
  assert.deepEqual(data.operational_cycle, ["OBSERVE", "UNDERSTAND", "INVESTIGATE", "REASON", "PLAN", "COORDINATE", "EXECUTE", "VERIFY", "LEARN"]);
  assert.equal(data.execution_permissions.external_connectors_configured, false);
  assert.equal(data.execution_permissions.external_writes_possible, false);
  assert.equal(data.intelligence_provenance.external_llm_calls, 0);
  for (const w of data.workers) {
    assert.ok(w.forbidden_permissions.length > 0);
    assert.ok(w.input_contract && w.output_contract && w.verification && w.error_handling);
  }
});

test("POST /api/investigations/run validates errors honestly and serves demo runs", async () => {
  const empty = await handleOpsIntelRequest(post("/api/investigations/run", {}));
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error.code, "NO_INPUT_PROVIDED");

  const badJson = await handleOpsIntelRequest(post("/api/investigations/run", "{not json"));
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error.code, "INVALID_JSON");

  const ssrf = await handleOpsIntelRequest(post("/api/investigations/run", { website_url: "http://169.254.169.254/latest/meta-data" }));
  assert.equal(ssrf.status, 400);
  assert.equal((await ssrf.json()).error.code, "INVALID_WEBSITE_URL");

  const demo = await handleOpsIntelRequest(post("/api/investigations/run", { demo: true }));
  assert.equal(demo.status, 200);
  assert.equal(demo.headers.get("cache-control"), "no-store");
  const payload = await demo.json();
  assert.equal(payload.report.verification_status, "verified");
});

test("website unreachable without records returns 422 with exact fetch blocker, never simulated analysis", async () => {
  const failingFetch = async () => { throw new Error("connection refused by test stub"); };
  const res = await handleOpsIntelRequest(post("/api/investigations/run", { website_url: "https://unreachable-test-domain.com/" }), { fetchPageImpl: (url) => fetchPublicPage(url, { fetchImpl: failingFetch }) });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.equal(body.error.code, "WEBSITE_UNREACHABLE");
  assert.ok(body.error.message.includes("network_error") || body.error.message.includes("fetch_failed"));
});

test("POST /api/finance/analyze computes finance metrics directly", async () => {
  const res = await handleOpsIntelRequest(post("/api/finance/analyze", {
    asOf: "2026-12-20",
    invoices: [{ invoice_id: "I1", customer: "C1", due_date: "2026-11-01", amount: "250" }]
  }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.result.metrics.total_overdue_minor, 25000);
});

test("export and approval-decision endpoints produce real downloads and honest non-delivery receipts", async () => {
  const runRes = await handleOpsIntelRequest(post("/api/investigations/run", { demo: true }));
  const report = (await runRes.json()).report;
  for (const [format, typePart] of [["json", "application/json"], ["markdown", "text/markdown"], ["findings_csv", "text/csv"], ["tasks_csv", "text/csv"]]) {
    const r = await handleOpsIntelRequest(post("/api/investigations/export", { report, format }));
    assert.equal(r.status, 200);
    assert.ok(r.headers.get("content-type").includes(typePart));
    assert.ok(r.headers.get("content-disposition").includes("attachment"));
    assert.ok((await r.text()).length > 50);
  }

  const draftId = report.execution.drafts[0].draft_id;
  const decRes = await handleOpsIntelRequest(post("/api/investigations/approvals/decision", {
    report_id: report.report_id, draft_id: draftId, decision: "approve_for_external_review"
  }));
  assert.equal(decRes.status, 200);
  const dec = await decRes.json();
  assert.equal(dec.receipt.delivery_status, "not_sent_no_connector_configured");
  assert.match(dec.receipt.receipt_hash, /^[a-f0-9]{64}$/);

  const badDec = await handleOpsIntelRequest(post("/api/investigations/approvals/decision", { draft_id: "x" }));
  assert.equal(badDec.status, 400);
});

test("Pages Function runs investigation routes even when SESHA_API is missing and proxies non-owned paths when bound", async () => {
  const withoutBinding = await onRequest({
    request: post("/api/investigations/run", { demo: true }),
    env: {}
  });
  assert.equal(withoutBinding.status, 200);

  const healthMissing = await onRequest({
    request: new Request("https://sesha.pages.dev/api/health"),
    env: {}
  });
  assert.equal(healthMissing.status, 503);

  let proxiedUrl = null;
  const mockEnv = {
    SESHA_API: {
      fetch: async (req) => {
        proxiedUrl = req.url;
        return new Response(JSON.stringify({ proxied: true }), { status: 200, headers: { "content-type": "application/json" } });
      }
    }
  };
  const proxied = await onRequest({ request: new Request("https://sesha.pages.dev/api/health"), env: mockEnv });
  assert.equal(proxied.status, 200);
  assert.equal((await proxied.json()).proxied, true);
  assert.ok(proxiedUrl.endsWith("/api/health"));

  const unknownOps = await handleOpsIntelRequest(new Request("https://sesha.pages.dev/api/investigations/nonexistent"));
  assert.equal(unknownOps.status, 404);
  assert.equal(await handleOpsIntelRequest(new Request("https://sesha.pages.dev/api/reports/summary")), null);

  const options = await handleOpsIntelRequest(new Request("https://sesha.pages.dev/api/investigations/run", { method: "OPTIONS" }));
  assert.equal(options.status, 204);
});
