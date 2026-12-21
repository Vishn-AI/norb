-- Sesha hosted persistence schema.
-- Every operational record is scoped to an opaque workspace identifier.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS responsibilities (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS responsibilities_workspace_updated
  ON responsibilities(workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS assets (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  responsibility_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, responsibility_id)
    REFERENCES responsibilities(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS assets_by_responsibility
  ON assets(workspace_id, responsibility_id, created_at DESC);

CREATE TABLE IF NOT EXISTS approvals (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  responsibility_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (workspace_id, id)
);
CREATE TABLE IF NOT EXISTS deliveries (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  responsibility_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (workspace_id, id)
);
CREATE TABLE IF NOT EXISTS receivables_assessments (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS receivables_assessments_latest
  ON receivables_assessments(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS receivables_plans (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS receivables_plans_latest
  ON receivables_plans(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_events (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  responsibility_id TEXT,
  occurred_at TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS audit_events_recent
  ON audit_events(workspace_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS evidence (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  responsibility_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, responsibility_id)
    REFERENCES responsibilities(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS evidence_by_responsibility
  ON evidence(workspace_id, responsibility_id, created_at DESC);
