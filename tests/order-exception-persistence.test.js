import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonStore } from "../src/core/store.js";

test("order exception reviews and cases survive store reinitialisation", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sesha-order-cases-"));
  try {
    const first = new JsonStore(directory);
    await first.init();
    const review = {
      review_id: "review-persist-001",
      generated_at: "2026-12-26T10:00:00.000Z",
      summary: { orders_reviewed: 1, exceptions_found: 1 },
      source: { type: "merchant_supplied_order_export", records_received: 1 }
    };
    const cases = [{
      case_id: "case-persist-001",
      review_id: review.review_id,
      order_id: "ORD-1",
      status: "open"
    }];
    await first.createOrderExceptionReview(review, cases);

    const reopened = new JsonStore(directory);
    await reopened.init();
    assert.equal((await reopened.listOrderExceptionReviews())[0].review_id, review.review_id);
    assert.equal((await reopened.listOrderExceptionCases())[0].case_id, cases[0].case_id);
    assert.equal((await reopened.getOrderExceptionCase(cases[0].case_id)).status, "open");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
