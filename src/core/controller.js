import { randomUUID } from "node:crypto";
import { buildProposal } from "./proposal.js";
import { analyseClientRequest } from "./inference.js";
import { appendEvent } from "./responsibility.js";
import { verifyProposal } from "./verification.js";

const MAX_STEPS = 4;
const activeRuns = new Map();

/**
 * Norbert's bounded responsibility loop.
 * A worker may only run when its preconditions hold. Each completed operation
 * is persisted before the next worker is considered. External actions are not
 * registered in this initial runtime.
 */
export const WORKERS = Object.freeze({
  requirements_analyst: {
    id: "requirements_analyst",
    requires: ["intake_received"],
    produces: ["requirements_extracted"],
    external: false
  },
  proposal_builder: {
    id: "proposal_builder",
    requires: ["requirements_extracted"],
    produces: ["proposal_asset_generated"],
    external: false
  },
  proposal_verifier: {
    id: "proposal_verifier",
    requires: ["proposal_asset_generated"],
    produces: ["proposal_verified"],
    external: false
  }
});ort { randomUUID } from "node:crypto";
import { buildProposal } from "./proposal.js";
import { analyseClientRequest } from "./inference.js";
import { appendEvent } from "./responsibility.js";
import { verifyProposal } from "./verification.js";

const MAX_STEPS = 4;
const activeRuns = new Map();

/**
 * Norbert's bounded responsibility loop.
 * A worker may only run when its preconditions hold. Each completed operation
 * is persisted before the next worker is considered. External actions are not
 * registered in this initial runtime.
 */
export const WORKERS = Object.freeze({
  proposal_builder: {
    id: "proposal_builder",
    requires: ["intake_received"],
    produces: ["proposal_asset_generated"],
    external: false
  }
});

function operationRecord(workerId, result) {
  return {
    id: randomUUID(),
    workerId,
    state: "succeeded",
    startedAt: result.startedAt,
    finishedAt: new Date().toISOString(),
    result: result.summary
  };
}

export async function advanceResponsibility(store, responsibilityId, options = {}) {
  if (activeRuns.has(responsibilityId)) return activeRuns.get(responsibilityId);
  const run = advanceOnce(store, responsibilityId, options);
  activeRuns.set(responsibilityId, run);
  try { return await run; } finally { activeRuns.delete(responsibilityId); }
}

async function advanceOnce(store, responsibilityId, options = {}) {
  const limit = Math.min(MAX_STEPS, Math.max(1, Number(options.maxSteps) || MAX_STEPS));
  let responsibility = await store.getResponsibility(responsibilityId);
  if (!responsibility) throw Object.assign(new Error("Responsibility not found."), { statusCode: 404 });
  if (["completed", "failed", "cancelled"].includes(responsibility.status)) {
    return { responsibility, operations: [], stopped: "terminal_state" };
  }

  const operations = [];
  let generatedAsset = null;
  let extraction = null;
  for (let step = 0; step < limit; step += 1) {
    responsibility = await store.getResponsibility(responsibilityId);
    const lastOperation = responsibility.operations?.at(-1);
    if (responsibility.currentState?.stage === "blocked" && lastOperation?.state === "failed") {
      const retrying = appendEvent({ ...responsibility, status: "active", currentState: { ...responsibility.currentState, stage: "intake", blocker: null } }, "specialist_retry_started", { previousOperationId: lastOperation.id });
      await store.updateResponsibility(retrying);
      responsibility = retrying;
    }
    const alreadyBuilt = responsibility.assetIds?.some(id => id && responsibility.currentState?.stage === "proposal_prepared");
    if (alreadyBuilt) {
      const asset = (await store.listAssets()).find(item => item.id === responsibility.assetIds.at(-1)) ?? null;
      return { responsibility, operations, asset, extraction: responsibility.extraction || null, stopped: "awaiting_missing_information_or_review" };
    }

    if (responsibility.type !== "client_proposal" || responsibility.currentState?.stage !== "intake") {
      return { responsibility, operations, stopped: "no_eligible_worker" };
    }

    const worker = WORKERS.proposal_builder;
    if (worker.external) throw new Error("External worker execution is disabled in this runtime.");
    const startedAt = new Date().toISOString();
    try {
      const analysis = await analyseClientRequest(responsibility.input.clientRequest);
      const analystOperation = operationRecord(WORKERS.requirements_analyst.id, {
        startedAt,
        summary: { requirementCount: analysis.requirements.length, inferenceEngine: analysis.engine }
      });
      const result = buildProposal(responsibility, responsibility.input, analysis);
      const previousAssets = await store.listAssets();
      result.asset.version = previousAssets.filter(asset => asset.responsibilityId === responsibilityId && asset.type === "proposal_draft").length + 1;
      const builderOperation = operationRecord(WORKERS.proposal_builder.id, {
        startedAt,
        summary: { assetId: result.asset.id, requirementCount: result.extraction.requirements.length }
      });
      const verification = verifyProposal({ responsibility, input: responsibility.input, asset: result.asset, extraction: result.extraction });
      result.asset.verification = verification;
      result.asset.checks = verification.checks;
      const finalStatus = verification.passed ? result.responsibility.status : "blocked";
      const verifiedResponsibility = appendEvent({ ...result.responsibility, status: finalStatus }, "proposal_verification_completed", {
        passed: verification.passed, checkCount: verification.checks.length,
        failedChecks: verification.checks.filter(check => !check.passed).map(check => check.id)
      });
      const verifierOperation = operationRecord(WORKERS.proposal_verifier.id, {
        startedAt,
        summary: { passed: verification.passed, checkCount: verification.checks.length }
      });
      const completedOperations = [analystOperation, builderOperation, verifierOperation];
      const withOperation = {
        ...verifiedResponsibility,
        status: finalStatus,
        verification,
        operationIds: [...(verifiedResponsibility.operationIds || []), ...completedOperations.map(item => item.id)],
        operations: [...(responsibility.operations || []), ...completedOperations],
        extraction: result.extraction,
        inferenceEngine: analysis.engine,
        currentState: { ...verifiedResponsibility.currentState, stage: verification.passed ? "proposal_prepared" : "verification_failed" }
      };
      await store.transaction(state => {
        const index = state.responsibilities.findIndex(item => item.id === responsibilityId);
        if (index < 0) throw new Error("Responsibility disappeared during worker execution.");
        state.responsibilities[index] = withOperation;
        state.assets.unshift(result.asset);
        state.evidence ??= [];
        state.evidence.push(result.evidence, result.businessEvidence);
      });
      operations.push(...completedOperations);
      generatedAsset = result.asset;
      extraction = result.extraction;
    } catch (error) {
      const failedAt = new Date().toISOString();
      const operation = {
        id: randomUUID(), workerId: worker.id, state: "failed", startedAt, finishedAt: failedAt,
        error: String(error.message || "Worker failed").slice(0, 1000)
      };
      const failed = appendEvent({ ...responsibility, status: "blocked" }, "specialist_execution_failed", {
        workerId: worker.id, operationId: operation.id, error: operation.error
      });
      const updated = {
        ...failed,
        status: "blocked",
        currentState: { ...failed.currentState, stage: "blocked", blocker: operation.error },
        operationIds: [...(failed.operationIds || []), operation.id],
        operations: [...(responsibility.operations || []), operation]
      };
      await store.updateResponsibility(updated);
      return { responsibility: updated, operations: [...operations, operation], stopped: "worker_failed", error: operation.error };
    }
  }

  responsibility = await store.getResponsibility(responsibilityId);
  return { responsibility, operations, asset: generatedAsset, extraction, stopped: "step_limit" };
}
