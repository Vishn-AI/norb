import test from "node:test";
import assert from "node:assert/strict";
import { executeSpecialistOperation } from "../src/core/worker-runtime.js";

test("Sesha specialist runtime rejects constitutionally prohibited action types", async () => {
  let executed = false;
  const store = {
    async getResponsibility() {
      return { id: "r-1", status: "active", permissions: [], operations: [], events: [] };
    },
    async updateResponsibility() { throw new Error("A prohibited action must not persist or execute."); }
  };
  await assert.rejects(
    () => executeSpecialistOperation({
      store,
      responsibilityId: "r-1",
      task: { id: "t-1", workerId: "worker", actionType: "record.falsify", external: false },
      registry: { worker: { async run() { executed = true; }, async verify() { return { passed: true, evidence: [{ id: "e-1" }] }; } } }
    }),
    error => error.statusCode === 403 && error.constitutionalRule === "absolute_prohibition"
  );
  assert.equal(executed, false);
});

test("Sesha specialist runtime fails closed for unregistered action types", async () => {
  let executed = false;
  const store = {
    async getResponsibility() { return { id: "r-2", status: "active", permissions: [], operations: [], events: [] }; },
    async updateResponsibility() { throw new Error("Unknown actions must not persist or execute."); }
  };
  await assert.rejects(
    () => executeSpecialistOperation({
      store,
      responsibilityId: "r-2",
      task: { id: "t-2", workerId: "worker", actionType: "unregistered.action", external: false },
      registry: { worker: { async run() { executed = true; }, async verify() { return { passed: true, evidence: [{ id: "e-2" }] }; } } }
    }),
    error => error.statusCode === 403 && error.constitutionalRule === "unknown_action"
  );
  assert.equal(executed, false);
});
