const $ = selector => document.querySelector(selector);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const textarea = $("#case-json");
const status = $("#status");
const results = $("#results");
let sampleText = "";

async function loadExample() {
  const response = await fetch("/templates/freight-dispute-case.json", { cache: "no-store" });
  if (!response.ok) throw new Error("Synthetic example could not be loaded.");
  sampleText = await response.text();
  textarea.value = sampleText;
}
$("#load-example").addEventListener("click", async () => {
  try { await loadExample(); status.textContent = "Synthetic example loaded."; }
  catch (error) { status.textContent = error.message; }
});
$("#case-file").addEventListener("change", async event => {
  const file = event.currentTarget.files?.[0];
  if (!file) return;
  if (file.size > 512 * 1024) { status.textContent = "JSON file exceeds the 512 KB limit."; event.currentTarget.value = ""; return; }
  try { const text = await file.text(); JSON.parse(text); textarea.value = text; status.textContent = "Case file loaded. Review before evaluation."; }
  catch { status.textContent = "The selected file is not valid JSON."; event.currentTarget.value = ""; }
});
$("#evaluate").addEventListener("click", async () => {
  let payload;
  try { payload = JSON.parse(textarea.value); }
  catch { status.textContent = "Case input must be valid JSON."; return; }
  const button = $("#evaluate");
  button.disabled = true; status.textContent = "Reconciling ledger and evidence references…";
  results.hidden = true;
  try {
    const response = await fetch("/api/freight-disputes/evaluate", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error?.message || "Evaluation failed.");
    const r = data.result;
    const anomalies = r.anomalies.length
      ? r.anomalies.map(item => `<li><b>${escapeHtml(item.code.replaceAll("_"," "))}</b><span>${escapeHtml(JSON.stringify(item))}</span></li>`).join("")
      : "<li>No accounting or evidence exceptions were detected.</li>";
    const deductions = r.deductions.map(item => `<tr><td>${escapeHtml(item.code)}</td><td>${escapeHtml(item.status)}</td><td>${escapeHtml(item.amount_minor)}</td><td>${item.evidence.length}</td><td>${escapeHtml(item.evidence.map(e => e.verification_status).join(", ") || "none")}</td></tr>`).join("");
    results.innerHTML = `
      <div class="section-head"><div><p class="eyebrow">02 / EVALUATION RESULT</p><h2>${escapeHtml(r.case_id)}</h2></div><span class="state">${escapeHtml(r.status.replaceAll("_"," "))}</span></div>
      <div class="metrics">
        <article><small>Invoice total</small><strong>${escapeHtml(r.invoice.currency)} ${(r.invoice.total_minor / 100).toFixed(2)}</strong></article>
        <article><small>Remittance recorded</small><strong>${escapeHtml(r.remittance.currency)} ${(r.remittance.paid_minor / 100).toFixed(2)}</strong></article>
        <article><small>Ledger balance due</small><strong>${escapeHtml(r.invoice.currency)} ${(r.balance_due_minor / 100).toFixed(2)}</strong></article>
        <article><small>Short-paid before credits</small><strong>${escapeHtml(r.invoice.currency)} ${(r.short_paid_minor / 100).toFixed(2)}</strong></article>
      </div>
      <h3>Exceptions and verification blockers</h3><ul class="anomalies">${anomalies}</ul>
      <h3>Deduction register</h3><div class="table-wrap"><table><thead><tr><th>Code</th><th>Decision</th><th>Minor units</th><th>Evidence refs</th><th>Source state</th></tr></thead><tbody>${deductions || "<tr><td colspan='5'>No deductions supplied.</td></tr>"}</tbody></table></div>
      <p class="boundary"><b>Closure decision:</b> ${r.can_close ? "Eligible for closure under the configured verifier and ledger rules." : "Not closed. User-supplied source references are unverified; a trusted source-verification adapter is not configured in this deployment."}</p>
      <p class="help">No claim was submitted, no customer was contacted and no accounting record was changed.</p>
      <button id="download-result" class="secondary" type="button">Download evaluation JSON</button>
    `;
    $("#download-result").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(r, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = "freight-dispute-evaluation.json"; link.click();
      URL.revokeObjectURL(url);
    });
    results.hidden = false; status.textContent = "Evaluation complete. Review all exceptions; no external action occurred.";
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
});
loadExample().catch(error => { status.textContent = error.message; });
