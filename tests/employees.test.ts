import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EmployeeDTO } from "../src/shared/types.js";
import {
  authHeaders,
  createEmployee,
  createTestApp,
  createUnit,
  destroy,
  login,
  postJson,
  type TestApp,
} from "./helpers.js";

describe("employee CRUD", () => {
  let ctx: TestApp;
  let cookie = "";
  let csrf = "";
  let teamId = "";

  beforeAll(async () => {
    ctx = await createTestApp();
    const session = await login(ctx.app);
    cookie = session.cookie;
    csrf = session.csrf;
    const company = await createUnit(ctx.app, cookie, csrf, "company", "Альфа", null);
    const department = await createUnit(ctx.app, cookie, csrf, "department", "Департамент", company.id);
    const division = await createUnit(ctx.app, cookie, csrf, "division", "Отдел", department.id);
    const team = await createUnit(ctx.app, cookie, csrf, "team", "Команда", division.id);
    teamId = team.id;
  });

  afterAll(async () => {
    await destroy(ctx);
  });

  it("creates, updates, rejects manager cycles, and deletes", async () => {
    const denied = await ctx.app.inject({
      method: "POST",
      url: "/api/admin/employees",
      headers: { "content-type": "application/json" },
      payload: {
        fullName: "Без сессии",
        legalEntity: "ООО «Альфа»",
        unitId: teamId,
      },
    });
    expect(denied.statusCode).toBe(401);

    const lead = await createEmployee(ctx.app, cookie, csrf, {
      fullName: "Орлов Николай Сергеевич",
      position: "Руководитель",
      legalEntity: "ООО «Альфа»",
      unitId: teamId,
    });
    const person = await createEmployee(ctx.app, cookie, csrf, {
      fullName: "Пчёлкин Артём Олегович",
      position: "Инженер",
      legalEntity: "ООО «Кадровый резерв»",
      unitId: teamId,
      managerId: lead.id,
    });

    const card = await ctx.app.inject({ method: "GET", url: `/api/employees/${person.id}` });
    expect(card.statusCode).toBe(200);
    const body = card.json() as EmployeeDTO;
    expect(body.fullName).toBe("Пчёлкин Артём Олегович");
    expect(body.managerName).toBe("Орлов Николай Сергеевич");
    expect(body.team).toBe("Команда");
    expect(body.division).toBe("Отдел");
    expect(body.department).toBe("Департамент");
    expect(body.company).toBe("Альфа");
    expect(body.legalEntity).toBe("ООО «Кадровый резерв»");
    expect(body.email).toBeNull();
    expect(body.telegram).toBeNull();
    expect(body.skills).toEqual([]);
    expect(card.body).not.toContain("name_folded");
    expect(card.body).not.toContain("email_folded");

    const self = await postJson(
      ctx.app,
      `/api/admin/employees/${lead.id}`,
      cookie,
      csrf,
      { managerId: lead.id },
      "PATCH",
    );
    expect(self.status).toBe(400);

    const cycle = await postJson(
      ctx.app,
      `/api/admin/employees/${lead.id}`,
      cookie,
      csrf,
      { managerId: person.id },
      "PATCH",
    );
    expect(cycle.status).toBe(400);

    const updated = await postJson<EmployeeDTO>(
      ctx.app,
      `/api/admin/employees/${person.id}`,
      cookie,
      csrf,
      { position: "Старший инженер", legalEntity: "ООО «Альфа»" },
      "PATCH",
    );
    expect(updated.status).toBe(200);
    expect(updated.body.position).toBe("Старший инженер");
    expect(updated.body.legalEntity).toBe("ООО «Альфа»");
    expect(updated.body.managerId).toBe(lead.id);

    const removed = await ctx.app.inject({
      method: "DELETE",
      url: `/api/admin/employees/${person.id}`,
      headers: authHeaders(cookie, csrf),
      payload: {},
    });
    expect(removed.statusCode).toBe(200);
    const missing = await ctx.app.inject({ method: "GET", url: `/api/employees/${person.id}` });
    expect(missing.statusCode).toBe(404);

    const audit = JSON.stringify(ctx.db.prepare("SELECT action, meta FROM audit_logs").all());
    expect(audit).toContain("employee.create");
    expect(audit).toContain("employee.delete");
    expect(audit).not.toContain("Пчёлкин");
    expect(audit).not.toContain(lead.fullName);
  });

  it("normalizes email and telegram and rejects unsafe values", async () => {
    const created = await createEmployee(ctx.app, cookie, csrf, {
      fullName: "Иванов Пётр Сергеевич",
      legalEntity: "ООО «Альфа»",
      unitId: teamId,
      email: "  User.Name@Example.com ",
      telegram: "https://t.me/Ivan_Petrov",
    });
    expect(created.email).toBe("user.name@example.com");
    expect(created.telegram).toBe("ivan_petrov");

    const scriptMail = await postJson(ctx.app, `/api/admin/employees/${created.id}`, cookie, csrf, { email: "javascript:alert(1)" }, "PATCH");
    expect(scriptMail.status).toBe(400);
    const scriptTelegram = await postJson(
      ctx.app,
      `/api/admin/employees/${created.id}`,
      cookie,
      csrf,
      { telegram: "javascript:alert(1)" },
      "PATCH",
    );
    expect(scriptTelegram.status).toBe(400);
    const foreignLink = await postJson(
      ctx.app,
      `/api/admin/employees/${created.id}`,
      cookie,
      csrf,
      { telegram: "https://evil.example/phish" },
      "PATCH",
    );
    expect(foreignLink.status).toBe(400);

    const cleared = await postJson<EmployeeDTO>(
      ctx.app,
      `/api/admin/employees/${created.id}`,
      cookie,
      csrf,
      { email: "   ", telegram: null },
      "PATCH",
    );
    expect(cleared.status).toBe(200);
    expect(cleared.body.email).toBeNull();
    expect(cleared.body.telegram).toBeNull();

    const audit = JSON.stringify(ctx.db.prepare("SELECT meta FROM audit_logs").all());
    expect(audit).not.toContain("user.name@example.com");
    expect(audit).not.toContain("ivan_petrov");
  });
});
