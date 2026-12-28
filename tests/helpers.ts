import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { EmployeeDTO, UnitDTO, UnitType } from "../src/shared/types.js";
import { buildApp, type BuiltApp } from "../src/server/app.js";
import type { AppConfig } from "../src/server/config.js";
import { createUser } from "../src/server/users.js";

export const ORIGIN = "http://localhost:3000";
export const LOGIN = "admin";
export const PASSWORD = "Correct-Horse-1";
export const testScrypt = { N: 16384, r: 8, p: 1 };

export type TestApp = BuiltApp & { dir: string };

export async function createTestApp(overrides: Partial<AppConfig> = {}, withAdmin = true): Promise<TestApp> {
  const dir = await mkdtemp(join(tmpdir(), "org-"));
  const built = await buildApp({
    databasePath: join(dir, "test.db"),
    uploadsPath: join(dir, "uploads"),
    publicOrigin: ORIGIN,
    cookieSecure: false,
    scrypt: testScrypt,
    serveStatic: false,
    nodeEnv: "test",
    sessionTtlMs: 12 * 60 * 60 * 1000,
    sessionAbsoluteMs: 24 * 60 * 60 * 1000,
    loginMaxAttempts: 5,
    loginMaxPerLogin: 20,
    loginWindowMs: 15 * 60 * 1000,
    ...overrides,
  });
  if (withAdmin) await createUser(built.db, LOGIN, PASSWORD, built.config.scrypt);
  return { ...built, dir };
}

export async function destroy(testApp: TestApp): Promise<void> {
  await testApp.app.close();
  testApp.db.close();
  await rm(testApp.dir, { recursive: true, force: true });
}

export function cookiesFrom(res: LightMyRequestResponse, prev = ""): string {
  const map = new Map<string, string>();
  for (const part of prev.split(";").map((item) => item.trim()).filter(Boolean)) {
    const index = part.indexOf("=");
    if (index > 0) map.set(part.slice(0, index), part.slice(index + 1));
  }
  const header = res.headers["set-cookie"];
  const list = Array.isArray(header) ? header : header ? [String(header)] : [];
  for (const raw of list) {
    const pair = raw.split(";")[0] ?? "";
    const index = pair.indexOf("=");
    if (index > 0) map.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  }
  return [...map.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

export async function fetchCsrf(app: FastifyInstance): Promise<{ token: string; cookie: string }> {
  const res = await app.inject({
    method: "GET",
    url: "/api/auth/me",
    headers: { host: "localhost:3000" },
  });
  const body = res.json() as { csrfToken: string };
  return { token: body.csrfToken, cookie: cookiesFrom(res) };
}

export async function login(
  app: FastifyInstance,
  loginName = LOGIN,
  password = PASSWORD,
): Promise<{ res: LightMyRequestResponse; cookie: string; csrf: string; status: number }> {
  const csrf = await fetchCsrf(app);
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: {
      origin: ORIGIN,
      host: "localhost:3000",
      cookie: csrf.cookie,
      "x-csrf-token": csrf.token,
      "content-type": "application/json",
    },
    payload: { login: loginName, password },
  });
  const body = res.json() as { csrfToken?: string };
  return {
    res,
    status: res.statusCode,
    cookie: cookiesFrom(res, csrf.cookie),
    csrf: body.csrfToken ?? csrf.token,
  };
}

export function authHeaders(cookie: string, csrf: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    origin: ORIGIN,
    host: "localhost:3000",
    cookie,
    "x-csrf-token": csrf,
    "content-type": "application/json",
    ...extra,
  };
}

export async function postJson<T>(
  app: FastifyInstance,
  url: string,
  cookie: string,
  csrf: string,
  payload: unknown,
  method: "POST" | "PATCH" | "DELETE" = "POST",
): Promise<{ status: number; body: T; raw: string }> {
  const res = await app.inject({
    method,
    url,
    headers: authHeaders(cookie, csrf),
    payload: payload as Record<string, unknown>,
  });
  return { status: res.statusCode, body: res.json() as T, raw: res.body };
}

export async function createUnit(
  app: FastifyInstance,
  cookie: string,
  csrf: string,
  type: UnitType,
  name: string,
  parentId: string | null,
): Promise<UnitDTO> {
  const res = await postJson<UnitDTO>(app, "/api/admin/units", cookie, csrf, { type, name, parentId });
  if (res.status !== 200) throw new Error(`unit ${type} failed: ${res.raw}`);
  return res.body;
}

export async function createEmployee(
  app: FastifyInstance,
  cookie: string,
  csrf: string,
  input: {
    fullName: string;
    position?: string;
    email?: string | null;
    telegram?: string | null;
    legalEntity: string;
    unitId: string;
    managerId?: string | null;
  },
): Promise<EmployeeDTO> {
  const res = await postJson<EmployeeDTO>(app, "/api/admin/employees", cookie, csrf, input);
  if (res.status !== 200) throw new Error(`employee failed: ${res.raw}`);
  return res.body;
}
