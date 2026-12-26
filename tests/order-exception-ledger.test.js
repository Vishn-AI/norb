import test from "node:test";
import assert from "node:assert/strict";
import { createOrderExceptionCaseRecords } from "../src/core/ops-intel/order-exception-ledger.js";

const review = {
  review_id: "review-001",
  generated_at: "2026-12-26T10:00:00.000Z",
  exceptions: [{
    exception_id: "ORD-1:overdue_fulfillment",
    order_id: "ORD-1",
    type: "overdue_fulfillment",
    priority: "high",
    title: "Fulfilment is overdue",
    explanation: "The ship-by date passed.",
    recommended_next_step: "Check the source order.",
    evidence: [{ field: "promised_ship_at", value: "2026-12-20T00:00:00Z" }]
  }]
};

test("review findings become durable open cases with provenance and event history", () => {
  let next = 0;
  const cases = createOrderExceptionCaseRecords(review, {
    idFactory: () => "id-" + (++next)
  });
  assert.equal(cases.length, 1);
  assert.equal(cases[0].case_id, "id-1");
  assert.equal(cases[0].review_id, "review-001");
  assert.equal(cases[0].status, "open");
  assert.equal(cases[0].events[0].type, "case_created_from_review");
  assert.deepEqual(cases[0].evidence, review.exceptions[0].evidence);
});

test("invalid reviews and case identifiers are rejected", () => {
  assert.throws(() => createOrderExceptionCaseRecords(null), /valid order-exception review/);
  assert.throws(() => createOrderExceptionCaseRecords({ ...review, review_id: "" }), /Review id/);
  assert.throws(() => createOrderExceptionCaseRecords(review, { idFactory: () => "" }), /empty id/);
});
