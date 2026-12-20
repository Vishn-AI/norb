import test from "node:test";
import assert from "node:assert/strict";
import { createResponsibility, appendEvent, verifyResponsibility } from "../src/core/responsibility.js";
import { extractRequirements, buildProposal } from "../src/core/proposal.js";

test("responsibility is a persisted lifecycle object with objective and desired state", () => {
  const item = createResponsibility({ title: "Proposal", objective: "Prepare a client proposal" });
  assert.equal(item.status, "active");
  assert.equal(item.currentState.stage, "intake");
  assert.equal(item.desiredState.status, "completed");
  assert.equal(item.events[0].type, "responsibility_created");
});

test("lifecycle appends events and preserves earlier history", () => {
  const item = createResponsibility({ title: "Proposal", objective: "Prepare proposal" });
  const next = appendEvent(item, "intake_received", { source: "client" }, ["ev-1"]);
  assert.equal(next.events.length, 2);
  assert.equal(next.evidenceIds[0], "ev-1");
  assert.equal(item.events.length, 1);
});

test("completion requires passed checks and evidence", () => {
  const item = createResponsibility({ title: "Proposal", objective: "Prepare proposal" });
  const pending = verifyResponsibility(item, [{ id: "doc", passed: true }], []);
  assert.equal(pending.status, "active");
  assert.equal(pending.verification.verified, false);
  const done = verifyResponsibility(item, [{ id: "doc", passed: true }], ["evidence-1"]);
  assert.equal(done.status, "completed");
  assert.equal(done.outcomeIds.length, 1);
});

test("intake extracts source sentences and flags missing commercial information", () => {
  const result = extractRequirements("We need a website redesign for our clinic. It should improve patient enquiries and work on mobile.");
  assert.ok(result.requirements.length >= 2);
  assert.ok(result.missingInformation.includes("Approved budget or pricing basis"));
  assert.ok(result.missingInformation.includes("Target deadline"));
});

test("proposal generator does not invent price and labels draft for approval", () => {
  const responsibility = createResponsibility({ title: "Proposal", objective: "Prepare proposal" });
  const result = buildProposal(responsibility, {
    clientName: "Example Clinic",
    clientRequest: "We need a website redesign for our clinic. It should improve patient enquiries and work on mobile.",
    businessProfile: { name: "North Studio", services: "Website design and development" }
  });
  assert.match(result.asset.content, /NOT PROVIDED/);
  assert.match(result.asset.content, /requires business review and approval/);
  assert.ok(result.extraction.requirements.length > 0);
  assert.equal(result.responsibility.status, "blocked");
  assert.equal(result.asset.checks.every(check => check.passed), true);
});

test("proposal generator retains supplied approved pricing without fabricating terms", () => {
  const responsibility = createResponsibility({ title: "Proposal", objective: "Prepare proposal" });
  const result = buildProposal(responsibility, {
    clientName: "Example Clinic",
    clientRequest: "We need a website redesign for our clinic. Launch before 2027-02-01. Our goal is to increase enquiries.",
    businessProfile: { name: "North Studio", approvedPricing: "Fixed fee: USD 4,000, subject to signed scope.", services: "Web design" }
  });
  assert.match(result.asset.content, /USD 4,000/);
  assert.doesNotMatch(result.asset.content, /USD 5,000/);
});
