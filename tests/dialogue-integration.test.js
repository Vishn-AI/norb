import test from "node:test";
import assert from "node:assert/strict";
import { respondInWorkspace } from "../src/core/intelligence.js";

test("Sesha returns Vishn-native answers grounded in persisted workspace records", async () => {
  const store = {
    async listResponsibilities() {
      return [
        { id: "r-1", title: "Prepare clinic proposal", status: "blocked", currentState: { stage: "proposal_prepared", blocker: "Approved pricing is missing." }, operations: [], events: [] },
        { id: "r-2", title: "Complete onboarding", status: "completed", currentState: { stage: "completed" }, operations: [], events: [] }
      ];
    },
    async listReceivablesAssessments() { return []; }
  };
  const reply = await respondInWorkspace(store, "What is the workspace status?");
  assert.equal(reply.engine, "vishn-independent-intelligence");
  assert.equal(reply.mode, "model_free_native_dialogue");
  assert.equal(reply.intent, "workspace_status");
  assert.match(reply.answer, /2 recorded responsibilities/);
  assert.match(reply.answer, /1 blocked/);
  assert.equal(reply.evidence.length, 2);
});

test("Sesha dialogue reports current receivables assessment without external model fallback", async () => {
  const store = {
    async listResponsibilities() { return []; },
    async listReceivablesAssessments() {
      return [{
        id: "assessment-1", asOf: "2026-12-21",
        invoices: [{ invoiceId: "INV-4", status: "overdue", outstandingMinor: 45000, currency: "USD", dueDate: "2026-12-01", paymentIds: [] }],
        unmatchedPayments: [{ paymentId: "PAY-8", reason: "invoice_reference_missing" }],
        exceptions: [],
        totals: { USD: { outstandingMinor: 45000, overdueMinor: 45000 } },
        verification: { limitations: ["Bank settlement not independently confirmed."] }
      }];
    }
  };
  const reply = await respondInWorkspace(store, "Which invoices are overdue?");
  assert.equal(reply.intent, "overdue_receivables");
  assert.match(reply.answer, /INV-4/);
  assert.equal(reply.mode, "model_free_native_dialogue");
});

test("Sesha dialogue acknowledges questions outside the implemented capability boundary", async () => {
  const store = { async listResponsibilities() { return []; }, async listReceivablesAssessments() { return []; } };
  const reply = await respondInWorkspace(store, "Explain quantum field theory.");
  assert.equal(reply.intent, "outside_current_capability");
  assert.equal(reply.confidence, "limited");
  assert.match(reply.answer, /will not invent an answer/);
});


test("Sesha dialogue returns blocked responsibilities and does not execute work", async () => {
  let listCalls = 0;
  const store = {
    async listResponsibilities() {
      listCalls += 1;
      return [{ id: "r-3", title: "Reconcile month-end", status: "blocked", currentState: { blocker: "Source statement missing." }, operations: [], events: [] }];
    },
    async listReceivablesAssessments() { return []; }
  };
  const reply = await respondInWorkspace(store, "What is blocked?");
  assert.equal(reply.intent, "responsibility_list");
  assert.match(reply.answer, /Reconcile month-end/);
  assert.match(reply.answer, /Source statement missing/);
  assert.equal(listCalls, 1);
});

import { respondInWorkspace as respondInWorkerWorkspace } from "../core/intelligence.js";

test("Cloudflare Worker dialogue route uses bounded native workspace intelligence", async () => {
  const store = {
    async listResponsibilities() {
      return [{ id: "r-worker", title: "Prepare client proposal", status: "blocked", currentState: { blocker: "Approved pricing is missing." } }];
    },
    async listReceivablesAssessments() { return []; }
  };
  const reply = await respondInWorkerWorkspace(store, "What is blocked?");
  assert.equal(reply.engine, "vishn-independent-intelligence");
  assert.equal(reply.intent, "blocked_responsibilities");
  assert.match(reply.answer, /Approved pricing is missing/);
  assert.equal(reply.evidence[0].ref, "responsibility:r-worker");
});

test("Cloudflare Worker dialogue route returns receivables evidence when available", async () => {
  const store = {
    async listResponsibilities() { return []; },
    async listReceivablesAssessments() {
      return [{
        invoices: [{ invoiceId: "INV-17", status: "overdue", outstandingMinor: 12500, currency: "INR" }],
        unmatchedPayments: [],
        verification: { limitations: ["Bank settlement not independently confirmed."] }
      }];
    }
  };
  const reply = await respondInWorkerWorkspace(store, "Which invoices are overdue?");
  assert.equal(reply.intent, "overdue_receivables");
  assert.match(reply.answer, /INV-17/);
  assert.match(reply.answer, /12500 minor units INR/);
  assert.equal(reply.evidence[0].ref, "invoice:INV-17");
});
