import { buildIntelligenceAssessment } from "./intelligence.js";
import { evaluatePermission } from "./permissions.js";

const text = value => typeof value === "string" ? value.trim() : "";
const finite = value => Number.isFinite(Number(value));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function requireId(value, label) {
  const id = text(value);
  if (!id || id.length > 160) throw new Error(label + " must be a non-empty identifier of at most 160 characters.");
  return id;
}

function normalizeEvidence(items = []) {
  if (!Array.isArray(items)) throw new Error("evidence must be an array.");
  return items.map((item, index) => {
    if (!item || typeof item !== "object") throw new Error("Evidence item " + index + " must be an object.");
    const ref = requireId(item.ref, "Evidence reference");
    const source = requireId(item.source, "Evidence source");
    const observedAt = text(item.observed_at);
    if (observedAt && !Number.isFinite(Date.parse(observedAt))) throw new Error("Evidence " + ref + " has an invalid observed_at timestamp.");
    return { ref, source, observed_at: observedAt || null, value: item.value ?? null, fields: item.fields && typeof item.fields === "object" ? item.fields : {} };
  });
}

/**
 * Model-free shared operating cycle.
 *
 * This is a bounded control and coordination kernel, not a general language model.
 * It reasons only over supplied, provenance-bearing records and registered specialist
 * capabilities. It never invents missing facts and never treats execution as success
 * until the assigned specialist's independent verify() method returns verified=true.
 */
export async function runIntelligenceCycle(input = {}, runtime = {}) {
  const workspaceId = requireId(input.workspace_id, "workspace_id");
  const objective = text(input.objective);
  if (!objective || objective.length > 1200) throw new Error("objective must contain 1–1,200 characters.");
  const now = input.now instanceof Date ? input.now : new Date(input.now || Date.now());
  if (!Number.isFinite(now.getTime())) throw new Error("now must be a valid date.");

  const evidence = normalizeEvidence(input.evidence || []);
  const commitments = Array.isArray(input.commitments) ? input.commitments : [];
  const policy = input.policy && typeof input.policy === "object" ? input.policy : {};
  const specialists = Array.isArray(runtime.specialists) ? runtime.specialists : [];
  const candidates = [];

  for (const commitment of commitments) {
    if (!commitment || typeof commitment !== "object") continue;
    const id = requireId(commitment.id, "Commitment id");
    const due = commitment.due_at ? Date.parse(commitment.due_at) : NaN;
    const status = text(commitment.status).toLowerCase();
    if (!Number.isFinite(due) || due >= now.getTime() || ["completed", "cancelled", "verified"].includes(status)) continue;
    const refs = Array.isArray(commitment.evidence_refs) ? commitment.evidence_refs.map(String) : [];
    const grounded = refs.filter(ref => evidence.some(item => item.ref === ref));
    if (!grounded.length) continue;
    const impact = clamp(finite(commitment.impact) ? Number(commitment.impact) : 0.5, 0, 1);
    const confidence = clamp(finite(commitment.confidence) ? Number(commitment.confidence) : 0.5, 0, 1);
    const daysLate = Math.max(0, (now.getTime() - due) / 86400000);
    candidates.push({
      id: "commitment:" + id,
      title: text(commitment.title) || "Review overdue commitment " + id,
      kind: "commitment_follow_through",
      priority_score: Number((impact * confidence * (1 + Math.min(daysLate, 30) / 30)).toFixed(4)),
      expected_value: impact,
      success_probability: confidence,
      confidence,
      resource_cost: Math.max(0, finite(commitment.effort) ? Number(commitment.effort) : 1),
      evidence_refs: grounded,
      commitment_id: id,
      action: { type: "commitment.review", commitment_id: id }
    });
  }

  for (const signal of (Array.isArray(input.signals) ? input.signals : [])) {
    if (!signal || typeof signal !== "object") continue;
    const id = requireId(signal.id, "Signal id");
    const refs = Array.isArray(signal.evidence_refs) ? signal.evidence_refs.map(String) : [];
    const grounded = refs.filter(ref => evidence.some(item => item.ref === ref));
    if (!grounded.length) continue;
    const severity = clamp(finite(signal.severity) ? Number(signal.severity) : 0, 0, 1);
    const confidence = clamp(finite(signal.confidence) ? Number(signal.confidence) : 0, 0, 1);
    if (severity <= 0 || confidence <= 0) continue;
    candidates.push({
      id: "signal:" + id,
      title: text(signal.title) || "Investigate signal " + id,
      kind: text(signal.kind) || "operational_anomaly",
      priority_score: Number((severity * confidence).toFixed(4)),
      expected_value: severity,
      success_probability: confidence,
      confidence,
      resource_cost: Math.max(0, finite(signal.effort) ? Number(signal.effort) : 1),
      evidence_refs: grounded,
      action: { type: "signal.investigate", signal_id: id }
    });
  }

  const maxActions = Math.max(0, Math.min(20, Math.floor(finite(policy.max_actions) ? Number(policy.max_actions) : 3)));
  const budget = finite(policy.resource_budget) ? Math.max(0, Number(policy.resource_budget)) : Infinity;
  const mathematicalAssessment = candidates.length
    ? await buildIntelligenceAssessment(candidates, {
        max_actions: maxActions,
        resource_budget: budget,
        outcome_history: Array.isArray(input.outcome_history) ? input.outcome_history : [],
        hypotheses: Array.isArray(input.hypotheses) ? input.hypotheses : [],
        hypothesis_observations: Array.isArray(input.hypothesis_observations) ? input.hypothesis_observations : [],
        causal_graph: input.causal_graph && typeof input.causal_graph === "object" ? input.causal_graph : {}
      })
    : null;
  const portfolio = maxActions === 0
    ? { selected_ids: [], expected_utility: 0, resource_cost: 0, method: "disabled_by_policy", optimality: "not_run" }
    : mathematicalAssessment?.portfolio || { selected_ids: [], expected_utility: 0, resource_cost: 0, method: "empty", optimality: "not_run" };
  const selected = portfolio.selected_ids.map(id => candidates.find(item => item.id === id)).filter(Boolean);

  const work = [];
  for (const candidate of selected) {
    const capability = candidate.action.type === "commitment.review" ? "commitment_review" : "signal_investigation";
    const specialist = specialists.find(item => item && item.capability === capability && typeof item.run === "function" && typeof item.verify === "function");
    const permission = evaluatePermission({ type: "internal_task" }, policy);
    const actionClass = permission.tier;
    const record = {
      candidate_id: candidate.id,
      title: candidate.title,
      capability,
      specialist_available: !!specialist,
      permission,
      status: "queued",
      evidence_refs: candidate.evidence_refs
    };

    if (input.execute === true && specialist && permission.decision === "execute") {
      try {
        const result = await specialist.run({ workspace_id: workspaceId, objective, candidate, evidence, now: now.toISOString() });
        const verification = await specialist.verify({ workspace_id: workspaceId, candidate, result, evidence, now: now.toISOString() });
        record.result = result ?? null;
        record.verification = verification ?? null;
        record.status = verification?.verified === true ? "verified" : verification?.verified === false ? "failed_verification" : "unverified";
      } catch (error) {
        record.status = "execution_failed";
        record.error = String(error?.message || error).slice(0, 300);
      }
    } else if (!specialist) {
      record.status = "no_specialist";
    } else if (input.execute !== true) {
      record.status = "approval_or_execution_not_requested";
    } else {
      record.status = "permission_denied";
    }
    record.action_class = actionClass;
    work.push(record);
  }

  return {
    engine: "vishn-independent-intelligence",
    version: "0.2.0",
    mode: "model_free",
    workspace_id: workspaceId,
    objective,
    generated_at: now.toISOString(),
    status: evidence.length ? (work.some(item => item.status === "verified") ? "verified_work" : selected.length ? "work_selected" : "no_action_warranted") : "insufficient_evidence",
    world_state: {
      evidence_count: evidence.length,
      commitment_count: commitments.length,
      signal_count: Array.isArray(input.signals) ? input.signals.length : 0
    },
    decision: {
      candidate_count: candidates.length,
      selected_count: selected.length,
      portfolio,
      mathematical_assessment: mathematicalAssessment ? {
        method: "bayesian_outcome_estimation_plus_constrained_portfolio_optimisation",
        ranked_options: mathematicalAssessment.ranked_options.map(item => ({ id: item.id, expected_utility: item.expected_utility, success_probability: item.success_probability, probability_basis: item.probability_basis, posterior: item.posterior })),
        causal_impact: mathematicalAssessment.causal_impact,
        hypotheses: mathematicalAssessment.hypotheses,
        optimisation_benchmark: mathematicalAssessment.optimization_benchmark,
        evidence_policy: mathematicalAssessment.evidence_policy
      } : { method: "not_run", reason: "No eligible evidence-grounded candidates." },
      selected: selected.map(item => ({ id: item.id, title: item.title, evidence_refs: item.evidence_refs, action: item.action }))
    },
    work,
    guardrails: {
      external_models_used: false,
      unsupported_facts_allowed: false,
      execution_requires_explicit_request: true,
      verification_required_for_completion: true,
      no_external_connector_is_implied: true
    }
  };
}
