import { randomUUID } from "node:crypto";

export const TERMINAL = new Set(["completed", "failed", "cancelled"]);
const STATUSES = new Set(["active", "blocked", "awaiting_approval", ...TERMINAL]);

const text = (value, max = 1000) => typeof value === "string" ? value.trim().slice(0, max) : "";
const iso = () => new Date().toISOString();

export function createResponsibility(input) {
  if (!input || typeof input !== "object") throw new Error("A responsibility object is required.");
  const title = text(input.title, 180);
  const objective = text(input.objective, 3000);
  if (!title || !objective) throw new Error("Title and objective are required.");
  const now = iso();
  return {
    id: randomUUID(),
    organizationId: text(input.organizationId, 120) || "local",
    type: text(input.type, 80) || "general",
    title,
    objective,
    currentState: { stage: "intake", known: [], unknown: [] },
    desiredState: { status: "completed", description: text(input.desiredOutcome, 1000) || "Deliver the requested work and verify its completion." },
    evidenceIds: [],
    commitmentIds: [],
    assetIds: [],
    constraints: Array.isArray(input.constraints) ? input.constraints.map(x => text(x, 500)).filter(Boolean) : [],
    permissions: ["read_supplied_input", "prepare_internal_assets"],
    successCriteria: [
      { id: "deliverable_exists", description: "A usable deliverable exists", verificationType: "asset_record" },
      { id: "deliverable_validated", description: "The deliverable passes validation", verificationType: "validation_record" }
    ],
    status: "active",
    operationIds: [],
    outcomeIds: [],
    events: [{ id: randomUUID(), type: "responsibility_created", at: now, evidenceIds: [], details: { title } }],
    createdAt: now,
    updatedAt: now,
    version: 1
  };
}

export function appendEvent(responsibility, type, details = {}, evidenceIds = []) {
  if (!STATUSES.has(responsibility.status)) throw new Error("Invalid responsibility status.");
  const event = { id: randomUUID(), type, at: iso(), evidenceIds: [...new Set(evidenceIds)], details };
  return {
    ...responsibility,
    events: [...responsibility.events, event],
    evidenceIds: [...new Set([...responsibility.evidenceIds, ...evidenceIds])],
    updatedAt: event.at,
    version: responsibility.version + 1
  };
}

export function setResponsibilityStatus(responsibility, status, details = {}) {
  if (!STATUSES.has(status)) throw new Error("Unsupported responsibility status.");
  if (TERMINAL.has(responsibility.status)) throw new Error("A terminal responsibility cannot be changed.");
  return { ...appendEvent(responsibility, "status_changed", { from: responsibility.status, to: status, ...details }), status };
}

export function verifyResponsibility(responsibility, checks, evidenceIds = []) {
  if (!Array.isArray(checks) || checks.length === 0) throw new Error("Verification requires explicit checks.");
  const passed = checks.every(check => check.passed === true);
  const hasEvidence = evidenceIds.length > 0;
  const verified = passed && hasEvidence;
  const next = appendEvent(responsibility, verified ? "outcome_verified" : "outcome_not_verified", {
    checks: checks.map(({ id, passed: ok, detail }) => ({ id, passed: ok === true, detail: text(detail, 500) })),
    verified
  }, evidenceIds);
  return {
    ...next,
    status: verified ? "completed" : "active",
    outcomeIds: verified ? [...next.outcomeIds, randomUUID()] : next.outcomeIds,
    verification: { verified, checks, evidenceIds, at: iso() }
  };
}
