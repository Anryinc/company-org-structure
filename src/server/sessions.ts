import { randomBytes } from "node:crypto";
import type Database from "better-sqlite3";
import type { AppConfig } from "./config.js";
import { fold } from "./fold.js";

export type SessionRecord = {
  id: string;
  user_id: string;
  login: string;
  csrf_token: string;
  created_at: number;
  expires_at: number;
};

export function createSession(
  db: Database.Database,
  userId: string,
  config: AppConfig,
  now = Date.now(),
): { id: string; csrf: string } {
  const id = randomBytes(32).toString("base64url");
  const csrf = randomBytes(32).toString("base64url");
  const expiresAt = Math.min(now + config.sessionTtlMs, now + config.sessionAbsoluteMs);
  db.prepare(
    `INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, userId, csrf, now, expiresAt, now);
  return { id, csrf };
}

export function readSession(
  db: Database.Database,
  sid: string | undefined,
  config: AppConfig,
  now = Date.now(),
): SessionRecord | null {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  if (!sid || sid.length > 200) return null;
  const row = db
    .prepare(
      `SELECT s.id, s.user_id, s.csrf_token, s.created_at, s.expires_at, u.login
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`,
    )
    .get(sid) as SessionRecord | undefined;
  if (!row) return null;
  if (row.expires_at <= now || now - row.created_at >= config.sessionAbsoluteMs) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(sid);
    return null;
  }
  const expiresAt = Math.min(now + config.sessionTtlMs, row.created_at + config.sessionAbsoluteMs);
  db.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?").run(now, expiresAt, sid);
  return row;
}

export function deleteSession(db: Database.Database, sid: string): void {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(sid);
}

export function deleteOtherSessions(db: Database.Database, userId: string, keepId: string): void {
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").run(userId, keepId);
}

export function rotateCsrf(db: Database.Database, sessionId: string): string {
  const csrf = randomBytes(32).toString("base64url");
  db.prepare("UPDATE sessions SET csrf_token = ? WHERE id = ?").run(csrf, sessionId);
  return csrf;
}

export type RateStatus = { limited: false } | { limited: true; retryAfter: number };

export function loginRateStatus(
  db: Database.Database,
  ip: string,
  login: string,
  config: AppConfig,
  now = Date.now(),
): RateStatus {
  const since = now - config.loginWindowMs;
  db.prepare("DELETE FROM login_attempts WHERE attempted_at < ?").run(since);
  const byIp = db
    .prepare(
      `SELECT COUNT(*) AS c, MIN(attempted_at) AS oldest
       FROM login_attempts WHERE success = 0 AND ip = ? AND attempted_at >= ?`,
    )
    .get(ip, since) as { c: number; oldest: number | null };
  const byLogin = db
    .prepare(
      `SELECT COUNT(*) AS c, MIN(attempted_at) AS oldest
       FROM login_attempts WHERE success = 0 AND login_folded = ? AND attempted_at >= ?`,
    )
    .get(fold(login), since) as { c: number; oldest: number | null };
  const waits: number[] = [];
  if (byIp.c >= config.loginMaxAttempts) waits.push(retryAfter(byIp.oldest, config.loginWindowMs, now));
  if (byLogin.c >= config.loginMaxPerLogin) waits.push(retryAfter(byLogin.oldest, config.loginWindowMs, now));
  if (waits.length === 0) return { limited: false };
  return { limited: true, retryAfter: Math.max(...waits) };
}

export function recordLoginFailure(db: Database.Database, ip: string, login: string, now = Date.now()): void {
  db.prepare(
    "INSERT INTO login_attempts (ip, login_folded, success, attempted_at) VALUES (?, ?, 0, ?)",
  ).run(ip.slice(0, 64), fold(login), now);
}

export function clearLoginFailures(db: Database.Database, ip: string, login: string): void {
  db.prepare("DELETE FROM login_attempts WHERE ip = ? AND login_folded = ?").run(ip.slice(0, 64), fold(login));
}

function retryAfter(oldest: number | null, windowMs: number, now: number): number {
  if (oldest === null) return Math.max(1, Math.ceil(windowMs / 1000));
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
}
