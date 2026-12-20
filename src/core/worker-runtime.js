import { randomUUID, createHash } from "node:crypto";

/**
 * Executes one registered specialist operation under explicit constraints.
 * Handlers must be idempotent: a process can stop after an external side
 * effect but before its result is persisted. The same idempotencyKey is
 * supplied on retries so integrations can deduplicate that side effect.
 */
export async function executeSpecialistOperation({
  store, responsibilityId, task, registry, permissions = [], maxRisk = 0.25,
  timeoutMs = 30_000, now = () => new Date()
}) {
  if (!store || !responsibilityId || !task?.id || !registry) throw new Error("Store, responsibility, task and worker registry are required.");
  const responsibility = await store.getResponsibility(responsibilityId);
  if (!responsibility) throw Object.assign(new Error("Responsibility not found."), { statusCode: 404 });
  const prior = (responsibility.operations ?? []).find(item => item.taskId === task.id && item.state === "succeeded");
  if (prior) return { operation: prior, replayed: true };

  const worker = registry[task.workerId];
  if (!worker || typeof worker.run !== "function" || typeof worker.verify !== "function") {
    throw new Error("A registered worker with run and verify functions is required.");
  }
  const grants = new Set([...(responsibility.permissions ?? []), ...permissions]);
  const missing = (task.requiredPermissions ?? []).filter(permission => !grants.has(permission));
  if (missing.length) throw Object.assign(new Error("Missing permissions: " + missing.join(", ")), { statusCode: 403 });
  if ((task.risk ?? 0) > maxRisk) throw Object.assign(new Error("Task exceeds the configured risk ceiling."), { statusCode: 403 });
  if (task.external === true) {
    const approval = responsibility.approval;
    if (!approval || approval.decision !== "approved_for_external_delivery" || approval.taskId !== task.id) {
      throw Object.assign(new Error("Task-specific approval is required for external actions."), { statusCode: 403 });
    }
  }
  const dependencies = new Set((responsibility.operations ?? []).filter(item => item.state === "succeeded").map(item => item.taskId));
  const unmet = (task.dependsOn ?? []).filter(id => !dependencies.has(id));
  if (unmet.length) throw Object.assign(new Error("Unmet dependencies: " + unmet.join(", ")), { statusCode: 409 });

  const idempotencyKey = createHash("sha256").update(responsibilityId + ":" + task.id).digest("hex");
  const startedAt = now().toISOString();
  const operation = {
    id: randomUUID(), taskId: task.id, workerId: task.workerId, idempotencyKey,
    state: "running", startedAt, finishedAt: null, attempts: 1
  };
  await store.updateResponsibility({
    ...responsibility,
    status: "active",
    operations: [...(responsibility.operations ?? []), operation],
    operationIds: [...(responsibility.operationIds ?? []), operation.id],
    events: [...(responsibility.events ?? []), {
      id: randomUUID(), type: "specialist_operation_started", at: startedAt,
      evidenceIds: [], details: { taskId: task.id, workerId: task.workerId }
    }],
    updatedAt: startedAt,
    version: (responsibility.version ?? 0) + 1
  });

  try {
    const result = await Promise.race([
      worker.run({ responsibility, task, idempotencyKey }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Specialist operation timed out.")), timeoutMs))
    ]);
    const verification = await worker.verify({ responsibility, task, result });
    if (!verification || verification.passed !== true || !Array.isArray(verification.evidence) || verification.evidence.length === 0) {
      throw new Error("Worker output did not pass evidence-backed verification.");
    }
    const latest = await store.getResponsibility(responsibilityId);
    const finishedAt = now().toISOString();
    const completed = {
      ...operation, state: "succeeded", finishedAt,
      result: result ?? null, verification: { passed: true, checks: verification.checks ?? [], evidence: verification.evidence }
    };
    const nextOperations = (latest.operations ?? []).map(item => item.id === operation.id ? completed : item);
    await store.updateResponsibility({
      ...latest, operations: nextOperations,
      evidenceIds: [...new Set([...(latest.evidenceIds ?? []), ...verification.evidence.map(item => item.id).filter(Boolean)])],
      events: [...(latest.events ?? []), {
        id: randomUUID(), type: "specialist_operation_verified", at: finishedAt,
        evidenceIds: verification.evidence.map(item => item.id).filter(Boolean),
        details: { taskId: task.id, workerId: task.workerId, checkCount: (verification.checks ?? []).length }
      }],
      updatedAt: finishedAt, version: (latest.version ?? 0) + 1
    });
    return { operation: completed, replayed: false };
  } catch (error) {
    const latest = await store.getResponsibility(responsibilityId);
    const finishedAt = now().toISOString();
    const failed = { ...operation, state: "failed", finishedAt, error: String(error.message || "Worker failed").slice(0, 1000) };
    await store.updateResponsibility({
      ...latest,
      status: "blocked",
      operations: (latest.operations ?? []).map(item => item.id === operation.id ? failed : item),
      currentState: { ...latest.currentState, blocker: failed.error },
      events: [...(latest.events ?? []), {
        id: randomUUID(), type: "specialist_operation_failed", at: finishedAt,
        evidenceIds: [], details: { taskId: task.id, workerId: task.workerId, error: failed.error }
      }],
      updatedAt: finishedAt, version: (latest.version ?? 0) + 1
    });
    return { operation: failed, replayed: false };
  }
}
