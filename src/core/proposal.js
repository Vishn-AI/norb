import { randomUUID } from "node:crypto";
import { appendEvent } from "./responsibility.js";

const clean = (value, max = 4000) => typeof value === "string" ? value.trim().slice(0, max) : "";

function sentences(source) {
  return source.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);
}

export function extractRequirements(request) {
  const source = clean(request, 20000);
  if (source.length < 30) throw new Error("Provide a client request with at least 30 characters.");
  const lines = sentences(source);
  const patterns = [
    ["deliverable", /\b(website|web\s?site|redesign|app|application|portal|e-commerce|ecommerce|branding|campaign|proposal|integration|dashboard)\b/i],
    ["deadline", /\b(by|before|deadline|launch|within)\b.*\b(\d+\s*(day|week|month)|\w+\s+\d{1,2}|\d{4}-\d{2}-\d{2})/i],
    ["budget", /\b(budget|€|\$|£|₹|usd|eur|inr)\b/i],
    ["constraint", /\b(must|need|require|should|cannot|can't|only|existing|platform|accessibility|mobile|security)\b/i],
    ["objective", /\b(increase|reduce|improve|enable|support|help|goal|objective|conversion|sales|leads|customers)\b/i]
  ];
  const requirements = lines.map((text, index) => {
    const categories = patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
    return { id: "REQ-" + String(index + 1).padStart(3, "0"), text, categories, source: "client_request" };
  });
  const hasDeliverable = requirements.some(item => item.categories.includes("deliverable"));
  const missing = [];
  if (!hasDeliverable) missing.push("A clearly defined deliverable or service");
  if (!requirements.some(item => item.categories.includes("budget"))) missing.push("Approved budget or pricing basis");
  if (!requirements.some(item => item.categories.includes("deadline"))) missing.push("Target deadline");
  if (!requirements.some(item => item.categories.includes("objective"))) missing.push("Business objective and success measure");
  return {
    requirements,
    missingInformation: missing,
    confidence: hasDeliverable ? "requirements extracted; commercial and delivery details may remain incomplete" : "low: deliverable is not explicit",
    sourceLength: source.length
  };
}

export function buildProposal(responsibility, input, suppliedExtraction = null) {
  const request = clean(input.clientRequest, 20000);
  const business = input.businessProfile ?? {};
  const extraction = suppliedExtraction ? { ...suppliedExtraction, requirements: suppliedExtraction.requirements.map(item => ({ ...item, categories: [item.category], source: item.source || "client_request" })) } : extractRequirements(request);
  const businessName = clean(business.name, 160) || "[Business name required]";
  const clientName = clean(input.clientName, 160) || "[Client name required]";
  const service = clean(business.services, 1000) || "[Describe the services your business is qualified to provide]";
  const pricing = clean(business.approvedPricing, 1500);
  const deadline = clean(business.deliveryCapacity, 500) || "[Delivery schedule requires confirmation]";
  const missing = [...extraction.missingInformation];
  if (pricing) {
    for (let index = missing.length - 1; index >= 0; index -= 1) if (/budget|pricing/i.test(missing[index])) missing.splice(index, 1);
  } else if (!missing.some(item => /budget|pricing/i.test(item))) missing.push("Approved pricing information");
  if (business.deliveryCapacity) {
    for (let index = missing.length - 1; index >= 0; index -= 1) if (/deadline|schedule/i.test(missing[index])) missing.splice(index, 1);
  }
  if (!business.name?.trim()) missing.push("Business identity and contact details");
  const requirementRows = extraction.requirements.map(item => `| ${item.id} | ${item.text.replaceAll("|", "\\|")} | ${item.categories.join(", ") || "Unclassified"} |`).join("\n");
  const proposal = `# Proposal — ${clientName}

**Prepared by:** ${businessName}  
**Status:** Draft — requires business review and approval  
**Responsibility:** ${responsibility.id}

## 1. Understanding of the request

${request}

## 2. Requirements register

| ID | Client-stated requirement | Classification |
|---|---|---|
${requirementRows || "| — | No requirements extracted | — |"}

## 3. Proposed approach

The proposed service is based on the requirements explicitly supplied by the client. The business must confirm the scope below before this document is treated as an offer.

**Relevant business capability:** ${service}

## 4. Scope and deliverables

The following scope is provisional and must be confirmed against the requirements register:

${extraction.requirements.filter(item => item.categories.includes("deliverable") || item.categories.includes("constraint")).map(item => "- " + item.text).join("\n") || "- Scope is not yet sufficiently specified."}

## 5. Schedule

${deadline}

## 6. Commercial terms

${pricing || "NOT PROVIDED — no price, fee, tax, payment schedule or commercial commitment has been invented."}

## 7. Assumptions and exclusions

- Only requirements evidenced in the supplied request are treated as client-stated.
- Unconfirmed scope, schedule and pricing are not contractual commitments.
- Third-party costs, taxes, dependencies and exclusions require business confirmation.

## 8. Open information required

${missing.length ? missing.map(item => "- " + item).join("\n") : "- No missing fields detected by the initial intake checks; human review remains required."}

## 9. Approval

This is a working draft. It must be reviewed and approved by an authorised business representative before external delivery.

---
Generated by Norbert Uno. Every placeholder and unconfirmed term requires review.
`;

  const checks = [
    { id: "source_present", passed: request.length >= 30, detail: "Client request retained in responsibility input." },
    { id: "requirements_attributed", passed: extraction.requirements.every(item => item.source === "client_request"), detail: "Extracted requirements reference the supplied request." },
    { id: "no_invented_price", passed: !pricing ? proposal.includes("NOT PROVIDED") : proposal.includes(pricing), detail: "Pricing is supplied by the business or explicitly marked missing." },
    { id: "approval_warning", passed: proposal.includes("requires business review and approval"), detail: "Draft cannot be mistaken for an approved offer." }
  ];
  const asset = {
    id: randomUUID(),
    responsibilityId: responsibility.id,
    type: "proposal_draft",
    title: `Proposal draft — ${clientName}`,
    format: "markdown",
    content: proposal,
    checks,
    createdAt: new Date().toISOString(),
    version: 1
  };
  const evidence = {
    id: randomUUID(),
    type: "client_request",
    label: "Supplied client request",
    content: request,
    createdAt: new Date().toISOString()
  };
  const businessEvidence = {
    id: randomUUID(),
    type: "business_profile",
    label: "Business-provided capability and commercial information",
    content: JSON.stringify(business),
    createdAt: new Date().toISOString()
  };
  let next = appendEvent(responsibility, "requirements_extracted", {
    requirementCount: extraction.requirements.length,
    missingInformation: missing,
    confidence: extraction.confidence
  }, [evidence.id, businessEvidence.id]);
  next = appendEvent(next, "proposal_asset_generated", { assetId: asset.id, checksPassed: checks.filter(c => c.passed).length });
  next = {
    ...next,
    currentState: { stage: "proposal_prepared", requirementCount: extraction.requirements.length, missingInformation: missing },
    assetIds: [...next.assetIds, asset.id],
    status: missing.length ? "blocked" : "awaiting_approval"
  };
  // Draft validation is not completion of the broader responsibility.
  next = appendEvent(next, "draft_validation_recorded", { checks: checks.map(({ id, passed, detail }) => ({ id, passed, detail })), allPassed: checks.every(check => check.passed) });
  return { responsibility: { ...next, status: missing.length ? "blocked" : "awaiting_approval" }, asset, evidence, businessEvidence, extraction };
}
