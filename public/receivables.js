const form = document.querySelector("#receivables-form");
const output = document.querySelector("#receivables-result");
const status = document.querySelector("#receivables-status");
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function money(minor, currency) {
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat("en", { style: "currency", currency }).format(minor / (10 ** digits));
}
function render(assessment) {
  if (!assessment) { output.innerHTML = '<p class="empty">No assessment has been run.</p>'; return; }
  const totals = Object.entries(assessment.totals || {});
  output.innerHTML = `
    <div class="summary-grid">${totals.map(([currency, total]) => `<div><b>${money(total.outstandingMinor, currency)}</b><span>Outstanding · ${total.invoiceCount} invoices</span><small>${money(total.overdueMinor, currency)} overdue</small></div>`).join("")}</div>
    <h3>Invoice assessment</h3>
    <div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Due</th><th>Outstanding</th><th>Status</th></tr></thead><tbody>
    ${assessment.invoices.map(item => `<tr><td>${esc(item.invoiceId)}</td><td>${esc(item.customerId)}</td><td>${esc(item.dueDate)}</td><td>${money(item.outstandingMinor, item.currency)}</td><td>${esc(item.status.replaceAll("_"," "))}</td></tr>`).join("")}
    </tbody></table></div>
    <h3>Exceptions</h3>
    ${assessment.exceptions.length || assessment.unmatchedPayments.length ? `<ul>${[...assessment.exceptions.map(x=>({kind:x.type,id:x.paymentId||x.invoiceId})),...assessment.unmatchedPayments.map(x=>({kind:x.reason,id:x.paymentId}))].map(x=>`<li>${esc(x.kind)} — ${esc(x.id)}</li>`).join("")}</ul>` : "<p>No exceptions detected in the supplied records.</p>"}
    <p class="fine">Assessment date: ${esc(assessment.asOf)} · Source records: ${assessment.sourceCounts.invoices} invoices, ${assessment.sourceCounts.payments} payments. This does not prove bank settlement or source completeness.</p>`;
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  status.textContent = "ASSESSING";
  try {
    const input = JSON.parse(new FormData(form).get("records"));
    const data = await request("/api/operations/receivables/assess", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
    render(data.assessment); status.textContent = "ASSESSMENT SAVED";
  } catch (error) { status.textContent = "ASSESSMENT FAILED"; output.textContent = error.message; }
});
request("/api/operations/receivables/latest").then(data => render(data.assessment)).catch(error => { output.textContent = error.message; });
