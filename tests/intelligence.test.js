import test from "node:test";
import assert from "node:assert/strict";
import { reviewResponsibilities } from "../src/core/intelligence.js";

test("Sesha delegates workspace review to the shared model-free Vishn intelligence", async () => {
  const store = {
    async listResponsibilities() {
      return [{
        id: "r-1", title: "Prepare client proposal", status: "blocked",
        createdAt: "2026-12-20T09:00:00.000Z",
        input: { clientRequest: "Prepare a proposal for a website redesign with an agreed delivery schedule." },
        events: [{ id: "e-1", at: "2026-12-21T09:00:00.000Z", type: "proposal_verification_failed", details: { reason: "Missing approved pricing." } }]
      }];
    }
  };
  const result = await reviewResponsibilities(store, { now: "2026-12-21T12:00:00.000Z" });
  assert.equal(result.engine, "vishn-independent-intelligence");
  assert.equal(result.mode, "model_free");
  assert.equal(result.decision.selected.length, 1);
  assert.equal(result.work[0].status, "no_specialist");
  assert.equal(result.guardrails.external_models_used, false);
});
