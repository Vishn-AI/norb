/**
 * Dependency-aware operational planning.
 *
 * Plans are pure data. They never execute tools. Execution requires a separate
 * worker implementation and an explicit permission check at the execution edge.
 */

const ACTION_STATES = new Set(["planned", "ready", "running", "succeeded", "failed", "blocked", "skipped"]);

export function validatePlan(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) throw new Error("A plan requires at least one task.");
  const ids = new Set();
  for (const task of tasks) {
    if (!task || typeof task.id !== "string" || !task.id.trim()) throw new Error("Every task requires a non-empty id.");
    if (ids.has(task.id)) throw new Error(`Duplicate task id: ${task.id}`);
    ids.add(task.id);
    if (!Array.isArray(task.dependsOn ?? [])) throw new Error(`Task ${task.id} has invalid dependencies.`);
    if (!Array.isArray(task.requiredPermissions ?? [])) throw new Error(`Task ${task.id} has invalid permissions.`);
    if (!Number.isFinite(task.estimatedCost ?? 0) || (task.estimatedCost ?? 0) < 0) throw new Error(`Task ${task.id} has invalid estimatedCost.`);
    if (!Number.isFinite(task.risk ?? 0) || (task.risk ?? 0) < 0 || (task.risk ?? 0) > 1) throw new Error(`Task ${task.id} risk must be between 0 and 1.`);
  }
  for (const task of tasks) {
    for (const dependency of task.dependsOn ?? []) {
      if (!ids.has(dependency)) throw new Error(`Task ${task.id} depends on unknown task ${dependency}.`);
      if (dependency === task.id) throw new Error(`Task ${task.id} cannot depend on itself.`);
    }
  }
  return true;
}

/** Kahn topological sort; throws rather than silently dropping cyclic work. */
export function orderTasks(tasks) {
  validatePlan(tasks);
  const byId = new Map(tasks.map(task => [task.id, task]));
  const indegree = new Map(tasks.map(task => [task.id, (task.dependsOn ?? []).length]));
  const dependants = new Map(tasks.map(task => [task.id, []]));
  for (const task of tasks) for (const dep of task.dependsOn ?? []) dependants.get(dep).push(task.id);
  const ready = tasks.filter(task => indegree.get(task.id) === 0).map(task => task.id);
  const ordered = [];
  while (ready.length) {
    const id = ready.shift();
    ordered.push(byId.get(id));
    for (const next of dependants.get(id)) {
      indegree.set(next, indegree.get(next) - 1);
      if (indegree.get(next) === 0) ready.push(next);
    }
  }
  if (ordered.length !== tasks.length) throw new Error("Plan contains a dependency cycle.");
  return ordered;
}

/**
 * Select the next executable task. Missing permission, unmet dependency,
 * excessive risk, or exhausted budget makes a task ineligible.
 */
export function selectNextTask({ tasks, completed = [], permissions = [], remainingBudget = Infinity, maxRisk = 1 }) {
  const ordered = orderTasks(tasks);
  const done = new Set(completed);
  const grants = new Set(permissions);
  for (const task of ordered) {
    if (done.has(task.id) || task.state === "succeeded" || task.state === "skipped") continue;
    if ((task.dependsOn ?? []).some(id => !done.has(id))) continue;
    if ((task.requiredPermissions ?? []).some(permission => !grants.has(permission))) continue;
    if ((task.risk ?? 0) > maxRisk || (task.estimatedCost ?? 0) > remainingBudget) continue;
    if (task.state && !ACTION_STATES.has(task.state)) throw new Error(`Task ${task.id} has invalid state.`);
    return task;
  }
  return null;
}

export function assessPlan({ tasks, permissions = [], budget = Infinity, maxRisk = 1 }) {
  const ordered = orderTasks(tasks);
  const grants = new Set(permissions);
  let remaining = budget;
  const assessment = ordered.map(task => {
    const missingPermissions = (task.requiredPermissions ?? []).filter(item => !grants.has(item));
    const blockedBy = (task.dependsOn ?? []).filter(id => !ordered.slice(0, ordered.findIndex(x => x.id === task.id)).some(x => x.id === id));
    const reasons = [];
    if (missingPermissions.length) reasons.push("permission_required");
    if ((task.risk ?? 0) > maxRisk) reasons.push("risk_limit_exceeded");
    if ((task.estimatedCost ?? 0) > remaining) reasons.push("budget_exceeded");
    if (blockedBy.length) reasons.push("dependency_pending");
    const eligible = reasons.length === 0;
    if (eligible) remaining -= task.estimatedCost ?? 0;
    return { taskId: task.id, eligible, reasons, missingPermissions, estimatedCost: task.estimatedCost ?? 0, risk: task.risk ?? 0 };
  });
  return { orderedTaskIds: ordered.map(task => task.id), assessment, estimatedCost: assessment.filter(item => item.eligible).reduce((sum, item) => sum + item.estimatedCost, 0), remainingBudget: remaining };
}
