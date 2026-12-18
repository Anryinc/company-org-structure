import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { AuditEntryDTO } from "../shared/types.js";

const BANNED_KEY = /password|secret|token|cookie|authorization|csrf/i;

export type AuditInput = {
  actorId: string | null;
  actorLogin: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  ip: string | null;
  meta?: Record<string, unknown> | null;
};

export function writeAudit(db: Database.Database, entry: AuditInput): void {
  db.prepare(
    `INSERT INTO audit_logs (
      id, created_at, actor_id, actor_login, action, entity_type, entity_id, ip, meta
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    Date.now(),
    entry.actorId,
    entry.actorLogin,
    entry.action,
    entry.entityType,
    entry.entityId,
    entry.ip,
    safeMeta(entry.meta),
  );
}

export function listAudit(db: Database.Database, limit: number): AuditEntryDTO[] {
  const rows = db
    .prepare(
      `SELECT id, created_at, actor_login, action, entity_type, entity_id, ip
       FROM audit_logs ORDER BY created_at DESC LIMIT ?`,
    )
    .all(limit) as Array<{
    id: string;
    created_at: number;
    actor_login: string | null;
    action: string;
    entity_type: string | null;
    entity_id: string | null;
    ip: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    createdAt: new Date(row.created_at).toISOString(),
    actorLogin: row.actor_login,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    ip: row.ip,
  }));
}

function safeMeta(meta: Record<string, unknown> | null | undefined): string | null {
  if (!meta) return null;
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (BANNED_KEY.test(key)) continue;
    if (typeof value === "string") {
      if (value.length > 300) continue;
      clean[key] = value;
    } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
      clean[key] = value;
    } else if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      clean[key] = value.slice(0, 20).join(",");
    }
  }
  return JSON.stringify(clean);
}
