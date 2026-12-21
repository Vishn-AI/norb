import test from "node:test";
import assert from "node:assert/strict";
import { createResponsibility } from "../src/core/responsibility.js";
import { JsonStore } from "../src/core/store.js";
import { startAutonomousRuntime } from "../src/core/scheduler.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("autonomous runtime advances eligible internal work without an HTTP advance request", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sesha-scheduler-"));
  const store = new JsonStore(directory);
  await store.init();
  const responsibility = {
    ...createResponsibility({ title: "Proposal", objective: "Prepare a client proposal" }),
    type: "client_proposal",
    input: {
      clientName: "Example Clinic",
      clientRequest: "Prepare a website redesign proposal for our clinic. It should improve patient enquiries and work on mobile.",
      businessProfile: { name: "North Studio", services: "Website design" }
    }
  };
  await store.createResponsibility(responsibility);
  const runtime = startAutonomousRuntime(store, { intervalMs: 5000 });
  try {
    await runtime.wake();
    const updated = await store.getResponsibility(responsibility.id);
    assert.equal(updated.currentState.stage, "proposal_prepared");
    assert.equal(updated.operations.length, 3);
    assert.equal(runtime.status().running, true);
    assert.equal(runtime.status().externalActionsRequireApproval, true);
  } finally {
    runtime.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
