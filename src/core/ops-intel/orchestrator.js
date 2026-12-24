/**
 * Sesha operational intelligence orchestrator.
 * Cycle: OBSERVE -> UNDERSTAND -> INVESTIGATE -> REASON -> PLAN -> COORDINATE -> EXECUTE -> VERIFY -> LEARN
 * Pure Web-compatible JS: runs in Cloudflare Pages Functions and Node without node:* imports.
 */

import { normalizeRecords, isDateOnly } from "./csv-ingest.js";
import { sha256Hex } from "./hash.js";
import { fetchPublicPage, validatePublicUrl } from "./web-fetch.js";
import { WORKER_CONTRACTS, runWorker } from "./workers.js";

export const OPS_ENGINE_VERSION = "sesha-ops-intel/1.0.0";
export const OPS_CYCLE_STAGES = [
  "OBSERVE", "UNDERSTAND", "INVESTIGATE", "REASON", "PLAN", "COORDINATE", "EXECUTE", "VERIFY", "LEARN"
];

export const OPS_LIMITS = {
  max_request_bytes: 3 * 1024 * 1024,
  max_csv_bytes_each: 512 * 1024,
  max_csv_files: 6,
  max_rows_per_file: 5000,
  max_additional_web_pages: 2,
  web_timeout_ms: 8000,
  web_max_bytes: 1024 * 1024,
  web_max_redirects: 3
};

/**
 * Clearly-labelled synthetic test dataset. NEVER presented as real customers or live business data.
 * Used only when caller explicitly requests demo=true so they can inspect mechanics end to end.
 */
export const SYNTHETIC_DEMO_INPUT = {
  asOf: "2026-12-20",
  currency: "USD",
  provenance_mode: "synthetic_demo",
  invoices: [
    { invoice_id: "DEMO-INV-101", customer: "Demo Harbour Logistics", issue_date: "2026-10-12", due_date: "2026-11-11", amount: "4200.00", status: "open" },
    { invoice_id: "DEMO-INV-104", customer: "Demo Cedar Retail", issue_date: "2026-10-28", due_date: "2026-11-27", amount: "2850.00", status: "open" },
    { invoice_id: "DEMO-INV-109", customer: "Demo Northwind Studio", issue_date: "2026-11-05", due_date: "2026-12-05", amount: "1900.00", status: "open" },
    { invoice_id: "DEMO-INV-112", customer: "Demo Atlas Foods", issue_date: "2026-11-22", due_date: "2026-12-22", amount: "6400.00", status: "open" },
    { invoice_id: "DEMO-INV-115", customer: "Demo Beacon Labs", issue_date: "2026-11-30", due_date: "2026-12-30", amount: "3150.00", status: "open" },
    { invoice_id: "DEMO-INV-118", customer: "Demo Atlas Foods", issue_date: "2026-12-01", due_date: "2026-12-31", amount: "1250.00", status: "open" },
    { invoice_id: "DEMO-INV-118B", customer: "Demo Atlas Foods", issue_date: "2026-12-02", due_date: "2027-01-01", amount: "1250.00", status: "open" },
    { invoice_id: "DEMO-INV-121", customer: "Demo Quarry Works", issue_date: "2026-12-10", due_date: "2027-01-09", amount: "2800.00", status: "open" }
  ],
  payments: [
    { payment_id: "DEMO-PAY-01", invoice_id: "DEMO-INV-099", customer: "Demo Harbour Logistics", date: "2026-12-14", amount: "1500.00" },
    { payment_id: "DEMO-PAY-02", customer: "Demo Cedar Retail", date: "2026-12-16", amount: "2850.00", reference: "unreferenced remittance" },
    { payment_id: "DEMO-PAY-03", invoice_id: "DEMO-INV-105", customer: "Demo Beacon Labs", date: "2026-12-18", amount: "920.00" }
  ],
  expenses: [
    { expense_id: "DEMO-EXP-01", vendor: "Demo Cloudhost", category: "cloud_infrastructure", date: "2026-11-24", amount: "680.00" },
    { expense_id: "DEMO-EXP-02", vendor: "Demo Cloudhost", category: "cloud_infrastructure", date: "2026-12-01", amount: "695.00" },
    { expense_id: "DEMO-EXP-03", vendor: "Demo Cloudhost", category: "cloud_infrastructure", date: "2026-12-08", amount: "690.00" },
    { expense_id: "DEMO-EXP-04", vendor: "Demo Cloudhost", category: "cloud_infrastructure", date: "2026-12-15", amount: "690.00" },
    { expense_id: "DEMO-EXP-05", vendor: "Demo Courier Co", category: "fulfilment", date: "2026-12-03", amount: "410.00" },
    { expense_id: "DEMO-EXP-06", vendor: "Demo Courier Co", category: "fulfilment", date: "2026-12-04", amount: "410.00" },
    { expense_id: "DEMO-EXP-07", vendor: "Demo Payroll Services", category: "contractors", date: "2026-12-01", amount: "3100.00" },
    { expense_id: "DEMO-EXP-08", vendor: "Demo Payroll Services", category: "contractors", date: "2026-12-15", amount: "3100.00" },
    { expense_id: "DEMO-EXP-09", vendor: "Demo SaaS Suite", category: "software", date: "2026-12-10", amount: "240.00" },
    { expense_id: "DEMO-EXP-10", vendor: "Demo Office Lease", category: "rent", date: "2026-12-01", amount: "2200.00" },
    { expense_id: "DEMO-EXP-11", vendor: "Demo Cloudhost", category: "cloud_infrastructure", date: "2026-12-19", amount: "1890.00" }
  ]
};

export class OpsIntelError extends Error {
  constructor(code, message, status = 400, details = null) {
    super(message);
    this.name = "OpsIntelError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function canonicalize(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonicalize(value[k])).join(",") + "}";
}

export function canonicalizeFinding(raw, fallbackSources = []) {
  const evidence = (raw.evidence || raw.evidence_found || []).map((e) => ({
    ref: e.ref,
    kind: e.kind || "record",
    detail: e.detail
  }));
  const sources = raw.sources?.length
    ? raw.sources
    : [...new Set(evidence.map((e) => (typeof e.ref === "string" && e.ref.includes("#row:") ? e.ref.split("#row:")[0] : e.ref)).filter(Boolean))];
  const supported = raw.supported_conclusions || [];
  const reasoning = raw.reasoning || (supported.length ? supported.join(" ") : "Derived by deterministic rule over the cited evidence records.");
  const uncertaintyArr = Array.isArray(raw.uncertainty) ? raw.uncertainty : (raw.uncertainties || (raw.uncertainty ? [raw.uncertainty] : []));
  const item = {
    id: raw.id,
    category: raw.category,
    severity: raw.severity,
    title: raw.title,
    amount_minor: raw.amount_minor ?? null,
    what_we_examined: raw.what_we_examined || "Cited records and computed financial aggregates.",
    sources: sources.length ? sources : fallbackSources,
    evidence,
    reasoning,
    uncertainty: uncertaintyArr,
    business_significance: raw.business_significance || "",
    recommended_actions: raw.recommended_actions || [],
    verification_status: raw.verification_status || raw.verification?.status || "unverified"
  };
  item.evidence_found = evidence;
  item.supported_conclusions = supported.length ? supported : [reasoning];
  item.uncertainties = uncertaintyArr;
  return item;
}

function buildSourceRegister(normalized, websitePages) {
  const sources = [];
  for (const p of websitePages) {
    sources.push({
      type: "public_web_page",
      url: p.final_url || p.requested_url,
      status: p.status,
      http_status: p.http_status || null,
      fetched_at: p.fetched_at || null,
      sha256: p.ok ? sha256Hex(p.text_excerpt || "") : null,
      error: p.error || null
    });
  }
  const labels = new Set(normalized.source_records.map((r) => String(r.source_ref).split("#row:")[0]));
  for (const label of labels) {
    sources.push({
      type: "structured_or_csv_records",
      label,
      accepted_rows: normalized.source_records.filter((r) => String(r.source_ref).startsWith(label + "#")).length,
      rejected_rows_in_source: normalized.rejected_rows.filter((r) => r.source.startsWith(label + "#")).length
    });
  }
  return sources;
}

export async function runInvestigation(rawInput = {}, deps = {}) {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    throw new OpsIntelError("INVALID_INPUT", "Request body must be a JSON object.", 400);
  }
  const fetchPageImpl = deps.fetchPageImpl || fetchPublicPage;
  const nowMs = deps.clockMs || (() => Date.now());

  const isDemo = rawInput.demo === true || rawInput.provenance_mode === "synthetic_demo";
  const mergedInput = isDemo
    ? { ...SYNTHETIC_DEMO_INPUT, ...rawInput, provenance_mode: "synthetic_demo" }
    : rawInput;

  const websiteUrl = typeof mergedInput.website_url === "string" ? mergedInput.website_url.trim() : "";
  const question = typeof mergedInput.question === "string" ? mergedInput.question.slice(0, 2000) : "";

  if (websiteUrl) {
    const check = validatePublicUrl(websiteUrl);
    if (!check.ok) throw new OpsIntelError("INVALID_WEBSITE_URL", check.error, 400, { code: check.code });
  }

  const recordInputKeys = ["invoices", "payments", "expenses", "customers", "csv", "csvFiles"];
  const hasRecordInput = recordInputKeys.some((k) => {
    if (k === "csv") return typeof mergedInput.csv === "string" && mergedInput.csv.trim().length > 0;
    if (k === "csvFiles") return Array.isArray(mergedInput.csvFiles) && mergedInput.csvFiles.length > 0;
    return Array.isArray(mergedInput[k]) && mergedInput[k].length > 0;
  });

  if (!websiteUrl && !hasRecordInput) {
    throw new OpsIntelError(
      "NO_INPUT_PROVIDED",
      "Provide a public business website_url, CSV text (csv or csvFiles), and/or structured invoices/payments/expenses arrays — or set demo=true to inspect a clearly-labelled synthetic test run.",
      400
    );
  }

  const cycleTrace = [];
  const stage = async (name, fn) => {
    const s0 = nowMs();
    const startedAt = new Date(s0).toISOString();
    const result = await fn();
    const e0 = nowMs();
    cycleTrace.push({
      stage: name,
      sequence: cycleTrace.length + 1,
      started_at: startedAt,
      completed_at: new Date(e0).toISOString(),
      duration_ms: e0 - s0,
      summary: result.summary
    });
    return result.value;
  };

  const asOf = isDateOnly(mergedInput.asOf) ? mergedInput.asOf : isDateOnly(mergedInput.as_of) ? mergedInput.as_of : new Date().toISOString().slice(0, 10);

  const obs = await stage("OBSERVE", async () => {
    const websitePages = [];
    if (websiteUrl) {
      const first = await fetchPageImpl(websiteUrl);
      websitePages.push(first);
      if (first.ok) {
        const baseHost = new URL(first.final_url).hostname;
        const candidates = [first.discovered_routes?.pricing_url, first.discovered_routes?.contact_url].filter(Boolean);
        const seen = new Set([first.final_url]);
        for (const candidate of candidates) {
          if (websitePages.length >= 1 + OPS_LIMITS.max_additional_web_pages) break;
          try {
            const u = new URL(candidate);
            if (u.hostname !== baseHost || seen.has(u.toString())) continue;
            if (!validatePublicUrl(u.toString()).ok) continue;
            seen.add(u.toString());
            websitePages.push(await fetchPageImpl(u.toString()));
          } catch {
            // skip invalid discovered URL
          }
        }
      }
    }

    let normalized = null;
    let normalizeError = null;
    try {
      normalized = normalizeRecords({
        ...mergedInput,
        asOf,
        currency: mergedInput.currency || "USD"
      }, { defaultCurrency: (mergedInput.currency || "USD").toUpperCase() });
    } catch (err) {
      normalizeError = err;
    }

    const acceptedCount = normalized
      ? normalized.record_counts.invoices + normalized.record_counts.payments + normalized.record_counts.expenses + normalized.record_counts.customers
      : 0;
    const okPages = websitePages.filter((p) => p.ok).length;

    if (websiteUrl && okPages === 0 && acceptedCount === 0) {
      const primaryErr = websitePages[0]?.error || { code: "fetch_failed", message: "Website could not be retrieved." };
      throw new OpsIntelError(
        "WEBSITE_UNREACHABLE",
        `Website could not be fetched (${primaryErr.code}: ${primaryErr.message}) and no financial records were supplied. Exact blocker is reported instead of a simulated analysis.`,
        422,
        { website_url: websiteUrl, attempts: websitePages.map((p) => ({ url: p.requested_url, status: p.status, error: p.error })) }
      );
    }
    if (!normalized) {
      throw new OpsIntelError("INVALID_RECORDS", normalizeError?.message || "Record normalization failed.", 400);
    }

    const dataProvenance = isDemo
      ? {
          classification: "synthetic_demonstration_records",
          label: "Synthetic test records — NOT real customers or live business activity.",
          explanation: "Loaded on explicit request to demonstrate investigation mechanics end to end. Every ID is prefixed DEMO-."
        }
      : {
          classification: "user_supplied_records_and_public_web",
          label: "User-supplied records and/or public web pages.",
          explanation: "All financial figures come solely from the records supplied in this request. Public web observations come only from successfully fetched pages."
        };

    return {
      summary: `Observed ${okPages} public web page(s) (of ${websitePages.length} attempted) and ${acceptedCount} accepted financial/customer row(s); ${normalized.rejected_row_count} rejected row(s).`,
      value: { websitePages, normalized, dataProvenance, okPages }
    };
  });

  const ctx = {
    as_of: obs.normalized.as_of,
    normalized_records: obs.normalized,
    website_pages: obs.websitePages,
    question
  };
  const workerRuns = [];
  const execWorker = (id, contextOverride) => {
    const res = runWorker(id, { ...ctx, ...contextOverride });
    workerRuns.push(res);
    return res;
  };

  const orgRun = await stage("UNDERSTAND", async () => {
    const w = execWorker("organizational_context");
    return {
      summary: w.status === "completed"
        ? `Built business context from ${w.output.known_entities.customer_count} invoice customer(s), ${w.output.known_entities.supplier_count} supplier(s); ${w.output.unknowns.length} explicit unknown categories retained.`
        : `Organizational context worker failed: ${w.error?.message}`,
      value: w
    };
  });

  const inv = await stage("INVESTIGATE", async () => {
    const research = execWorker("research");
    const finance = execWorker("finance");
    ctx.finance_result = finance.output;
    const revenue = execWorker("revenue");
    const commitments = execWorker("commitments");
    return {
      summary: `Research, Finance, Revenue, and Commitments workers completed: ${finance.output?.findings.length || 0} financial finding group(s), ${research.output?.web_findings.length || 0} web/commercial observation finding(s).`,
      value: { research, finance, revenue, commitments }
    };
  });

  if (!inv.finance.output || !inv.research.output) {
    throw new OpsIntelError("WORKER_FAILURE", "Core investigation workers failed to produce contracted outputs.", 500, workerRuns.filter((w) => w.status === "failed"));
  }

  ctx.commitments_output = inv.commitments.output;
  const financeFindings = inv.finance.output.findings.map((f) => canonicalizeFinding(f));
  const webFindings = inv.research.output.web_findings.map((f) => canonicalizeFinding(f, f.sources || []));
  const allFindings = [...financeFindings, ...webFindings].sort(
    (a, b) => ({ high: 0, medium: 1, low: 2 }[a.severity] - { high: 0, medium: 1, low: 2 }[b.severity])
  );
  ctx.findings = allFindings;

  const reason = await stage("REASON", async () => {
    const risk = execWorker("risk");
    return {
      summary: `Assessed ${allFindings.length} findings and compiled ${risk.output?.risk_register.length || 0} risk register entries.`,
      value: risk
    };
  });

  const plan = await stage("PLAN", async () => {
    const planning = execWorker("planning");
    return {
      summary: `Sequenced ${planning.output?.action_count || 0} human-approval-gated actions across 0–7, 8–30, and 31–90 day horizons.`,
      value: planning
    };
  });

  await stage("COORDINATE", async () => {
    const completed = workerRuns.filter((w) => w.status === "completed").length;
    const failed = workerRuns.filter((w) => w.status === "failed").map((w) => w.worker_id);
    return {
      summary: `Coordinated ${workerRuns.length} contract-bound workers (${completed} completed, ${failed.length} failed); all share normalized record provenance and zero external write permissions.`,
      value: { completed, failed }
    };
  });

  const exec = await stage("EXECUTE", async () => {
    const w = execWorker("execution");
    return {
      summary: `Prepared ${w.output?.drafts.length || 0} draft communication(s) and ${w.output?.tasks.length || 0} proposed task(s) in draft-only mode; 0 external side effects.`,
      value: w
    };
  });

  const ver = await stage("VERIFY", async () => {
    const w = execWorker("verification", { execution_output: exec.output });
    return {
      summary: `Independent verification ${w.output?.status}: ${(w.output?.checks || []).filter((c) => c.passed).length}/${(w.output?.checks || []).length} checks passed.`,
      value: w
    };
  });
  ctx.verification_status = ver.output?.status || "failed";

  const learn = await stage("LEARN", async () => {
    const prior = rawInput.prior_period && typeof rawInput.prior_period === "object" ? rawInput.prior_period : null;
    const rep = execWorker("reporting", { prior_period: prior, verification_status: ctx.verification_status });
    return {
      summary: prior ? "Generated executive summary, daily briefing, and weekly report with supplied prior-snapshot comparison." : "Generated executive summary and briefings; trend fields marked insufficient_history (no prior snapshot supplied).",
      value: rep
    };
  });

  const limitations = [...inv.finance.output.limitations, ...inv.research.output.unexamined_items];
  if (websiteUrl && obs.okPages === 0) {
    limitations.unshift("Website fetch failed or was blocked by SSRF policy; web-surface findings reflect this blocker only, not an assessment of the live site.");
  }
  limitations.push("External execution (sending emails, posting ledger entries, creating tasks in external tools) is disabled: no connectors are configured and all actions are human-approval-gated.");

  const coreHashInput = {
    engine: OPS_ENGINE_VERSION,
    website_url: websiteUrl || null,
    as_of: obs.normalized.as_of,
    record_counts: obs.normalized.record_counts,
    metrics: inv.finance.output.metrics,
    finding_ids: allFindings.map((f) => f.id)
  };
  const reportId = "INV-" + sha256Hex(canonicalize(coreHashInput)).slice(0, 20).toUpperCase();
  const createdAt = new Date().toISOString();

  return {
    report_id: reportId,
    engine_version: OPS_ENGINE_VERSION,
    created_at: createdAt,
    as_of: obs.normalized.as_of,
    status: (websiteUrl && obs.okPages === 0) || workerRuns.some((w) => w.status === "failed") ? "partial" : "completed",
    verification_status: ctx.verification_status,
    data_provenance: obs.dataProvenance,
    question: question || null,
    cycle: cycleTrace,
    what_we_examined: {
      website_urls_attempted: obs.websitePages.map((p) => p.requested_url),
      website_pages_fetched: obs.okPages,
      record_counts: obs.normalized.record_counts,
      currency_primary: obs.normalized.currency,
      currencies_seen: obs.normalized.currencies,
      rejected_rows: obs.normalized.rejected_rows.slice(0, 50),
      rejected_row_count: obs.normalized.rejected_row_count,
      as_of_date: obs.normalized.as_of
    },
    sources: buildSourceRegister(obs.normalized, obs.websitePages),
    website: {
      pages: obs.websitePages.map((p) => ({
        requested_url: p.requested_url,
        final_url: p.final_url || null,
        ok: p.ok,
        status: p.status,
        http_status: p.http_status || null,
        title: p.title || null,
        description: p.description || null,
        headings: p.headings || [],
        is_https: p.is_https ?? null,
        security_headers_present: p.security_headers_present || [],
        security_headers_missing: p.security_headers_missing || [],
        discovered_routes: p.discovered_routes || null,
        link_counts: p.link_counts || null,
        visible_text_chars: p.visible_text_chars || 0,
        text_excerpt: p.text_excerpt ? p.text_excerpt.slice(0, 2000) : null,
        error: p.error || null
      }))
    },
    organization: orgRun.output,
    metrics: inv.finance.output.metrics,
    financial: inv.finance.output,
    commitments: inv.commitments.output,
    risk_register: reason.output?.risk_register || [],
    findings: allFindings,
    action_plan: plan.output,
    execution: {
      mode: exec.output?.mode || "draft_only",
      external_side_effects: exec.output?.external_side_effects ?? 0,
      approval_policy: exec.output?.approval_policy,
      drafts: exec.output?.drafts || [],
      tasks: exec.output?.tasks || []
    },
    approvals: {
      policy: "Human approval required before any external communication or record change. In this deployment nothing is transmitted externally.",
      pending_draft_count: (exec.output?.drafts || []).length,
      external_actions_taken: 0
    },
    verification: ver.output,
    briefings: {
      daily: learn.output?.daily_briefing || null,
      weekly: learn.output?.weekly_briefing || null
    },
    executive_summary: learn.output?.executive_summary || "",
    workers: workerRuns.map(({ output, ...meta }) => meta),
    worker_contracts: WORKER_CONTRACTS,
    limitations
  };
}

export function decideDraftReceipt({ report_id, draft_id, decision, reviewer_note }) {
  if (!report_id || !draft_id || !["approve_for_external_review", "reject", "request_changes"].includes(decision)) {
    throw new OpsIntelError("INVALID_APPROVAL_DECISION", "Provide report_id, draft_id, and decision in approve_for_external_review | reject | request_changes.", 400);
  }
  const issuedAt = new Date().toISOString();
  const payload = { report_id: String(report_id).slice(0, 60), draft_id: String(draft_id).slice(0, 60), decision, reviewer_note: String(reviewer_note || "").slice(0, 500), issued_at: issuedAt };
  return {
    ...payload,
    receipt_hash: sha256Hex(canonicalize(payload)),
    delivery_status: "not_sent_no_connector_configured",
    note: "This receipt records your review decision locally. Sesha has no email, accounting, or bank connector configured in this runtime, so nothing was transmitted. Apply the draft in your own verified system."
  };
}

function csvEscape(v) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function findingsToCsv(report) {
  const rows = [
    ["finding_id", "category", "severity", "title", "amount_minor", "currency", "verification_status", "business_significance", "recommended_actions", "evidence_refs"]
  ];
  for (const f of report.findings || []) {
    rows.push([
      f.id, f.category, f.severity, f.title, f.amount_minor ?? "",
      report.financial?.currency || "", f.verification_status, f.business_significance,
      (f.recommended_actions || []).join(" | "),
      (f.evidence || []).map((e) => e.ref).join(" | ")
    ]);
  }
  return rows.map((r) => r.map(csvEscape).join(",")).join("\r\n") + "\r\n";
}

export function tasksToCsv(report) {
  const rows = [["task_key", "finding_id", "priority", "owner_role", "status", "due_suggestion", "title"]];
  for (const t of report.execution?.tasks || []) {
    rows.push([t.task_key, t.finding_id, t.priority, t.owner_role, t.status, t.due_suggestion, t.title]);
  }
  return rows.map((r) => r.map(csvEscape).join(",")).join("\r\n") + "\r\n";
}

export function reportToMarkdown(report) {
  const lines = [
    `# Sesha Operations Investigation — ${report.report_id}`,
    "",
    `> ${report.data_provenance.label}`,
    "",
    `- Engine: ${report.engine_version}`,
    `- As of: ${report.as_of}`,
    `- Created: ${report.created_at}`,
    `- Verification status: **${report.verification_status}**`,
    `- External side effects: **${report.execution.external_side_effects}** (draft-only)`,
    "",
    "## Executive summary",
    report.executive_summary,
    "",
    "## Findings",
    ...(report.findings || []).flatMap((f) => [
      `### [${f.severity.toUpperCase()}] ${f.title} (${f.id})`,
      `- What we examined: ${f.what_we_examined}`,
      `- Sources: ${f.sources.join(", ")}`,
      `- Reasoning: ${f.reasoning}`,
      `- Uncertainty: ${f.uncertainty.join(" ")}`,
      `- Business significance: ${f.business_significance}`,
      `- Recommended actions: ${f.recommended_actions.join(" | ")}`,
      `- Verification status: ${f.verification_status}`,
      `- Evidence: ${f.evidence.map((e) => `${e.ref} — ${e.detail}`).join("; ")}`,
      ""
    ]),
    "## Limitations",
    ...(report.limitations || []).map((l) => `- ${l}`),
    ""
  ];
  return lines.join("\n");
}
