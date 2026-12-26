import { parseInvoiceCsv, parsePaymentCsv } from "./csv.js";

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
let invoices = null;
let payments = null;

$("#as-of").value = new Date().toISOString().slice(0, 10);
$("#close-sources").addEventListener("click", () => $("#source-dock").classList.remove("open"));

async function parseFile(file, parser, label) {
  if (!file) return null;
  if (file.size > 2 * 1024 * 1024) throw new Error(label + " CSV exceeds the 2 MB limit.");
  return parser(await file.text());
}
function updateReady() {
  $("#run-assessment").disabled = !(invoices?.length && payments);
}
$("#invoice-file").addEventListener("change", async event => {
  try {
    invoices = await parseFile(event.currentTarget.files?.[0], parseInvoiceCsv, "Invoice");
    $("#invoice-name").textContent = event.currentTarget.files?.[0]?.name || "Choose invoice records";
    $("#source-status").textContent = invoices ? invoices.length + " invoice records parsed." : "Choose invoice records.";
  } catch (error) { invoices = null; $("#source-status").textContent = error.message; }
  updateReady();
});
$("#payment-file").addEventListener("change", async event => {
  try {
    payments = await parseFile(event.currentTarget.files?.[0], parsePaymentCsv, "Payment");
    $("#payment-name").textContent = event.currentTarget.files?.[0]?.name || "Choose payment records";
    $("#source-status").textContent = payments ? payments.length + " payment records parsed." : "Choose payment records.";
  } catch (error) { payments = null; $("#source-status").textContent = error.message; }
  updateReady();
});
function currency(minor, code) {
  const digits = new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat("en", { style: "currency", currency: code }).format(minor / (10 ** digits));
}
function appendResult(assessment, intelligence = null) {
  const a = assessment;
  const overdue = a.invoices.filter(item => item.status.includes("overdue"));
  const exceptions = [...a.unmatchedPayments, ...a.exceptions];
  const priorities = (intelligence?.priorities || []).map(item => '<div class="exception"><strong>' + esc(item.title) + '</strong><p>Priority score: ' + esc(Number(item.priority_score).toFixed(3)) + ' · Evidence: ' + esc((item.evidence_refs || []).join(", ")) + '</p></div>').join("");
  const totals = Object.entries(a.totals).map(([code, value]) =>
    '<div class="metric"><strong>' + esc(currency(value.outstandingMinor, code)) + '</strong><span>' + esc(code) + ' outstanding</span></div>' +
    '<div class="metric"><strong>' + esc(currency(value.overdueMinor, code)) + '</strong><span>' + esc(code) + ' overdue</span></div>'
  ).join("");
  const node = document.createElement("section");
  node.className = "results-area";
  node.innerHTML = '<div class="answer-intro"><div class="assistant-avatar">s</div><div><div class="answer-byline">VISHN OPERATIONS · RECEIVABLES OPERATIONS</div><h2>Assessment complete</h2><p class="answer-summary">Source records reconciled using explicit invoice, customer and currency references.</p></div></div>' +
    '<div class="metrics">' + totals + '<div class="metric"><strong>' + overdue.length + '</strong><span>Overdue invoices</span></div><div class="metric"><strong>' + exceptions.length + '</strong><span>Exceptions</span></div></div>' +
    '<div class="report-line"><span>' + a.sourceCounts.invoices + ' invoices · ' + a.sourceCounts.payments + ' payments · ' + esc(a.asOf) + '</span><span>Persisted assessment</span></div>' +
    '<section class="result-section"><div class="result-section-head"><div><div class="section-kicker">RECONCILIATION</div><h3>Invoice position</h3></div></div><div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Outstanding</th><th>Status</th><th>Evidence</th></tr></thead><tbody>' +
    a.invoices.map(item => '<tr><td>' + esc(item.invoiceId) + '</td><td>' + esc(item.customerId) + '</td><td>' + esc(currency(item.outstandingMinor, item.currency)) + '</td><td>' + esc(item.status.replaceAll("_", " ")) + '</td><td>' + esc(item.evidence.join(", ")) + '</td></tr>').join("") +
    '</tbody></table></div></section><section class="result-section"><div class="section-kicker">EXCEPTIONS</div><h3>Records requiring review</h3>' +
    (exceptions.length ? exceptions.map(item => '<div class="exception"><strong>' + esc(item.type || item.reason) + '</strong><p>' + esc(item.paymentId || item.invoiceId || "") + ' · ' + esc((item.evidence || []).join(", ")) + '</p></div>').join("") : '<p class="empty-note">No exceptions identified.</p>') +
    '</section><section class="result-section"><div class="section-kicker">VISHN INTELLIGENCE</div><h3>Prioritised review queue</h3>' + (priorities || '<p class="empty-note">No evidence-backed exception requires investigation in this assessment.</p>') + '<p class="finding">Vishn ranked investigations from supplied evidence. This is a recommendation queue; no customer contact, ledger mutation or collection action was performed.</p></section><p class="finding">Boundary: this assessment does not prove bank settlement or source completeness.</p>';
  $("#messages").append(node);
  $("#welcome").classList.add("hidden");
  $("#conversation").scrollTop = $("#conversation").scrollHeight;
}
$("#run-assessment").addEventListener("click", async () => {
  if (!invoices || !payments) return;
  const button = $("#run-assessment");
  button.disabled = true; button.textContent = "Assessing…";
  $("#source-status").textContent = "Validating and reconciling records…";
  try {
    const response = await fetch("/api/operations/receivables/assess", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ asOf: $("#as-of").value, invoices, payments })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Assessment failed.");
    appendResult(data.assessment, data.intelligence);
    $("#source-dock").classList.remove("open");
    $("#source-status").textContent = "Assessment persisted.";
  } catch (error) {
    $("#source-status").textContent = error.message;
  } finally {
    button.textContent = "Assess records →";
    updateReady();
  }
});
