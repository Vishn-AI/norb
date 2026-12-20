const MAX_REQUEST = 20000;
const SYSTEM = `You are Norbert Uno's requirements analyst. Extract only facts explicitly present in the supplied client request. Do not invent dates, budgets, scope, capabilities, metrics or commitments. Return one JSON object with:
{"requirements":[{"id":"REQ-001","text":"faithful concise requirement","category":"deliverable|objective|constraint|deadline|budget|other","sourceQuote":"an exact substring copied from the request"}],"missingInformation":["specific missing information"],"objective":"objective supported by the request or empty string","deliverables":["explicitly requested deliverables"],"constraints":["explicit constraints"]}.
Every sourceQuote must be an exact substring. If uncertain, omit the claim and add it to missingInformation. No markdown.`;

function deterministic(request) {
  const sentences = request.split(/(?<=[.!?])\s+|\n+/).map(value => value.trim()).filter(Boolean);
  const patterns = [
    ["deliverable", /\b(website|web\s?site|redesign|app|application|portal|e-commerce|ecommerce|branding|campaign|proposal|integration|dashboard)\b/i],
    ["deadline", /\b(by|before|deadline|launch|within)\b.*\b(\d+\s*(day|week|month)|\w+\s+\d{1,2}|\d{4}-\d{2}-\d{2})/i],
    ["budget", /\b(budget|€|\$|£|₹|usd|eur|inr)\b/i],
    ["constraint", /\b(must|need|require|should|cannot|can't|only|existing|platform|accessibility|mobile|security)\b/i],
    ["objective", /\b(increase|reduce|improve|enable|support|help|goal|objective|conversion|sales|leads|customers)\b/i]
  ];
  const requirements = sentences.map((text, index) => {
    const detectedCategories = patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
    const category = detectedCategories.includes("objective") ? "objective" : detectedCategories[0] || "other";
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
  if (!categories.has("deliverable")) missingInformation.push("A clearly defined deliverable or service");
  if (!categories.has("budget")) missingInformation.push("Approved budget or pricing basis");
  if (!categories.has("deadline")) missingInformation.push("Target deadline");
  if (!categories.has("objective")) missingInformation.push("Business objective and success measure");
  return { requirements, missingInformation, objective: requirements.find(item => item.category === "objective")?.text || "", deliverables: requirements.filter(item => item.category === "deliverable").map(item => item.text), constraints: requirements.filter(item => item.category === "constraint").map(item => item.text), engine: "deterministic_fallback", confidence: "limited: rule-based extraction; review required" };
}

function parseJson(content) {
  if (typeof content !== "string") throw new Error("Model returned no text content.");
  const stripped = content.trim().replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\s*\`\`\`$/, "");
  return JSON.parse(stripped);
}

function validateAnalysis(value, request) {
  if (!value || !Array.isArray(value.requirements) || !Array.isArray(value.missingInformation)) throw new Error("Model output does not match the requirements contract.");
  const allowed = new Set(["deliverable", "objective", "constraint", "deadline", "budget", "other"]);
  const requirements = value.requirements.slice(0, 100).map((item, index) => {
    const quote = String(item.sourceQuote || "");
    if (!quote || !request.includes(quote)) throw new Error("Model returned a requirement without an exact source quote.");
    const category = allowed.has(item.category) ? item.category : "other";
    return { id: "REQ-" + String(index + 1).padStart(3, "0"), text: String(item.text || quote).slice(0, 1500), category, sourceQuote: quote, source: "client_request" };
  });
  return {
    requirements,
    missingInformation: value.missingInformation.map(item => String(item).slice(0, 300)).slice(0, 30),
    objective: String(value.objective || "").slice(0, 1000),
    deliverables: Array.isArray(value.deliverables) ? value.deliverables.map(String).slice(0, 30) : [],
    constraints: Array.isArray(value.constraints) ? value.constraints.map(String).slice(0, 30) : [],
    engine: "configured_model",
    confidence: "model-assisted extraction; source quotes validated; human review required"
  };
}

export async function analyseClientRequest(request, env = process.env) {
  if (typeof request !== "string" || request.trim().length < 30 || request.length > MAX_REQUEST) throw new Error("Client request must contain 30–20,000 characters.");
  const baseUrl = env.NORBERT_MODEL_BASE_URL;
  const apiKey = env.NORBERT_MODEL_API_KEY;
  const model = env.NORBERT_MODEL_NAME;
  if (!baseUrl || !apiKey || !model) return deterministic(request);
  const endpoint = baseUrl.replace(/\/$/, "") + "/chat/completions";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "authorization": "Bearer " + apiKey, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: request }]
    }),
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error("Configured inference provider failed with HTTP " + response.status + ".");
  const payload = await response.json();
  const content = payload.choices?.[0]?.message?.content;
  return validateAnalysis(parseJson(content), request);
}
