export function verifyProposal({ responsibility, input, asset, extraction }) {
  const request = input.clientRequest || "";
  const pricing = input.businessProfile?.approvedPricing?.trim() || "";
  const checks = [
    { id: "client_request_retained", passed: asset.content.includes(request), detail: "The original request is retained in the proposal." },
    { id: "requirements_covered", passed: extraction.requirements.every(item => asset.content.includes(item.text)), detail: "Every extracted requirement appears in the proposal." },
    { id: "source_provenance", passed: extraction.requirements.every(item => item.source === "client_request" && request.includes(item.sourceQuote)), detail: "Every requirement has a source quotation contained in the client request." },
    { id: "pricing_grounded", passed: pricing ? asset.content.includes(pricing) : asset.content.includes("NOT PROVIDED"), detail: "Commercial terms are supplied by the business or explicitly marked missing." },
    { id: "approval_boundary", passed: asset.content.includes("requires business review and approval"), detail: "The document is clearly marked as a draft requiring human approval." },
    { id: "required_sections", passed: ["Understanding of the request", "Requirements register", "Scope and deliverables", "Schedule", "Commercial terms", "Assumptions and exclusions", "Approval"].every(section => asset.content.includes(section)), detail: "The proposal contains the required structural sections." },
    { id: "responsibility_link", passed: asset.content.includes(responsibility.id), detail: "The deliverable is linked to its responsibility record." }
  ];
  return { passed: checks.every(check => check.passed), checks, verifiedAt: new Date().toISOString(), verifier: "norbert_rule_verifier_v1" };
}
