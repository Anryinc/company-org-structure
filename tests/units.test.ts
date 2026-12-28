import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OrgResponse, UnitDTO } from "../src/shared/types.js";
import { authHeaders, createTestApp, createUnit, destroy, login, postJson, type TestApp } from "./helpers.js";

describe("structure block CRUD", () => {
  let ctx: TestApp;
  let cookie = "";
  let csrf = "";

  beforeAll(async () => {
    ctx = await createTestApp();
    const session = await login(ctx.app);
    cookie = session.cookie;
    csrf = session.csrf;
  });

  afterAll(async () => {
    await destroy(ctx);
  });

  it("creates, renames, reparents, and deletes with confirmation", async () => {
    const denied = await ctx.app.inject({
      method: "POST",
      url: "/api/admin/units",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      payload: { type: "company", name: "Скрытая", parentId: null },
    });
    expect(denied.statusCode).toBe(401);

    const alpha = await createUnit(ctx.app, cookie, csrf, "company", "Альфа", null);
    const beta = await createUnit(ctx.app, cookie, csrf, "company", "Бета", null);
    const department = await createUnit(ctx.app, cookie, csrf, "department", "Департамент связи", alpha.id);
    const division = await createUnit(ctx.app, cookie, csrf, "division", "Отдел радио", department.id);
    const team = await createUnit(ctx.app, cookie, csrf, "team", "Команда эфира", division.id);

    const badNest = await postJson(ctx.app, `/api/admin/units/${team.id}`, cookie, csrf, { parentId: alpha.id }, "PATCH");
    expect(badNest.status).toBe(400);

    const renamed = await postJson<UnitDTO>(
      ctx.app,
      `/api/admin/units/${team.id}`,
      cookie,
      csrf,
      { name: "Команда эфира плюс" },
      "PATCH",
    );
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe("Команда эфира плюс");

    const moved = await postJson<UnitDTO>(
      ctx.app,
      `/api/admin/units/${department.id}`,
      cookie,
      csrf,
      { parentId: beta.id },
      "PATCH",
    );
    expect(moved.status).toBe(200);
    expect(moved.body.parentId).toBe(beta.id);

    const org = await ctx.app.inject({ method: "GET", url: `/api/org?companyId=${beta.id}` });
    const tree = org.json() as OrgResponse;
    expect(tree.units.map((unit) => unit.id).sort()).toEqual([beta.id, department.id, division.id, team.id].sort());

    const blocked = await ctx.app.inject({
      method: "DELETE",
      url: `/api/admin/units/${beta.id}`,
      headers: authHeaders(cookie, csrf),
      payload: {},
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toBe("CONFIRM_REQUIRED");
    expect(blocked.json().details.counts.units).toBeGreaterThan(0);

    const removed = await ctx.app.inject({
      method: "DELETE",
      url: `/api/admin/units/${beta.id}`,
      headers: authHeaders(cookie, csrf),
      payload: { confirm: true },
    });
    expect(removed.statusCode).toBe(200);

    const after = await ctx.app.inject({ method: "GET", url: "/api/org" });
    const left = after.json() as OrgResponse;
    expect(left.units.map((unit) => unit.id)).toEqual([alpha.id]);

    const leaf = await createUnit(ctx.app, cookie, csrf, "department", "Пустой департамент", alpha.id);
    const quiet = await ctx.app.inject({
      method: "DELETE",
      url: `/api/admin/units/${leaf.id}`,
      headers: authHeaders(cookie, csrf),
      payload: {},
    });
    expect(quiet.statusCode).toBe(200);

    const blob = JSON.stringify(ctx.db.prepare("SELECT action, meta FROM audit_logs").all());
    expect(blob).toContain("unit.create");
    expect(blob).toContain("unit.delete");
    expect(blob).not.toContain("Correct-Horse-1");
  });
});
