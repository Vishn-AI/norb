// Vishn AI decision intelligence: calibrated uncertainty, explicit causal paths,
// constrained portfolio selection, QUBO benchmarking, and a fail-honest quantum adapter.
// All algorithms in this file run on classical JavaScript unless an external backend is injected.

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

export function betaPosterior(outcomes = [], prior = {}) {
  let alpha = Math.max(0.001, finite(prior.alpha, 1));
  let beta = Math.max(0.001, finite(prior.beta, 1));
  let successes = 0, failures = 0, effectiveSamples = 0;
  for (const item of outcomes) {
    if (!item || item.verified !== true || typeof item.success !== "boolean") continue;
    const weight = clamp(finite(item.weight, 1), 0, 1);
    if (weight === 0) continue;
    if (item.success) { alpha += weight; successes += weight; }
    else { beta += weight; failures += weight; }
    effectiveSamples += weight;
  }
  const total = alpha + beta;
  const mean = alpha / total;
  const variance = (alpha * beta) / (total * total * (total + 1));
  const standardError = Math.sqrt(variance);
  return {
    alpha, beta, mean, variance,
    approximate_95_interval: [clamp(mean - 1.96 * standardError, 0, 1), clamp(mean + 1.96 * standardError, 0, 1)],
    verified_successes: successes, verified_failures: failures,
    effective_sample_size: effectiveSamples,
    status: effectiveSamples >= 5 ? "historically_informed" : "insufficient_verified_history"
  };
}

export function updateHypotheses(hypotheses = [], observations = []) {
  const candidates = hypotheses.filter(h => h && String(h.id || "").trim());
  if (!candidates.length) return [];
  const scored = candidates.map(h => {
    const prior = clamp(finite(h.prior, 1 / candidates.length), 1e-12, 1);
    let logWeight = Math.log(prior);
    for (const observation of observations) {
      const likelihood = finite(observation?.likelihoods?.[h.id], NaN);
      if (Number.isFinite(likelihood)) logWeight += Math.log(clamp(likelihood, 1e-12, 1));
    }
    return { ...h, logWeight };
  });
  const maxLog = Math.max(...scored.map(h => h.logWeight));
  const weights = scored.map(h => Math.exp(h.logWeight - maxLog));
  const total = weights.reduce((sum, value) => sum + value, 0);
  return scored.map((h, index) => ({ id: h.id, label: h.label || h.id, probability: weights[index] / total }));
}

export function shannonEntropy(probabilities = []) {
  const valid = probabilities.map(value => clamp(finite(value, 0), 0, 1)).filter(value => value > 0);
  return -valid.reduce((sum, probability) => sum + probability * Math.log2(probability), 0);
}

export function analyzeCausalImpact(graph = {}, sourceIds = []) {
  const nodes = new Set((Array.isArray(graph.nodes) ? graph.nodes : []).map(node => String(node.id)));
  const graphEdges = Array.isArray(graph.edges) ? graph.edges : [];
  const edges = graphEdges.filter(edge =>
    edge && edge.type === "causes" && nodes.has(String(edge.from)) && nodes.has(String(edge.to))
  );
  const adjacency = new Map();
  for (const edge of edges) {
    const list = adjacency.get(String(edge.from)) || [];
    list.push({ id: String(edge.to), strength: clamp(finite(edge.strength, 0.5), 0, 1) });
    adjacency.set(String(edge.from), list);
  }
  const impacts = new Map();
  for (const source of sourceIds.map(String)) {
    const queue = [{ id: source, probability: 1, path: [source] }];
    while (queue.length) {
      const current = queue.shift();
      for (const edge of adjacency.get(current.id) || []) {
        if (current.path.includes(edge.id)) continue;
        const probability = current.probability * edge.strength;
        const previous = impacts.get(edge.id) || 0;
        if (probability > previous) impacts.set(edge.id, probability);
        if (probability >= 0.01) queue.push({ id: edge.id, probability, path: [...current.path, edge.id] });
      }
    }
  }
  return {
    method: "explicit_causal_edges_only",
    correlation_edges_ignored: graphEdges.filter(edge => edge?.type !== "causes").length,
    impacts: [...impacts.entries()].map(([node_id, propagation_probability]) => ({ node_id, propagation_probability })).sort((a, b) => b.propagation_probability - a.propagation_probability)
  };
}

function optionUtility(option) {
  const probability = clamp(finite(option.success_probability, finite(option.confidence, 0.5)), 0, 1);
  const value = Math.max(0, finite(option.expected_value, finite(option.priority_score, 0.5)));
  const risk = Math.max(0, finite(option.risk_cost, 0));
  return value * probability - risk;
}

export function optimizePortfolio(options = [], constraints = {}) {
  const items = options.map(option => ({
    ...option,
    _utility: optionUtility(option),
    _cost: Math.max(0, finite(option.resource_cost, 0))
  })).filter(option => option.id);
  const maxActions = Math.max(1, Math.min(items.length || 1, Math.floor(finite(constraints.max_actions, 1))));
  const budget = constraints.resource_budget !== undefined && constraints.resource_budget !== null && Number.isFinite(Number(constraints.resource_budget)) ? Math.max(0, Number(constraints.resource_budget)) : Infinity;
  const conflicts = new Set();
  for (const item of items) for (const other of item.conflicts || []) conflicts.add([String(item.id), String(other)].sort().join("|"));
  let best = { ids: [], utility: 0, resource_cost: 0 };
  let examined = 0;

  if (items.length <= 20) {
    const visit = (index, chosen, utility, cost) => {
      examined++;
      const dependenciesSatisfied = chosen.every(item => (item.depends_on || []).every(id => chosen.some(existing => String(existing.id) === String(id))));
      if (dependenciesSatisfied && utility > best.utility) best = { ids: chosen.map(x => x.id), utility, resource_cost: cost };
      if (index >= items.length || chosen.length >= maxActions) return;
      for (let i = index; i < items.length; i++) {
        const item = items[i];
        if (cost + item._cost > budget) continue;
        if (chosen.some(existing => conflicts.has([String(existing.id), String(item.id)].sort().join("|")))) continue;
        visit(i + 1, [...chosen, item], utility + item._utility, cost + item._cost);
      }
    };
    visit(0, [], 0, 0);
    return { selected_ids: best.ids, expected_utility: best.utility, resource_cost: best.resource_cost, method: "exact_constrained_search", examined_states: examined, optimality: "exact_for_supplied_model" };
  }

  const ordered = [...items].sort((a, b) => b._utility / Math.max(1, b._cost) - a._utility / Math.max(1, a._cost));
  const chosen = [];
  let cost = 0, utility = 0;
  for (const item of ordered) {
    if (chosen.length >= maxActions || utility + item._utility <= utility || cost + item._cost > budget) continue;
    if (chosen.some(existing => conflicts.has([String(existing.id), String(item.id)].sort().join("|")))) continue;
    if ((item.depends_on || []).some(id => !chosen.some(existing => String(existing.id) === String(id)))) continue;
    chosen.push(item); cost += item._cost; utility += item._utility;
  }
  return { selected_ids: chosen.map(x => x.id), expected_utility: utility, resource_cost: cost, method: "deterministic_greedy_fallback", examined_states: 0, optimality: "heuristic_not_proven_optimal" };
}

export function buildQubo(options = [], constraints = {}) {
  if (Math.max(1, Math.floor(finite(constraints.max_actions, 1))) !== 1) {
    throw new Error("QUBO benchmark currently supports max_actions=1; unsupported constraints must not be silently dropped.");
  }
  const variables = options.filter(option => option.id).map(option => String(option.id));
  const utilities = options.filter(option => option.id).map(optionUtility);
  const penalty = Math.max(1, utilities.reduce((sum, value) => sum + Math.abs(value), 0) + 1);
  const linear = {};
  const quadratic = [];
  options.filter(option => option.id).forEach(option => { linear[String(option.id)] = -optionUtility(option); });
  for (let i = 0; i < variables.length; i++) {
    for (let j = i + 1; j < variables.length; j++) {
      quadratic.push({ a: variables[i], b: variables[j], coefficient: penalty });
    }
  }
  return { variables, linear, quadratic, offset: 0, constraints: { max_actions: 1, penalty }, objective: "maximize_expected_utility" };
}

export function quboEnergy(qubo, selectedIds = []) {
  const selected = new Set(selectedIds.map(String));
  let energy = finite(qubo.offset, 0);
  for (const id of qubo.variables) if (selected.has(id)) energy += finite(qubo.linear[id], 0);
  for (const term of qubo.quadratic) if (selected.has(term.a) && selected.has(term.b)) energy += finite(term.coefficient, 0);
  return energy;
}

export function solveQuboAnnealing(qubo, settings = {}) {
  const ids = qubo.variables || [];
  const iterations = Math.max(100, Math.min(20000, Math.floor(finite(settings.iterations, 3000))));
  let seed = (Math.floor(finite(settings.seed, 1729)) >>> 0) || 1;
  const random = () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; };
  let state = new Set();
  let energy = quboEnergy(qubo, []);
  let best = { ids: [], energy };
  const initialTemperature = Math.max(0.01, finite(settings.initial_temperature, 2));
  const finalTemperature = Math.max(0.0001, finite(settings.final_temperature, 0.01));
  for (let step = 0; step < iterations; step++) {
    const id = ids[Math.floor(random() * ids.length)];
    if (!id) break;
    const candidate = new Set(state);
    if (candidate.has(id)) candidate.delete(id); else candidate.add(id);
    const candidateEnergy = quboEnergy(qubo, [...candidate]);
    const progress = step / Math.max(1, iterations - 1);
    const temperature = initialTemperature * Math.pow(finalTemperature / initialTemperature, progress);
    const delta = candidateEnergy - energy;
    if (delta <= 0 || random() < Math.exp(-delta / temperature)) { state = candidate; energy = candidateEnergy; }
    if (energy < best.energy) best = { ids: [...state], energy };
  }
  return { selected_ids: best.ids, energy: best.energy, iterations, method: "classical_simulated_annealing", quantum_hardware_used: false };
}

export async function runQuantumBackend(qubo, backend) {
  if (!backend || typeof backend.solveQubo !== "function") {
    return { status: "not_configured", quantum_hardware_used: false, reason: "No provider adapter or quantum credentials are configured. No quantum job was submitted." };
  }
  let raw;
  try { raw = await backend.solveQubo(qubo); }
  catch (error) { return { status: "provider_error", quantum_hardware_used: false, reason: String(error?.message || error).slice(0, 300) }; }
  if (!raw || typeof raw !== "object") return { status: "rejected", quantum_hardware_used: false, reason: "Provider returned no structured result." };
  const allowed = new Set(qubo.variables);
  const selectedIds = Array.isArray(raw?.selected_ids) ? raw.selected_ids.map(String) : [];
  if (!selectedIds.every(id => allowed.has(id)) || new Set(selectedIds).size !== selectedIds.length || selectedIds.length > 1) {
    return { status: "rejected", quantum_hardware_used: false, reason: "Provider result violated the submitted QUBO variable or cardinality contract." };
  }
  const measuredEnergy = quboEnergy(qubo, selectedIds);
  const declaredHardware = raw.execution_backend === "quantum_hardware" && !!raw.job_id && !!raw.provider && !!raw.backend && raw.receipt_verified === true;
  return {
    status: "completed",
    provider: String(raw.provider || "unspecified"),
    backend: String(raw.backend || "unspecified"),
    job_id: raw.job_id ? String(raw.job_id) : null,
    execution_backend: declaredHardware ? "quantum_hardware_receipt_verified_by_adapter" : "quantum_simulator_or_unverified",
    quantum_hardware_used: declaredHardware,
    selected_ids: selectedIds,
    energy: measuredEnergy,
    provider_reported_energy: Number.isFinite(Number(raw.energy)) ? Number(raw.energy) : null,
    structurally_verified: true
  };
}

export async function buildIntelligenceAssessment(options = [], context = {}, integrations = {}) {
  const history = Array.isArray(context.outcome_history) ? context.outcome_history : [];
  const ranked = options.map(option => {
    const actionType = String(option.action?.type || option.kind || "unknown");
    const outcomes = history.filter(item => String(item.action_type || "") === actionType);
    const posterior = betaPosterior(outcomes);
    const suppliedProbability = clamp(finite(option.confidence, 0.5), 0, 1);
    const probability = posterior.status === "historically_informed" ? posterior.mean : suppliedProbability;
    const enriched = { ...option, success_probability: probability, probability_basis: posterior.status, posterior };
    const utility = optionUtility(enriched);
    return { ...enriched, expected_utility: utility };
  });
  const priorHypotheses = updateHypotheses(context.hypotheses || [], []);
  const posteriorHypotheses = updateHypotheses(context.hypotheses || [], context.hypothesis_observations || []);
  const priorEntropy = shannonEntropy(priorHypotheses.map(item => item.probability));
  const posteriorEntropy = shannonEntropy(posteriorHypotheses.map(item => item.probability));
  const sourceIds = options.map(option => option.lead_id || option.action?.lead_id).filter(Boolean).flatMap(id => [String(id), "lead:" + String(id)]);
  const causal = analyzeCausalImpact(context.causal_graph || {}, sourceIds);
  const portfolio = optimizePortfolio(ranked, {
    max_actions: context.max_actions ?? 1,
    resource_budget: context.resource_budget
  });
  const qubo = ranked.length ? buildQubo(ranked, { max_actions: 1 }) : null;
  const annealing = qubo ? solveQuboAnnealing(qubo, { iterations: Math.min(6000, Math.max(500, ranked.length * 250)) }) : null;
  const classicalBest = [...ranked].sort((a, b) => b.expected_utility - a.expected_utility)[0] || null;
  const quantum = await runQuantumBackend(qubo || { variables: [], linear: {}, quadratic: [], offset: 0 }, integrations.quantumBackend);
  return {
    ranked_options: ranked.sort((a, b) => b.expected_utility - a.expected_utility),
    causal_impact: causal,
    hypotheses: { prior: priorHypotheses, posterior: posteriorHypotheses, entropy_before_bits: priorEntropy, entropy_after_bits: posteriorEntropy, information_gain_bits: priorEntropy - posteriorEntropy },
    portfolio,
    optimization_benchmark: {
      classical_best_id: classicalBest?.id || null,
      simulated_annealing_best_ids: annealing?.selected_ids || [],
      simulated_annealing_energy: annealing?.energy ?? null,
      simulated_annealing_method: annealing?.method || null,
      quantum_backend_status: quantum.status,
      quantum_hardware_used: quantum.quantum_hardware_used === true,
      quantum_backend: quantum
    },
    evidence_policy: "Only verified outcome_history records update posterior estimates; unsupported causal edges are ignored."
  };
}
