import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export class JsonStore {
  constructor(directory) {
    this.directory = directory;
    this.file = join(directory, "state.json");
    this.lock = Promise.resolve();
  }

  async init() {
    await mkdir(this.directory, { recursive: true });
    try { await readFile(this.file, "utf8"); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      await this.#write({ responsibilities: [], assets: [], approvals: [], receivablesAssessments: [], receivablesPlans: [] });
    }
  }

  async #read() {
    try { return JSON.parse(await readFile(this.file, "utf8")); }
    catch (error) {
      if (error.code === "ENOENT") return { responsibilities: [], assets: [], approvals: [] };
      throw error;
    }
  }

  async #write(state) {
    const temporary = this.file + "." + randomUUID() + ".tmp";
    await writeFile(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
    await rename(temporary, this.file);
  }

  async transaction(mutator) {
    const run = this.lock.then(async () => {
      const state = await this.#read();
      const result = await mutator(state);
      await this.#write(state);
      return result;
    });
    this.lock = run.catch(() => {});
    return run;
  }

  async commitProposal({ responsibility, asset, evidence = [] }) {
    return this.transaction(state => {
      const index = state.responsibilities.findIndex(item => item.id === responsibility.id);
      if (index < 0) throw new Error("Responsibility disappeared during worker execution.");
      state.responsibilities[index] = responsibility;
      state.assets.unshift(asset);
      state.evidence ??= [];
      state.evidence.push(...evidence.filter(Boolean));
      return responsibility;
    });
  }

  async listResponsibilities() {
    const state = await this.#read();
    return state.responsibilities;
  }

  async getResponsibility(id) {
    const state = await this.#read();
    return state.responsibilities.find(item => item.id === id) ?? null;
  }

  async createResponsibility(responsibility) {
    return this.transaction(state => {
      state.responsibilities.unshift(responsibility);
      return responsibility;
    });
  }

  async updateResponsibility(responsibility) {
    return this.transaction(state => {
      const index = state.responsibilities.findIndex(item => item.id === responsibility.id);
      if (index < 0) throw new Error("Responsibility not found.");
      state.responsibilities[index] = responsibility;
      return responsibility;
    });
  }

  async addAsset(asset) {
    return this.transaction(state => {
      state.assets.unshift(asset);
      return asset;
    });
  }

  async listAssets() {
    return (await this.#read()).assets;
  }

  async addApproval(approval) {
    return this.transaction(state => {
      state.approvals.unshift(approval);
      return approval;
    });
  }

  async listApprovals() {
    return (await this.#read()).approvals;
  }

  async addReceivablesAssessment(assessment) {
    return this.transaction(state => {
      state.receivablesAssessments ??= [];
      state.receivablesAssessments.unshift(assessment);
      return assessment;
    });
  }

  async listReceivablesAssessments() {
    const state = await this.#read();
    return state.receivablesAssessments ?? [];
  }

  async addReceivablesPlan(plan) {
    return this.transaction(state => {
      state.receivablesPlans ??= [];
      state.receivablesPlans.unshift(plan);
      return plan;
    });
  }

  async listReceivablesPlans() {
    const state = await this.#read();
    return state.receivablesPlans ?? [];
  }
}
