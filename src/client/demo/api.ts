import { ApiError } from "../api.js";
import { DemoError } from "./errors.js";
import type { DemoStore } from "./store.js";

let store: DemoStore | null = null;

export function bindDemoStore(next: DemoStore): void {
  store = next;
}

export function getDemoStore(): DemoStore {
  if (!store) throw new ApiError(500, "INTERNAL", "Демо-хранилище не запущено");
  return store;
}

export async function demoApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return (await dispatch(getDemoStore(), path, init)) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DemoError) throw new ApiError(err.status, err.code, err.message, err.details);
    throw new ApiError(500, "INTERNAL", err instanceof Error ? err.message : "Ошибка демо-режима");
  }
}

async function dispatch(demo: DemoStore, path: string, init: RequestInit): Promise<unknown> {
  const url = new URL(path, "http://demo.local");
  const method = (init.method ?? "GET").toUpperCase();
  const pathname = url.pathname;

  if (method === "GET" && pathname === "/api/auth/me") return demo.session();
  if (method === "GET" && pathname === "/api/auth/csrf") return { csrfToken: demo.session().csrfToken };
  if (method === "POST" && pathname === "/api/auth/login") return demo.login();
  if (method === "POST" && pathname === "/api/auth/logout") return demo.logout();
  if (method === "POST" && pathname === "/api/demo/reset") return demo.reset();

  if (method === "GET" && pathname === "/api/org") {
    return demo.listOrg(url.searchParams.get("companyId"));
  }
  if (method === "GET" && pathname === "/api/search") {
    const skills = url.searchParams.get("skills");
    if (skills !== null && skills !== "0" && skills !== "1") {
      throw new DemoError(400, "VALIDATION", "Некорректный режим поиска");
    }
    return {
      results: demo.search(url.searchParams.get("q") ?? "", url.searchParams.get("companyId"), skills === "1"),
    };
  }

  const employee = pathname.match(/^\/api\/employees\/([^/]+)$/);
  if (method === "GET" && employee) return demo.getEmployee(employee[1]!);

  const addSkill = pathname.match(/^\/api\/employees\/([^/]+)\/skills$/);
  if (method === "POST" && addSkill) {
    const body = readJson(init.body) as { label?: string };
    return demo.addSkill(addSkill[1]!, body.label ?? "");
  }

  const skillItem = pathname.match(/^\/api\/employees\/([^/]+)\/skills\/([^/]+)$/);
  if (skillItem && method === "PATCH") {
    const body = readJson(init.body) as { label?: string };
    return demo.updateSkill(skillItem[1]!, skillItem[2]!, body.label ?? "");
  }
  if (skillItem && method === "DELETE") return demo.deleteSkill(skillItem[1]!, skillItem[2]!);

  if (method === "GET" && pathname === "/api/admin/audit") {
    const raw = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(raw) ? raw : 50;
    return { entries: demo.listAudit(limit) };
  }

  if (method === "POST" && pathname === "/api/admin/units") {
    const body = readJson(init.body) as { type: "company" | "department" | "division" | "team"; name: string; parentId: string | null };
    return demo.createUnit(body);
  }
  const unitItem = pathname.match(/^\/api\/admin\/units\/([^/]+)$/);
  if (unitItem && method === "PATCH") {
    const body = readJson(init.body) as { name?: string; parentId?: string | null; sortOrder?: number };
    return demo.updateUnit(unitItem[1]!, body);
  }
  if (unitItem && method === "DELETE") {
    const body = readJson(init.body) as { confirm?: boolean };
    return demo.deleteUnit(unitItem[1]!, Boolean(body.confirm));
  }

  if (method === "POST" && pathname === "/api/admin/employees") {
    return demo.createEmployee(readJson(init.body) as Parameters<DemoStore["createEmployee"]>[0]);
  }
  const adminEmployee = pathname.match(/^\/api\/admin\/employees\/([^/]+)$/);
  if (adminEmployee && method === "PATCH") {
    return demo.updateEmployee(adminEmployee[1]!, readJson(init.body) as Parameters<DemoStore["updateEmployee"]>[1]);
  }
  if (adminEmployee && method === "DELETE") return demo.deleteEmployee(adminEmployee[1]!);

  const photo = pathname.match(/^\/api\/admin\/employees\/([^/]+)\/photo$/);
  if (photo && method === "POST") {
    const file = readPhoto(init.body);
    return demo.setPhoto(photo[1]!, file);
  }
  if (photo && method === "DELETE") return demo.clearPhoto(photo[1]!);

  if (method === "POST" && pathname === "/api/admin/password") return demo.changePassword();

  throw new DemoError(404, "NOT_FOUND", "Не найдено");
}

function readJson(body: BodyInit | null | undefined): unknown {
  if (body == null || body === "") return {};
  if (typeof body !== "string") throw new DemoError(400, "BAD_REQUEST", "Некорректный запрос");
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new DemoError(400, "BAD_REQUEST", "Некорректный запрос");
  }
}

function readPhoto(body: BodyInit | null | undefined): Blob {
  if (!(body instanceof FormData)) throw new DemoError(400, "NO_FILE", "Выберите файл");
  const file = body.get("photo");
  if (!(file instanceof Blob)) throw new DemoError(400, "NO_FILE", "Выберите файл");
  return file;
}
