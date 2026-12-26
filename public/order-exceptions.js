const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

const now = new Date();
$("#as-of").value = [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, "0"),
  String(now.getDate()).padStart(2, "0")
].join("-") + "T" + [
  String(now.getHours()).padStart(2, "0"),
  String(now.getMinutes()).padStart(2, "0")
].join(":");

$("#orders-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error("Order file must be smaller than 2 MB.");
    const text = await file.text();
    const parsed = JSON.parse(text);
    const orders = Array.isArray(parsed) ? parsed : parsed.orders;
    if (!Array.isArray(orders)) throw new Error("JSON must contain an orders array.");
    $("#orders-json").value = JSON.stringify({ orders }, null, 2);
    $("#order-error").textContent = "";
  } catch (error) {
    $("#order-error").textContent = error.message || "Could not read this JSON file.";
  }
});

$("#run-review").addEventListener("click", async () => {
  const button = $("#run-review");
  const errorNode = $("#order-error");
  errorNode.textContent = "";
  let parsed;
  try {
    parsed = JSON.parse($("#orders-json").value);
    if (Array.isArray(parsed)) parsed = { orders: parsed };
    if (!parsed || !Array.isArray(parsed.orders)) throw new Error("Provide a JSON array or an object with an orders array.");
    const asOf = $("#as-of").value ? new Date($("#as-of").value).toISOString() : new Date().toISOString();
    const staleTrackingHours = Number($("#stale-hours").value);
    button.disabled = true;
    button.textContent = "Reviewing…";
    const response = await fetch("/api/order-exceptions/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orders: parsed.orders, asOf, staleTrackingHours })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || "Order review failed.");
    render(payload.result, payload.saved_cases || 0);
    await loadSavedCases();
  } catch (error) {
    errorNode.textContent = error.message || "Order review failed.";
  } finally {
    button.disabled = false;
    button.textContent = "Review orders →";
  }
});

$("#refresh-cases").addEventListener("click", loadSavedCases);
void loadSavedCases();

async function loadSavedCases() {
  const root = $("#saved-cases");
  const button = $("#refresh-cases");
  if (!root) return;
  if (button) button.disabled = true;
  try {
    const response = await fetch("/api/order-exceptions/cases?limit=100");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || "Saved cases could not be loaded.");
    const cases = payload.cases || [];
    root.innerHTML = cases.length ? cases.map(item =>
      '<article class="saved-case">' +
      '<div class="saved-case-meta">' + escapeHtml(item.status) + ' · ' + escapeHtml(item.priority) + '<br>' + escapeHtml(item.type) + '</div>' +
      '<div><h3>' + escapeHtml(item.title) + ' — ' + escapeHtml(item.order_id) + '</h3>' +
      '<p>' + escapeHtml(item.explanation) + '</p>' +
      '<p><strong>Next step:</strong> ' + escapeHtml(item.recommended_next_step) + '</p>' +
      '<div class="saved-case-id">' + escapeHtml(item.case_id) + '</div></div></article>'
    ).join("") : "<p>No saved cases in this session. Run a review to create follow-up records.</p>";
  } catch (error) {
    root.innerHTML = '<p class="order-error">' + escapeHtml(error.message || "Saved cases could not be loaded.") + '</p>';
  } finally {
    if (button) button.disabled = false;
  }
}

function render(result, savedCases = 0) {
  const root = $("#order-results");
  const summary = result.summary;
  root.innerHTML = `
    <div class="order-kicker">REVIEW RESULT / ${escapeHtml(result.review_id)}</div>
    <div class="order-summary">
      <div class="order-stat"><strong>${summary.orders_reviewed}</strong><span>Orders reviewed</span></div>
      <div class="order-stat"><strong>${summary.exceptions_found}</strong><span>Exceptions found</span></div>
      <div class="order-stat"><strong>${summary.affected_orders}</strong><span>Affected orders</span></div>
      <div class="order-stat"><strong>${summary.by_priority.critical + summary.by_priority.high}</strong><span>High priority</span></div>
    </div>
    <h2>Findings</h2>
    ${result.exceptions.length ? result.exceptions.map((item) => `
      <article class="order-case">
        <div class="order-priority">${escapeHtml(item.priority)} · ${escapeHtml(item.type)}</div>
        <div><h3>${escapeHtml(item.title)} — ${escapeHtml(item.order_id)}</h3>
          <p>${escapeHtml(item.explanation)}</p>
          <p><strong>Next step:</strong> ${escapeHtml(item.recommended_next_step)}</p>
          <div class="order-evidence">${item.evidence.map((e) => escapeHtml(e.field) + " = " + escapeHtml(JSON.stringify(e.value))).join(" · ")}</div>
        </div>
      </article>`).join("") : "<p>No exceptions were identified in the supplied snapshot. This does not establish that the source system is complete or error-free.</p>"}
    <div class="order-boundary">Input consistency checked. ${savedCases} follow-up case(s) saved to this session. External source verification: not configured. External actions executed: 0.</div>
  `;
}
