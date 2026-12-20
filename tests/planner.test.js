import test from "node:test";
import assert from "node:assert/strict";
import { orderTasks, selectNextTask, assessPlan } from "../src/core/planner.js";

const plan = [
  { id: "verify", dependsOn: ["build"], requiredPermissions: [], estimatedCost: 1, risk: 0.1 },
  { id: "research", dependsOn: [], requiredPermissions: ["web.read"], estimatedCost: 2, risk: 0.2 },
  { id: "build", dependsOn: ["research"], requiredPermissions: [], estimatedCost: 3, risk: 0.2 }
];

test("orders tasks by dependencies rather than input order", () => {
  assert.deepEqual(orderTasks(plan).map(x => x.id), ["research", "build", "verify"]);
});

test("rejects dependency cycles and unknown dependencies", () => {
  assert.throws(() => orderTasks([{ id: "a", dependsOn: ["b"] }, { id: "b", dependsOn: ["a"] }]), /cycle/);
  assert.throws(() => orderTasks([{ id: "a", dependsOn: ["missing"] }]), /unknown task/);
});

test("does not select a task until permissions and dependencies are satisfied", () => {
  assert.equal(selectNextTask({ tasks: plan, permissions: [] }), null);
  assert.equal(selectNextTask({ tasks: plan, permissions: ["web.read"] }).id, "research");
  assert.equal(selectNextTask({ tasks: plan, completed: ["research"], permissions: ["web.read"] }).id, "build");
});

test("applies risk and cost limits before a task is eligible", () => {
  const result = assessPlan({ tasks: plan, permissions: ["web.read"], budget: 3, maxRisk: 0.5 });
  assert.equal(result.assessment.find(x => x.taskId === "research").eligible, true);
  assert.equal(result.assessment.find(x => x.taskId === "build").eligible, false);
  assert.ok(result.assessment.find(x => x.taskId === "build").reasons.includes("budget_exceeded"));
});

test("rejects malformed cost and risk values", () => {
  assert.throws(() => orderTasks([{ id: "x", estimatedCost: -1 }]), /estimatedCost/);
  assert.throws(() => orderTasks([{ id: "x", risk: 1.1 }]), /risk/);
});
