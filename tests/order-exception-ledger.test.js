import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonStore } from "../src/core/store.js";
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

test("review findings become open cases with provenance and event history", () => {
  let next = 0;
  const cases = createOrderExceptionCaseRecords(review, { idFactory: () => "id-" + (++next) });
  assert.equal(cases.length, 1);
  assert.equal(cases[0].case_id, "id-1");
  assert.equal(cases[0].review_id, "review-001");
  assert.equal(cases[0].status, "open");
  assert.equal(cases[0].events[0].type, "case_created_from_review");
  assert.deepEqual(cases[0].evidence, review.exceptions[0].evidence);
});

test("invalid reviews, case identifiers and duplicate generated ids are rejected", () => {
  assert.throws(() => createOrderExceptionCaseRecords(null), /valid order-exception review/);
  assert.throws(() => createOrderExceptionCaseRecords({ ...review, review_id: "" }), /Review id/);
  assert.throws(() => createOrderExceptionCaseRecords(review, { idFactory: () => "" }), /empty id/);
  assert.throws(() => createOrderExceptionCaseRecords(review, { idFactory: () => "same" }), /unique ids/);
});

test("JSON store persists reviews and cases across store instances", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sesha-order-cases-"));
  try {
    const first = new JsonStore(directory);
    await first.init();
    const cases = createOrderExceptionCaseRecords(review, { idFactory: (() => { let n=0; return () => "case-" + (++n); })() });
    const saved = await first.createOrderExceptionReview({
      review_id: review.review_id,
      generated_at: review.generated_at,
      summary: { exceptions_found: 1 },
      source: { records_received: 1 }
    }, cases);
    assert.equal(saved.savedCases, 1);
    const second = new JsonStore(directory);
    assert.equal((await second.listOrderExceptionReviews()).length, 1);
    assert.equal((await second.listOrderExceptionCases())[0].case_id, "case-1");
    assert.equal((await second.getOrderExceptionCase("case-1")).status, "open");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
