import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";

const SCHEMA_V1 = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  login TEXT NOT NULL,
  login_folded TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL,
  login_folded TEXT NOT NULL,
  success INTEGER NOT NULL,
  attempted_at INTEGER NOT NULL
);

CREATE TABLE org_units (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('company', 'department', 'division', 'team')),
  name TEXT NOT NULL,
  name_folded TEXT NOT NULL,
  parent_id TEXT REFERENCES org_units(id) ON DELETE RESTRICT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE employees (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  name_folded TEXT NOT NULL,
  position TEXT NOT NULL DEFAULT '',
  position_folded TEXT NOT NULL DEFAULT '',
  legal_entity TEXT NOT NULL,
  legal_entity_folded TEXT NOT NULL,
  unit_id TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
  manager_id TEXT REFERENCES employees(id) ON DELETE SET NULL,
  photo_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  actor_id TEXT,
  actor_login TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  ip TEXT,
  meta TEXT
);

CREATE INDEX idx_units_parent ON org_units(parent_id);
CREATE INDEX idx_units_type ON org_units(type);
CREATE INDEX idx_employees_unit ON employees(unit_id);
CREATE INDEX idx_employees_manager ON employees(manager_id);
CREATE INDEX idx_employees_photo ON employees(photo_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
CREATE INDEX idx_attempts_ip ON login_attempts(ip, attempted_at);
CREATE INDEX idx_attempts_login ON login_attempts(login_folded, attempted_at);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
`;

export function openDatabase(file: string): Database.Database {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.pragma("synchronous = NORMAL");
  migrate(db);
  return db;
}

export function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);
  if (!hasVersion(db, 1)) {
    const apply = db.transaction(() => {
      db.exec(SCHEMA_V1);
      markVersion(db, 1);
    });
    apply();
  }
  if (!hasVersion(db, 2)) {
    const apply = db.transaction(() => {
      const columns = new Set(
        (db.prepare("PRAGMA table_info(employees)").all() as Array<{ name: string }>).map((column) => column.name),
      );
      for (const name of ["email", "email_folded", "telegram", "telegram_folded"]) {
        if (!columns.has(name)) db.exec(`ALTER TABLE employees ADD COLUMN ${name} TEXT`);
      }
      markVersion(db, 2);
    });
    apply();
  }
  if (!hasVersion(db, 3)) {
    const apply = db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS employee_skills (
          id TEXT PRIMARY KEY,
          employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
          label TEXT NOT NULL,
          label_folded TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          UNIQUE (employee_id, label_folded)
        );
        CREATE INDEX IF NOT EXISTS idx_skills_employee ON employee_skills(employee_id);
        CREATE INDEX IF NOT EXISTS idx_skills_folded ON employee_skills(label_folded);
        CREATE TABLE IF NOT EXISTS skill_attempts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ip TEXT NOT NULL,
          attempted_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_skill_attempts ON skill_attempts(ip, attempted_at);
      `);
      markVersion(db, 3);
    });
    apply();
  }
}

function hasVersion(db: Database.Database, version: number): boolean {
  const row = db.prepare("SELECT version FROM schema_migrations WHERE version = ?").get(version) as
    | { version: number }
    | undefined;
  return Boolean(row);
}

function markVersion(db: Database.Database, version: number): void {
  db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(version, Date.now());
}
