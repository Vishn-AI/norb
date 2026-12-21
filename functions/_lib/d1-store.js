/**
 * Cloudflare D1 implementation of the Sesha store contract.
 * All reads and writes require an explicit workspace id.
 */
export class D1Store {
  constructor(db, workspaceId) {
    if (!db || !workspaceId) throw new Error("D1 binding and workspace id are required.");
    this.db = db;
    this.workspaceId = workspaceId;
  }

  async #rows(table, order = "created_at DESC") {
    const result = await this.db.prepare(
      `SELECT payload FROM ${table} WHERE workspace_id = ? ORDER BY ${order}`
    ).bind(this.workspaceId).all();
    return (result.results || []).map(row => JSON.parse(row.payload));
  }

  async commitProposal({ responsibility, asset, evidence = [] }) {
    const now = new Date().toISOString();
    const statements = [
      this.db.prepare(
        "UPDATE responsibilities SET updated_at = ?, status = ?, payload = ? WHERE workspace_id = ? AND id = ?"
      ).bind(now, responsibility.status || "active", JSON.stringify(responsibility), this.workspaceId, responsibility.id),
      this.db.prepare(
        "INSERT INTO assets(workspace_id,id,responsibility_id,created_at,type,payload) VALUES(?,?,?,?,?,?)"
      ).bind(this.workspaceId, asset.id, asset.responsibilityId, asset.createdAt || now, asset.type, JSON.stringify(asset)),
      ...evidence.filter(Boolean).map(item => this.db.prepare(
        "INSERT INTO evidence(workspace_id,id,responsibility_id,created_at,payload) VALUES(?,?,?,?,?)"
      ).bind(this.workspaceId, item.id, responsibility.id, item.createdAt || item.at || now, JSON.stringify(item)))
    ];
    const results = await this.db.batch(statements);
    if (!results[0]?.meta?.changes) throw new Error("Responsibility not found; proposal commit was not applied.");
    return responsibility;
  }

  async listResponsibilities() { return this.#rows("responsibilities", "updated_at DESC"); }
  async getResponsibility(id) {
    const row = await this.db.prepare(
      "SELECT payload FROM responsibilities WHERE workspace_id = ? AND id = ?"
    ).bind(this.workspaceId, id).first();
    return row ? JSON.parse(row.payload) : null;
  }
  async createResponsibility(item) {
    const now = item.updatedAt || item.createdAt || new Date().toISOString();
    await this.db.prepare(
      "INSERT INTO responsibilities(workspace_id,id,created_at,updated_at,status,payload) VALUES(?,?,?,?,?,?)"
    ).bind(this.workspaceId,item.id,item.createdAt || now,now,item.status || "active",JSON.stringify(item)).run();
    return item;
  }
  async updateResponsibility(item) {
    const now = new Date().toISOString();
    const result = await this.db.prepare(
      "UPDATE responsibilities SET updated_at = ?, status = ?, payload = ? WHERE workspace_id = ? AND id = ?"
    ).bind(now,item.status || "active",JSON.stringify(item),this.workspaceId,item.id).run();
    if (!result.meta?.changes) throw new Error("Responsibility not found.");
    return item;
  }
  async addAsset(item) {
    await this.db.prepare(
      "INSERT INTO assets(workspace_id,id,responsibility_id,created_at,type,payload) VALUES(?,?,?,?,?,?)"
    ).bind(this.workspaceId,item.id,item.responsibilityId,item.createdAt || new Date().toISOString(),item.type,JSON.stringify(item)).run();
    return item;
  }
  async listAssets() { return this.#rows("assets"); }
  async addApproval(item) {
    await this.db.prepare(
      "INSERT INTO approvals(workspace_id,id,responsibility_id,created_at,payload) VALUES(?,?,?,?,?)"
    ).bind(this.workspaceId,item.id,item.responsibilityId,item.at || new Date().toISOString(),JSON.stringify(item)).run();
    return item;
  }
  async listApprovals() { return this.#rows("approvals"); }
  async addReceivablesAssessment(item) {
    await this.db.prepare(
      "INSERT INTO receivables_assessments(workspace_id,id,created_at,payload) VALUES(?,?,?,?)"
    ).bind(this.workspaceId,item.id,item.createdAt || new Date().toISOString(),JSON.stringify(item)).run();
    return item;
  }
  async listReceivablesAssessments() { return this.#rows("receivables_assessments"); }
  async addReceivablesPlan(item) {
    await this.db.prepare(
      "INSERT INTO receivables_plans(workspace_id,id,created_at,payload) VALUES(?,?,?,?)"
    ).bind(this.workspaceId,item.id,item.createdAt || new Date().toISOString(),JSON.stringify(item)).run();
    return item;
  }
  async listReceivablesPlans() { return this.#rows("receivables_plans"); }
}
