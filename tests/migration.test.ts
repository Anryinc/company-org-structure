import { mkdtempSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterAll, describe, expect, it } from "vitest";
import { migrate, openDatabase } from "../src/server/db.js";

describe("employee contact columns", () => {
  const dirs: string[] = [];

  afterAll(async () => {
    await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("adds email and telegram to an existing database without dropping rows", () => {
    const dir = mkdtempSync(join(tmpdir(), "org-migrate-"));
    dirs.push(dir);
    const file = join(dir, "legacy.db");
    const legacy = new Database(file);
    legacy.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
      INSERT INTO schema_migrations (version, applied_at) VALUES (1, 1);
      CREATE TABLE employees (
        id TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        name_folded TEXT NOT NULL,
        position TEXT NOT NULL DEFAULT '',
        position_folded TEXT NOT NULL DEFAULT '',
        legal_entity TEXT NOT NULL,
        legal_entity_folded TEXT NOT NULL,
        unit_id TEXT NOT NULL,
        manager_id TEXT,
        photo_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO employees (
        id, full_name, name_folded, legal_entity, legal_entity_folded, unit_id, created_at, updated_at
      ) VALUES ('e1', 'Орлов Николай', 'орлов николай', 'ООО «Демо»', 'ооо «демо»', 'team', 1, 1);
    `);
    legacy.close();

    const upgraded = new Database(file);
    migrate(upgraded);
    const columns = (upgraded.prepare("PRAGMA table_info(employees)").all() as Array<{ name: string }>).map(
      (column) => column.name,
    );
    expect(columns).toEqual(expect.arrayContaining(["email", "email_folded", "telegram", "telegram_folded"]));
    const row = upgraded.prepare("SELECT full_name, email, telegram FROM employees WHERE id = 'e1'").get() as {
      full_name: string;
      email: string | null;
      telegram: string | null;
    };
    expect(row.full_name).toBe("Орлов Николай");
    expect(row.email).toBeNull();
    expect(row.telegram).toBeNull();
    const versions = upgraded.prepare("SELECT version FROM schema_migrations ORDER BY version").all() as Array<{
      version: number;
    }>;
    expect(versions.map((item) => item.version)).toEqual([1, 2, 3]);
    const skillTable = upgraded
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'employee_skills'")
      .get() as { name: string } | undefined;
    expect(skillTable?.name).toBe("employee_skills");
    const stillThere = upgraded.prepare("SELECT full_name FROM employees WHERE id = 'e1'").get() as { full_name: string };
    expect(stillThere.full_name).toBe("Орлов Николай");
    upgraded.close();
  });

  it("creates the contact columns on a new database", async () => {
    const dir = await mkdtemp(join(tmpdir(), "org-fresh-"));
    dirs.push(dir);
    const db = openDatabase(join(dir, "org.db"));
    const columns = (db.prepare("PRAGMA table_info(employees)").all() as Array<{ name: string }>).map(
      (column) => column.name,
    );
    expect(columns).toEqual(expect.arrayContaining(["email", "telegram"]));
    db.close();
  });
});
