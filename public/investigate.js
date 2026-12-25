import { answerReportQuestion } from "./report-questions.js";

// Sesha Investigate workbench — client UI for the stateless evidence-backed operations engine.
// Talks only to same-origin /api/investigations/* endpoints. Never sends drafts externally.

const root = document.getElementById("investigate-panel");
const mainPanel = document.querySelector(".main-panel");
const contextLabel = document.querySelector(".header-context");

const state = {
  report: null,
  activeTab: "findings",
  severity: "all",
  busy: false,
  files: { invoice: null, payment: null, expense: null },
  receipts: {}
};

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (minor, cur = "USD") => `${((Number(minor) || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${esc(cur)}`;
const todayIso = () => new Date().toISOString().slice(0, 10);

function shellHtml() {
  return `
    <div class="inv-topbar">
      <div>
        <div class="inv-kicker">Sesha · Evidence-backed investigation</div>
        <h2>Investigate business operations</h2>
        <p class="inv-sub">Examine a public business website, reconcile invoice, payment and expense records, and receive findings with sources, evidence, uncertainty and verification status. Execution is draft-only.</p>
      </div>
      <div class="inv-top-actions">
        <a class="inv-btn" href="https://vishn.pages.dev/contact.html?intent=pilot" target="_blank" rel="noopener noreferrer">First-pilot route ↗</a>
        <button class="inv-btn ghost" type="button" data-inv-action="close">Close</button>
      </div>
    </div>

    <form class="inv-card" id="inv-form">
      <h3>1 · Provide business evidence</h3>
      <p class="inv-hint">Use non-confidential records on this public evaluation deployment. Public web fetching blocks private, loopback and internal network addresses (SSRF protection) and follows at most 3 validated redirects.</p>
      <div class="inv-grid-2">
        <label class="inv-field">Business website URL (public)
          <input type="url" id="inv-url" placeholder="https://yourbusiness.com" autocomplete="url" inputmode="url">
          <small>Examines homepage plus up to 2 same-origin pricing/contact pages.</small>
        </label>
        <div class="inv-grid-2">
          <label class="inv-field">Analysis as-of date
            <input type="date" id="inv-as-of" value="${todayIso()}">
          </label>
          <label class="inv-field">Primary currency
            <select id="inv-currency">
              ${["USD", "EUR", "GBP", "INR", "AUD", "CAD", "SGD", "AED"].map((c) => `<option value="${c}">${c}</option>`).join("")}
            </select>
          </label>
        </div>
      </div>
      <label class="inv-field inv-mt-12">Business question or focus (optional)
        <textarea id="inv-question" placeholder="e.g. Where is our cash tied up and which customer balances should we review first?"></textarea>
      </label>

      <h3 class="inv-mt-20">2 · Attach financial CSV records (optional)</h3>
      <p class="inv-hint">CSV files are read into the request and analysed deterministically. Include due_date on invoices and invoice_id on payments for strongest matching. Missing fields produce stated limitations, not guessed values.</p>
      <div class="inv-uploads">
        <div class="inv-upload">
          <label for="inv-file-invoices">Invoices CSV</label>
          <input type="file" id="inv-file-invoices" accept=".csv,text/csv" data-file-kind="invoice">
          <small id="inv-file-label-invoice">No file attached · <a class="inv-link" href="/templates/invoices.csv" download>template</a></small>
        </div>
        <div class="inv-upload">
          <label for="inv-file-payments">Payments CSV</label>
          <input type="file" id="inv-file-payments" accept=".csv,text/csv" data-file-kind="payment">
          <small id="inv-file-label-payment">No file attached · <a class="inv-link" href="/templates/payments.csv" download>template</a></small>
        </div>
        <div class="inv-upload">
          <label for="inv-file-expenses">Expenses CSV</label>
          <input type="file" id="inv-file-expenses" accept=".csv,text/csv" data-file-kind="expense">
          <small id="inv-file-label-expense">No file attached · <a class="inv-link" href="/templates/expenses.csv" download>template</a></small>
        </div>
      </div>

      <div class="inv-grid-2 inv-mt-12">
        <label class="inv-field">Or paste CSV text
          <textarea id="inv-csv-text" placeholder="invoice_id,customer,due_date,issue_date,amount,currency&#10;INV-1001,Example Client Ltd,2026-11-15,2026-10-16,2400.00,USD"></textarea>
        </label>
        <div>
          <label class="inv-field">Pasted CSV record type
            <select id="inv-csv-kind">
              <option value="auto">Auto-detect from headers</option>
              <option value="invoice">Invoices</option>
              <option value="payment">Payments</option>
              <option value="expense">Expenses</option>
            </select>
          </label>
          <details class="inv-mt-10 inv-details-font">
            <summary class="inv-summary">Compare against a prior report (optional)</summary>
            <label class="inv-field">Paste JSON from a previous report export
              <textarea id="inv-prior-json" placeholder='{"as_of":"2026-12-01","metrics":{...}}'></textarea>
            </label>
          </details>
        </div>
      </div>

      <div class="inv-form-actions">
        <button class="inv-btn accent" type="submit" id="inv-run-btn">Run investigation →</button>
        <button class="inv-btn" type="button" data-inv-action="run-demo">Run labelled synthetic test demo</button>
        <button class="inv-btn ghost" type="button" data-inv-action="clear-files">Clear attached CSVs</button>
      </div>
      <div id="inv-status" class="inv-status hidden" role="status" aria-live="polite"></div>
    </form>

    <div id="inv-results"></div>

    <section class="inv-pilot">
      <h3>First-pilot offer — bring your own financial records</h3>
      <p>We are onboarding initial Sesha pilot businesses for financial-operations investigation: receivables review, payment reconciliation, revenue-assurance checks and weekly exception briefings on your own exports. No payment barrier before value is demonstrated. All external communication and record changes remain read-only or draft-only until you approve them.</p>
      <div class="inv-top-actions">
        <a class="inv-btn light" href="https://vishn.pages.dev/contact.html?intent=pilot" target="_blank" rel="noopener noreferrer">Request a pilot conversation ↗</a>
        <a class="inv-btn outline" href="https://github.com/Vishn-AI/sesha" target="_blank" rel="noopener noreferrer">Inspect source repository ↗</a>
      </div>
    </section>
  `;
}

function openInvestigate() {
  root.classList.remove("hidden");
  document.getElementById("welcome")?.classList.add("hidden");
  document.getElementById("task-panel")?.classList.add("hidden");
  document.getElementById("activity-panel")?.classList.add("hidden");
  const msgs = document.getElementById("messages");
  if (msgs) msgs.classList.add("hidden");
  mainPanel?.classList.add("investigate-active");
  if (contextLabel) contextLabel.textContent = "Investigate";
  document.querySelectorAll(".side-link.selected").forEach((b) => b.classList.remove("selected"));
  document.getElementById("investigate-link")?.classList.add("selected");
  document.getElementById("sidebar")?.classList.remove("open");
}

export function closeInvestigate() {
  root.classList.add("hidden");
  mainPanel?.classList.remove("investigate-active");
  const msgs = document.getElementById("messages");
  if (msgs) msgs.classList.remove("hidden");
  if (contextLabel) contextLabel.textContent = "Operations";
  document.getElementById("investigate-link")?.classList.remove("selected");
}

function isInvestigateOpen() {
  return !root.classList.contains("hidden");
}

function setStatus(text, kind = "") {
  const box = document.getElementById("inv-status");
  box.classList.remove("hidden", "error", "ok");
  if (kind) box.classList.add(kind);
  box.textContent = text;
}

async function runInvestigation(payload) {
  if (state.busy) return;
  state.busy = true;
  document.getElementById("inv-run-btn").disabled = true;
  setStatus("Running 9-stage investigation: observing public pages and records, reconciling invoices and payments, coordinating 10 specialist workers, and verifying evidence references…");
  try {
    const res = await fetch("/api/investigations/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const err = data.error || {};
      const msg = typeof err === "string" ? err : err.message || `Request failed (HTTP ${res.status}).`;
      const code = typeof err === "object" && err.code ? ` [${err.code}]` : "";
      throw new Error(msg + code);
    }
    state.report = data.report;
    state.activeTab = "findings";
    state.severity = "all";
    state.receipts = {};
    setStatus(`Investigation ${data.report.report_id} completed with verification status: ${data.report.verification_status}. Review findings and evidence below.`, "ok");
    renderResults();
    document.getElementById("inv-results").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    setStatus(err.message || "Investigation failed.", "error");
  } finally {
    state.busy = false;
    document.getElementById("inv-run-btn").disabled = false;
  }
}

function renderResults() {
  const r = state.report;
  const container = document.getElementById("inv-results");
  if (!r) { container.innerHTML = ""; return; }
  const cur = r.financial?.currency || "USD";
  const m = r.metrics || {};
  const isSynthetic = r.data_provenance.classification === "synthetic_demonstration_records";

  const tabs = [
    ["findings", `Findings (${r.findings.length})`],
    ["financial", "Financial detail"],
    ["actions", `Actions & drafts (${r.execution.tasks.length})`],
    ["briefings", "Briefings"],
    ["evidence", "Evidence & verification"]
  ];

  container.innerHTML = `
    <div class="inv-provenance ${isSynthetic ? "" : "real"}">
      <strong>${isSynthetic ? "Synthetic demonstration data" : "Evidence provenance"}:</strong> ${esc(r.data_provenance.label)} ${esc(r.data_provenance.explanation)}
    </div>
    <div class="inv-card">
      <div class="inv-res-head">
        <div>
          <h3>Investigation ${esc(r.report_id)}</h3>
          <div class="inv-muted">As of ${esc(r.as_of)} · Engine ${esc(r.engine_version)} · Cycle OBSERVE → UNDERSTAND → INVESTIGATE → REASON → PLAN → COORDINATE → EXECUTE → VERIFY → LEARN</div>
        </div>
        <div class="inv-badges">
          <span class="inv-badge ${r.verification_status === "verified" ? "good" : "bad"}">Verification: ${esc(r.verification_status)}</span>
          <span class="inv-badge neutral">Draft-only · ${r.execution.external_side_effects} external writes</span>
          <span class="inv-badge ${r.status === "completed" ? "good" : "neutral"}">${esc(r.status)}</span>
        </div>
      </div>

      <div class="inv-metrics">
        <div class="inv-metric"><small>Open receivables</small><strong>${money(m.total_outstanding_minor, cur)}</strong><span>${m.open_invoice_count} open invoice(s)</span></div>
        <div class="inv-metric"><small>Overdue receivables</small><strong>${money(m.total_overdue_minor, cur)}</strong><span>${m.overdue_invoice_count} overdue · ${m.overdue_share_pct}% of open</span></div>
        <div class="inv-metric"><small>DSO proxy</small><strong>${m.dso_proxy_days === null ? "n/a" : m.dso_proxy_days + " days"}</strong><span>Trailing 90d billing ratio</span></div>
        <div class="inv-metric"><small>Expenses analysed</small><strong>${money(m.total_expenses_minor, cur)}</strong><span>${m.expense_count} expense row(s)</span></div>
        <div class="inv-metric"><small>Unmatched payments</small><strong>${r.financial.reconciliation.unmatched_payment_count}</strong><span>${r.financial.reconciliation.orphan_payment_count} orphan invoice ref(s)</span></div>
      </div>

      <div class="inv-exports">
        <button class="inv-btn" type="button" data-inv-action="export" data-format="json">Download JSON</button>
        <button class="inv-btn" type="button" data-inv-action="export" data-format="markdown">Download report (.md)</button>
        <button class="inv-btn" type="button" data-inv-action="export" data-format="findings_csv">Findings CSV</button>
        <button class="inv-btn" type="button" data-inv-action="export" data-format="tasks_csv">Tasks CSV</button>
        <button class="inv-btn ghost" type="button" data-inv-action="copy-summary">Copy summary</button>
      </div>

      <div class="inv-tabs" role="tablist" aria-label="Investigation result sections">
        ${tabs.map(([id, label]) => `<button class="inv-tab" type="button" role="tab" id="inv-tab-${id}" aria-selected="${state.activeTab === id}" aria-controls="inv-tabpanel" data-inv-tab="${id}">${label}</button>`).join("")}
      </div>
      <div id="inv-tabpanel" role="tabpanel" aria-labelledby="inv-tab-${state.activeTab}">
        ${renderTab(r, cur)}
      </div>
    </div>
    <section class="inv-card inv-ask-card">
      <div><div class="inv-kicker">VISHN / REPORT QUERY</div><h3>Ask about this investigation</h3>
      <p class="inv-hint">Answers are limited to this report and include its evidence references. This is a deterministic report query, not open-ended conversation.</p></div>
      <form id="inv-ask-form" class="inv-ask-form">
        <input id="inv-ask-question" type="text" maxlength="500" required placeholder="e.g. Which receivables are overdue?">
        <button class="inv-btn accent" type="submit">Ask</button>
      </form>
      <div id="inv-ask-answer" role="status" aria-live="polite"></div>
    </section>
  `;
}

function renderTab(r, cur) {
  if (state.activeTab === "findings") {
    const sevs = ["all", "high", "medium", "low"];
    const list = r.findings.filter((f) => state.severity === "all" || f.severity === state.severity);
    return `
      <div class="inv-filters" role="group" aria-label="Filter findings by severity">
        ${sevs.map((s) => `<button class="inv-chip" type="button" aria-pressed="${state.severity === s}" data-inv-severity="${s}">${s === "all" ? `All (${r.findings.length})` : s[0].toUpperCase() + s.slice(1) + " (" + r.findings.filter((f) => f.severity === s).length + ")"}</button>`).join("")}
      </div>
      ${list.length ? list.map((f) => renderFinding(f, cur)).join("") : `<p class="inv-muted inv-mt-12">No findings match this severity filter.</p>`}
    `;
  }
  if (state.activeTab === "financial") {
    const fin = r.financial;
    const bucketRows = Object.entries(fin.metrics.aging_buckets || {}).map(([k, v]) => `<tr><td>${esc(k.replaceAll("_", " "))}</td><td>${v.count}</td><td>${money(v.amount_minor, cur)}</td></tr>`).join("");
    const debtorRows = fin.top_debtors.map((d) => `<tr><td>${esc(d.customer)}</td><td>${money(d.open_minor, cur)}</td><td>${money(d.overdue_minor, cur)}</td><td>${d.invoice_count}</td></tr>`).join("");
    const expRows = fin.expenses.by_category.map((e) => `<tr><td>${esc(e.key)}</td><td>${e.count}</td><td>${money(e.amount_minor, cur)}</td><td>${e.share_pct}%</td></tr>`).join("");
    const cashRows = fin.cash_flow_visibility.weekly_scheduled_inflows.map((w) => `<tr><td>${esc(w.week_start)} → ${esc(w.week_end)}</td><td>${w.due_invoice_count}</td><td>${money(w.scheduled_inflow_minor, cur)}</td></tr>`).join("");
    return `
      <h4 class="inv-h4-top">Receivables aging</h4>
      <div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>Aging bucket</th><th>Invoices</th><th>Outstanding</th></tr></thead><tbody>${bucketRows}</tbody></table></div>
      <h4 class="inv-h4-top-lg">Top customer balances (primary currency ${esc(cur)})</h4>
      <div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>Customer</th><th>Open</th><th>Overdue</th><th>Open invoices</th></tr></thead><tbody>${debtorRows || '<tr><td colspan="4">No open invoices.</td></tr>'}</tbody></table></div>
      <h4 class="inv-h4-top-lg">Cash-flow visibility (scheduled due dates, not a cash forecast)</h4>
      <div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>Window</th><th>Invoices due</th><th>Scheduled inflow</th></tr></thead><tbody>${cashRows}</tbody></table></div>
      <p class="inv-muted">Overdue unscheduled balance: ${money(fin.cash_flow_visibility.overdue_unscheduled_minor, cur)}. Historical weekly expense run-rate: ${fin.cash_flow_visibility.historical_weekly_expense_run_rate_minor === null ? esc(fin.cash_flow_visibility.expense_run_rate_note) : money(fin.cash_flow_visibility.historical_weekly_expense_run_rate_minor, cur)}.</p>
      <h4 class="inv-h4-top-lg">Expense categories</h4>
      <div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>Category</th><th>Rows</th><th>Amount</th><th>Share</th></tr></thead><tbody>${expRows || '<tr><td colspan="4">No expense records supplied.</td></tr>'}</tbody></table></div>
      <h4 class="inv-h4-top-lg">Reconciliation summary</h4>
      <div class="inv-kv">Matched by invoice_id: <strong>${fin.reconciliation.matched_by_invoice_id}</strong> · Matched by unique exact amount: <strong>${fin.reconciliation.matched_by_unique_amount}</strong> · Unmatched payments: <strong>${fin.reconciliation.unmatched_payment_count}</strong> (of which orphan invoice refs: ${fin.reconciliation.orphan_payment_count}) · Overpayments: <strong>${fin.reconciliation.overpayment_count}</strong></div>
    `;
  }
  if (state.activeTab === "actions") {
    return `
      ${(r.action_plan?.horizons || []).map((h) => `
        <div class="inv-finding">
          <h4>${esc(h.label)}</h4>
          <ul class="inv-kv">${h.actions.map((a) => `<li>${esc(a.action)} ${a.finding_id ? `<code>(${esc(a.finding_id)})</code>` : ""} ${a.requires_human_approval ? "<em>· human approval required</em>" : ""}</li>`).join("")}</ul>
        </div>
      `).join("")}
      <h4 class="inv-h4-top-lg">Draft communications (never sent by Sesha)</h4>
      <p class="inv-muted">${esc(r.execution.approval_policy || "")}</p>
      ${r.execution.drafts.map((d) => renderDraft(d)).join("")}
      <h4 class="inv-h4-top-lg">Limitations of this analysis</h4>
      <ul class="inv-kv">${r.limitations.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
    `;
  }
  if (state.activeTab === "briefings") {
    const b = r.briefings;
    return `
      <div class="inv-finding">
        <h4>${esc(b.daily?.title || "Daily briefing")}</h4>
        <p class="inv-kv">${esc(r.executive_summary)}</p>
        <div class="inv-kv"><strong>Top priorities:</strong><ul>${(b.daily?.top_priorities || []).map((p) => `<li>${esc(p)}</li>`).join("") || "<li>No open priority findings.</li>"}</ul></div>
        <p class="inv-muted">Period comparison: ${esc(b.daily?.period_comparison?.status)} — ${esc(b.daily?.period_comparison?.reason || b.daily?.period_comparison?.note || "")}</p>
      </div>
      <div class="inv-finding">
        <h4>${esc(b.weekly?.title || "Weekly report")}</h4>
        <span class="inv-badge ${b.weekly?.status === "insufficient_history" ? "neutral" : "good"}">${esc(b.weekly?.status || "unknown")}</span>
        ${b.weekly?.history_reason ? `<p class="inv-kv"><strong>insufficient_history:</strong> ${esc(b.weekly.history_reason)}</p>` : ""}
        <p class="inv-kv">Scheduled open-invoice inflows over next 28 days: <strong>${money(b.weekly?.scheduled_inflows_next_28_days_minor, cur)}</strong></p>
      </div>
    `;
  }
  return `
    <h4 class="inv-h4-top">Sources examined</h4>
    <div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>Source</th><th>Type</th><th>Status</th><th>Detail</th></tr></thead><tbody>
      ${r.sources.map((s) => `<tr><td>${s.url ? `<span class="inv-code">${esc(s.url)}</span>` : esc(s.label)}</td><td>${esc(s.type)}</td><td>${esc(s.status || "parsed")}</td><td>${s.http_status ? "HTTP " + s.http_status : s.accepted_rows !== undefined ? `${s.accepted_rows} accepted, ${s.rejected_rows_in_source} rejected` : (s.error?.message || "")}</td></tr>`).join("")}
    </tbody></table></div>

    <h4 class="inv-h4-top-lg">Independent verification checks</h4>
    <ul class="inv-kv">${(r.verification?.checks || []).map((c) => `<li><strong>${c.passed ? "PASS" : "FAIL"}</strong> ${esc(c.check_id)} — ${esc(c.detail)}</li>`).join("")}</ul>

    <h4 class="inv-h4-top-lg">9-stage execution trace</h4>
    <div class="inv-trace">${r.cycle.map((c) => `<div class="inv-trace-step"><strong>${c.sequence}. ${esc(c.stage)} (${c.duration_ms} ms)</strong>${esc(c.summary)}</div>`).join("")}</div>

    <h4 class="inv-h4-top-lg">Specialist worker execution records (${r.workers.length})</h4>
    <div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>Worker</th><th>Status</th><th>Permissions exercised</th><th>External side effects</th></tr></thead><tbody>
      ${r.workers.map((w) => `<tr><td>${esc(w.name)}</td><td>${esc(w.status)}</td><td>${esc((w.permissions_exercised || []).join(", "))}</td><td>${w.external_side_effects}</td></tr>`).join("")}
    </tbody></table></div>
  `;
}

function renderFinding(f, cur) {
  return `
    <article class="inv-finding">
      <div class="inv-finding-head">
        <div>
          <span class="inv-sev ${esc(f.severity)}">${esc(f.severity)}</span>
          <span class="inv-muted"> ${esc(f.id)} · ${esc(f.category)}</span>
          <h4>${esc(f.title)}</h4>
        </div>
        <span class="inv-badge">${f.amount_minor !== null && f.amount_minor !== undefined ? money(f.amount_minor, cur) : esc(f.verification_status)}</span>
      </div>
      <p class="inv-kv"><strong>What we examined:</strong> ${esc(f.what_we_examined)}</p>
      <p class="inv-kv"><strong>Reasoning:</strong> ${esc(f.reasoning)}</p>
      <p class="inv-kv"><strong>Uncertainty:</strong> ${esc(f.uncertainty.join(" "))}</p>
      <p class="inv-kv"><strong>Business significance:</strong> ${esc(f.business_significance)}</p>
      <div class="inv-kv"><strong>Recommended actions (human approval required):</strong><ul>${f.recommended_actions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></div>
      <details class="inv-mt-10">
        <summary class="inv-summary">Inspect sources &amp; evidence (${f.evidence.length}) · verification: ${esc(f.verification_status)}</summary>
        <div class="inv-evidence">
          ${f.evidence.map((e) => `<div class="inv-ev-row"><code>${esc(e.ref)}</code> — ${esc(e.detail)}</div>`).join("")}
        </div>
      </details>
    </article>
  `;
}

function renderDraft(d) {
  const receipt = state.receipts[d.draft_id];
  return `
    <div class="inv-draft">
      <strong>${esc(d.subject)}</strong>
      <div class="inv-muted">${d.recipient_customer ? `Customer: ${esc(d.recipient_customer)}` : "Internal draft"} · ${esc(d.approval_status)}</div>
      <pre id="draft-body-${esc(d.draft_id)}">${esc(d.body)}</pre>
      <div class="inv-form-actions inv-mt-8">
        <button class="inv-btn" type="button" data-inv-action="copy-draft" data-draft-id="${esc(d.draft_id)}">Copy draft</button>
        <button class="inv-btn primary" type="button" data-inv-action="draft-decision" data-decision="approve_for_external_review" data-draft-id="${esc(d.draft_id)}">Record approval to review externally</button>
        <button class="inv-btn ghost" type="button" data-inv-action="draft-decision" data-decision="reject" data-draft-id="${esc(d.draft_id)}">Reject draft</button>
      </div>
      ${receipt ? `<div class="inv-receipt"><strong>Receipt (${esc(receipt.decision)}):</strong> delivery status: <code>${esc(receipt.delivery_status)}</code>. ${esc(receipt.note)}</div>` : ""}
    </div>
  `;
}

function csvEscape(v) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildExport(format) {
  const r = state.report;
  const id = r.report_id;
  if (format === "json") return { content: JSON.stringify(r, null, 2), mime: "application/json", name: `${id}.json` };
  if (format === "findings_csv") {
    const rows = [["finding_id", "category", "severity", "title", "amount_minor", "currency", "verification_status", "recommended_actions", "evidence_refs"]];
    for (const f of r.findings) rows.push([f.id, f.category, f.severity, f.title, f.amount_minor ?? "", r.financial.currency, f.verification_status, f.recommended_actions.join(" | "), f.evidence.map((e) => e.ref).join(" | ")]);
    return { content: rows.map((row) => row.map(csvEscape).join(",")).join("\r\n"), mime: "text/csv", name: `${id}-findings.csv` };
  }
  if (format === "tasks_csv") {
    const rows = [["task_key", "finding_id", "priority", "owner_role", "status", "due_suggestion", "title"]];
    for (const t of r.execution.tasks) rows.push([t.task_key, t.finding_id, t.priority, t.owner_role, t.status, t.due_suggestion, t.title]);
    return { content: rows.map((row) => row.map(csvEscape).join(",")).join("\r\n"), mime: "text/csv", name: `${id}-tasks.csv` };
  }
  const md = [
    `# Sesha Investigation ${id}`,
    "",
    `> ${r.data_provenance.label}`,
    `As of ${r.as_of} · Verification: ${r.verification_status} · External side effects: ${r.execution.external_side_effects}`,
    "",
    r.executive_summary,
    "",
    ...r.findings.flatMap((f) => [`## [${f.severity}] ${f.title} (${f.id})`, f.reasoning, `- Uncertainty: ${f.uncertainty.join(" ")}`, `- Actions: ${f.recommended_actions.join(" | ")}`, `- Evidence: ${f.evidence.map((e) => `${e.ref} (${e.detail})`).join("; ")}`, ""])
  ].join("\n");
  return { content: md, mime: "text/markdown", name: `${id}.md` };
}

function downloadText({ content, mime, name }) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

if (root) {
  root.innerHTML = shellHtml();

  document.getElementById("investigate-link")?.addEventListener("click", openInvestigate);
  document.getElementById("open-investigate-card")?.addEventListener("click", openInvestigate);
  document.getElementById("run-sample-card")?.addEventListener("click", async () => {
    openInvestigate();
    const date = document.getElementById("inv-as-of")?.value || undefined;
    await runInvestigation({ demo: true, asOf: date });
  });
  document.getElementById("public-review-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const field = document.getElementById("public-review-url");
    const url = field?.value.trim();
    if (!url) return;
    openInvestigate();
    const target = document.getElementById("inv-url");
    if (target) target.value = url;
    document.getElementById("inv-question").value = "Review this public website for commercial clarity, contact and pricing paths, transport security, and observable operational trust signals. Cite each finding and state crawl limitations.";
    document.getElementById("inv-form")?.requestSubmit();
  });


  root.addEventListener("submit", (e) => {
    if (e.target?.id !== "inv-ask-form") return;
    e.preventDefault();
    const question = document.getElementById("inv-ask-question")?.value || "";
    const target = document.getElementById("inv-ask-answer");
    try {
      const answer = answerReportQuestion(question, state.report);
      target.innerHTML = `<div class="inv-ask-answer"><p>${esc(answer.answer).replaceAll("\\n", "<br>")}</p>${answer.evidence_refs.length ? `<small>Evidence: ${answer.evidence_refs.map(esc).join(" · ")}</small>` : ""}<small>Scope: current report only · ${esc(answer.status)}</small></div>`;
    } catch (error) {
      target.innerHTML = `<p class="inv-error">${esc(error.message)}</p>`;
    }
  });

  root.addEventListener("change", async (e) => {
    const input = e.target.closest("[data-file-kind]");
    if (!input) return;
    const kind = input.dataset.fileKind;
    const file = input.files?.[0];
    if (!file) { state.files[kind] = null; return; }
    if (file.size > 512 * 1024) {
      input.value = "";
      state.files[kind] = null;
      setStatus(`${file.name} exceeds the 512 KB per-file CSV limit.`, "error");
      return;
    }
    const text = await file.text();
    state.files[kind] = { name: file.name, text, csvType: kind };
    const lineCount = Math.max(0, text.split(/\r?\n/).filter(Boolean).length - 1);
    document.getElementById(`inv-file-label-${kind}`).textContent = `${file.name} (${lineCount} row(s) ready)`;
  });

  root.addEventListener("click", async (e) => {
    const tabBtn = e.target.closest("[data-inv-tab]");
    if (tabBtn) {
      state.activeTab = tabBtn.dataset.invTab;
      renderResults();
      return;
    }
    const sevBtn = e.target.closest("[data-inv-severity]");
    if (sevBtn) {
      state.severity = sevBtn.dataset.invSeverity;
      renderResults();
      return;
    }
    const btn = e.target.closest("[data-inv-action]");
    if (!btn) return;
    const action = btn.dataset.invAction;

    if (action === "close") closeInvestigate();
    if (action === "clear-files") {
      state.files = { invoice: null, payment: null, expense: null };
      ["invoice", "payment", "expense"].forEach((k) => {
        document.getElementById(`inv-file-${k}s`).value = "";
        document.getElementById(`inv-file-label-${k}`).innerHTML = `No file attached`;
      });
    }
    if (action === "run-demo") {
      await runInvestigation({ demo: true, asOf: document.getElementById("inv-as-of").value || undefined });
    }
    if (action === "export") {
      downloadText(buildExport(btn.dataset.format));
    }
    if (action === "copy-summary" && state.report) {
      const ok = await copyText(state.report.executive_summary + "\nReport: " + state.report.report_id + "\nVerification: " + state.report.verification_status);
      setStatus(ok ? "Summary copied to clipboard." : "Clipboard unavailable in this browser — use Download report.", ok ? "ok" : "error");
    }
    if (action === "copy-draft") {
      const d = state.report?.execution.drafts.find((x) => x.draft_id === btn.dataset.draftId);
      if (d) {
        const ok = await copyText(d.subject + "\n\n" + d.body);
        btn.textContent = ok ? "Copied (not sent)" : "Copy failed";
        setTimeout(() => { btn.textContent = "Copy draft"; }, 2200);
      }
    }
    if (action === "draft-decision") {
      btn.disabled = true;
      try {
        const res = await fetch("/api/investigations/approvals/decision", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ report_id: state.report.report_id, draft_id: btn.dataset.draftId, decision: btn.dataset.decision })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error?.message || "Decision failed.");
        state.receipts[btn.dataset.draftId] = data.receipt;
        state.activeTab = "actions";
        renderResults();
      } catch (err) {
        setStatus(err.message, "error");
      }
    }
  });

  document.getElementById("inv-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const websiteUrl = document.getElementById("inv-url").value.trim();
    const csvText = document.getElementById("inv-csv-text").value.trim();
    const csvKind = document.getElementById("inv-csv-kind").value;
    const files = Object.values(state.files).filter(Boolean);
    if (!websiteUrl && !csvText && !files.length) {
      setStatus("Provide a public website URL, attach/paste at least one CSV, or click 'Run labelled synthetic test demo' to inspect a synthetic run.", "error");
      return;
    }
    const payload = {
      website_url: websiteUrl || undefined,
      asOf: document.getElementById("inv-as-of").value || undefined,
      currency: document.getElementById("inv-currency").value,
      question: document.getElementById("inv-question").value.trim() || undefined
    };
    if (files.length) payload.csvFiles = files;
    if (csvText) {
      payload.csv = csvText;
      payload.csvName = "pasted-records.csv";
      if (csvKind !== "auto") payload.csvType = csvKind;
    }
    const priorRaw = document.getElementById("inv-prior-json").value.trim();
    if (priorRaw) {
      try {
        const parsed = JSON.parse(priorRaw);
        payload.prior_period = parsed.metrics ? { as_of: parsed.as_of || parsed.report_as_of || "prior", metrics: parsed.metrics } : { as_of: "prior", metrics: parsed };
      } catch {
        setStatus("Prior report JSON could not be parsed. Paste the full JSON downloaded from an earlier run, or clear that box.", "error");
        return;
      }
    }
    await runInvestigation(payload);
  });

  // Keep workspace navigation coherent with app.js (which owns workspace/task/activity panels).
  for (const id of ["workspace-link", "new-task", "activity-link"]) {
    document.getElementById(id)?.addEventListener("click", () => {
      if (isInvestigateOpen()) closeInvestigate();
    });
  }
  document.querySelectorAll(".suggestion[data-prompt]").forEach((b) => {
    b.addEventListener("click", () => { if (isInvestigateOpen()) closeInvestigate(); });
  });
  document.getElementById("prompt")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && isInvestigateOpen()) closeInvestigate();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isInvestigateOpen()) closeInvestigate();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && isInvestigateOpen()) closeInvestigate();
  });
}
