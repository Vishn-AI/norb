import test from "node:test";
import assert from "node:assert/strict";
import { reviewResponsibilities } from "../src/core/intelligence.js";

test("Sesha delegates workspace review to model-free Vishn intelligence", async () => {
  const store = {
    async listResponsibilities() {
      return [{
        id: "r-1",
        title: "Prepare client proposal",
        status: "active",
        currentState: { stage: "intake" },
        createdAt: "2026-12-20T09:00:00.000Z",
        input: { clientRequest: "Prepare a proposal for a website redesign with an agreed delivery schedule." },
        events: [{
          id: "e-1",
          at: "2026-12-21T09:00:00.000Z",
          type: "proposal_verification_failed",
          details: { reason: "Missing approved pricing." }
        }]
      }];
    }
  };
  const review = await reviewResponsibilities(store, { now: "2026-12-21T12:00:00.000Z" });
  assert.equal(review.engine, "vishn-independent-intelligence");
  assert.equal(review.mode, "model_free");
  assert.equal(review.decision.selected.length, 1);
  assert.equal(review.work[0].status, "no_specialist");
  assert.equal(review.guardrails.external_models_used, false);
});


test("explicit Vishn execution advances Sesha internal proposal work and verifies the persisted postcondition", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { JsonStore } = await import("../src/core/store.js");
  const { createResponsibility } = await import("../src/core/responsibility.js");
  const directory = await mkdtemp(join(tmpdir(), "sesha-vishn-execution-"));
  try {
    const store = new JsonStore(directory);
    await store.init();
    const responsibility = {
      ...createResponsibility({ title: "Prepare clinic proposal", objective: "Prepare a verified website redesign proposal." }),
      type: "client_proposal",
      input: {
        clientName: "Example Clinic",
        clientRequest: "We need a website redesign for our clinic. It should improve patient enquiries. Launch before 2027-02-01. Our goal is to increase enquiries.",
        businessProfile: {
          name: "North Studio",
          services: "Website design and development",
          approvedPricing: "Fixed fee: USD 4,000, subject to signed scope.",
          deliveryCapacity: "Six weeks after signed approval."
        }
      }
    };
    await store.createResponsibility(responsibility);
    const review = await reviewResponsibilities(store, { execute: true, now: "2026-12-21T12:00:00.000Z" });
    assert.equal(review.engine, "vishn-independent-intelligence");
    assert.equal(review.work[0].status, "verified");
    const persisted = await store.getResponsibility(responsibility.id);
    assert.equal(persisted.currentState.stage, "proposal_prepared");
    assert.equal(persisted.verification.passed, true);
    assert.equal((await store.listAssets()).length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test("Vishn calibrates Sesha priorities from verified historical proposal outcomes only", async () => {
  const history = Array.from({ length: 5 }, (_, index) => ({
    id: "history-" + index,
    status: "completed",
    verification: { passed: index !== 4 }
  }));
  const active = {
    id: "active-1",
    title: "Prepare a new proposal",
    status: "active",
    currentState: { stage: "intake" },
    createdAt: "2026-12-21T10:00:00.000Z",
    input: { clientRequest: "We need a website redesign for our clinic. Improve patient enquiries." },
    events: [{ id: "event-1", at: "2026-12-21T10:00:00.000Z", type: "responsibility_created" }]
  };
  const store = {
    async listResponsibilities() { return [...history, active]; }
  };
  const review = await reviewResponsibilities(store, { now: "2026-12-21T12:00:00.000Z" });
  const estimate = review.decision.mathematical_assessment.ranked_options[0];
  assert.equal(estimate.probability_basis, "historically_informed");
  assert.equal(estimate.posterior.effective_sample_size, 5);
  assert.equal(estimate.posterior.verified_successes, 4);
  assert.equal(estimate.posterior.verified_failures, 1);
});
