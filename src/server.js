import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { JsonStore } from "./core/store.js";
import { createResponsibility, appendEvent } from "./core/responsibility.js";
import { buildProposal } from "./core/proposal.js";

const root = resolve(fileURLToPath(new URL("../public", import.meta.url)));
const store = new JsonStore(process.env.NORBERT_DATA_DIR || resolve(".norbert-data"));
await store.init();

const json = (res, status, data) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
};
async function body(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1024 * 1024) throw new Error("Request exceeds 1 MB.");
  }
  return raw ? JSON.parse(raw) : {};
}
function safeId(value) { return typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value); }

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/api/health") return json(res, 200, { ok: true, service: "norbert-uno", persistence: "local-json", mode: "local-development" });
    if (req.method === "GET" && url.pathname === "/api/responsibilities") return json(res, 200, { responsibilities: await store.listResponsibilities() });
    if (req.method === "GET" && url.pathname === "/api/assets") return json(res, 200, { assets: await store.listAssets() });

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
      await store.createResponsibility(withInput);
      return json(res, 201, { responsibility: withInput });
    }

    const proposalMatch = url.pathname.match(/^\/api\/responsibilities\/([a-f0-9-]{36})\/advance$/i);
    if (req.method === "POST" && proposalMatch) {
      const responsibility = await store.getResponsibility(proposalMatch[1]);
      if (!responsibility) return json(res, 404, { error: "Responsibility not found." });
      if (responsibility.type !== "client_proposal") return json(res, 409, { error: "No specialist is registered for this responsibility type." });
      const result = buildProposal(responsibility, responsibility.input);
      await store.updateResponsibility(result.responsibility);
      await store.addAsset(result.asset);
      await store.transaction(state => { state.evidence ??= []; state.evidence.push(result.evidence); });
      return json(res, 200, { responsibility: result.responsibility, asset: result.asset, extraction: result.extraction });
    }

    const approveMatch = url.pathname.match(/^\/api\/responsibilities\/([a-f0-9-]{36})\/approve$/i);
    if (req.method === "POST" && approveMatch) {
      const responsibility = await store.getResponsibility(approveMatch[1]);
      if (!responsibility) return json(res, 404, { error: "Responsibility not found." });
      if (responsibility.status !== "awaiting_approval") return json(res, 409, { error: "Resolve the missing information before requesting approval." });
      const approval = { id: randomUUID(), responsibilityId: responsibility.id, decision: "approved_for_internal_use", scope: "proposal_draft_review_only", note: "Approval records internal acceptance of the draft. External delivery is not implemented.", at: new Date().toISOString() };
      await store.addApproval(approval);
      const next = appendEvent(responsibility, "human_approval_recorded", { approvalId: approval.id, scope: approval.scope });
      const updated = { ...next, status: "blocked", approval };
      await store.updateResponsibility(updated);
      return json(res, 200, { responsibility: updated, approval, message: "Draft approval recorded. External delivery is not available in this build." });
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
        const types = { ".css": "text/css", ".js": "text/javascript", ".html": "text/html" };
        res.writeHead(200, { "content-type": (types[extname(name)] || "application/octet-stream") + "; charset=utf-8" }); return res.end(data);
      } catch { return json(res, 404, { error: "Not found." }); }
    }
    return json(res, 404, { error: "Route not found." });
  } catch (error) {
    return json(res, 400, { error: error.message || "Request failed." });
  }
});

const port = Number(process.env.PORT || 4177);
server.listen(port, "127.0.0.1", () => {
  console.log(`Norbert Uno local runtime listening at http://127.0.0.1:${port}`);
});
