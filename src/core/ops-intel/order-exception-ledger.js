import { randomUUID } from "node:crypto";

const text = (value, max = 1000) => typeof value === "string" ? value.trim().slice(0, max) : "";

/**
 * Turn deterministic findings into persistent, session-scoped review cases.
 * A saved case is a record for human follow-up, not proof that the source
 * commerce system was checked or that an order was remediated.
 */
export function createOrderExceptionCaseRecords(review, {
  idFactory = randomUUID,
  createdAt = review?.generated_at || new Date().toISOString()
} = {}) {
  if (!review || typeof review !== "object" || !Array.isArray(review.exceptions)) {
    throw new TypeError("A valid order-exception review is required.");
  }
  const reviewId = text(review.review_id, 160);
  if (!reviewId) throw new TypeError("Review id is required.");
  if (typeof idFactory !== "function") throw new TypeError("idFactory must be a function.");
  if (!Number.isFinite(Date.parse(createdAt))) throw new TypeError("createdAt must be a valid date.");

  return review.exceptions.map((finding, index) => {
    if (!finding || typeof finding !== "object" || !text(finding.exception_id, 240)) {
      throw new TypeError(`Exception ${index + 1} is invalid.`);
    }
    const id = text(idFactory(), 120);
    if (!id) throw new TypeError("Case id factory returned an empty id.");
    return {
      case_id: id,
      review_id: reviewId,
      exception_id: finding.exception_id,
      order_id: text(finding.order_id, 120),
      type: text(finding.type, 80),
      priority: text(finding.priority, 20),
      title: text(finding.title, 240),
      explanation: text(finding.explanation, 1200),
      recommended_next_step: text(finding.recommended_next_step, 1000),
      evidence: Array.isArray(finding.evidence) ? structuredClone(finding.evidence) : [],
      status: "open",
      created_at: new Date(createdAt).toISOString(),
      updated_at: new Date(createdAt).toISOString(),
      events: [{
        id: text(idFactory(), 120),
        type: "case_created_from_review",
        at: new Date(createdAt).toISOString(),
        details: { review_id: reviewId, source_type: "merchant_supplied_order_export" }
      }],
      version: 1
    };
  });
}
