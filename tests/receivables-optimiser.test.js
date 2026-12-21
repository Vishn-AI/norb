import test from "node:test";
import assert from "node:assert/strict";
import { optimiseReceivablesQueue } from "../src/core/receivables-optimiser.js";

test("selects the maximum-value combination within the effort budget", () => {
  const result = optimiseReceivablesQueue({
    budgetUnits: 5,
    maxRisk: 0.5,
    candidates: [
      { id: "A", expectedRecoveryMinor: 10000, effortUnits: 4, confidence: 0.9, urgency: 1, risk: 0.2 },
      { id: "B", expectedRecoveryMinor: 6000, effortUnits: 2, confidence: 1, urgency: 1, risk: 0.1 },
      { id: "C", expectedRecoveryMinor: 5000, effortUnits: 3, confidence: 1, urgency: 1, risk: 0.1 }
    ]
  });
  assert.deepEqual(result.selected.map(item => item.id), ["B", "C"]);
  assert.equal(result.usedUnits, 5);
  assert.equal(result.objectiveValueMinor, 11000);
  assert.equal(result.method, "0_1_knapsack_dynamic_programming");
});

test("excludes candidates that exceed risk or lack permissions", () => {
  const result = optimiseReceivablesQueue({
    budgetUnits: 5,
    maxRisk: 0.4,
    availablePermissions: ["read.records"],
    candidates: [
      { id: "RISK", expectedRecoveryMinor: 1000, effortUnits: 1, confidence: 1, risk: 0.8 },
      { id: "PERMISSION", expectedRecoveryMinor: 1000, effortUnits: 1, confidence: 1, risk: 0.1, requiredPermissions: ["finance.write"] },
      { id: "OK", expectedRecoveryMinor: 1000, effortUnits: 1, confidence: 1, risk: 0.1, requiredPermissions: ["read.records"] }
    ]
  });
  assert.deepEqual(result.selected.map(item => item.id), ["OK"]);
  assert.deepEqual(result.excluded.map(item => item.reason), ["risk_limit_exceeded", "permission_required"]);
});

test("validates inputs and never silently accepts duplicate IDs", () => {
  assert.throws(() => optimiseReceivablesQueue({ budgetUnits: 2, candidates: [
    { id: "X", expectedRecoveryMinor: 10, effortUnits: 1, confidence: 1, risk: 0.1 },
    { id: "X", expectedRecoveryMinor: 20, effortUnits: 1, confidence: 1, risk: 0.1 }
  ] }), /Duplicate candidate id/);
  assert.throws(() => optimiseReceivablesQueue({ budgetUnits: -1, candidates: [] }), /budgetUnits/);
  assert.throws(() => optimiseReceivablesQueue({ budgetUnits: 2, candidates: [
    { id: "X", expectedRecoveryMinor: 10, effortUnits: 1, confidence: 1.2, risk: 0.1 }
  ] }), /outside supported bounds/);
});
