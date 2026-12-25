import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EmployeeDTO } from "../src/shared/types.js";
import {
  ORIGIN,
  authHeaders,
  createEmployee,
  createTestApp,
  createUnit,
  destroy,
  fetchCsrf,
  login,
  type TestApp,
} from "./helpers.js";

describe("employee skills", () => {
  let ctx: TestApp;
  let employeeId = "";
  let cookie = "";
  let csrf = "";

  beforeAll(async () => {
    ctx = await createTestApp({ skillMaxAttempts: 40 });
    const session = await login(ctx.app);
    cookie = session.cookie;
    csrf = session.csrf;
    const company = await createUnit(ctx.app, cookie, csrf, "company", "Альфа", null);
    const department = await createUnit(ctx.app, cookie, csrf, "department", "Департамент", company.id);
    const division = await createUnit(ctx.app, cookie, csrf, "division", "Отдел", department.id);
    const team = await createUnit(ctx.app, cookie, csrf, "team", "Команда", division.id);
    const person = await createEmployee(ctx.app, cookie, csrf, {
      fullName: "Орлов Николай Сергеевич",
      legalEntity: "ООО «Альфа»",
      unitId: team.id,
    });
    employeeId = person.id;
  });

  afterAll(async () => {
    await destroy(ctx);
  });

  async function viewerPost(label: string, app = ctx.app) {
    const token = await fetchCsrf(app);
    return app.inject({
      method: "POST",
      url: `/api/employees/${employeeId}/skills`,
      headers: {
        origin: ORIGIN,
        host: "localhost:3000",
        cookie: token.cookie,
        "x-csrf-token": token.token,
        "content-type": "application/json",
      },
      payload: { label },
    });
  }

  it("lets a viewer add a skill and rejects duplicates, bad labels, and the cap", async () => {
    const added = await viewerPost("  Ceph   Storage  ");
    expect(added.statusCode).toBe(200);
    expect((added.json() as EmployeeDTO).skills.map((skill) => skill.label)).toContain("Ceph Storage");

    const duplicate = await viewerPost("ceph storage");
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error).toBe("DUPLICATE");

    const control = await viewerPost("навык\nвторой");
    expect(control.statusCode).toBe(400);

    const tooLong = await viewerPost("я".repeat(51));
    expect(tooLong.statusCode).toBe(400);

    for (let index = 0; index < 29; index += 1) {
      const res = await viewerPost(`навык ${index}`);
      expect(res.statusCode).toBe(200);
    }
    const capped = await viewerPost("лишний");
    expect(capped.statusCode).toBe(409);
    expect(capped.json().error).toBe("SKILL_LIMIT");

    const card = await ctx.app.inject({ method: "GET", url: `/api/employees/${employeeId}` });
    expect((card.json() as EmployeeDTO).skills).toHaveLength(30);
    expect(card.body).not.toContain("label_folded");
  });

  it("rejects viewer deletion and lets an admin edit and delete with CSRF", async () => {
    const card = await ctx.app.inject({ method: "GET", url: `/api/employees/${employeeId}` });
    const skill = (card.json() as EmployeeDTO).skills.find((item) => item.label === "Ceph Storage");
    expect(skill).toBeTruthy();

    const anonymous = await ctx.app.inject({
      method: "DELETE",
      url: `/api/employees/${employeeId}/skills/${skill!.id}`,
      headers: { "content-type": "application/json" },
      payload: {},
    });
    expect(anonymous.statusCode).toBe(401);

    const noCsrf = await ctx.app.inject({
      method: "DELETE",
      url: `/api/employees/${employeeId}/skills/${skill!.id}`,
      headers: { origin: ORIGIN, host: "localhost:3000", cookie, "content-type": "application/json" },
      payload: {},
    });
    expect(noCsrf.statusCode).toBe(403);

    const renamed = await ctx.app.inject({
      method: "PATCH",
      url: `/api/employees/${employeeId}/skills/${skill!.id}`,
      headers: authHeaders(cookie, csrf),
      payload: { label: "Ceph Storage" },
    });
    expect(renamed.statusCode).toBe(200);
    expect((renamed.json() as EmployeeDTO).skills.some((item) => item.label === "Ceph Storage")).toBe(true);

    const removed = await ctx.app.inject({
      method: "DELETE",
      url: `/api/employees/${employeeId}/skills/${skill!.id}`,
      headers: authHeaders(cookie, csrf),
      payload: {},
    });
    expect(removed.statusCode).toBe(200);
    expect((removed.json() as EmployeeDTO).skills.some((item) => item.id === skill!.id)).toBe(false);

    const audit = JSON.stringify(ctx.db.prepare("SELECT action, meta FROM audit_logs").all());
    expect(audit).toContain("skill.add");
    expect(audit).toContain("skill.update");
    expect(audit).toContain("skill.delete");
  });

  it("rate-limits public skill additions per IP", async () => {
    const limited = await createTestApp({ skillMaxAttempts: 3, skillWindowMs: 15 * 60 * 1000 });
    try {
      const session = await login(limited.app);
      const company = await createUnit(limited.app, session.cookie, session.csrf, "company", "Бета", null);
      const department = await createUnit(limited.app, session.cookie, session.csrf, "department", "Департамент", company.id);
      const division = await createUnit(limited.app, session.cookie, session.csrf, "division", "Отдел", department.id);
      const team = await createUnit(limited.app, session.cookie, session.csrf, "team", "Команда", division.id);
      const person = await createEmployee(limited.app, session.cookie, session.csrf, {
        fullName: "Смирнов Алексей Петрович",
        legalEntity: "ООО «Бета»",
        unitId: team.id,
      });
      const token = await fetchCsrf(limited.app);
      for (let index = 0; index < 3; index += 1) {
        const res = await limited.app.inject({
          method: "POST",
          url: `/api/employees/${person.id}/skills`,
          headers: {
            origin: ORIGIN,
            host: "localhost:3000",
            cookie: token.cookie,
            "x-csrf-token": token.token,
            "content-type": "application/json",
          },
          payload: { label: `навык ${index}` },
        });
        expect(res.statusCode).toBe(200);
      }
      const blocked = await limited.app.inject({
        method: "POST",
        url: `/api/employees/${person.id}/skills`,
        headers: {
          origin: ORIGIN,
          host: "localhost:3000",
          cookie: token.cookie,
          "x-csrf-token": token.token,
          "content-type": "application/json",
        },
        payload: { label: "ещё один" },
      });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers["retry-after"]).toBeTruthy();
    } finally {
      await destroy(limited);
    }
  });
});
