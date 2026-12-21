const MAX_REQUEST = 20000;

const RULES = [
  ["deliverable", /\b(website|web\s?site|redesign|app|application|portal|e-commerce|ecommerce|branding|campaign|proposal|integration|dashboard|report|audit|analysis)\b/i],
  ["deadline", /\b(by|before|deadline|launch|within|due|on)\b.*\b(\d+\s*(day|week|month)|\w+\s+\d{1,2}|\d{4}-\d{2}-\d{2})/i],
  ["budget", /\b(budget|€|\$|£|₹|usd|eur|inr|price|pricing|cost)\b/i],
  ["constraint", /\b(must|need|require|should|cannot|can't|only|existing|platform|accessibility|mobile|security|exclude|avoid)\b/i],
  ["objective", /\b(increase|reduce|improve|enable|support|help|goal|objective|conversion|sales|leads|customers|retain|save|resolve)\b/i]
];

function splitSource(request) {
  return request.split(/(?<=[.!?])\s+|\n+/).map(value => value.trim()).filter(Boolean);
}

function deterministic(request) {
  const sentences = splitSource(request);
  const requirements = sentences.slice(0, 100).map((text, index) => {
    const detectedCategories = RULES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
    const category = ["objective", "deliverable", "deadline", "budget", "constraint"].find(name => detectedCategories.includes(name)) || "other";
    return {
      id: "REQ-" + String(index + 1).padStart(3, "0"),
      text,
      category,
      detectedCategories,
      sourceQuote: text,
      source: "client_request"
    };
  });
  const categories = new Set(requirements.flatMap(item => item.detectedCategories));
  const missingInformation = [];
  if (!categories.has("deliverable")) missingInformation.push("A clearly defined deliverable or service.");
  if (!categories.has("budget")) missingInformation.push("Approved budget or pricing basis.");
  if (!categories.has("deadline")) missingInformation.push("Target deadline.");
  if (!categories.has("objective")) missingInformation.push("Business objective and measurable success condition.");
  return {
    requirements,
    missingInformation,
    objective: requirements.find(item => item.category === "objective")?.text || "",
    deliverables: requirements.filter(item => item.category === "deliverable").map(item => item.text),
    constraints: requirements.filter(item => item.category === "constraint").map(item => item.text),
    engine: "vishn_deterministic_requirement_engine",
    confidence: "rule-based extraction; ambiguous language is not inferred; operator review required",
    model_used: false
  };
}

/**
 * Extracts requirements using Sesha/Vishn-owned deterministic rules.
 * The environment argument is retained for API compatibility and is intentionally ignored.
 * No network request, chatbot, external model or model-provider credential is used.
 */
export async function analyseClientRequest(request) {
  if (typeof request !== "string" || request.trim().length < 30 || request.length > MAX_REQUEST) {
    throw new Error("Client request must contain 30–20,000 characters.");
  }
  return deterministic(request.trim());
}
