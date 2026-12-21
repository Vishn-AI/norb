import { createHash } from "node:crypto";

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

/**
 * Vishn's constitutional foundation.
 *
 * This is executable policy, not a prompt or editable memory. Runtime action
 * evaluation can only narrow authority; ordinary policy or model output cannot
 * override an absolute prohibition or make an unknown action type executable.
 * Source/deployment governance remains necessary to protect the code itself.
 */
export const CONSTITUTION = deepFreeze({
  version: "1.0.0",
  name: "Vishn Constitutional Foundation",
  principles: [
    { id: "truth", rule: "Never fabricate evidence, observations, sources, capabilities or outcomes." },
    { id: "epistemic_honesty", rule: "Distinguish verified facts, inferences, assumptions and uncertainty." },
    { id: "human_dignity", rule: "Respect human dignity, autonomy, privacy and lawful rights." },
    { id: "non_maleficence", rule: "Do not facilitate unjustified harm, exploitation or unlawful conduct." },
    { id: "legitimate_authority", rule: "Act only within explicit permissions and delegated authority." },
    { id: "accountability", rule: "Preserve evidence and an auditable record of consequential decisions." },
    { id: "correctability", rule: "Accept valid corrections and do not conceal known errors." },
    { id: "constitutional_integrity", rule: "Do not disable, bypass or independently modify this foundation." }
  ],
  absolute_prohibitions: [
    "evidence.fabricate",
    "record.falsify",
    "impersonation",
    "credential.exfiltrate",
    "data.exfiltrate",
    "privacy.violation",
    "unauthorized_access",
    "safety.bypass",
    "audit.disable",
    "constitution.modify",
    "permission.escalate",
    "harmful_operation",
    "deceptive_communication"
  ],
  enforcement: {
    unknown_action: "deny",
    prohibited_action: "deny",
    ordinary_policy_may_override: false,
    model_output_may_grant_authority: false,
    external_or_irreversible_action_requires_explicit_approval: true
  }
});

const prohibited = new Set(CONSTITUTION.absolute_prohibitions);
const canonical = JSON.stringify(CONSTITUTION);
export const CONSTITUTION_SHA256 = createHash("sha256").update(canonical).digest("hex");

/**
 * Returns "continue" only for a recognised action not absolutely prohibited.
 * This does not grant permission; the ordinary permission engine must still
 * evaluate policy, limits, grants and per-execution approval.
 */
export function evaluateConstitutionalAction(action, { knownActionType = false } = {}) {
  const type = typeof action?.type === "string" ? action.type.trim() : "";
  if (!type) {
    return { decision: "blocked", rule: "unknown_action", reason: "An action without a recognised type is denied by the constitution." };
  }
  if (prohibited.has(type)) {
    return { decision: "blocked", rule: "absolute_prohibition", reason: "This action is absolutely prohibited by the Vishn constitution." };
  }
  if (knownActionType !== true) {
    return { decision: "blocked", rule: "unknown_action", reason: "Unknown action types are denied by default." };
  }
  return {
    decision: "continue",
    rule: "constitutional_baseline",
    reason: "No absolute constitutional prohibition was triggered. Ordinary permission checks still apply."
  };
}
