import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_SCRYPT } from "../src/server/config.js";
import { fold, toLikePattern } from "../src/server/fold.js";
import { hashPassword, verifyPassword } from "../src/server/passwords.js";
import {
  LOGIN,
  ORIGIN,
  PASSWORD,
  authHeaders,
  cookiesFrom,
  createTestApp,
  destroy,
  fetchCsrf,
  login,
  type TestApp,
} from "./helpers.js";

describe("passwords and search folding", () => {
  it("uses the OWASP scrypt cost by default and verifies a hash", async () => {
    expect(DEFAULT_SCRYPT).toEqual({ N: 131072, r: 8, p: 1 });
    const hash = await hashPassword("Correct-Horse-1", { N: 16384, r: 8, p: 1 });
    expect(hash.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(await verifyPassword("Correct-Horse-1", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
    expect(fold("  Пчёлкин   Артём ")).toBe("пчелкин артем");
    expect(toLikePattern("100%")).toBe("%100!%%");
    expect(toLikePattern("a_b")).toBe("%a!_b%");
  });
});

describe("auth and security headers", () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await destroy(ctx);
  });

  it("sends strict security headers and keeps the org readable without a session", async () => {
    const health = await ctx.app.inject({ method: "GET", url: "/api/health" });
    expect(health.statusCode).toBe(200);
    const csp = String(health.headers["content-security-policy"]);
    const script = csp.split(";").map((part) => part.trim()).find((part) => part.startsWith("script-src"));
    expect(script).toBe("script-src 'self'");
    expect(csp).not.toContain("unsafe-eval");
    expect(health.headers["x-content-type-options"]).toBe("nosniff");
    expect(health.headers["x-frame-options"]).toBe("DENY");
    expect(health.headers["referrer-policy"]).toBe("no-referrer");
    expect(health.headers["x-robots-tag"]).toContain("noindex");

    const org = await ctx.app.inject({ method: "GET", url: "/api/org" });
    expect(org.statusCode).toBe(200);
    expect(org.body).not.toContain("password");
    expect(org.json()).toEqual({ units: [], employees: [] });
  });

  it("rejects admin calls without a session", async () => {
    const routes = [
      { method: "GET" as const, url: "/api/admin/audit" },
      { method: "POST" as const, url: "/api/admin/units" },
      { method: "PATCH" as const, url: "/api/admin/units/00000000-0000-4000-8000-000000000001" },
      { method: "DELETE" as const, url: "/api/admin/employees/00000000-0000-4000-8000-000000000001" },
    ];
    for (const route of routes) {
      const res = await ctx.app.inject({
        method: route.method,
        url: route.url,
        headers: { origin: ORIGIN, "content-type": "application/json" },
        payload: route.method === "GET" ? undefined : {},
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error).toBe("UNAUTHORIZED");
    }
    const forged = await ctx.app.inject({
      method: "GET",
      url: "/api/admin/audit",
      headers: { cookie: "sid=not-a-real-session" },
    });
    expect(forged.statusCode).toBe(401);
  });

  it("logs in, keeps an httpOnly session, and logs out server-side", async () => {
    const isolated = await createTestApp();
    try {
      const session = await login(isolated.app);
      expect(session.status).toBe(200);
      const setCookie = headerText(session.res.headers["set-cookie"]).toLowerCase();
      expect(setCookie).toContain("httponly");
      expect(setCookie).toContain("samesite=lax");
      expect(setCookie).not.toContain("secure");
      expect(JSON.stringify(session.res.json())).not.toContain("scrypt");

      const me = await isolated.app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: session.cookie },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json().user.login).toBe(LOGIN);

      const audit = await isolated.app.inject({
        method: "GET",
        url: "/api/admin/audit",
        headers: { cookie: session.cookie },
      });
      expect(audit.statusCode).toBe(200);

      const logout = await isolated.app.inject({
        method: "POST",
        url: "/api/auth/logout",
        headers: authHeaders(session.cookie, session.csrf),
      });
      expect(logout.statusCode).toBe(200);
      const after = await isolated.app.inject({
        method: "GET",
        url: "/api/admin/audit",
        headers: { cookie: session.cookie },
      });
      expect(after.statusCode).toBe(401);
      const sessions = isolated.db.prepare("SELECT COUNT(*) AS c FROM sessions").get() as { c: number };
      expect(sessions.c).toBe(0);
    } finally {
      await destroy(isolated);
    }
  });

  it("requires origin and csrf on login and on later changes", async () => {
    const csrf = await fetchCsrf(ctx.app);
    const noOrigin = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: {
        host: "localhost:3000",
        cookie: csrf.cookie,
        "x-csrf-token": csrf.token,
        "content-type": "application/json",
      },
      payload: { login: LOGIN, password: PASSWORD },
    });
    expect(noOrigin.statusCode).toBe(403);

    const badOrigin = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: {
        origin: "https://evil.example",
        host: "localhost:3000",
        cookie: csrf.cookie,
        "x-csrf-token": csrf.token,
        "content-type": "application/json",
      },
      payload: { login: LOGIN, password: PASSWORD },
    });
    expect(badOrigin.statusCode).toBe(403);

    const referer = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: {
        referer: `${ORIGIN}/admin`,
        host: "localhost:3000",
        cookie: csrf.cookie,
        "x-csrf-token": csrf.token,
        "content-type": "application/json",
      },
      payload: { login: LOGIN, password: PASSWORD },
    });
    expect(referer.statusCode).toBe(200);
    const session = {
      cookie: cookiesFrom(referer, csrf.cookie),
      csrf: (referer.json() as { csrfToken: string }).csrfToken,
    };

    const missing = await ctx.app.inject({
      method: "POST",
      url: "/api/admin/units",
      headers: {
        origin: ORIGIN,
        host: "localhost:3000",
        cookie: session.cookie,
        "content-type": "application/json",
      },
      payload: { type: "company", name: "Без токена", parentId: null },
    });
    expect(missing.statusCode).toBe(403);
    expect(missing.json().error).toBe("CSRF");

    const evil = await ctx.app.inject({
      method: "POST",
      url: "/api/admin/units",
      headers: authHeaders(session.cookie, session.csrf, { origin: "https://evil.example" }),
      payload: { type: "company", name: "Чужой origin", parentId: null },
    });
    expect(evil.statusCode).toBe(403);

    const staleHeader = csrf.token;
    const stale = await ctx.app.inject({
      method: "POST",
      url: "/api/admin/units",
      headers: authHeaders(session.cookie, staleHeader),
      payload: { type: "company", name: "Старый токен", parentId: null },
    });
    expect(stale.statusCode).toBe(403);
  });

  it("rate-limits login and does not store the password in the audit log", async () => {
    const isolated = await createTestApp({ loginMaxAttempts: 3, loginMaxPerLogin: 20 });
    try {
      const csrf = await fetchCsrf(isolated.app);
      const wrong = "Wrong-Password-9";
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const res = await isolated.app.inject({
          method: "POST",
          url: "/api/auth/login",
          headers: {
            origin: ORIGIN,
            host: "localhost:3000",
            cookie: csrf.cookie,
            "x-csrf-token": csrf.token,
            "content-type": "application/json",
          },
          payload: { login: LOGIN, password: wrong },
        });
        expect(res.statusCode).toBe(401);
      }
      const blocked = await isolated.app.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: {
          origin: ORIGIN,
          host: "localhost:3000",
          cookie: csrf.cookie,
          "x-csrf-token": csrf.token,
          "content-type": "application/json",
        },
        payload: { login: LOGIN, password: wrong },
      });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers["retry-after"]).toBeTruthy();
      expect(blocked.json().error).toBe("RATE_LIMITED");
      const blob = JSON.stringify(isolated.db.prepare("SELECT action, meta, actor_login FROM audit_logs").all());
      expect(blob).not.toContain(wrong);
      expect(blob).not.toContain("scrypt");
      expect(blob).toContain("auth.login.rate_limited");
    } finally {
      await destroy(isolated);
    }
  });

  it("expires sessions and sets the Secure flag in production cookie mode", async () => {
    const expired = await createTestApp({ sessionTtlMs: 0, sessionAbsoluteMs: 60_000 });
    try {
      const session = await login(expired.app);
      expect(session.status).toBe(200);
      const audit = await expired.app.inject({
        method: "GET",
        url: "/api/admin/audit",
        headers: { cookie: session.cookie },
      });
      expect(audit.statusCode).toBe(401);
    } finally {
      await destroy(expired);
    }

    const secure = await createTestApp({ cookieSecure: true });
    try {
      const session = await login(secure.app);
      expect(session.status).toBe(200);
      expect(headerText(session.res.headers["set-cookie"])).toContain("Secure");
    } finally {
      await destroy(secure);
    }
  });

  it("serves the built interface instead of an empty document", async () => {
    const hosted = await createTestApp({}, false);
    const root = join(hosted.dir, "public");
    await mkdir(join(root, "assets"), { recursive: true });
    await writeFile(join(root, "index.html"), "<!doctype html><title>Оргструктура</title>", "utf8");
    await writeFile(join(root, "assets", "app.js"), "console.log('ok')", "utf8");
    await hosted.app.close();
    hosted.db.close();
    const again = await createTestApp({
      databasePath: join(hosted.dir, "test.db"),
      uploadsPath: join(hosted.dir, "uploads"),
      serveStatic: true,
      staticDir: root,
    }, false);
    try {
      const page = await again.app.inject({ method: "GET", url: "/" });
      expect(page.statusCode).toBe(200);
      expect(String(page.headers["content-type"])).toContain("text/html");
      expect(page.body).toContain("Оргструктура");
      const asset = await again.app.inject({ method: "GET", url: "/assets/app.js" });
      expect(asset.statusCode).toBe(200);
      expect(asset.body).toContain("console.log");
      const health = await again.app.inject({ method: "GET", url: "/api/health" });
      expect(health.statusCode).toBe(200);
      const missing = await again.app.inject({ method: "GET", url: "/api/missing" });
      expect(missing.statusCode).toBe(404);
      expect(missing.json().error).toBe("NOT_FOUND");
    } finally {
      await destroy(again);
      await rm(hosted.dir, { recursive: true, force: true });
    }
  });
});

function headerText(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.join("\n");
  return value ?? "";
}
