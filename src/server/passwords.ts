import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { ScryptParams } from "./config.js";
import { HttpError } from "./errors.js";

const KEY_LEN = 64;
const MAX_MEM = 256 * 1024 * 1024;

function scryptKey(password: string, salt: Buffer, params: ScryptParams, keyLen = KEY_LEN): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLen, { N: params.N, r: params.r, p: params.p, maxmem: MAX_MEM }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

const DENYLIST = new Set([
  "passwordpassword",
  "password1234",
  "adminadminadmin",
  "123456789012",
  "qwertyuiop12",
  "changeme1234",
  "letmeinletmein",
]);

export function assertLogin(login: string): void {
  if (!/^[\p{L}\p{N}._-]{3,64}$/u.test(login)) {
    throw new HttpError(400, "VALIDATION", "Логин: 3–64 символа, буквы, цифры, точка, _ или -");
  }
}

export function assertPasswordPolicy(password: string, login: string): void {
  if (password.length < 12 || password.length > 200) {
    throw new HttpError(400, "WEAK_PASSWORD", "Пароль должен быть от 12 до 200 символов");
  }
  if (foldLogin(password) === foldLogin(login)) {
    throw new HttpError(400, "WEAK_PASSWORD", "Пароль не должен совпадать с логином");
  }
  if (DENYLIST.has(password.toLowerCase())) {
    throw new HttpError(400, "WEAK_PASSWORD", "Этот пароль слишком распространён");
  }
}

function foldLogin(value: string): string {
  return value.trim().toLocaleLowerCase("ru-RU");
}

export async function hashPassword(password: string, params: ScryptParams): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptKey(password, salt, params);
  return [
    "scrypt",
    String(params.N),
    String(params.r),
    String(params.p),
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (![16384, 32768, 65536, 131072].includes(N) || r !== 8 || p !== 1) return false;
  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4] ?? "", "base64url");
    expected = Buffer.from(parts[5] ?? "", "base64url");
  } catch {
    return false;
  }
  if (salt.length < 8 || salt.length > 64 || expected.length !== KEY_LEN) return false;
  const key = await scryptKey(password, salt, { N, r, p }, expected.length);
  if (key.length !== expected.length) return false;
  return timingSafeEqual(key, expected);
}
