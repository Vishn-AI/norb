import test from "node:test";
import assert from "node:assert/strict";
import { D1Store } from "../functions/_lib/d1-store.js";

function fakeDatabase({ changes = 1 } = {}) {
  const batches = [];
  return {
    batches,
    prepare(sql) {
      return {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        run: async () => ({ meta: { changes } })
      };
    },
    async batch(statements) {
      batches.push(statements.map(statement => ({ sql: statement.sql, values: statement.values })));
      return statements.map((statement, index) => ({ meta: { changes: index === 0 ? changes : 1 } }));
    }
  };
}

test("D1 proposal commit batches responsibility, asset and evidence in one transaction", async () => {
  const db = fakeDatabase();
  const store = new D1Store(db, "workspace-a");
  const responsibility = { id: "r-1", status: "awaiting_approval" };
  const asset = { id: "a-1", responsibilityId: "r-1", type: "proposal_draft" };
  const evidence = [{ id: "e-1", type: "client_request" }, { id: "e-2", type: "business_profile" }];

  await store.commitProposal({ responsibility, asset, evidence });

  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0].length, 4);
  assert.match(db.batches[0][0].sql, /^UPDATE responsibilities/);
  assert.match(db.batches[0][1].sql, /^INSERT INTO assets/);
  assert.equal(db.batches[0][2].values[0], "workspace-a");
  assert.equal(db.batches[0][3].values[0], "workspace-a");
});

test("D1 proposal commit rejects a missing responsibility", async () => {
  const db = fakeDatabase({ changes: 0 });
  const store = new D1Store(db, "workspace-a");
  await assert.rejects(
    store.commitProposal({
      responsibility: { id: "missing", status: "active" },
      asset: { id: "a-1", responsibilityId: "missing", type: "proposal_draft" },
      evidence: []
    }),
    /Responsibility not found/
  );
});
