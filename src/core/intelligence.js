import { runIntelligenceCycle } from "@vishn-ai/core";
import { advanceResponsibility } from "./controller.js";

/**
 * Review and, only when explicitly requested, execute Sesha's internal proposal
 * workflow through the shared Vishn intelligence cycle. External actions are
 * not registered as specialists and cannot be performed by this adapter.
 */
export async function reviewResponsibilities(store, options = {}) {
  const items = await store.listResponsibilities();
  const evidence = [];
  const signals = [];
  const actionable = new Set();
  const outcomeHistory = items
    .filter(item => item.verification && typeof item.verification.passed === "boolean")
    .map(item => ({
      action_type: "signal.investigate",
      verified: true,
      success: item.verification.passed,
      weight: 1,
      outcome_ref: "responsibility:" + item.id + ":verification"
    }));

  for (const item of items) {
    if (["completed", "failed", "cancelled"].includes(item.status)) continue;
    const lastOperation = item.operations?.at(-1);
    const stage = item.currentState?.stage;
    const canAdvance = stage === "intake" || (stage === "blocked" && lastOperation?.state === "failed");
    if (!canAdvance) continue;

    const request = item.input?.clientRequest;
    const requestRef = "responsibility:" + item.id + ":request";
    if (typeof request === "string" && request.trim()) {
      evidence.push({
        ref: requestRef,
        source: "sesha_responsibility_intake",
        observed_at: item.createdAt,
        value: request,
        fields: { responsibility_id: item.id, title: item.title, status: item.status }
      });
    }
    const latestEvent = item.events?.at(-1);
    if (latestEvent) evidence.push({
      ref: "event:" + latestEvent.id,
      source: "sesha_activity_record",
      observed_at: latestEvent.at,
      value: latestEvent.type,
      fields: { responsibility_id: item.id, details: latestEvent.details || {} }
    });
    const refs = [requestRef, latestEvent ? "event:" + latestEvent.id : null].filter(Boolean);
    const grounded = refs.filter(ref => evidence.some(entry => entry.ref === ref));
    if (!grounded.length) continue;
    actionable.add(item.id);
    signals.push({
      id: "responsibility:" + item.id,
      title: "Advance responsibility: " + item.title,
      kind: "internal_proposal_work",
      severity: item.status === "blocked" ? 0.9 : 0.65,
      confidence: 0.9,
      effort: 1,
      evidence_refs: grounded
    });
  }

  const specialist = {
    capability: "signal_investigation",
    async run({ candidate }) {
      const responsibilityId = String(candidate.action.signal_id || "").replace(/^responsibility:/, "");
      if (!actionable.has(responsibilityId)) throw new Error("Responsibility is not in the current actionable set.");
      const before = await store.getResponsibility(responsibilityId);
      if (!before) throw new Error("Responsibility not found.");
      const result = await advanceResponsibility(store, responsibilityId);
      return { responsibility_id: responsibilityId, before_operation_count: before.operations?.length || 0, result };
    },
    async verify({ result }) {
      const current = await store.getResponsibility(result.responsibility_id);
      const newSuccessfulOperations = (current?.operations || []).slice(result.before_operation_count)
        .filter(operation => operation.state === "succeeded");
      const verified = current?.verification?.passed === true &&
        current?.currentState?.stage === "proposal_prepared" &&
        newSuccessfulOperations.length >= 3;
      return {
        verified,
        checked_postcondition: "proposal_prepared_with_passed_verification",
        successful_internal_operations: newSuccessfulOperations.length,
        responsibility_id: result.responsibility_id,
        reason: verified ? "Sesha persisted a proposal whose independent verifier passed." : "The proposal workflow did not establish its required verified postcondition."
      };
    }
  };

  return runIntelligenceCycle({
    workspace_id: options.workspaceId || "local",
    objective: options.objective || "Advance evidence-backed Sesha proposal responsibilities and verify the resulting business asset.",
    now: options.now || new Date(),
    evidence,
    signals,
    outcome_history: outcomeHistory,
    execute: options.execute === true,
    policy: { max_actions: 10, resource_budget: 10 }
  }, { specialists: options.execute === true ? [specialist] : [] });
}
