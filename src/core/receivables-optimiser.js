/**
 * Evidence-constrained receivables work selection.
 *
 * Solves a 0/1 knapsack problem with dynamic programming:
 *   maximise sum(expectedRecoveryMinor_i * confidence_i * urgency_i)
 *   subject to sum(effortUnits_i) <= budgetUnits
 * and per-item risk/permission eligibility.
 *
 * This is an operational prioritisation heuristic, not a prediction that
 * money will be collected. Expected recovery and confidence must come from
 * separately evidenced inputs. No external action is performed here.
 */
const finite = (value, label, min = 0) => {
  if (!Number.isFinite(value) || value < min) throw new Error(`${label} must be a finite number >= ${min}.`);
  return value;
};
const integer = (value, label, min = 0) => {
  if (!Number.isSafeInteger(value) || value < min) throw new Error(`${label} must be a safe integer >= ${min}.`);
  return value;
};

export function optimiseReceivablesQueue({
  candidates,
  budgetUnits,
  maxRisk = 1,
  requiredPermissions = [],
  availablePermissions = []
}) {
  if (!Array.isArray(candidates)) throw new Error("candidates must be an array.");
  integer(budgetUnits, "budgetUnits");
  finite(maxRisk, "maxRisk");
  if (maxRisk > 1) throw new Error("maxRisk must be <= 1.");
  if (!Array.isArray(requiredPermissions) || !Array.isArray(availablePermissions)) {
    throw new Error("Permission collections must be arrays.");
  }

  const ids = new Set();
  const normalised = candidates.map((candidate, index) => {
    if (!candidate || typeof candidate.id !== "string" || !candidate.id.trim()) {
      throw new Error(`Candidate ${index + 1} requires an id.`);
    }
    const id = candidate.id.trim();
    if (ids.has(id)) throw new Error(`Duplicate candidate id: ${id}`);
    ids.add(id);
    const expectedRecoveryMinor = integer(candidate.expectedRecoveryMinor, `${id}.expectedRecoveryMinor`);
    const effortUnits = integer(candidate.effortUnits, `${id}.effortUnits`, 1);
    const confidence = finite(candidate.confidence, `${id}.confidence`);
    const risk = finite(candidate.risk, `${id}.risk`);
    const urgency = finite(candidate.urgency ?? 1, `${id}.urgency`);
    if (confidence > 1 || risk > 1 || urgency > 10) throw new Error(`${id} has confidence/risk/urgency outside supported bounds.`);
    const permissions = candidate.requiredPermissions ?? [];
    if (!Array.isArray(permissions)) throw new Error(`${id}.requiredPermissions must be an array.`);
    return {
      id, expectedRecoveryMinor, effortUnits, confidence, risk, urgency,
      requiredPermissions: permissions,
      value: Math.round(expectedRecoveryMinor * confidence * urgency)
    };
  });

  const grants = new Set(availablePermissions);
  const excluded = [];
  const eligible = [];
  for (const item of normalised) {
    const missingPermissions = item.requiredPermissions.filter(permission => !grants.has(permission));
    if (item.risk > maxRisk) excluded.push({ id: item.id, reason: "risk_limit_exceeded" });
    else if (missingPermissions.length) excluded.push({ id: item.id, reason: "permission_required", missingPermissions });
    else if (item.effortUnits > budgetUnits) excluded.push({ id: item.id, reason: "budget_exceeded" });
    else eligible.push(item);
  }

  // dp[b] stores the best value and selected IDs achievable with <= b units.
  const dp = Array.from({ length: budgetUnits + 1 }, () => ({ value: 0, ids: [] }));
  for (const item of eligible) {
    for (let b = budgetUnits; b >= item.effortUnits; b -= 1) {
      const previous = dp[b - item.effortUnits];
      const value = previous.value + item.value;
      if (value > dp[b].value) dp[b] = { value, ids: [...previous.ids, item.id] };
    }
  }

  const selectedIds = new Set(dp[budgetUnits].ids);
  const selected = eligible.filter(item => selectedIds.has(item.id));
  const deferred = eligible.filter(item => !selectedIds.has(item.id)).map(item => ({
    id: item.id, reason: "lower_objective_value_within_current_budget"
  }));
  return {
    method: "0_1_knapsack_dynamic_programming",
    objective: "maximise confidence_adjusted_urgency_weighted_expected_recovery",
    budgetUnits,
    usedUnits: selected.reduce((sum, item) => sum + item.effortUnits, 0),
    objectiveValueMinor: selected.reduce((sum, item) => sum + item.value, 0),
    selected: selected.map(({ value, ...item }) => item),
    deferred,
    excluded,
    limitations: [
      "Expected recovery is an input assumption, not a guarantee or observed collection.",
      "Candidate values must use one currency; cross-currency optimisation is not performed.",
      "The objective is a prioritisation heuristic and requires calibration against observed outcomes.",
      "This function does not send messages, change accounting records or grant execution permissions."
    ]
  };
}
