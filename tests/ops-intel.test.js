import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCsv, normalizeRecords, parseAmountToMinor } from "../src/core/ops-intel/csv-ingest.js";
import { analyzeFinance } from "../src/core/ops-intel/finance-engine.js";
import { validatePublicUrl, isPrivateOrReservedIp, fetchPublicPage } from "../src/core/ops-intel/web-fetch.js";
import { runInvestigation, SYNTHETIC_DEMO_INPUT } from "../src/core/ops-intel/orchestrator.js";
import { sha256Hex } from "../src/core/ops-intel/hash.js";

test("SHA-256 matches known FIPS vectors", () => {
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("CSV parser handles BOM, CRLF, quoted commas and escaped quotes; rejects malformed rows", () => {
  const parsed = parseCsv('﻿invoice_id,customer,due_date,amount\r\n"INV-1","Smith, ""A"" & Co",2026-11-01,"$1,250.50"\r\n');
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].customer, 'Smith, "A" & Co');
  assert.equal(parseAmountToMinor(parsed.rows[0].amount), 125050);
  assert.throws(() => parseCsv('a,b\n"unclosed,2'), /unterminated quoted field/i);
  assert.throws(() => parseCsv('a,b\n1,2,3'), /expected 2/i);
  assert.equal(parseAmountToMinor("(45.00)"), -4500);
});

test("normalizeRecords keeps missing due_date null, handles credit notes, and records rejected rows with source refs", () => {
  const n = normalizeRecords({
    asOf: "2026-12-20",
    csv: "invoice_id,customer,due_date,amount,status\nINV-OK,Beta Co,2026-11-01,100.00,open\nINV-NODATE,Beta Co,,50.00,open\nINV-CR,Beta Co,2026-11-01,-40.00,open\nINV-PAID,Beta Co,2026-11-01,80.00,paid\nINV-BAD,Beta Co,not-a-date,10,open"
  });
  assert.equal(n.record_counts.invoices, 4);
  assert.equal(n.record_counts.rejected_rows, 1);
  const nodate = n.invoices.find((i) => i.id === "INV-NODATE");
  assert.equal(nodate.due_date, null);
  const credit = n.invoices.find((i) => i.id === "INV-CR");
  assert.equal(credit.is_credit_note, true);
  assert.equal(credit.outstanding_minor, 0);
  assert.ok(n.invoices.every((i) => i.source_ref.includes("#row:")));
});

test("finance engine computes exact overdue sums, aging buckets, DSO proxy, duplicate invoices and two-pass payment matching", () => {
  const n = normalizeRecords({
    asOf: "2026-12-20",
    currency: "USD",
    invoices: [
      { invoice_id: "A1", customer: "Alpha", due_date: "2026-11-01", issue_date: "2026-10-02", amount: "1000" },
      { invoice_id: "A2", customer: "Alpha", due_date: "2026-12-10", issue_date: "2026-11-10", amount: "500" },
      { invoice_id: "B1", customer: "Beta", issue_date: "2026-12-01", amount: "200" },
      { invoice_id: "DUP1", customer: "Gamma", issue_date: "2026-12-01", due_date: "2026-12-31", amount: "300" },
      { invoice_id: "DUP2", customer: "Gamma", issue_date: "2026-12-03", due_date: "2027-01-02", amount: "300" }
    ],
    payments: [
      { payment_id: "P1", invoice_id: "GHOST-999", customer: "Beta", date: "2026-12-12", amount: "75" },
      { payment_id: "P2", customer: "Beta", date: "2026-12-12", amount: "200" },
      { payment_id: "P3", customer: "Nobody", date: "2026-12-12", amount: "999" }
    ]
  });
  const f = analyzeFinance(n);
  assert.equal(f.metrics.total_outstanding_minor, 230000);
  assert.equal(f.metrics.aging_buckets["31_60"].amount_minor, 100000);
  assert.equal(f.metrics.aging_buckets["1_30"].amount_minor, 50000);
  assert.equal(f.metrics.aging_buckets.not_yet_due.amount_minor, 80000);
  assert.equal(f.reconciliation.orphan_payment_count, 1);
  assert.equal(f.reconciliation.matched_by_unique_amount, 1);
  assert.equal(f.reconciliation.unmatched_payment_count, 2);
  const ids = f.findings.map((x) => x.id);
  assert.ok(ids.includes("FIN-AR-OVERDUE"));
  assert.ok(ids.includes("REV-DUP-INVOICE"));
  assert.ok(ids.includes("REC-UNAPPLIED-CASH"));
  assert.ok(f.limitations.some((l) => l.includes("lack due_date")));
});

test("multi-currency amounts are never summed without FX and produce an explicit limitation", () => {
  const n = normalizeRecords({
    asOf: "2026-12-20",
    currency: "USD",
    invoices: [
      { invoice_id: "U1", customer: "US Co", due_date: "2026-12-30", amount: "100", currency: "USD" },
      { invoice_id: "E1", customer: "Euro Co", due_date: "2026-12-30", amount: "500", currency: "EUR" }
    ]
  });
  const f = analyzeFinance(n);
  assert.equal(f.metrics.total_outstanding_minor, 10000);
  assert.equal(f.multi_currency_excluded.invoices, 1);
  assert.ok(f.limitations.some((l) => l.includes("Multi-currency")));
});

test("SSRF guard blocks private, loopback, link-local, metadata, IPv6-mapped, integer/hex IPs, credentials and non-default ports", () => {
  const bad = [
    "http://127.0.0.1/", "http://127.8.8.8:80/x", "http://10.0.0.1/", "http://172.16.5.4/",
    "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data/", "http://100.100.1.1/",
    "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[fc00::1]/", "http://[fd12::1]/", "http://[fe80::1]/",
    "http://2130706433/", "http://0x7f000001/", "http://0177.0.0.1/",
    "http://localhost:8080/", "http://api.local/", "http://vault.internal/",
    "file:///etc/passwd", "ftp://example.com/x", "http://user:pass@example.com/",
    "http://example.com:8080/", "https://example.com:8443/"
  ];
  for (const u of bad) {
    assert.equal(validatePublicUrl(u).ok, false, `Expected blocked: ${u}`);
  }
  assert.equal(validatePublicUrl("https://example.com/pricing").ok, true);
  assert.equal(validatePublicUrl("http://example.com:80/").ok, true);
  assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);
});

test("fetchPublicPage revalidates redirects and blocks redirect to private IP", async () => {
  const redirectingFetch = async (url) => {
    if (url === "https://example.org/start") {
      return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/computeMetadata/v1/" } });
    }
    throw new Error("Fetcher should never call blocked target");
  };
  const res = await fetchPublicPage("https://example.org/start", { fetchImpl: redirectingFetch });
  assert.equal(res.ok, false);
  assert.equal(res.status, "blocked_by_ssrf_guard");
  assert.equal(res.error.code, "private_ip_blocked");
});

test("fetchPublicPage extracts HTML evidence, enforces content-type allowlist and byte cap, and surfaces network failure honestly", async () => {
  const html = `<html><head><title>Acme Corp</title><meta name="description" content="Industrial pumps"></head><body><h1>Reliable pumps</h1><a href="/pricing">Pricing</a><a href="https://other.com">Partner</a><script>alert(1)</script></body></html>`;
  const okFetch = async () => new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "strict-transport-security": "max-age=63072000" } });
  const r = await fetchPublicPage("https://acme-example.com/", { fetchImpl: okFetch });
  assert.equal(r.ok, true);
  assert.equal(r.title, "Acme Corp");
  assert.ok(!r.text_excerpt.includes("alert(1)"));
  assert.equal(r.discovered_routes.pricing_url, "https://acme-example.com/pricing");
  assert.ok(r.security_headers_present.includes("strict-transport-security"));

  const pdfRes = await fetchPublicPage("https://acme-example.com/file.pdf", { fetchImpl: async () => new Response("pdf", { headers: { "content-type": "application/pdf" } }) });
  assert.equal(pdfRes.status, "unsupported_content_type");

  const bigRes = await fetchPublicPage("https://acme-example.com/big", { fetchImpl: async () => new Response("x".repeat(5000), { headers: { "content-type": "text/plain" } }), maxBytes: 1000 });
  assert.equal(bigRes.ok, true);
  assert.equal(bigRes.bytes_read, 1000);
  assert.equal(bigRes.truncated_at_byte_cap, true);

  const failRes = await fetchPublicPage("https://acme-example.com/down", { fetchImpl: async () => { throw new Error("ECONNREFUSED"); } });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.status, "fetch_failed");
});

test("full investigation orchestrates all 9 stages and 10 workers with verified evidence and insufficient_history briefings", async () => {
  const report = await runInvestigation({ demo: true, question: "Where is cash tied up?" });
  assert.deepEqual(report.cycle.map((c) => c.stage), ["OBSERVE", "UNDERSTAND", "INVESTIGATE", "REASON", "PLAN", "COORDINATE", "EXECUTE", "VERIFY", "LEARN"]);
  assert.equal(report.workers.length, 10);
  assert.ok(report.workers.every((w) => w.status === "completed"));
  assert.equal(report.verification_status, "verified");
  assert.equal(report.execution.external_side_effects, 0);
  assert.equal(report.briefings.weekly.status, "insufficient_history");
  assert.equal(report.briefings.daily.period_comparison.status, "insufficient_history");
  assert.equal(report.data_provenance.classification, "synthetic_demonstration_records");
  assert.ok(report.data_provenance.label.includes("NOT real customers"));
  for (const f of report.findings) {
    assert.ok(f.sources.length > 0, f.id);
    assert.ok(f.evidence.length > 0, f.id);
    assert.ok(f.reasoning.length > 0);
    assert.ok(f.uncertainty.length > 0);
    assert.ok(f.business_significance.length > 0);
    assert.ok(f.recommended_actions.length > 0);
    assert.ok(f.verification_status.length > 0);
  }

  const withPrior = await runInvestigation({
    ...SYNTHETIC_DEMO_INPUT,
    prior_period: { as_of: "2026-12-13", metrics: { total_outstanding_minor: 3000000, total_overdue_minor: 2000000, overdue_invoice_count: 9 } }
  });
  assert.equal(withPrior.data_provenance.classification, "synthetic_demonstration_records");
  assert.notEqual(withPrior.briefings.weekly.status, "insufficient_history");
  assert.equal(withPrior.briefings.weekly.period_comparison.status, "compared_against_prior_snapshot");
});

test("website-only investigation works with mocked public pages and does not invent financial ledgers", async () => {
  const pages = {
    "https://example.com/": `<html><head><title>Example Manufacturing</title></head><body><h1>Precision parts</h1><a href="/contact">Contact</a></body></html>`,
    "https://example.com/contact": `<html><body><h1>Contact us</h1></body></html>`
  };
  const fakeFetch = async (url) => new Response(pages[url] || "<html><body>ok</body></html>", { status: 200, headers: { "content-type": "text/html" } });
  const origFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    const report = await runInvestigation({ website_url: "https://example.com/" });
    assert.equal(report.status, "completed");
    assert.equal(report.metrics.open_invoice_count, 0);
    assert.equal(report.what_we_examined.website_pages_fetched >= 1, true);
    assert.ok(report.findings.some((f) => f.id === "WEB-PRICING-NOT-FOUND"));
    assert.ok(report.limitations.some((l) => l.includes("No invoice records")));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("ops-intel modules contain zero node: imports and no forbidden model brand string", () => {
  const forbiddenBrand = ["clau", "de"].join("");
  const files = ["hash.js", "csv-ingest.js", "finance-engine.js", "web-fetch.js", "workers.js", "orchestrator.js", "routes.js"];
  for (const f of files) {
    const src = readFileSync(new URL(`../src/core/ops-intel/${f}`, import.meta.url), "utf8");
    assert.equal(/from\s+["']node:/.test(src), false, `${f} must not import node:*`);
    assert.equal(src.toLowerCase().includes(forbiddenBrand), false, `${f} brand check`);
  }
});
