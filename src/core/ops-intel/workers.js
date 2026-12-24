/**
 * Ten functional specialist workers (Master Spec §12.5).
 * They are deterministic computational responsibilities, NOT ten independent language models.
 * Every worker declares: input_contract, output_contract, permissions, error_handling, verification.
 * None has external write permissions: EXECUTION produces draft artefacts only.
 */

import { analyzeFinance } from "./finance-engine.js";

const money = (minor, currency) => `${((minor || 0) / 100).toFixed(2)} ${currency}`;

export const WORKER_CONTRACTS = [
  {
    worker_id: "organizational_context",
    name: "Organizational Context",
    purpose: "Builds a structured representation of the business (offer, audience, revenue model signals, entities, customers, suppliers) strictly from supplied records and fetched page text.",
    input_contract: { required: ["as_of"], optional: ["website_result", "normalized_records", "question"] },
    output_contract: { required: ["business_profile", "known_entities", "evidence_quotes", "unknowns"] },
    permissions: ["read:normalized_records", "read:fetched_public_pages"],
    forbidden_permissions: ["network:post", "records:write", "messages:send"],
    error_handling: "Records unknowns explicitly when website or records are absent; never fills missing profile fields with invented values.",
    verification: "Every non-null business claim links to a fetched URL or source_ref; inference statements are labelled."
  },
  {
    worker_id: "research",
    name: "Research",
    purpose: "Examines public web presence and supplied documents/records for verifiable facts, pricing/contact transparency, commitments language, and source provenance.",
    input_contract: { required: [], optional: ["website_pages", "fetch_errors", "question"] },
    output_contract: { required: ["sources_examined", "observations", "web_findings", "unexamined_items"] },
    permissions: ["read:public_web_get_only"],
    forbidden_permissions: ["network:post", "private_network:access"],
    error_handling: "fetch_failed and blocked_by_ssrf_guard results are preserved verbatim in sources and limitations; investigation never substitutes guessed website content.",
    verification: "Every observation cites final_url and HTTP status from fetch results."
  },
  {
    worker_id: "finance",
    name: "Finance",
    purpose: "Computes receivables aging, cash-flow visibility, expense totals/category mix, and deterministic financial metrics.",
    input_contract: { required: ["normalized_records"] },
    output_contract: { required: ["currency", "metrics", "cash_flow_visibility", "expenses", "limitations"] },
    permissions: ["read:normalized_records"],
    forbidden_permissions: ["records:write", "ledger:post"],
    error_handling: "Missing row fields produce limitations and rejected_row counts; multi-currency rows are separated rather than converted with assumed FX rates.",
    verification: "Totals re-summed from normalized rows by Verification worker."
  },
  {
    worker_id: "revenue",
    name: "Revenue",
    purpose: "Assesses revenue assurance: potential duplicate billing, payment overpayments, unmatched cash, and collection exposure.",
    input_contract: { required: ["normalized_records", "finance_result"] },
    output_contract: { required: ["revenue_findings", "matched_payment_summary"] },
    permissions: ["read:normalized_records"],
    forbidden_permissions: ["invoices:write", "credit_notes:issue"],
    error_handling: "Pair-based signals are labelled candidates requiring source confirmation, never confirmed fraud/duplicates.",
    verification: "Each cited invoice/payment amount matches source row amount_minor."
  },
  {
    worker_id: "commitments",
    name: "Commitments",
    purpose: "Tracks explicit time-bound obligations: invoice due dates, due-in-7-days receivables, overdue commitments, and customer follow-up commitments.",
    input_contract: { required: ["normalized_records", "as_of"] },
    output_contract: { required: ["upcoming_due_invoices", "overdue_commitments", "tracked_deadlines_count"] },
    permissions: ["read:normalized_records"],
    forbidden_permissions: ["reminders:send", "calendars:write"],
    error_handling: "Invoices missing due_date are counted in undated_commitments and excluded from dated schedules.",
    verification: "Due windows computed strictly relative to supplied as_of date."
  },
  {
    worker_id: "risk",
    name: "Risk",
    purpose: "Builds a financial and operational risk register (concentration, delinquency, reconciliation, data completeness, web trust signals) with severity and uncertainty.",
    input_contract: { required: ["finance_result", "findings"] },
    output_contract: { required: ["risk_register", "highest_risk"] },
    permissions: ["read:findings_and_metrics"],
    forbidden_permissions: ["alerts:dispatch_external"],
    error_handling: "Risks are derived only from computed metrics/findings; if records are absent, states data-insufficiency risk instead of fabricating exposure.",
    verification: "Quantified risk amounts reference computed metric keys."
  },
  {
    worker_id: "planning",
    name: "Planning",
    purpose: "Turns verified findings into a sequenced 0–7 / 8–30 / 31–90 day action plan with owners-as-roles and linked finding IDs.",
    input_contract: { required: ["findings"] },
    output_contract: { required: ["horizons", "action_count"] },
    permissions: ["read:findings"],
    forbidden_permissions: ["tasks:create_external"],
    error_handling: "When findings list is empty, returns an explicit verification/monitoring plan rather than inventing remedial work.",
    verification: "Every planned action references an existing finding ID."
  },
  {
    worker_id: "execution",
    name: "Execution",
    purpose: "Prepares draft-only operational artefacts (collection follow-up drafts, task CSV rows, review checklist). Executes zero external writes.",
    input_contract: { required: ["findings", "normalized_records"] },
    output_contract: { required: ["mode", "external_side_effects", "drafts", "tasks"] },
    permissions: ["draft:create_in_memory"],
    forbidden_permissions: ["messages:send", "email:send", "accounting:write", "payments:initiate", "network:post"],
    error_handling: "All drafts carry approval_status='awaiting_human_approval' and human editable body text.",
    verification: "Verification worker asserts external_side_effects === 0 and every draft approval_status is pending/awaiting."
  },
  {
    worker_id: "verification",
    name: "Verification",
    purpose: "Independently re-checks reported totals against source rows, validates source_ref integrity, and confirms execution stayed draft-only.",
    input_contract: { required: ["normalized_records", "finance_result", "findings", "execution_output"] },
    output_contract: { required: ["status", "checks", "failed_checks"] },
    permissions: ["read:all_report_intermediates"],
    forbidden_permissions: ["override_findings_silently"],
    error_handling: "Any failed check downgrades report verification_status to 'failed' and lists exact failed check IDs.",
    verification: "Self-check invariants: checks array non-empty and deterministic recomputation from original input."
  },
  {
    worker_id: "reporting",
    name: "Reporting",
    purpose: "Produces executive summary, daily briefing, weekly report, and period-over-period comparisons (or explicit insufficient_history status).",
    input_contract: { required: ["finance_result", "findings", "verification_status"] },
    output_contract: { required: ["executive_summary", "daily_briefing", "weekly_briefing"] },
    permissions: ["read:verified_report_data"],
    forbidden_permissions: ["claims:embellish"],
    error_handling: "Trend comparisons without a supplied prior_period snapshot return status='insufficient_history' with exact reason.",
    verification: "All briefing figures copied directly from finance_result.metrics (same source of truth)."
  }
];

export const CONTRACT_BY_ID = Object.fromEntries(WORKER_CONTRACTS.map((c) => [c.worker_id, c]));

function validateRequired(obj, requiredKeys, label) {
  for (const key of requiredKeys) {
    if (obj === null || obj === undefined || obj[key] === undefined) {
      throw new Error(`${label} missing required contract field: ${key}`);
    }
  }
}

export function runWorker(workerId, context, clock = () => new Date().toISOString()) {
  const contract = CONTRACT_BY_ID[workerId];
  if (!contract) throw new Error(`Unknown worker: ${workerId}`);
  const startedAt = clock();
  const t0 = Date.now();
  try {
    validateRequired(context, contract.input_contract.required, `${workerId} input`);
    const output = WORKER_IMPL[workerId](context);
    validateRequired(output, contract.output_contract.required, `${workerId} output`);
    return {
      worker_id: workerId,
      name: contract.name,
      contract_version: "1.0.0",
      status: "completed",
      started_at: startedAt,
      duration_ms: Date.now() - t0,
      permissions_exercised: contract.permissions,
      external_side_effects: 0,
      error: null,
      output
    };
  } catch (err) {
    return {
      worker_id: workerId,
      name: contract.name,
      contract_version: "1.0.0",
      status: "failed",
      started_at: startedAt,
      duration_ms: Date.now() - t0,
      permissions_exercised: [],
      external_side_effects: 0,
      error: { message: String(err?.message || err).slice(0, 300), handled_by: contract.error_handling },
      output: null
    };
  }
}

const WORKER_IMPL = {
  organizational_context(ctx) {
    const pages = (ctx.website_pages || []).filter((p) => p.ok);
    const n = ctx.normalized_records;
    const firstPage = pages[0] || null;
    const customers = n ? [...new Set(n.invoices.map((i) => i.customer).filter(Boolean))] : [];
    const suppliers = n ? [...new Set(n.expenses.map((e) => e.vendor).filter(Boolean))] : [];
    const evidenceQuotes = firstPage
      ? [
          firstPage.title ? { source: firstPage.final_url, field: "title", text: firstPage.title } : null,
          firstPage.description ? { source: firstPage.final_url, field: "meta_description", text: firstPage.description } : null,
          ...firstPage.headings.slice(0, 4).map((h) => ({ source: firstPage.final_url, field: `h${h.level}`, text: h.text }))
        ].filter(Boolean)
      : [];
    const unknowns = [];
    if (!firstPage) unknowns.push("Public website content not fetched or not supplied — offer and market positioning not inferred from web.");
    if (!n || !n.record_counts.invoices) unknowns.push("Invoice ledger not supplied — revenue mix and customer concentration are unknown.");
    if (!n || !n.record_counts.expenses) unknowns.push("Expense ledger not supplied — supplier base and cost structure are unknown.");
    unknowns.push("Employee headcount, legal entity structure, and internal approval policies cannot be inferred reliably from public pages.");

    return {
      business_profile: {
        website_observed: Boolean(firstPage),
        page_title: firstPage?.title || null,
        self_description: firstPage?.description || (firstPage ? firstPage.text_excerpt.slice(0, 320) : null),
        positioning_basis: firstPage ? "Quoted directly from fetched page metadata/headings below (no external LLM paraphrase claimed)." : "No web source available.",
        stated_question: ctx.question || null
      },
      known_entities: {
        customers_from_invoices: customers.slice(0, 50),
        customer_count: customers.length,
        suppliers_from_expenses: suppliers.slice(0, 50),
        supplier_count: suppliers.length
      },
      evidence_quotes: evidenceQuotes,
      unknowns
    };
  },

  research(ctx) {
    const pages = ctx.website_pages || [];
    const observations = [];
    const webFindings = [];
    const sourcesExamined = pages.map((p) => ({
      url: p.final_url || p.requested_url,
      requested_url: p.requested_url,
      status: p.status,
      http_status: p.http_status || null,
      title: p.title || null,
      bytes_read: p.bytes_read || 0,
      fetched_at: p.fetched_at || null,
      error: p.error || null
    }));

    for (const p of pages) {
      if (!p.ok) continue;
      const origin = new URL(p.final_url).origin;
      observations.push({
        source: p.final_url,
        observation: `Fetched ${p.http_status} over ${p.is_https ? "HTTPS" : "HTTP"}; ${p.visible_text_chars} visible characters and ${p.headings.length} headings (h1–h3) extracted.`,
        kind: "observed_fact"
      });
      if (!p.is_https) {
        webFindings.push({
          id: "WEB-NON-HTTPS",
          category: "web_trust",
          severity: "medium",
          title: "Public site responded over unencrypted HTTP",
          what_we_examined: "Protocol of the final fetched URL.",
          evidence_found: [{ ref: p.final_url, kind: "http_header", detail: `Final URL ${p.final_url} uses http:` }],
          supported_conclusions: ["Browsers label plain HTTP pages as not secure and traffic between visitor and site is unencrypted."],
          uncertainties: ["A reverse proxy or load balancer may terminate HTTPS separately; this check tested the exact URL supplied."],
          business_significance: "Weak transport security reduces buyer trust on a business evaluation journey.",
          recommended_actions: ["Serve the canonical site over HTTPS and redirect HTTP permanently."],
          sources: [p.final_url],
          verification_status: "observed_http_response"
        });
      }
      if (!p.discovered_routes.pricing_mentioned_in_text && !p.discovered_routes.pricing_url) {
        webFindings.push({
          id: "WEB-PRICING-NOT-FOUND",
          category: "commercial_transparency",
          severity: "low",
          title: "Pricing not located on examined public pages",
          what_we_examined: "Fetched page visible text and same-origin navigation links for pricing/plans references.",
          evidence_found: [{ ref: p.final_url, detail: `Examined ${p.link_counts.internal} unique internal links and visible page text; no explicit pricing link or price pattern matched.` }],
          supported_conclusions: ["A prospective buyer cannot confirm pricing from the examined pages alone."],
          uncertainties: ["Pricing may exist on unlinked pages, PDF proposals, or quote-only sales flows not crawled.", "Not all businesses publish prices; quote-based models are common."],
          business_significance: "Unclear commercial terms add friction for self-serve evaluation (relevant to Sesha's own principle of demonstrating value before paywalls).",
          recommended_actions: ["If self-serve sales is desired, state pricing or starting engagement terms and link them from primary navigation."],
          sources: [p.final_url],
          verification_status: "observed_page_content_limited_crawl"
        });
      }
      if (!p.discovered_routes.contact_url && !p.discovered_routes.contact_mentioned_in_text) {
        webFindings.push({
          id: "WEB-CONTACT-NOT-FOUND",
          category: "conversion_path",
          severity: "medium",
          title: "No obvious contact or pilot route detected on examined pages",
          what_we_examined: "Same-origin links and text patterns for contact/demo/get-in-touch routes.",
          evidence_found: [{ ref: origin, detail: "Neither a /contact-style internal link nor explicit contact/demo phrasing was detected on the fetched page(s)." }],
          supported_conclusions: ["A visitor finishing evaluation may lack a clear next step from the examined page(s)."],
          uncertainties: ["Contact details may live in a footer image, JS-rendered widget, or separate subdomain not crawled (max crawl depth is small and JS is not executed)."],
          business_significance: "A broken or hidden conversion path loses otherwise-interested prospects.",
          recommended_actions: ["Add a persistent plain-text Contact / Pilot link in primary navigation and page footer."],
          sources: [p.final_url],
          verification_status: "observed_page_content_static_html_only"
        });
      }
      if (p.security_headers_missing.includes("content-security-policy") || p.security_headers_missing.includes("x-content-type-options")) {
        observations.push({
          source: p.final_url,
          observation: `Security headers present: ${p.security_headers_present.length ? p.security_headers_present.join(", ") : "none of the four checked baseline headers"}.`,
          kind: "observed_fact"
        });
      }
    }

    return {
      sources_examined: sourcesExamined,
      observations,
      web_findings: webFindings,
      unexamined_items: [
        "Pages behind login, JavaScript-only client rendering, PDFs, and non-HTML downloads were not opened.",
        "Only a small bounded set of public pages is fetched (primary URL plus at most 2 same-origin pricing/contact pages)."
      ]
    };
  },

  finance(ctx) {
    return analyzeFinance(ctx.normalized_records);
  },

  revenue(ctx) {
    const fin = ctx.finance_result;
    const revFindings = fin.findings.filter((f) => f.category === "revenue_assurance" || f.category === "receivables");
    return {
      revenue_findings: revFindings.map((f) => f.id),
      matched_payment_summary: fin.reconciliation
    };
  },

  commitments(ctx) {
    const n = ctx.normalized_records;
    const asOf = ctx.as_of;
    const in7 = new Date(Date.parse(asOf + "T00:00:00Z") + 7 * 86400000).toISOString().slice(0, 10);
    const open = n.invoices.filter((i) => i.status !== "void" && i.outstanding_minor > 0 && i.currency === n.currency);
    const upcoming = open.filter((i) => i.due_date && i.due_date >= asOf && i.due_date <= in7);
    const overdue = open.filter((i) => i.due_date && i.due_date < asOf);
    const undated = open.filter((i) => !i.due_date);
    return {
      upcoming_due_invoices: upcoming.map((i) => ({ invoice_id: i.invoice_id, customer: i.customer, due_date: i.due_date, outstanding_minor: i.outstanding_minor, source_ref: i.source_ref })),
      upcoming_due_total_minor: upcoming.reduce((s, i) => s + i.outstanding_minor, 0),
      overdue_commitments: { count: overdue.length, amount_minor: overdue.reduce((s, i) => s + i.outstanding_minor, 0) },
      undated_open_invoices: undated.length,
      tracked_deadlines_count: upcoming.length + overdue.length
    };
  },

  risk(ctx) {
    const fin = ctx.finance_result;
    const m = fin.metrics;
    const risks = [];
    if (m.open_invoice_count > 0) {
      const topDebtor = fin.top_debtors[0];
      const concentration = m.total_outstanding_minor ? (topDebtor.open_minor / m.total_outstanding_minor) * 100 : 0;
      if (concentration >= 30) {
        risks.push({
          risk_id: "RISK-CONCENTRATION",
          severity: concentration >= 50 ? "high" : "medium",
          description: `Top debtor (${topDebtor.customer}) accounts for ${concentration.toFixed(1)}% of open receivables.`,
          quantified_amount_minor: topDebtor.open_minor,
          mitigation: "Set account-specific credit limits and staggered collection touchpoints."
        });
      }
      if (m.overdue_share_pct >= 25) {
        risks.push({
          risk_id: "RISK-DELINQUENCY",
          severity: m.overdue_share_pct >= 40 ? "high" : "medium",
          description: `${m.overdue_share_pct}% of open receivable value is past due.`,
          quantified_amount_minor: m.total_overdue_minor,
          mitigation: "Enforce pre-due reminders and escalate accounts >30 days overdue with human-approved drafts."
        });
      }
    }
    const rec = fin.reconciliation;
    if (rec.unmatched_payment_count >= 3) {
      risks.push({
        risk_id: "RISK-RECONCILIATION-GAP",
        severity: "medium",
        description: `${rec.unmatched_payment_count} payments could not be deterministically matched, risking false overdue flags.`,
        quantified_amount_minor: fin.findings.find((f) => f.id === "REC-UNAPPLIED-CASH")?.amount_minor || 0,
        mitigation: "Reconcile remittances before sending collection notices."
      });
    }
    risks.push({
      risk_id: "RISK-EVIDENCE-COMPLETENESS",
      severity: fin.limitations.length >= 3 ? "medium" : "low",
      description: `${fin.limitations.length} explicit data/scope limitation(s) apply to this investigation.`,
      quantified_amount_minor: null,
      mitigation: "Close listed evidence gaps before treating financial conclusions as audit-complete."
    });
    return {
      risk_register: risks,
      highest_risk: risks.find((r) => r.severity === "high") || risks[0] || null
    };
  },

  planning(ctx) {
    const findings = ctx.findings || [];
    const horizons = [
      { window: "0_7_days", label: "Days 0–7: protect cash and confirm exceptions", actions: [] },
      { window: "8_30_days", label: "Days 8–30: fix process causes", actions: [] },
      { window: "31_90_days", label: "Days 31–90: institutionalize monitoring", actions: [] }
    ];
    for (const f of findings) {
      const target = f.severity === "high" ? horizons[0] : f.category === "commercial_transparency" || f.category === "conversion_path" ? horizons[0] : horizons[1];
      const actionText = f.recommended_actions[0] || "Review finding evidence.";
      if (!target.actions.some((a) => a.finding_id === f.id)) {
        target.actions.push({ finding_id: f.id, severity: f.severity, action: actionText, requires_human_approval: true });
      }
    }
    horizons[2].actions.push(
      { finding_id: null, severity: "low", action: "Re-run this investigation weekly with an exported snapshot to enable period-over-period variance briefings.", requires_human_approval: false },
      { finding_id: null, severity: "low", action: "Standardize CSV exports to include invoice_id on payment rows and due_date on all invoices.", requires_human_approval: false }
    );
    const totalActions = horizons.reduce((s, h) => s + h.actions.length, 0);
    return { horizons, action_count: totalActions };
  },

  execution(ctx) {
    const fin = ctx.finance_result;
    const currency = fin.currency;
    const drafts = [];
    const asOf = ctx.as_of;
    for (const debtor of fin.top_debtors.filter((d) => d.overdue_minor > 0).slice(0, 5)) {
      const invs = fin.overdue_invoices.filter((i) => i.customer === debtor.customer);
      const subject = `Account statement review — ${debtor.customer} (${currency} ${(debtor.overdue_minor / 100).toFixed(2)} past due)`;
      const body = [
        `Hello ${debtor.customer} accounts team,`,
        "",
        `We are reconciling our open receivables as of ${asOf}. Our records show the following open item(s) past their due date:`,
        ...invs.map((i) => `- Invoice ${i.invoice_id}: due ${i.due_date}, outstanding ${money(i.outstanding_minor, currency)} (${i.days_overdue} days past due)`),
        `Total past due per our ledger: ${money(debtor.overdue_minor, currency)}.`,
        "",
        "If any item is disputed, already paid, or covered by an agreed payment plan, please share the reference or remittance details so we can reconcile our records.",
        "",
        "[Draft prepared by Sesha — review and approve before sending through your own mail system.]"
      ].join("\n");
      drafts.push({
        draft_id: `DRAFT-${String(drafts.length + 1).padStart(3, "0")}`,
        kind: "collection_email_draft",
        recipient_customer: debtor.customer,
        recipient_email: null,
        recipient_email_note: "Recipient email is never guessed from customer name; fill from your verified contacts before sending.",
        subject,
        body,
        related_amount_minor: debtor.overdue_minor,
        evidence_refs: debtor.refs || invs.map((i) => i.source_ref),
        approval_status: "awaiting_human_approval",
        auto_send_enabled: false
      });
    }
    if (!drafts.length) {
      drafts.push({
        draft_id: "DRAFT-OPS-REVIEW",
        kind: "internal_review_note",
        recipient_customer: null,
        subject: `Internal operations review — ${asOf}`,
        body: `No customer collection emails were drafted because no overdue open receivables were found in primary currency ${currency}.\n\nReview open items:\n- Findings requiring review: ${ctx.findings.length}\n- Reconciliation exceptions: ${fin.reconciliation.residual_unmatched_payments.length} unmatched payment row(s) listed in report.\n\n[Draft prepared by Sesha — internal use only.]`,
        related_amount_minor: null,
        evidence_refs: fin.findings.flatMap((f) => (f.evidence_found || []).map((e) => e.ref)).slice(0, 10),
        approval_status: "awaiting_human_approval",
        auto_send_enabled: false
      });
    }

    const tasks = ctx.findings.flatMap((f) =>
      f.recommended_actions.map((action, idx) => ({
        task_key: `${f.id}-A${idx + 1}`,
        finding_id: f.id,
        title: action,
        priority: f.severity,
        owner_role: f.category === "commercial_transparency" || f.category === "conversion_path" || f.category === "web_trust" ? "website_owner" : "finance_operations_lead",
        status: "proposed_not_created_externally",
        due_suggestion: f.severity === "high" ? new Date(Date.parse(asOf) + 3 * 86400000).toISOString().slice(0, 10) : new Date(Date.parse(asOf) + 14 * 86400000).toISOString().slice(0, 10)
      }))
    );

    return {
      mode: "draft_only",
      external_side_effects: 0,
      approval_policy: "No draft can be sent, posted, or synced by Sesha without explicit human approval and an external configured connector (none configured in this runtime).",
      drafts,
      tasks
    };
  },

  verification(ctx) {
    const n = ctx.normalized_records;
    const fin = ctx.finance_result;
    const ex = ctx.execution_output;
    const checks = [];
    const add = (id, passed, detail) => checks.push({ check_id: id, passed: Boolean(passed), detail });

    const asOf = fin.as_of;
    const recomputedOpen = n.invoices
      .filter((i) => i.currency === fin.currency && i.status !== "void" && i.outstanding_minor > 0)
      .reduce((s, i) => s + i.outstanding_minor, 0);
    add("RECOMPUTE_OPEN_AR", recomputedOpen === fin.metrics.total_outstanding_minor, `Recomputed ${recomputedOpen} vs reported ${fin.metrics.total_outstanding_minor}`);

    const recomputedOverdue = n.invoices
      .filter((i) => i.currency === fin.currency && i.status !== "void" && i.outstanding_minor > 0 && i.due_date && i.due_date < asOf)
      .reduce((s, i) => s + i.outstanding_minor, 0);
    add("RECOMPUTE_OVERDUE_AR", recomputedOverdue === fin.metrics.total_overdue_minor, `Recomputed ${recomputedOverdue} vs reported ${fin.metrics.total_overdue_minor}`);

    const validRefs = new Set(n.source_records.map((r) => r.source_ref || r.id));
    const badRefs = [];
    let checkedRefs = 0;
    for (const f of ctx.findings) {
      for (const ev of f.evidence || f.evidence_found || []) {
        if (typeof ev.ref === "string" && ev.ref.includes("#row:")) {
          checkedRefs += 1;
          if (!validRefs.has(ev.ref)) badRefs.push(ev.ref);
        }
      }
    }
    add("EVIDENCE_REFS_EXIST_IN_INPUT", badRefs.length === 0, `${checkedRefs} row-level evidence refs checked; ${badRefs.length} unresolved.${badRefs.length ? " Examples: " + badRefs.slice(0, 3).join(", ") : ""}`);

    add("EXECUTION_DRAFT_ONLY_ZERO_SIDE_EFFECTS", ex && ex.external_side_effects === 0 && ex.mode === "draft_only", `mode=${ex?.mode}, external_side_effects=${ex?.external_side_effects}`);
    add("ALL_DRAFTS_AWAIT_APPROVAL", ex && ex.drafts.every((d) => d.approval_status === "awaiting_human_approval" && d.auto_send_enabled === false), `${ex?.drafts.length || 0} draft(s) checked`);

    const findingsComplete = ctx.findings.every(
      (f) => f.sources?.length && (f.evidence?.length || 0) > 0 && f.reasoning && f.uncertainty && f.business_significance && f.recommended_actions?.length && f.verification_status
    );
    add("FINDING_SCHEMA_COMPLETE", findingsComplete, `Checked ${ctx.findings.length} finding(s) for sources, evidence, reasoning, uncertainty, significance, actions, and verification status.`);

    const failed = checks.filter((c) => !c.passed);
    return { status: failed.length ? "failed" : "verified", checks, failed_checks: failed.map((c) => c.check_id) };
  },

  reporting(ctx) {
    const fin = ctx.finance_result;
    const m = fin.metrics;
    const cur = fin.currency;
    const prior = ctx.prior_period || null;

    const currentPeriodFacts = {
      as_of: fin.as_of,
      open_receivables_minor: m.total_outstanding_minor,
      overdue_minor: m.total_overdue_minor,
      overdue_count: m.overdue_invoice_count,
      expenses_analysed_minor: m.total_expenses_minor,
      finding_count: ctx.findings.length,
      high_severity_findings: ctx.findings.filter((f) => f.severity === "high").length
    };

    let comparison;
    if (prior && typeof prior === "object" && prior.metrics && prior.as_of) {
      comparison = {
        status: "compared_against_prior_snapshot",
        prior_as_of: prior.as_of,
        deltas: {
          open_receivables_minor: m.total_outstanding_minor - (prior.metrics.total_outstanding_minor || 0),
          overdue_minor: m.total_overdue_minor - (prior.metrics.total_overdue_minor || 0),
          overdue_count: m.overdue_invoice_count - (prior.metrics.overdue_invoice_count || 0)
        },
        note: "Comparison is computed solely from caller-supplied prior snapshot metrics."
      };
    } else {
      comparison = {
        status: "insufficient_history",
        reason: "No prior period snapshot was supplied. Sesha reports current-period facts from real input rows and does not fabricate trend or variance percentages."
      };
    }

    const daily = {
      title: `Daily financial operations briefing — ${fin.as_of}`,
      scope: "Current snapshot period (not a historical time series)",
      status: "generated_from_supplied_records",
      facts: currentPeriodFacts,
      period_comparison: comparison,
      top_priorities: ctx.findings.slice(0, 3).map((f) => f.title),
      source_refs_note: "All figures derive from the uploaded/supplied records listed under sources."
    };

    const weekly = {
      title: `Weekly operations review — week containing ${fin.as_of}`,
      status: prior ? "current_period_plus_supplied_comparison" : "insufficient_history",
      history_status: prior ? "prior_snapshot_supplied" : "insufficient_history",
      history_reason: prior ? null : "Weekly trend, week-over-week variance, and recurring-vs-new exception classification require at least two dated snapshots. Supply prior_period.metrics to compute them.",
      facts: currentPeriodFacts,
      period_comparison: comparison,
      scheduled_inflows_next_28_days_minor: fin.cash_flow_visibility.weekly_scheduled_inflows.reduce((s, w) => s + w.scheduled_inflow_minor, 0)
    };

    return {
      executive_summary: `Analysed ${m.invoice_count} invoice(s), ${m.payment_count} payment(s), and ${m.expense_count} expense row(s) in ${cur} (as of ${fin.as_of}). Open receivables are ${money(m.total_outstanding_minor, cur)}, of which ${money(m.total_overdue_minor, cur)} is overdue. ${ctx.findings.length} evidence-backed finding(s) produced; independent verification status: ${ctx.verification_status}.`,
      daily_briefing: daily,
      weekly_briefing: weekly
    };
  }
};
