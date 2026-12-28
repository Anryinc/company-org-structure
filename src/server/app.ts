import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type Database from "better-sqlite3";
import { listAudit, writeAudit } from "./audit.js";
import { type AppConfig, configFromEnv } from "./config.js";
import { openDatabase } from "./db.js";
import { HttpError } from "./errors.js";
import {
  applySecurityHeaders,
  assertDoubleSubmit,
  assertSameOrigin,
  assertSessionCsrf,
  clientIp,
  cookieOptions,
  isCsrfToken,
  readCookie,
  sessionMaxAge,
} from "./http.js";
import {
  addSkill,
  clearEmployeePhoto,
  createEmployee,
  createUnit,
  deleteEmployee,
  deleteSkill,
  deleteUnit,
  employeeHasPhoto,
  getEmployee,
  listOrg,
  recordSkillAttempt,
  searchEmployees,
  setEmployeePhoto,
  skillRateStatus,
  updateEmployee,
  updateSkill,
  updateUnit,
} from "./org.js";
import { hashPassword, verifyPassword, assertPasswordPolicy } from "./passwords.js";
import { readSession, type SessionRecord } from "./sessions.js";
import {
  clearLoginFailures,
  createSession,
  deleteOtherSessions,
  deleteSession,
  loginRateStatus,
  recordLoginFailure,
  rotateCsrf,
} from "./sessions.js";
import { sendStatic } from "./static-files.js";
import { findUserByLogin, updateUserPassword } from "./users.js";
import { removePhotoFiles, resolvePhotoPath, savePhoto } from "./uploads.js";
import {
  createEmployeeSchema,
  createUnitSchema,
  deleteSchema,
  loginSchema,
  parseBody,
  parseUuid,
  passwordChangeSchema,
  queryValue,
  skillSchema,
  updateEmployeeSchema,
  updateUnitSchema,
} from "./validate.js";

export type BuiltApp = {
  app: FastifyInstance;
  db: Database.Database;
  config: AppConfig;
};

export async function buildApp(overrides: Partial<AppConfig> = {}): Promise<BuiltApp> {
  const config: AppConfig = { ...configFromEnv(), ...overrides };
  const db = openDatabase(config.databasePath);
  mkdirSync(config.uploadsPath, { recursive: true });
  const dummyHash = await hashPassword(randomBytes(32).toString("base64url"), config.scrypt);

  const app = Fastify({
    logger:
      config.nodeEnv === "test"
        ? false
        : {
            level: "info",
            redact: {
              paths: [
                "req.headers.cookie",
                "req.headers.authorization",
                "res.headers['set-cookie']",
                "req.body.password",
                "req.body.currentPassword",
                "req.body.newPassword",
              ],
              censor: "[redacted]",
            },
          },
    trustProxy: config.trustProxy,
    bodyLimit: 256 * 1024,
  });

  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 256 * 1024 }, (_req, body, done) => {
    try {
      const text = body.toString().trim();
      done(null, text ? (JSON.parse(text) as unknown) : {});
    } catch {
      done(new HttpError(400, "BAD_REQUEST", "Некорректный запрос"), undefined);
    }
  });

  await app.register(cookie);
  await app.register(multipart, {
    limits: {
      fileSize: config.maxUploadBytes,
      files: 1,
      fields: 5,
      fieldSize: 1024,
    },
  });

  app.addHook("onRequest", async (req, reply) => {
    applySecurityHeaders(reply, config, req.url);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      const payload: Record<string, unknown> = { error: err.code, message: err.message };
      if (err.details !== undefined) payload.details = err.details;
      return reply.code(err.status).send(payload);
    }
    const code = (err as { code?: string }).code;
    const statusCode = (err as { statusCode?: number }).statusCode;
    if (code === "FST_REQ_FILE_TOO_LARGE" || statusCode === 413) {
      return reply.code(413).send({ error: "TOO_LARGE", message: "Файл больше 5 МБ" });
    }
    if (statusCode === 400 || code === "FST_ERR_CTP_INVALID_JSON_BODY") {
      return reply.code(400).send({ error: "BAD_REQUEST", message: "Некорректный запрос" });
    }
    if (statusCode === 415) {
      return reply.code(415).send({ error: "UNSUPPORTED_MEDIA", message: "Неподдерживаемый тип содержимого" });
    }
    const message = err instanceof Error ? err.message : "unhandled";
    req.log.error({ code, message }, "unhandled error");
    return reply.code(500).send({ error: "INTERNAL", message: "Внутренняя ошибка сервера" });
  });

  app.get("/api/health", async () => {
    db.prepare("SELECT 1 AS ok").get();
    return { ok: true };
  });

  app.get("/api/auth/csrf", async (req, reply) => {
    const token = ensureAnonymousCsrf(req, reply, config);
    return { csrfToken: token };
  });

  app.get("/api/auth/me", async (req, reply) => {
    const session = readSession(db, readCookie(req, "sid"), config);
    if (!session) {
      const token = ensureAnonymousCsrf(req, reply, config);
      return { user: null, csrfToken: token };
    }
    reply.setCookie("csrf", session.csrf_token, cookieOptions(config, sessionMaxAge(config)));
    return { user: { login: session.login }, csrfToken: session.csrf_token };
  });

  app.post("/api/auth/login", async (req, reply) => {
    assertSameOrigin(req, config);
    assertDoubleSubmit(req);
    const body = parseBody(loginSchema, req.body);
    const ip = clientIp(req);
    const rate = loginRateStatus(db, ip, body.login, config);
    if (rate.limited) {
      writeAudit(db, {
        actorId: null,
        actorLogin: body.login,
        action: "auth.login.rate_limited",
        entityType: "user",
        entityId: null,
        ip,
        meta: { reason: "rate_limited" },
      });
      return reply
        .code(429)
        .header("retry-after", String(rate.retryAfter))
        .send({ error: "RATE_LIMITED", message: "Слишком много попыток входа. Повторите позже." });
    }
    const user = findUserByLogin(db, body.login);
    const matches = await verifyPassword(body.password, user?.password_hash ?? dummyHash);
    if (!user || !matches) {
      recordLoginFailure(db, ip, body.login);
      writeAudit(db, {
        actorId: user?.id ?? null,
        actorLogin: body.login,
        action: "auth.login.failure",
        entityType: "user",
        entityId: user?.id ?? null,
        ip,
        meta: { reason: "invalid_credentials" },
      });
      return reply.code(401).send({ error: "INVALID_CREDENTIALS", message: "Неверный логин или пароль" });
    }
    clearLoginFailures(db, ip, body.login);
    const session = createSession(db, user.id, config);
    writeAudit(db, {
      actorId: user.id,
      actorLogin: user.login,
      action: "auth.login",
      entityType: "user",
      entityId: user.id,
      ip,
    });
    setSessionCookies(reply, config, session.id, session.csrf);
    return { user: { login: user.login }, csrfToken: session.csrf };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const session = requireAdmin(req, true);
    deleteSession(db, session.id);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "auth.logout",
      entityType: "user",
      entityId: session.user_id,
      ip: clientIp(req),
    });
    clearAuthCookies(reply, config);
    return { ok: true };
  });

  app.get("/api/org", async (req) => {
    return listOrg(db, readCompanyId(req));
  });

  app.get("/api/search", async (req) => {
    const query = (req.query ?? {}) as Record<string, unknown>;
    const q = (queryValue(query.q) ?? "").trim();
    if (q.length > 100) throw new HttpError(400, "VALIDATION", "Слишком длинный запрос");
    const skillsRaw = queryValue(query.skills);
    if (skillsRaw !== undefined && skillsRaw !== "0" && skillsRaw !== "1") {
      throw new HttpError(400, "VALIDATION", "Некорректный режим поиска");
    }
    return { results: q ? searchEmployees(db, q, readCompanyId(req), skillsRaw === "1") : [] };
  });

  app.post("/api/employees/:id/skills", async (req, reply) => {
    assertSameOrigin(req, config);
    assertDoubleSubmit(req);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор сотрудника");
    const ip = clientIp(req);
    const rate = skillRateStatus(db, ip, config);
    if (rate.limited) {
      writeAudit(db, {
        actorId: null,
        actorLogin: null,
        action: "skill.add.rate_limited",
        entityType: "employee",
        entityId: id,
        ip,
        meta: { reason: "rate_limited" },
      });
      return reply
        .code(429)
        .header("retry-after", String(rate.retryAfter))
        .send({ error: "RATE_LIMITED", message: "Слишком много добавлений навыков. Повторите позже." });
    }
    recordSkillAttempt(db, ip);
    const body = parseBody(skillSchema, req.body);
    const skill = addSkill(db, id, body.label);
    const session = readSession(db, readCookie(req, "sid"), config);
    writeAudit(db, {
      actorId: session?.user_id ?? null,
      actorLogin: session?.login ?? null,
      action: "skill.add",
      entityType: "skill",
      entityId: skill.id,
      ip,
      meta: { employeeId: id, label: skill.label },
    });
    const employee = getEmployee(db, id);
    if (!employee) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
    return employee;
  });

  app.patch("/api/employees/:id/skills/:skillId", async (req) => {
    const session = requireAdmin(req, true);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор сотрудника");
    const skillId = parseUuid((req.params as { skillId?: string }).skillId, "Некорректный идентификатор навыка");
    const body = parseBody(skillSchema, req.body);
    const skill = updateSkill(db, id, skillId, body.label);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "skill.update",
      entityType: "skill",
      entityId: skill.id,
      ip: clientIp(req),
      meta: { employeeId: id, label: skill.label },
    });
    const employee = getEmployee(db, id);
    if (!employee) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
    return employee;
  });

  app.delete("/api/employees/:id/skills/:skillId", async (req) => {
    const session = requireAdmin(req, true);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор сотрудника");
    const skillId = parseUuid((req.params as { skillId?: string }).skillId, "Некорректный идентификатор навыка");
    deleteSkill(db, id, skillId);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "skill.delete",
      entityType: "skill",
      entityId: skillId,
      ip: clientIp(req),
      meta: { employeeId: id },
    });
    const employee = getEmployee(db, id);
    if (!employee) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
    return employee;
  });

  app.get("/api/employees/:id", async (req) => {
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор сотрудника");
    const employee = getEmployee(db, id);
    if (!employee) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
    return employee;
  });

  app.get("/api/photos/:id", async (req, reply) => {
    const photoId = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор фото");
    if (!employeeHasPhoto(db, photoId)) throw new HttpError(404, "NOT_FOUND", "Фото не найдено");
    const file = resolvePhotoPath(config.uploadsPath, photoId);
    let size = 0;
    try {
      size = (await stat(file)).size;
    } catch {
      throw new HttpError(404, "NOT_FOUND", "Фото не найдено");
    }
    reply.header("content-type", "image/webp");
    reply.header("content-length", String(size));
    reply.header("cache-control", "private, max-age=300");
    reply.header("content-disposition", 'inline; filename="portrait.webp"');
    reply.header("x-content-type-options", "nosniff");
    return reply.send(createReadStream(file));
  });

  app.get("/api/admin/audit", async (req) => {
    requireAdmin(req, false);
    const query = (req.query ?? {}) as Record<string, unknown>;
    const raw = Number(queryValue(query.limit) ?? "50");
    const limit = Number.isFinite(raw) ? Math.min(200, Math.max(1, Math.trunc(raw))) : 50;
    return { entries: listAudit(db, limit) };
  });

  app.post("/api/admin/units", async (req) => {
    const session = requireAdmin(req, true);
    const body = parseBody(createUnitSchema, req.body);
    const unit = createUnit(db, body);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "unit.create",
      entityType: "unit",
      entityId: unit.id,
      ip: clientIp(req),
      meta: { type: unit.type, name: unit.name },
    });
    return unit;
  });

  app.patch("/api/admin/units/:id", async (req) => {
    const session = requireAdmin(req, true);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор блока");
    const body = parseBody(updateUnitSchema, req.body);
    const unit = updateUnit(db, id, {
      name: body.name,
      parentId: body.parentId,
      sortOrder: body.sortOrder,
    });
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "unit.update",
      entityType: "unit",
      entityId: unit.id,
      ip: clientIp(req),
      meta: { fields: Object.keys(body).join(",") },
    });
    return unit;
  });

  app.delete("/api/admin/units/:id", async (req) => {
    const session = requireAdmin(req, true);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор блока");
    const body = parseBody(deleteSchema, req.body ?? {});
    const result = deleteUnit(db, id, Boolean(body.confirm));
    await removePhotoFiles(config.uploadsPath, result.photoIds);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "unit.delete",
      entityType: "unit",
      entityId: id,
      ip: clientIp(req),
      meta: { units: result.counts.units, employees: result.counts.employees },
    });
    return { ok: true };
  });

  app.post("/api/admin/employees", async (req) => {
    const session = requireAdmin(req, true);
    const body = parseBody(createEmployeeSchema, req.body);
    const employee = createEmployee(db, {
      fullName: body.fullName,
      position: body.position,
      email: body.email,
      telegram: body.telegram,
      legalEntity: body.legalEntity,
      unitId: body.unitId,
      managerId: body.managerId ?? null,
    });
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "employee.create",
      entityType: "employee",
      entityId: employee.id,
      ip: clientIp(req),
      meta: { fields: "fullName,position,email,telegram,legalEntity,unitId,managerId" },
    });
    return employee;
  });

  app.patch("/api/admin/employees/:id", async (req) => {
    const session = requireAdmin(req, true);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор сотрудника");
    const body = parseBody(updateEmployeeSchema, req.body);
    const employee = updateEmployee(db, id, body);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "employee.update",
      entityType: "employee",
      entityId: employee.id,
      ip: clientIp(req),
      meta: { fields: Object.keys(body).join(",") },
    });
    return employee;
  });

  app.delete("/api/admin/employees/:id", async (req) => {
    const session = requireAdmin(req, true);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор сотрудника");
    const removed = deleteEmployee(db, id);
    await removePhotoFiles(config.uploadsPath, [removed.photoId]);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "employee.delete",
      entityType: "employee",
      entityId: id,
      ip: clientIp(req),
    });
    return { ok: true };
  });

  app.post("/api/admin/employees/:id/photo", async (req) => {
    const session = requireAdmin(req, true);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор сотрудника");
    if (!getEmployee(db, id)) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
    const file = await req.file();
    if (!file) throw new HttpError(400, "NO_FILE", "Выберите файл");
    let bytes: Buffer;
    try {
      bytes = await file.toBuffer();
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "FST_REQ_FILE_TOO_LARGE") throw new HttpError(413, "TOO_LARGE", "Файл больше 5 МБ");
      throw err;
    }
    const photoId = await savePhoto(config.uploadsPath, bytes, config.maxUploadBytes);
    let previous: string | null = null;
    try {
      previous = setEmployeePhoto(db, id, photoId);
    } catch (err) {
      await removePhotoFiles(config.uploadsPath, [photoId]);
      throw err;
    }
    await removePhotoFiles(config.uploadsPath, [previous]);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "employee.photo",
      entityType: "employee",
      entityId: id,
      ip: clientIp(req),
    });
    const employee = getEmployee(db, id);
    if (!employee) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
    return employee;
  });

  app.delete("/api/admin/employees/:id/photo", async (req) => {
    const session = requireAdmin(req, true);
    const id = parseUuid((req.params as { id?: string }).id, "Некорректный идентификатор сотрудника");
    const previous = clearEmployeePhoto(db, id);
    await removePhotoFiles(config.uploadsPath, [previous]);
    writeAudit(db, {
      actorId: session.user_id,
      actorLogin: session.login,
      action: "employee.photo_delete",
      entityType: "employee",
      entityId: id,
      ip: clientIp(req),
    });
    const employee = getEmployee(db, id);
    if (!employee) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
    return employee;
  });

  app.post("/api/admin/password", async (req, reply) => {
    const session = requireAdmin(req, true);
    const body = parseBody(passwordChangeSchema, req.body);
    const user = findUserByLogin(db, session.login);
    if (!user) throw new HttpError(401, "UNAUTHORIZED", "Требуется авторизация");
    const currentOk = await verifyPassword(body.currentPassword, user.password_hash);
    if (!currentOk) throw new HttpError(400, "VALIDATION", "Текущий пароль неверный");
    if (body.currentPassword === body.newPassword) {
      throw new HttpError(400, "WEAK_PASSWORD", "Новый пароль совпадает с текущим");
    }
    assertPasswordPolicy(body.newPassword, user.login);
    await updateUserPassword(db, user.id, body.newPassword, config.scrypt);
    deleteOtherSessions(db, user.id, session.id);
    const csrf = rotateCsrf(db, session.id);
    setSessionCookies(reply, config, session.id, csrf);
    writeAudit(db, {
      actorId: user.id,
      actorLogin: user.login,
      action: "auth.password_change",
      entityType: "user",
      entityId: user.id,
      ip: clientIp(req),
    });
    return { ok: true, csrfToken: csrf };
  });

  if (config.serveStatic) {
    app.get("/", (req, reply) => sendStatic(reply, config.staticDir, req.url));
    app.get("/*", (req, reply) => {
      const path = req.url.split("?")[0] ?? "/";
      if (path === "/api" || path.startsWith("/api/")) throw new HttpError(404, "NOT_FOUND", "Не найдено");
      return sendStatic(reply, config.staticDir, req.url);
    });
  }

  app.setNotFoundHandler((req, reply) => {
    reply.code(404).send({ error: "NOT_FOUND", message: "Не найдено" });
  });

  function requireAdmin(req: FastifyRequest, mutate: boolean): SessionRecord {
    const session = readSession(db, readCookie(req, "sid"), config);
    if (!session) throw new HttpError(401, "UNAUTHORIZED", "Требуется авторизация");
    if (mutate) {
      assertSameOrigin(req, config);
      assertSessionCsrf(req, session.csrf_token);
    }
    return session;
  }

  return { app, db, config };
}

function ensureAnonymousCsrf(req: FastifyRequest, reply: FastifyReply, config: AppConfig): string {
  const existing = readCookie(req, "csrf");
  const token = existing && isCsrfToken(existing) ? existing : randomBytes(32).toString("base64url");
  reply.setCookie("csrf", token, cookieOptions(config, sessionMaxAge(config)));
  return token;
}

function setSessionCookies(reply: FastifyReply, config: AppConfig, sid: string, csrf: string): void {
  const maxAge = sessionMaxAge(config);
  reply.setCookie("sid", sid, cookieOptions(config, maxAge));
  reply.setCookie("csrf", csrf, cookieOptions(config, maxAge));
}

function clearAuthCookies(reply: FastifyReply, config: AppConfig): void {
  const options = cookieOptions(config);
  reply.clearCookie("sid", options);
  reply.clearCookie("csrf", options);
}

function readCompanyId(req: FastifyRequest): string | null {
  const query = (req.query ?? {}) as Record<string, unknown>;
  const raw = queryValue(query.companyId);
  if (!raw) return null;
  return parseUuid(raw, "Некорректный идентификатор компании");
}
