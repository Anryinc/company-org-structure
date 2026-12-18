import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { ScryptParams } from "./config.js";
import { fold } from "./fold.js";
import { hashPassword } from "./passwords.js";

export type UserRow = {
  id: string;
  login: string;
  login_folded: string;
  password_hash: string;
  created_at: number;
  updated_at: number;
};

export function findUserByLogin(db: Database.Database, login: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE login_folded = ?").get(fold(login)) as UserRow | undefined;
}

export function findUserById(db: Database.Database, id: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
}

export async function createUser(
  db: Database.Database,
  login: string,
  password: string,
  scrypt: ScryptParams,
): Promise<UserRow> {
  const now = Date.now();
  const id = randomUUID();
  const passwordHash = await hashPassword(password, scrypt);
  db.prepare(
    `INSERT INTO users (id, login, login_folded, password_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, login, fold(login), passwordHash, now, now);
  return findUserById(db, id)!;
}

export async function updateUserPassword(
  db: Database.Database,
  userId: string,
  password: string,
  scrypt: ScryptParams,
): Promise<void> {
  const passwordHash = await hashPassword(password, scrypt);
  db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(
    passwordHash,
    Date.now(),
    userId,
  );
}
