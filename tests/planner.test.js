import test from "node:test";
import assert from "node:assert/strict";
import { orderTasks, selectNextTask, assessPlan } from "../src/core/planner.js";
import { executeSpecialistOperation } from "../src/core/worker-runtime.js";
import { createResponsibility } from "../src/core/responsibility.js";
import { JsonStore } from "../src/core/store.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const plan = [
  { id: "verify", workerId: "verifier", dependsOn: ["build"], requiredPermissions: [], estimatedCost: 1, risk: 0.1 },
  { id: "research", workerId: "researcher", dependsOn: [], requiredPermissions: ["research.read"], estimatedCost: 2, risk: 0.2 },
  { id: "build", workerId: "builder", dependsOn: ["research"], requiredPermissions: [], estimatedCost: 3, risk: 0.2 }
];

test("orders tasks by dependencies and rejects cycles", () => {
  assert.deepEqual(orderTasks(plan).map(x => x.id), ["research", "build", "verify"]);
  assert.throws(() => orderTasks([{ id: "a", dependsOn: ["b"] }, { id: "b", dependsOn: ["a"] }]), /cycle/);
  assert.throws(() => orderTasks([{ id: "a", dependsOn: ["missing"] }]), /unknown task/);
});

test("selects only dependency-ready, authorised and affordable tasks", () => {
  assert.equal(selectNextTask({ tasks: plan, permissions: [] }), null);
  assert.equal(selectNextTask({ tasks: plan, permissions: ["research.read"] }).id, "research");
  assert.equal(selectNextTask({ tasks: plan, completed: ["research"], permissions: ["research.read"] }).id, "build");
});

test("assessment reports unresolved dependencies instead of treating graph order as completion", () => {
  const assessment = assessPlan({ tasks: plan, permissions: ["research.read"], completed: [], budget: 10 });
  assert.deepEqual(assessment.assessment.find(x => x.taskId === "build").blockedBy, ["research"]);
  assert.ok(assessment.assessment.find(x => x.taskId === "build").reasons.includes("dependency_pending"));
  const afterResearch = assessPlan({ tasks: plan, permissions: ["research.read"], completed: ["research"], budget: 10 });
  assert.equal(afterResearch.assessment.find(x => x.taskId === "build").eligible, true);
});

test("assessment applies cumulative budget and risk limits", () => {
  const result = assessPlan({ tasks: plan, permissions: ["research.read"], budget: 3, maxRisk: 0.5 });
  assert.equal(result.assessment.find(x => x.taskId === "research").eligible, true);
  assert.ok(result.assessment.find(x => x.taskId === "build").reasons.includes("budget_exceeded"));
});

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "norbert-runtime-"));
  const store = new JsonStore(directory);
  await store.init();
  const responsibility = createResponsibility({ title: "Test operation", objective: "Verify a worker operation" });
  await store.createResponsibility(responsibility);
  return { directory, store, responsibility };
}

test("worker runtime persists a verified result and is idempotent on replay", async () => {
  const f = await fixture();
  let calls = 0;
  try {
    const registry = { researcher: {
      async run({ idempotencyKey }) { calls += 1; return { key: idempotencyKey, answer: 42 }; },
      async verify({ result }) { return { passed: result.answer === 42, checks: [{ id: "answer", passed: true }], evidence: [{ id: "e-1", type: "test", content: "answer=42" }] }; }
    } };
    const task = { id: "task-1", workerId: "researcher", requiredPermissions: ["read_supplied_input"], risk: 0.1 };
    const first = await executeSpecialistOperation({ store: f.store, responsibilityId: f.responsibility.id, task, registry });
    const second = await executeSpecialistOperation({ store: f.store, responsibilityId: f.responsibility.id, task, registry });
    assert.equal(first.operation.state, "succeeded");
    assert.equal(second.replayed, true);
    assert.equal(calls, 1);
    assert.ok((await f.store.getResponsibility(f.responsibility.id)).evidenceIds.includes("e-1"));
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

test("worker runtime blocks missing permissions and excessive risk", async () => {
  const f = await fixture();
  try {
    const registry = { researcher: { run: async () => ({}), verify: async () => ({ passed: true, evidence: [{ id: "e" }] }) } };
    await assert.rejects(() => executeSpecialistOperation({ store: f.store, responsibilityId: f.responsibility.id, task: { id: "a", workerId: "researcher", requiredPermissions: ["finance.write"], risk: 0.1 }, registry }), { statusCode: 403 });
    await assert.rejects(() => executeSpecialistOperation({ store: f.store, responsibilityId: f.responsibility.id, task: { id: "b", workerId: "researcher", risk: 0.9 }, registry, maxRisk: 0.2 }), { statusCode: 403 });
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

test("worker runtime refuses external work without task-specific approval", async () => {
  const f = await fixture();
  try {
    const registry = { sender: { run: async () => ({ sent: true }), verify: async () => ({ passed: true, evidence: [{ id: "e" }] }) } };
    await assert.rejects(() => executeSpecialistOperation({ store: f.store, responsibilityId: f.responsibility.id, task: { id: "send-1", workerId: "sender", external: true, risk: 0.1 }, registry }), { statusCode: 403 });
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

test("worker runtime records failure and requires verification evidence", async () => {
  const f = await fixture();
  try {
    const registry = { worker: { run: async () => ({ output: "unverified" }), verify: async () => ({ passed: true, evidence: [] }) } };
    const result = await executeSpecialistOperation({ store: f.store, responsibilityId: f.responsibility.id, task: { id: "task-x", workerId: "worker", risk: 0.1 }, registry });
    assert.equal(result.operation.state, "failed");
    assert.equal((await f.store.getResponsibility(f.responsibility.id)).status, "blocked");
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});
