import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { JsonStore } from "./core/store.js";
import { createResponsibility, appendEvent } from "./core/responsibility.js";
import { advanceResponsibility } from "./core/controller.js";
import { requirementsCsv, proposalHtml } from "./core/export.js";
import { sendProposalEmail, validateEmail, proposalContentHash } from "./core/delivery.js";
import { assessReceivables } from "./core/operations.js";
import { optimiseReceivablesQueue } from "./core/receivables-optimiser.js";
import { reviewResponsibilities, reviewReceivablesWithVishn, respondInWorkspace } from "./core/intelligence.js";
import { startAutonomousRuntime } from "./core/scheduler.js";
import { handleOpsIntelRequest, isOpsIntelPath } from "./core/ops-intel/routes.js";

const root = resolve(fileURLToPath(new URL("../public", import.meta.url)));
const store = new JsonStore(process.env.SESHA_DATA_DIR || process.env.NORBERT_DATA_DIR || resolve(".sesha-data"));
await store.init();
const runtime = startAutonomousRuntime(store);

const json = (res, status, data) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
};
async function body(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 3 * 1024 * 1024) throw new Error("Request exceeds 3 MB.");
  }
  return raw ? JSON.parse(raw) : {};
}
function safeId(value) { return typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value); }

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (isOpsIntelPath(url.pathname)) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const method = req.method || "GET";
      const webReq = new Request("http://localhost" + url.pathname + url.search, {
        method,
        headers: { "content-type": req.headers["content-type"] || "application/json" },
        body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks)
      });
      const webRes = await handleOpsIntelRequest(webReq, { store });
      if (webRes) {
        res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
        res.end(Buffer.from(await webRes.arrayBuffer()));
        return;
      }
    }
    if (req.method === "GET" && url.pathname === "/api/health") return json(res, 200, { ok: true, service: "sesha", persistence: "local-json", mode: "vishn_intelligence_autonomy", modelFree: true, intelligenceEngine: "vishn-independent-intelligence", emailDeliveryConfigured: Boolean(process.env.SESHA_EMAIL_API_KEY && process.env.SESHA_EMAIL_FROM) });
    if (req.method === "GET" && url.pathname === "/api/runtime/status") return json(res, 200, runtime.status());
    if (req.method === "POST" && url.pathname === "/api/intelligence/respond") {
      const input = await body(req);
      const reply = await respondInWorkspace(store, input.message);
      return json(res, 200, { reply });
    }
    if (req.method === "POST" && url.pathname === "/api/intelligence/review") {
      const review = await reviewResponsibilities(store, { execute: true });
      return json(res, 200, { review });
    }
    if (req.method === "GET" && url.pathname === "/api/operations/receivables/latest") {
      const assessments = (await store.listReceivablesAssessments()).slice(0, 1);
      return json(res, 200, { assessment: assessments[0] || null });
    }
    if (req.method === "POST" && url.pathname === "/api/operations/receivables/assess") {
      const input = await body(req);
      const assessment = assessReceivables({ invoices: input.invoices, payments: input.payments, asOf: input.asOf });
      await store.addReceivablesAssessment(assessment);
      const intelligence = await reviewReceivablesWithVishn(assessment);
      return json(res, 201, { assessment, intelligence });
    }

    if (req.method === "GET" && url.pathname === "/api/operations/receivables/plans/latest") {
      const plans = (await store.listReceivablesPlans()).slice(0, 1);
      return json(res, 200, { plan: plans[0] || null });
    }
    if (req.method === "POST" && url.pathname === "/api/operations/receivables/prioritise") {
      const input = await body(req);
      const result = optimiseReceivablesQueue(input);
      const plan = { id: randomUUID(), type: "receivables_priority_plan", createdAt: new Date().toISOString(), ...result };
      await store.addReceivablesPlan(plan);
      return json(res, 201, { plan });
    }

    if (req.method === "GET" && url.pathname === "/api/responsibilities") return json(res, 200, { responsibilities: await store.listResponsibilities() });
    if (req.method === "GET" && url.pathname === "/api/assets") return json(res, 200, { assets: await store.listAssets() });

    const detailMatch = url.pathname.match(/^\/api\/responsibilities\/([a-f0-9-]{36})$/i);
    if (req.method === "GET" && detailMatch) {
      const responsibility = await store.getResponsibility(detailMatch[1]);
      if (!responsibility) return json(res, 404, { error: "Responsibility not found." });
      const assets = (await store.listAssets()).filter(item => item.responsibilityId === responsibility.id);
      return json(res, 200, { responsibility, assets });
    }

    if (req.method === "GET" && url.pathname === "/api/activity") {
      const items = (await store.listResponsibilities()).flatMap(item => item.events.map(event => ({ ...event, responsibilityId: item.id, responsibilityTitle: item.title })));
      items.sort((a, b) => b.at.localeCompare(a.at));
      return json(res, 200, { activity: items.slice(0, 500) });
    }

    if (req.method === "GET" && url.pathname === "/api/reports/summary") {
      const items = await store.listResponsibilities();
      const counts = Object.fromEntries(["active", "blocked", "awaiting_approval", "completed", "failed", "cancelled"].map(status => [status, items.filter(item => item.status === status).length]));
      const events = items.flatMap(item => item.events.map(event => ({ ...event, responsibilityId: item.id, responsibilityTitle: item.title }))).sort((a, b) => b.at.localeCompare(a.at));
      return json(res, 200, { generatedAt: new Date().toISOString(), totalResponsibilities: items.length, counts, recentChanges: events.slice(0, 20) });
    }

    const exportMatch = url.pathname.match(/^\/api\/responsibilities\/([a-f0-9-]{36})\/export\/(requirements\.csv|proposal\.html)$/i);
    if (req.method === "GET" && exportMatch) {
      const responsibility = await store.getResponsibility(exportMatch[1]);
      if (!responsibility) return json(res, 404, { error: "Responsibility not found." });
      if (exportMatch[2] === "requirements.csv") {
        const csv = requirementsCsv(responsibility);
        res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="sesha-requirements.csv"', "cache-control": "no-store" });
        return res.end(csv);
      }
      const asset = (await store.listAssets()).find(item => item.responsibilityId === responsibility.id && item.type === "proposal_draft");
      if (!asset) return json(res, 404, { error: "Proposal asset not found." });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-disposition": 'attachment; filename="sesha-proposal.html"', "cache-control": "no-store" });
      return res.end(proposalHtml(asset));
    }

    if (req.method === "POST" && url.pathname === "/api/responsibilities") {
      const input = await body(req);
      const responsibility = createResponsibility({
        title: input.title || "Client proposal operation",
        objective: input.objective || "Prepare a client proposal from the supplied request, identify missing information and validate the draft.",
        type: "client_proposal",
        desiredOutcome: "A verified, approved and delivered client proposal with follow-through tracked."
      });
      const withInput = { ...responsibility, input: { clientName: input.clientName || "", clientRequest: input.clientRequest || "", businessProfile: input.businessProfile || {} } };
      if (typeof withInput.input.clientRequest !== "string" || withInput.input.clientRequest.trim().length < 30) return json(res, 400, { error: "clientRequest must contain at least 30 characters." });
      if (!/(proposal|quote|estimate|client request|website|redesign|scope of work)/i.test(withInput.input.clientRequest)) return json(res, 422, { error: "This runtime currently supports client-proposal responsibilities. Other business operations are not yet registered as executable workflows." });
      await store.createResponsibility(withInput);
      void runtime.wake();
      return json(res, 201, { responsibility: withInput, execution: "scheduled" });
    }

    const reviseMatch = url.pathname.match(/^\/api\/responsibilities\/([a-f0-9-]{36})\/revise$/i);
    if (req.method === "POST" && reviseMatch) {
      const responsibility = await store.getResponsibility(reviseMatch[1]);
      if (!responsibility) return json(res, 404, { error: "Responsibility not found." });
      if (["completed", "failed", "cancelled"].includes(responsibility.status)) return json(res, 409, { error: "A terminal responsibility cannot be revised." });
      const input = await body(req);
      const profile = input.businessProfile || {};
      const nextInput = { ...responsibility.input, businessProfile: { ...responsibility.input.businessProfile } };
      for (const field of ["name", "services", "approvedPricing", "deliveryCapacity"]) {
        if (typeof profile[field] === "string") nextInput.businessProfile[field] = profile[field].trim().slice(0, 2000);
      }
      const next = appendEvent({ ...responsibility, input: nextInput, currentState: { ...responsibility.currentState, stage: "intake" }, status: "active" }, "business_information_updated", { fields: Object.keys(profile).filter(field => ["name", "services", "approvedPricing", "deliveryCapacity"].includes(field)) });
      await store.updateResponsibility(next);
      const result = await advanceResponsibility(store, responsibility.id);
      return json(res, 200, result);
    }

    const proposalMatch = url.pathname.match(/^\/api\/responsibilities\/([a-f0-9-]{36})\/advance$/i);
    if (req.method === "POST" && proposalMatch) {
      const result = await advanceResponsibility(store, proposalMatch[1]);
      return json(res, 200, result);
    }

    const approveMatch = url.pathname.match(/^\/api\/responsibilities\/([a-f0-9-]{36})\/approve$/i);
    if (req.method === "POST" && approveMatch) {
      const responsibility = await store.getResponsibility(approveMatch[1]);
      if (!responsibility) return json(res, 404, { error: "Responsibility not found." });
      if (responsibility.status !== "awaiting_approval") return json(res, 409, { error: "Resolve missing information before approval." });
      const input = await body(req);
      const recipient = validateEmail(input.recipient);
      const asset = (await store.listAssets()).find(item => item.responsibilityId === responsibility.id && item.type === "proposal_draft");
      if (!asset) return json(res, 409, { error: "No proposal asset exists to approve." });
      const approval = {
        id: randomUUID(), responsibilityId: responsibility.id, decision: "approved_for_external_delivery",
        scope: "send_proposal_email", recipient, assetId: asset.id, contentHash: proposalContentHash(asset.content),
        at: new Date().toISOString()
      };
      const next = appendEvent({ ...responsibility, currentState: { ...responsibility.currentState, stage: "approved_pending_delivery" } }, "external_delivery_approved", { approvalId: approval.id, recipient, assetId: asset.id });
      const updated = { ...next, status: "blocked", approval };
      await store.transaction(state => {
        state.approvals.unshift(approval);
        const index = state.responsibilities.findIndex(item => item.id === responsibility.id);
        if (index < 0) throw new Error("Responsibility disappeared during approval.");
        state.responsibilities[index] = updated;
      });
      return json(res, 200, { responsibility: updated, approval, message: "External email delivery approved. Sesha has not sent it yet." });
    }

    const deliverMatch = url.pathname.match(/^\/api\/responsibilities\/([a-f0-9-]{36})\/deliver$/i);
    if (req.method === "POST" && deliverMatch) {
      const responsibility = await store.getResponsibility(deliverMatch[1]);
      if (!responsibility) return json(res, 404, { error: "Responsibility not found." });
      const approval = responsibility.approval;
      if (!approval || approval.decision !== "approved_for_external_delivery") return json(res, 409, { error: "Explicit external-delivery approval is required." });
      if (responsibility.delivery?.providerMessageId) return json(res, 200, { responsibility, delivery: responsibility.delivery, message: "Provider acceptance was already recorded; no second send was attempted." });
      const asset = (await store.listAssets()).find(item => item.id === approval.assetId);
      if (!asset || proposalContentHash(asset.content) !== approval.contentHash) return json(res, 409, { error: "The approved proposal changed. Review and approve the current version again." });
      const delivery = await sendProposalEmail({
        asset, recipient: approval.recipient,
        apiKey: process.env.SESHA_EMAIL_API_KEY,
        from: process.env.SESHA_EMAIL_FROM,
        idempotencyKey: "sesha-" + responsibility.id + "-" + asset.id
      });
      const next = appendEvent({ ...responsibility, delivery, currentState: { ...responsibility.currentState, stage: "provider_accepted" } }, "delivery_provider_accepted", { provider: delivery.provider, providerMessageId: delivery.providerMessageId, recipient: delivery.recipient });
      const updated = { ...next, status: "blocked" };
      await store.transaction(state => {
        const index = state.responsibilities.findIndex(item => item.id === responsibility.id);
        if (index < 0) throw new Error("Responsibility disappeared during delivery recording.");
        state.responsibilities[index] = updated;
        state.deliveries ??= [];
        state.deliveries.unshift({ responsibilityId: responsibility.id, ...delivery, assetId: asset.id });
      });
      return json(res, 200, { responsibility: updated, delivery, message: "The email provider accepted the send request. This does not prove inbox delivery or recipient receipt." });
    }

    if (req.method === "GET" && url.pathname === "/") {
      const html = await readFile(resolve(root, "index.html"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(html);
    }
    if (req.method === "GET" && url.pathname.startsWith("/")) {
      const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (name.includes("..") || name.includes("\\")) return json(res, 400, { error: "Invalid path." });
      try {
        const data = await readFile(resolve(root, name));
        const types = { ".css": "text/css", ".js": "text/javascript", ".html": "text/html", ".svg": "image/svg+xml", ".csv": "text/csv", ".json": "application/json" };
        res.writeHead(200, { "content-type": (types[extname(name)] || "application/octet-stream") + "; charset=utf-8" }); return res.end(data);
      } catch { return json(res, 404, { error: "Not found." }); }
    }
    return json(res, 404, { error: "Route not found." });
  } catch (error) {
    return json(res, error.statusCode || 400, { error: error.message || "Request failed." });
  }
});

const port = Number(process.env.PORT || 4177);
const host = process.env.HOST || "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}
server.requestTimeout = 30_000;
server.headersTimeout = 35_000;
server.keepAliveTimeout = 5_000;
server.listen(port, host, () => {
  console.log(`Sesha listening at http://${host}:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(error => {
      if (error) {
        console.error("Sesha shutdown failed:", error);
        process.exitCode = 1;
      }
    });
  });
}
