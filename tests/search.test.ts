import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EmployeeDTO, OrgResponse, SearchResponse } from "../src/shared/types.js";
import { createEmployee, createTestApp, createUnit, destroy, fetchCsrf, login, type TestApp } from "./helpers.js";

describe("search and company filter", () => {
  let ctx: TestApp;
  let alphaId = "";
  let betaId = "";
  let pchelkinId = "";

  beforeAll(async () => {
    ctx = await createTestApp();
    const session = await login(ctx.app);
    const { cookie, csrf } = session;
    const alpha = await createUnit(ctx.app, cookie, csrf, "company", "Компания Альфа", null);
    const dept = await createUnit(ctx.app, cookie, csrf, "department", "Департамент связи", alpha.id);
    const division = await createUnit(ctx.app, cookie, csrf, "division", "Отдел радио", dept.id);
    const team = await createUnit(ctx.app, cookie, csrf, "team", "Команда эфира", division.id);
    const lead = await createEmployee(ctx.app, cookie, csrf, {
      fullName: "Орлов Николай Сергеевич",
      position: "Генеральный директор",
      legalEntity: "Компания Альфа",
      unitId: team.id,
    });
    const person = await createEmployee(ctx.app, cookie, csrf, {
      fullName: "Пчёлкин Артём Олегович",
      position: "Инженер-программист",
      legalEntity: "ООО «Кадровый резерв»",
      email: "A.Pchelkin@Severnaya.example",
      telegram: "@artem_pchelkin",
      unitId: team.id,
      managerId: lead.id,
    });
    const beta = await createUnit(ctx.app, cookie, csrf, "company", "Компания Бета", null);
    const sales = await createUnit(ctx.app, cookie, csrf, "department", "Департамент продаж", beta.id);
    const clients = await createUnit(ctx.app, cookie, csrf, "division", "Отдел клиентов", sales.id);
    const deals = await createUnit(ctx.app, cookie, csrf, "team", "Команда сделок", clients.id);
    await createEmployee(ctx.app, cookie, csrf, {
      fullName: "Смирнов Алексей Петрович",
      position: "Аналитик",
      legalEntity: "Компания Бета",
      unitId: deals.id,
    });
    alphaId = alpha.id;
    betaId = beta.id;
    pchelkinId = person.id;
    const token = await fetchCsrf(ctx.app);
    const skilled = await ctx.app.inject({
      method: "POST",
      url: `/api/employees/${person.id}/skills`,
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
        cookie: token.cookie,
        "x-csrf-token": token.token,
        "content-type": "application/json",
      },
      payload: { label: "Ceph" },
    });
    if (skilled.statusCode !== 200) throw new Error(skilled.body);
    const hired = await ctx.app.inject({
      method: "POST",
      url: `/api/employees/${person.id}/skills`,
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
        cookie: token.cookie,
        "x-csrf-token": token.token,
        "content-type": "application/json",
      },
      payload: { label: "найм" },
    });
    if (hired.statusCode !== 200) throw new Error(hired.body);
  });

  afterAll(async () => {
    await destroy(ctx);
  });

  it("finds employees by every card field and folds yo", async () => {
    const queries = [
      "пчелкин",
      "ПЧЁЛКИН",
      "инженер-программист",
      "орлов",
      "эфира",
      "радио",
      "связи",
      "альфа",
      "кадровый резерв",
      "a.pchelkin@severnaya.example",
      "@artem_pchelkin",
      "artem_pchelkin",
    ];
    for (const q of queries) {
      const res = await ctx.app.inject({ method: "GET", url: `/api/search?q=${encodeURIComponent(q)}` });
      expect(res.statusCode).toBe(200);
      const ids = (res.json() as SearchResponse).results.map((item) => item.id);
      expect(ids, q).toContain(pchelkinId);
    }
  });

  it("returns the normalized contact fields", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/search?q=artem_pchelkin" });
    const person = (res.json() as SearchResponse).results.find((item) => item.id === pchelkinId);
    expect(person?.email).toBe("a.pchelkin@severnaya.example");
    expect(person?.telegram).toBe("artem_pchelkin");
    expect(res.body).not.toContain("email_folded");
  });

  it("does not treat LIKE wildcards as operators", async () => {
    for (const q of ["%", "' OR 1=1 --"]) {
      const res = await ctx.app.inject({ method: "GET", url: `/api/search?q=${encodeURIComponent(q)}` });
      expect(res.statusCode).toBe(200);
      expect((res.json() as SearchResponse).results).toEqual([]);
    }
    const literal = await ctx.app.inject({ method: "GET", url: `/api/search?q=${encodeURIComponent("_")}` });
    const ids = (literal.json() as SearchResponse).results.map((item) => item.id);
    expect(ids).toEqual([pchelkinId]);
  });

  it("searches base fields or skills, but not both at once", async () => {
    const byName = await ctx.app.inject({ method: "GET", url: `/api/search?q=${encodeURIComponent("пчелкин")}` });
    expect((byName.json() as SearchResponse).results.map((item) => item.id)).toContain(pchelkinId);

    const skillAsName = await ctx.app.inject({ method: "GET", url: "/api/search?q=ceph" });
    expect((skillAsName.json() as SearchResponse).results.map((item) => item.id)).not.toContain(pchelkinId);

    const bySkill = await ctx.app.inject({ method: "GET", url: "/api/search?q=ceph&skills=1" });
    const hit = (bySkill.json() as SearchResponse).results.find((item) => item.id === pchelkinId);
    expect(hit?.matchedSkills).toEqual(["Ceph"]);

    const nameAsSkill = await ctx.app.inject({
      method: "GET",
      url: `/api/search?q=${encodeURIComponent("пчелкин")}&skills=1`,
    });
    expect((nameAsSkill.json() as SearchResponse).results).toEqual([]);

    const otherCompany = await ctx.app.inject({
      method: "GET",
      url: `/api/search?q=ceph&skills=1&companyId=${betaId}`,
    });
    expect((otherCompany.json() as SearchResponse).results).toEqual([]);

    const sameCompany = await ctx.app.inject({
      method: "GET",
      url: `/api/search?q=${encodeURIComponent("найм")}&skills=1&companyId=${alphaId}`,
    });
    const hiredHit = (sameCompany.json() as SearchResponse).results.find((item) => item.id === pchelkinId);
    expect(hiredHit?.matchedSkills).toEqual(["найм"]);
  });

  it("filters the tree and search by company", async () => {
    const org = await ctx.app.inject({ method: "GET", url: `/api/org?companyId=${betaId}` });
    const tree = org.json() as OrgResponse;
    expect(tree.units.every((unit) => unit.id === betaId || unit.parentId !== null)).toBe(true);
    expect(tree.employees.map((employee) => employee.fullName)).toEqual(["Смирнов Алексей Петрович"]);
    expect(tree.units.some((unit) => unit.name === "Компания Альфа")).toBe(false);

    const search = await ctx.app.inject({
      method: "GET",
      url: `/api/search?q=${encodeURIComponent("пчелкин")}&companyId=${betaId}`,
    });
    expect((search.json() as SearchResponse).results).toEqual([]);

    const alpha = await ctx.app.inject({
      method: "GET",
      url: `/api/search?q=${encodeURIComponent("резерв")}&companyId=${alphaId}`,
    });
    const found = (alpha.json() as SearchResponse).results;
    expect(found).toHaveLength(1);
    expect(found[0]?.companyId).toBe(alphaId);

    const missing = await ctx.app.inject({
      method: "GET",
      url: "/api/org?companyId=00000000-0000-4000-8000-000000000099",
    });
    expect(missing.statusCode).toBe(404);
    const bad = await ctx.app.inject({ method: "GET", url: "/api/search?q=а&companyId=not-a-uuid" });
    expect(bad.statusCode).toBe(400);
  });

  it("returns the focused employee card from search", async () => {
    const res = await ctx.app.inject({ method: "GET", url: `/api/search?q=${encodeURIComponent("Артём")}` });
    const employee = (res.json() as SearchResponse).results[0] as EmployeeDTO;
    expect(employee.managerName).toBe("Орлов Николай Сергеевич");
    expect(employee.department).toBe("Департамент связи");
  });
});
