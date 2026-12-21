import { parseInvoiceCsv, parsePaymentCsv } from "./csv.js";
const $ = selector => document.querySelector(selector);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
async function post(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
const parseJson = (value, label) => {
  try { return JSON.parse(value); }
  catch { throw new Error(`${label} must contain valid JSON.`); }
};
const money = (minor, currency) => {
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  const amount = new Intl.NumberFormat("en", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / (10 ** digits));
  return `${currency} ${amount}`;
};


function bindCsvImport(inputSelector, textareaSelector, parser, label) {
  $(inputSelector)?.addEventListener("change", async event => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    const output = $("#receivables-result");
    if (file.size > 2 * 1024 * 1024) {
      output.innerHTML = `<p class="error">${escapeHtml(label)} CSV exceeds the 2 MB limit.</p>`;
      event.currentTarget.value = "";
      return;
    }
    try {
      const rows = parser(await file.text());
      $(textareaSelector).value = JSON.stringify(rows, null, 2);
      output.innerHTML = `<p>${rows.length} ${escapeHtml(label.toLowerCase())} records imported from ${escapeHtml(file.name)}. Review the parsed records, then run the assessment.</p>`;
    } catch (error) {
      output.innerHTML = `<p class="error">${escapeHtml(error.message)}</p>`;
      event.currentTarget.value = "";
    }
  });
}
bindCsvImport("#invoices-csv", '#receivables-assessment-form [name="invoices"]', parseInvoiceCsv, "Invoice");
bindCsvImport("#payments-csv", '#receivables-assessment-form [name="payments"]', parsePaymentCsv, "Payment");

$("#receivables-assessment-form")?.addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const output = $("#receivables-result");
  output.innerHTML = "<p>Assessing records…</p>";
  try {
    const result = await post("/api/operations/receivables/assess", {
      asOf: form.get("asOf"),
      invoices: parseJson(form.get("invoices"), "Invoices"),
      payments: parseJson(form.get("payments"), "Payments")
    });
    const a = result.assessment;
    const totals = Object.entries(a.totals).map(([currency, total]) =>
      `<li><b>${escapeHtml(currency)}</b> · outstanding ${escapeHtml(money(total.outstandingMinor, currency))} · overdue ${escapeHtml(money(total.overdueMinor, currency))} · ${total.invoiceCount} invoices</li>`
    ).join("");
    const invoices = a.invoices.map(invoice => `
      <tr><td>${escapeHtml(invoice.invoiceId)}</td><td>${escapeHtml(invoice.customerId)}</td>
      <td>${escapeHtml(money(invoice.outstandingMinor, invoice.currency))}</td>
      <td><span class="badge ${invoice.status.includes("overdue") ? "blocked" : ""}">${escapeHtml(invoice.status.replaceAll("_", " "))}</span></td>
      <td>${escapeHtml(invoice.evidence.join(", "))}</td></tr>`
    ).join("");
    const exceptions = [...a.unmatchedPayments, ...a.exceptions].map(item =>
      `<li>${escapeHtml(item.type || item.reason)} · ${escapeHtml(item.paymentId || item.invoiceId || "")} · evidence: ${escapeHtml((item.evidence || []).join(", "))}</li>`
    ).join("");
    output.innerHTML = `
      <h3>Assessment ${escapeHtml(a.id)}</h3>
      <p><b>Source records:</b> ${a.sourceCounts.invoices} invoices · ${a.sourceCounts.payments} payments · <b>As of:</b> ${escapeHtml(a.asOf)}</p>
      <ul>${totals || "<li>No invoice totals.</li>"}</ul>
      <h3>Invoice findings</h3>
      <div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Outstanding</th><th>Status</th><th>Evidence</th></tr></thead><tbody>${invoices || "<tr><td colspan='5'>No invoices.</td></tr>"}</tbody></table></div>
      <h3>Exceptions and unmatched payments</h3>
      <ul>${exceptions || "<li>No exceptions identified in supplied records.</li>"}</ul>
      <p class="fine">Verification method: ${escapeHtml(a.verification.method)}. This is a source-record assessment, not bank settlement confirmation.</p>
    `;
  } catch (error) {
    output.innerHTML = `<p class="error">${escapeHtml(error.message)}</p>`;
  }
});

$("#receivables-plan-form")?.addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const output = $("#receivables-plan-result");
  output.innerHTML = "<p>Optimising work queue…</p>";
  try {
    const result = await post("/api/operations/receivables/prioritise", {
      budgetUnits: Number(form.get("budgetUnits")),
      candidates: parseJson(form.get("candidates"), "Candidates"),
      maxRisk: 0.5,
      availablePermissions: [],
    });
    const p = result.plan;
    output.innerHTML = `
      <h3>Priority plan ${escapeHtml(p.id)}</h3>
      <p><b>Method:</b> ${escapeHtml(p.method)} · <b>Effort used:</b> ${p.usedUnits}/${p.budgetUnits} · <b>Objective value:</b> ${p.objectiveValueMinor}</p>
      <h4>Selected work</h4>
      <ul>${p.selected.map(item => `<li><b>${escapeHtml(item.id)}</b> · expected recovery assumption ${escapeHtml(item.expectedRecoveryMinor)} minor units · confidence ${item.confidence} · effort ${item.effortUnits}</li>`).join("") || "<li>No eligible work selected.</li>"}</ul>
      <h4>Deferred</h4>
      <ul>${p.deferred.map(item => `<li>${escapeHtml(item.id)} · ${escapeHtml(item.reason)}</li>`).join("") || "<li>None.</li>"}</ul>
      <h4>Excluded</h4>
      <ul>${p.excluded.map(item => `<li>${escapeHtml(item.id)} · ${escapeHtml(item.reason)}</li>`).join("") || "<li>None.</li>"}</ul>
      <p class="fine">Planning output only. No customer contact, payment, ledger update or other external action was performed. Expected recovery is an operator-supplied assumption.</p>
    `;
  } catch (error) {
    output.innerHTML = `<p class="error">${escapeHtml(error.message)}</p>`;
  }
});
