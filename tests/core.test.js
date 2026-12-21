import test from "node:test";
import assert from "node:assert/strict";
import { createResponsibility, appendEvent, verifyResponsibility } from "../src/core/responsibility.js";
import { extractRequirements, buildProposal } from "../src/core/proposal.js";
import { advanceResponsibility } from "../src/core/controller.js";
import { JsonStore } from "../src/core/store.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyseClientRequest } from "../src/core/inference.js";
import { requirementsCsv, proposalHtml } from "../src/core/export.js";
import { sendProposalEmail, validateEmail, proposalContentHash } from "../src/core/delivery.js";
import { verifyProposal } from "../src/core/verification.js";
import { spawn } from "node:child_process";
import { createServer } from "node:net";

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


test("responsibility controller advances intake once and is idempotent on repeat", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sesha-controller-"));
  try {
    const store = new JsonStore(directory);
    await store.init();
    const responsibility = {
      ...createResponsibility({ title: "Proposal", objective: "Prepare proposal" }),
      type: "client_proposal",
      input: {
        clientName: "Example Clinic",
        clientRequest: "We need a website redesign for our clinic. It should improve patient enquiries and work on mobile.",
        businessProfile: { name: "North Studio", services: "Website design" }
      }
    };
    await store.createResponsibility(responsibility);
    const first = await advanceResponsibility(store, responsibility.id);
    assert.equal(first.operations.length, 3);
    assert.deepEqual(first.operations.map(item => item.workerId), ["requirements_analyst", "proposal_builder", "proposal_verifier"]);
    assert.equal(first.responsibility.currentState.stage, "proposal_prepared");
    assert.equal((await store.listAssets()).length, 1);
    const second = await advanceResponsibility(store, responsibility.id);
    assert.equal(second.operations.length, 0);
    assert.equal((await store.listAssets()).length, 1);
    assert.equal(second.stopped, "awaiting_missing_information_or_review");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("controller refuses unknown responsibility without running a worker", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sesha-controller-"));
  try {
    const store = new JsonStore(directory);
    await store.init();
    await assert.rejects(() => advanceResponsibility(store, "missing"), /Responsibility not found/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test("inference fallback extracts requirements with exact source provenance", async () => {
  const request = "We need a website redesign. It should improve customer enquiries.";
  const result = await analyseClientRequest(request, {});
  assert.equal(result.engine, "vishn_deterministic_requirement_engine");
  assert.ok(!result.missingInformation.includes("Business objective and success measure"));
  assert.ok(result.requirements.length >= 2);
  for (const requirement of result.requirements) {
    assert.ok(request.includes(requirement.sourceQuote));
    assert.equal(requirement.source, "client_request");
  }
});

test("model provider configuration is ignored and no inference request is made", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error("Network inference must not run."); };
  try {
    const result = await analyseClientRequest("We need a website redesign for our clinic.", {
      SESHA_MODEL_BASE_URL: "https://provider.example/v1",
      SESHA_MODEL_API_KEY: "test-key",
      SESHA_MODEL_NAME: "test-model"
    });
    assert.equal(result.model_used, false);
    assert.equal(result.engine, "vishn_deterministic_requirement_engine");
    assert.equal(calls, 0);
    for (const requirement of result.requirements) {
      assert.ok("We need a website redesign for our clinic.".includes(requirement.sourceQuote));
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("controller persists analysis metadata and returns it on repeat", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sesha-analysis-"));
  try {
    const store = new JsonStore(directory);
    await store.init();
    const responsibility = {
      ...createResponsibility({ title: "Proposal", objective: "Prepare proposal" }),
      type: "client_proposal",
      input: { clientName: "Example", clientRequest: "We need a website redesign. It should improve customer enquiries.", businessProfile: {} }
    };
    await store.createResponsibility(responsibility);
    const first = await advanceResponsibility(store, responsibility.id);
    assert.equal(first.responsibility.inferenceEngine, "vishn_deterministic_requirement_engine");
    assert.ok(first.responsibility.extraction.requirements.length > 0);
    const second = await advanceResponsibility(store, responsibility.id);
    assert.ok(second.extraction.requirements.length > 0);
    assert.equal(second.asset.id, first.asset.id);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test("confirmed pricing and delivery capacity resolve commercial proposal blockers", () => {
  const responsibility = createResponsibility({ title: "Proposal", objective: "Prepare proposal" });
  const result = buildProposal(responsibility, {
    clientName: "Example Clinic",
    clientRequest: "We need a website redesign. It should improve customer enquiries.",
    businessProfile: {
      name: "North Studio",
      services: "Website design and development",
      approvedPricing: "Fixed fee: USD 4,000, subject to signed scope.",
      deliveryCapacity: "Six weeks after signed approval."
    }
  });
  assert.equal(result.responsibility.status, "awaiting_approval");
  assert.equal(result.responsibility.currentState.missingInformation.length, 0);
  assert.ok(result.businessEvidence.id);
});

test("export functions produce valid escaped business files", () => {
  const responsibility = {
    extraction: { requirements: [{ id: "REQ-001", text: 'Build a "site"', category: "deliverable", sourceQuote: 'Build a "site"' }] }
  };
  const csv = requirementsCsv(responsibility);
  assert.match(csv, /""site""/);
  const html = proposalHtml({ title: "<unsafe>", content: "<script>alert(1)</script>" });
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;/);
});


test("delivery requires explicit valid recipient and configured provider credentials", async () => {
  assert.throws(() => validateEmail("not-an-email"), /valid recipient/);
  await assert.rejects(() => sendProposalEmail({
    asset: { id: "asset-1", title: "Proposal", content: "Draft" },
    recipient: "client@example.com", apiKey: "", from: "", idempotencyKey: "once"
  }), /not configured/);
});

test("delivery records provider acceptance and uses an idempotency key", async () => {
  const originalFetch = globalThis.fetch;
  let observed;
  globalThis.fetch = async (url, options) => {
    observed = { url, options };
    return new Response(JSON.stringify({ id: "email-provider-123" }), { status: 200 });
  };
  try {
    const delivery = await sendProposalEmail({
      asset: { id: "asset-1", title: "Proposal", content: "Draft" },
      recipient: "client@example.com", apiKey: "test-key",
      from: "Sesha <ops@example.com>", idempotencyKey: "responsibility-asset"
    });
    assert.equal(delivery.providerStatus, "accepted");
    assert.equal(delivery.providerMessageId, "email-provider-123");
    assert.equal(observed.options.headers["idempotency-key"], "responsibility-asset");
    assert.equal(proposalContentHash("Draft").length, 64);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("failed specialist work is visible and can be retried", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sesha-retry-"));
  const originalFetch = globalThis.fetch;
  const oldBase = process.env.NORBERT_MODEL_BASE_URL;
  const oldKey = process.env.NORBERT_MODEL_API_KEY;
  const oldName = process.env.NORBERT_MODEL_NAME;
  try {
    const store = new JsonStore(directory);
    await store.init();
    const responsibility = {
      ...createResponsibility({ title: "Proposal", objective: "Prepare proposal" }),
      type: "client_proposal",
      input: { clientName: "Example", clientRequest: "We need a website redesign. It should improve customer enquiries.", businessProfile: {} }
    };
    await store.createResponsibility(responsibility);
    process.env.NORBERT_MODEL_BASE_URL = "https://provider.example/v1";
    process.env.NORBERT_MODEL_API_KEY = "test-key";
    process.env.NORBERT_MODEL_NAME = "test-model";
    globalThis.fetch = async () => new Response("provider unavailable", { status: 503 });
    const failed = await advanceResponsibility(store, responsibility.id);
    assert.equal(failed.stopped, "worker_failed");
    assert.equal(failed.responsibility.status, "blocked");
    assert.equal(failed.responsibility.operations.at(-1).state, "failed");
    delete process.env.NORBERT_MODEL_BASE_URL;
    delete process.env.NORBERT_MODEL_API_KEY;
    delete process.env.NORBERT_MODEL_NAME;
    globalThis.fetch = originalFetch;
    const retried = await advanceResponsibility(store, responsibility.id);
    assert.equal(retried.responsibility.currentState.stage, "proposal_prepared");
    assert.equal(retried.responsibility.operations.at(-1).state, "succeeded");
  } finally {
    globalThis.fetch = originalFetch;
    if (oldBase === undefined) delete process.env.NORBERT_MODEL_BASE_URL; else process.env.NORBERT_MODEL_BASE_URL = oldBase;
    if (oldKey === undefined) delete process.env.NORBERT_MODEL_API_KEY; else process.env.NORBERT_MODEL_API_KEY = oldKey;
    if (oldName === undefined) delete process.env.NORBERT_MODEL_NAME; else process.env.NORBERT_MODEL_NAME = oldName;
    await rm(directory, { recursive: true, force: true });
  }
});


test("proposal verifier checks provenance, structure, pricing and approval boundary", () => {
  const responsibility = createResponsibility({ title: "Proposal", objective: "Prepare proposal" });
  const input = {
    clientRequest: "We need a website redesign. It should improve customer enquiries.",
    businessProfile: { approvedPricing: "Fixed fee: USD 4,000." }
  };
  const analysis = {
    requirements: [
      { id: "REQ-001", text: "We need a website redesign.", category: "deliverable", sourceQuote: "We need a website redesign.", source: "client_request" },
      { id: "REQ-002", text: "It should improve customer enquiries.", category: "objective", sourceQuote: "It should improve customer enquiries.", source: "client_request" }
    ],
    missingInformation: [], engine: "test", confidence: "test"
  };
  const result = buildProposal(responsibility, input, analysis);
  const verification = verifyProposal({ responsibility, input, asset: result.asset, extraction: result.extraction });
  assert.equal(verification.passed, true);
  assert.equal(verification.checks.length, 7);
});


test("HTTP customer journey creates, advances, exports and gates delivery", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sesha-http-"));
  const reservation = createServer();
  await new Promise(resolve => reservation.listen(0, "127.0.0.1", resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), NORBERT_DATA_DIR: directory },
    stdio: "ignore"
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        const response = await fetch(base + "/api/health");
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, "Norbert HTTP server did not become ready");
    const createdResponse = await fetch(base + "/api/responsibilities", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        clientName: "Example Clinic",
        clientRequest: "We need a website redesign. It should improve customer enquiries.",
        businessProfile: {
          name: "North Studio",
          services: "Website design and development",
          approvedPricing: "Fixed fee: USD 4,000.",
          deliveryCapacity: "Six weeks after signed approval."
        }
      })
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    const id = created.responsibility.id;
    const advancedResponse = await fetch(`${base}/api/responsibilities/${id}/advance`, { method: "POST" });
    assert.equal(advancedResponse.status, 200);
    const advanced = await advancedResponse.json();
    assert.equal(advanced.responsibility.status, "awaiting_approval", JSON.stringify({ missing: advanced.responsibility.currentState.missingInformation, verification: advanced.responsibility.verification }));
    assert.equal(advanced.operations.length, 3);
    assert.equal(advanced.responsibility.verification.passed, true);
    const detail = await fetch(`${base}/api/responsibilities/${id}`);
    assert.equal(detail.status, 200);
    const detailData = await detail.json();
    assert.equal(detailData.assets.length, 1);
    const csv = await fetch(`${base}/api/responsibilities/${id}/export/requirements.csv`);
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /Requirement/);
    const html = await fetch(`${base}/api/responsibilities/${id}/export/proposal.html`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /PROPOSAL WORKING DOCUMENT/);
    const approvalResponse = await fetch(`${base}/api/responsibilities/${id}/approve`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ recipient: "client@example.com" })
    });
    assert.equal(approvalResponse.status, 200);
    const deliveryResponse = await fetch(`${base}/api/responsibilities/${id}/deliver`, { method: "POST" });
    assert.equal(deliveryResponse.status, 503);
    const report = await fetch(base + "/api/reports/summary");
    assert.equal((await report.json()).totalResponsibilities, 1);
  } finally {
    child.kill("SIGTERM");
    await new Promise(resolve => child.once("exit", resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
