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
  const data = await api("/api/responsibilities");
  responsibilities = data.responsibilities;
  $("#list").innerHTML = responsibilities.length ? responsibilities.map(item => `
    <article class="item" data-id="${esc(item.id)}"><strong>${esc(item.title)}</strong><small>${esc(item.type)} · Updated ${new Date(item.updatedAt).toLocaleString()}</small><small><span class="badge ${esc(item.status)}">${esc(item.status.replaceAll("_"," "))}</span> · ${item.events.length} recorded events</small></article>`).join("") : '<p class="empty">No responsibilities yet. Assign the first one.</p>';
  document.querySelectorAll(".item").forEach(node => node.addEventListener("click", () => show(node.dataset.id)));
}
function show(id) {
  selectedId = id;
  const item = responsibilities.find(row => row.id === id);
  if (!item) return;
  $("#detail").classList.remove("hidden");
  $("#detail-title").textContent = item.title;
  $("#detail-status").textContent = item.status.replaceAll("_"," ");
  $("#detail-status").className = "badge " + item.status;
  $("#detail-objective").textContent = item.objective;
  $("#approve").disabled = item.status !== "awaiting_approval" && item.status !== "blocked";
  $("#detail-body").innerHTML = `
    <div class="result-block"><h3>Current operational state</h3><p>${esc(JSON.stringify(item.currentState, null, 2))}</p></div>
    <div class="result-block"><h3>Activity history</h3><ul>${item.events.slice().reverse().map(event => `<li><b>${esc(event.type.replaceAll("_"," "))}</b> — ${esc(new Date(event.at).toLocaleString())}</li>`).join("")}</ul></div>
    <div class="result-block"><h3>Desired outcome</h3><p>${esc(item.desiredState.description)}</p></div>
    <div class="result-block"><h3>Boundary</h3><p>Norbert can prepare and validate this draft. External delivery is not implemented; no client communication has been sent.</p></div>`;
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
    await refresh(); show(data.responsibility.id);
  } catch (error) { alert(error.message); }
});
$("#refresh").addEventListener("click", refresh);
$("#advance").addEventListener("click", async () => {
  if (!selectedId) return;
  try {
    const data = await api(`/api/responsibilities/${selectedId}/advance`, { method: "POST", body: "{}" });
    await refresh(); show(selectedId);
    const extraction = data.extraction;
    $("#detail-body").insertAdjacentHTML("afterbegin", `
      <div class="result-block"><h3>Requirements extracted</h3><ul>${extraction.requirements.map(req => `<li><b>${esc(req.id)}</b> — ${esc(req.text)} <small>(${esc(req.categories.join(", ") || "unclassified")})</small></li>`).join("")}</ul>
      <p><b>Missing information:</b> ${extraction.missingInformation.length ? extraction.missingInformation.map(esc).join("; ") : "No missing fields detected by initial checks."}</p>
      <p><b>Assessment:</b> ${esc(extraction.confidence)}</p></div>
      <div class="result-block"><h3>Generated proposal asset</h3><p>${esc(data.asset.title)} · Markdown · Version 1</p><button class="secondary" id="download">Download proposal (.md)</button><pre class="asset">${esc(data.asset.content)}</pre></div>`);
    $("#download").addEventListener("click", () => {
      const blob = new Blob([data.asset.content], { type: "text/markdown" });
      const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "norbert-proposal.md"; link.click(); URL.revokeObjectURL(link.href);
    });
  } catch (error) { alert(error.message); }
});
$("#approve").addEventListener("click", async () => {
  if (!selectedId) return;
  try {
    const data = await api(`/api/responsibilities/${selectedId}/approve`, { method: "POST", body: "{}" });
    await refresh(); show(selectedId); alert(data.message);
  } catch (error) { alert(error.message); }
});
refresh().catch(error => { $("#list").textContent = error.message; });
