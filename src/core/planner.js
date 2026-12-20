/**
 * Dependency-aware operational planning.
 * Plans are inspectable data, never permission to execute tools.
 */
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
  for (const task of tasks) for (const dependency of task.dependsOn ?? []) {
    if (!ids.has(dependency)) throw new Error(`Task ${task.id} depends on unknown task ${dependency}.`);
    if (dependency === task.id) throw new Error(`Task ${task.id} cannot depend on itself.`);
  }
  return true;
}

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

export function selectNextTask({ tasks, completed = [], permissions = [], remainingBudget = Infinity, maxRisk = 1 }) {
  const done = new Set(completed);
  const grants = new Set(permissions);
  for (const task of orderTasks(tasks)) {
    if (done.has(task.id) || ["succeeded", "skipped"].includes(task.state)) continue;
    if ((task.dependsOn ?? []).some(id => !done.has(id))) continue;
    if ((task.requiredPermissions ?? []).some(permission => !grants.has(permission))) continue;
    if ((task.risk ?? 0) > maxRisk || (task.estimatedCost ?? 0) > remainingBudget) continue;
    return task;
  }
  return null;
}

export function assessPlan({ tasks, completed = [], permissions = [], budget = Infinity, maxRisk = 1 }) {
  const ordered = orderTasks(tasks);
  const done = new Set(completed);
  const grants = new Set(permissions);
  let remaining = budget;
  const assessment = ordered.map(task => {
    const missingPermissions = (task.requiredPermissions ?? []).filter(item => !grants.has(item));
    const blockedBy = (task.dependsOn ?? []).filter(id => !done.has(id));
    const reasons = [];
    if (missingPermissions.length) reasons.push("permission_required");
    if ((task.risk ?? 0) > maxRisk) reasons.push("risk_limit_exceeded");
    if ((task.estimatedCost ?? 0) > remaining) reasons.push("budget_exceeded");
    if (blockedBy.length) reasons.push("dependency_pending");
    const eligible = reasons.length === 0;
    if (eligible) remaining -= task.estimatedCost ?? 0;
    return { taskId: task.id, eligible, reasons, blockedBy, missingPermissions, estimatedCost: task.estimatedCost ?? 0, risk: task.risk ?? 0 };
  });
  return { orderedTaskIds: ordered.map(task => task.id), assessment, estimatedCost: assessment.filter(item => item.eligible).reduce((sum, item) => sum + item.estimatedCost, 0), remainingBudget: remaining };
}
