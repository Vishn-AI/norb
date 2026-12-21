const $ = selector => document.querySelector(selector);
let selectedId = null;
let responsibilities = [];

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { "content-type": "application/json", ...(options.headers || {}) } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[char]));

async function refresh() {
  const [data, report] = await Promise.all([api("/api/responsibilities"), api("/api/reports/summary")]);
  responsibilities = data.responsibilities;
  $("#list").innerHTML = responsibilities.length ? responsibilities.map(item => `
    <article class="item" data-id="${esc(item.id)}"><strong>${esc(item.title)}</strong><small>${esc(item.type)} · Updated ${new Date(item.updatedAt).toLocaleString()}</small><small><span class="badge ${esc(item.status)}">${esc(item.status.replaceAll("_"," "))}</span> · ${item.events.length} recorded events</small></article>`).join("") : '<p class="empty">No responsibilities yet. Assign the first one.</p>';
  document.querySelectorAll(".item").forEach(node => node.addEventListener("click", () => show(node.dataset.id)));
  const counts = report.counts;
  $("#operational-summary").innerHTML = `<div><b>${report.totalResponsibilities}</b><span>Responsibilities</span></div><div><b>${counts.active + counts.awaiting_approval}</b><span>In progress</span></div><div><b>${counts.blocked}</b><span>Blocked</span></div><div><b>${counts.completed}</b><span>Verified complete</span></div>`;
  if (selectedId) await show(selectedId);
}

async function show(id) {
  selectedId = id;
  const { responsibility: item, assets } = await api(`/api/responsibilities/${id}`);
  $("#detail").classList.remove("hidden");
  $("#detail-title").textContent = item.title;
  $("#detail-status").textContent = item.status.replaceAll("_"," ");
  $("#detail-status").className = "badge " + item.status;
  $("#detail-objective").textContent = item.objective;
  $("#approve").disabled = item.status !== "awaiting_approval";
  $("#advance").disabled = ["completed", "failed", "cancelled"].includes(item.status);
  const extraction = item.extraction;
  const proposal = assets.find(asset => asset.type === "proposal_draft");
  $("#detail-body").innerHTML = `
    <div class="result-block"><h3>Current operational state</h3><pre class="asset">${esc(JSON.stringify(item.currentState, null, 2))}</pre><p>Inference: ${esc(item.inferenceEngine || "not run")}</p></div>
    ${extraction ? `<div class="result-block"><h3>Requirements register</h3><ul>${extraction.requirements.map(req => `<li><b>${esc(req.id)}</b> — ${esc(req.text)} <small>(${esc(req.category || req.categories?.join(", "))})</small></li>`).join("")}</ul><p><b>Missing information:</b> ${extraction.missingInformation.length ? extraction.missingInformation.map(esc).join("; ") : "No missing fields detected by intake checks."}</p><p><b>Assessment:</b> ${esc(extraction.confidence)}</p><a class="secondary inline-link" href="/api/responsibilities/${id}/export/requirements.csv">Export requirements CSV</a></div>` : ""}
    ${item.verification ? `<div class="result-block"><h3>Independent verification</h3><p>${item.verification.passed ? "All verification checks passed." : "Verification requires correction."}</p><ul>${item.verification.checks.map(check => `<li><b>${check.passed ? "PASS" : "FAIL"}</b> — ${esc(check.id)}: ${esc(check.detail)}</li>`).join("")}</ul></div>` : ""}
    ${proposal ? `<div class="result-block"><h3>Proposal asset · v${proposal.version}</h3><p>${esc(proposal.title)} · editable Markdown source</p><div class="export-actions"><a class="secondary inline-link" href="/api/responsibilities/${id}/export/proposal.html">Download printable HTML / Save as PDF</a><button class="secondary" id="download-md">Download Markdown</button></div><pre class="asset">${esc(proposal.content)}</pre></div>` : ""}
    ${item.status === "blocked" && !item.approval ? `<div class="result-block"><h3>Resolve missing business information</h3><p>Provide confirmed information, then Sesha will rebuild and version the proposal.</p><form id="revision-form"><label>Business name<input name="name" value="${esc(item.input.businessProfile?.name || "")}"></label><label>Confirmed services<input name="services" value="${esc(item.input.businessProfile?.services || "")}"></label><label>Approved pricing<input name="approvedPricing" value="${esc(item.input.businessProfile?.approvedPricing || "")}"></label><label>Confirmed delivery schedule<input name="deliveryCapacity" value="${esc(item.input.businessProfile?.deliveryCapacity || "")}"></label><button class="primary" type="submit">Update details and rebuild →</button></form></div>` : ""}
    ${item.status === "awaiting_approval" ? `<div class="result-block"><h3>Authorize proposal delivery</h3><p>Enter the intended recipient. Approval is bound to this exact proposal version and recipient.</p><label>Recipient email<input id="delivery-recipient" type="email" required placeholder="client@example.com"></label></div>` : ""}
    ${item.approval && !item.delivery ? `<div class="result-block"><h3>Approved for delivery</h3><p>Recipient: ${esc(item.approval.recipient)}. The proposal content is locked by a SHA-256 approval hash.</p><button class="primary" id="deliver">Send approved proposal →</button></div>` : ""}
    ${item.delivery ? `<div class="result-block"><h3>Provider result</h3><p>${esc(item.delivery.provider)} accepted message ${esc(item.delivery.providerMessageId)} for ${esc(item.delivery.recipient)}. Provider acceptance is not proof of inbox delivery.</p></div>` : ""}
    <div class="result-block"><h3>Activity history</h3><ul>${item.events.slice().reverse().map(event => `<li><b>${esc(event.type.replaceAll("_"," "))}</b> — ${esc(new Date(event.at).toLocaleString())}</li>`).join("")}</ul></div>
    <div class="result-block"><h3>Desired outcome</h3><p>${esc(item.desiredState.description)}</p></div>
    <div class="result-block"><h3>Execution boundary</h3><p>Proposal preparation runs locally. External email is sent only after explicit recipient and proposal-version approval and only when Resend credentials are configured. Provider acceptance does not prove inbox delivery.</p></div>`;
  $("#revision-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const businessProfile = Object.fromEntries(["name", "services", "approvedPricing", "deliveryCapacity"].map(key => [key, form.get(key)]));
    try {
      await api(`/api/responsibilities/${id}/revise`, { method: "POST", body: JSON.stringify({ businessProfile }) });
      await refresh(); await show(id);
    } catch (error) { alert(error.message); }
  });
  $("#deliver")?.addEventListener("click", async () => {
    try { const result = await api(`/api/responsibilities/${id}/deliver`, { method: "POST", body: "{}" }); await refresh(); await show(id); alert(result.message); } catch (error) { alert(error.message); }
  });
  $("#download-md")?.addEventListener("click", () => {
    const blob = new Blob([proposal.content], { type: "text/markdown" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "sesha-proposal.md"; link.click(); URL.revokeObjectURL(link.href);
  });
}

$("#intake").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = {
    title: "Client proposal — " + (form.get("clientName") || "new client"),
    clientName: form.get("clientName"),
    clientRequest: form.get("clientRequest"),
    businessProfile: { name: form.get("businessName"), approvedPricing: form.get("pricing"), services: form.get("services"), deliveryCapacity: form.get("capacity") }
  };
  try {
    const data = await api("/api/responsibilities", { method: "POST", body: JSON.stringify(payload) });
    await refresh(); await show(data.responsibility.id);
  } catch (error) { alert(error.message); }
});
$("#refresh").addEventListener("click", () => refresh().catch(error => alert(error.message)));
$("#advance").addEventListener("click", async () => {
  if (!selectedId) return;
  try {
    const data = await api(`/api/responsibilities/${selectedId}/advance`, { method: "POST", body: "{}" });
    await refresh(); await show(selectedId);
    if (data.stopped === "no_eligible_worker") alert("No specialist is registered for the current responsibility state.");
  } catch (error) { alert(error.message); }
});
$("#approve").addEventListener("click", async () => {
  if (!selectedId) return;
  try {
    const data = await api(`/api/responsibilities/${selectedId}/approve`, { method: "POST", body: JSON.stringify({ recipient: $("#delivery-recipient")?.value || "" }) });
    await refresh(); await show(selectedId); alert(data.message);
  } catch (error) { alert(error.message); }
});
refresh().catch(error => { $("#list").textContent = error.message; });



$("#intelligence-run").addEventListener("click", async () => {
  const button = $("#intelligence-run");
  const output = $("#intelligence-result");
  button.disabled = true;
  output.innerHTML = "<p>Vishn is evaluating the persisted operating state…</p>";
  try {
    const response = await api("/api/intelligence/review", { method: "POST", body: "{}" });
    const review = response.review;
    const selected = review.decision.selected || [];
    const math = review.decision.mathematical_assessment;
    output.innerHTML = `
      <p><b>Engine:</b> ${esc(review.engine)} · <b>Mode:</b> ${esc(review.mode)} · <b>Status:</b> ${esc(review.status.replaceAll("_", " "))}</p>
      <p><b>Evidence:</b> ${review.world_state.evidence_count} records · <b>Signals:</b> ${review.world_state.signal_count} · <b>Candidate work:</b> ${review.decision.candidate_count}</p>
      <h3>Prioritised work</h3>
      <ul>${selected.map(item => `<li><b>${esc(item.title)}</b><br><small>Evidence: ${item.evidence_refs.map(esc).join(", ")}</small></li>`).join("") || "<li>No evidence-backed work requires prioritisation.</li>"}</ul>
      <h3>Mathematical assessment</h3>
      <p>${esc(math?.method || "No eligible candidates")} · ${esc(review.decision.portfolio.method || "no optimisation")}</p>
      <ul>${(math?.ranked_options || []).map(item => `<li>${esc(item.id)} — expected utility ${Number(item.expected_utility).toFixed(3)}, success estimate ${(Number(item.success_probability) * 100).toFixed(1)}% (${esc(item.probability_basis)})</li>`).join("") || "<li>Insufficient evidence for a ranked assessment.</li>"}</ul>
      <p class="fine">Reliability updates use verified outcomes only. These are bounded mathematical estimates, not general intelligence claims.</p>
      <h3>Execution readiness</h3>
      <ul>${review.work.map(item => `<li><b>${esc(item.title)}</b> — ${esc(item.status.replaceAll("_", " "))}${item.specialist_available ? "" : " (no registered specialist for this capability)"}</li>`).join("") || "<li>No work selected.</li>"}</ul>
      <p class="fine">This review is a decision output, not proof of completed work. Sesha did not execute external actions. Its registered internal proposal workflow may have advanced and verified work.</p>
    `;
  } catch (error) {
    output.innerHTML = `<p class="error">${esc(error.message)}</p>`;
  } finally {
    button.disabled = false;
  }
});
