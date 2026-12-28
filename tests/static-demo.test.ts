import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../src/client/api.js";
import { bindDemoStore, demoApi } from "../src/client/demo/api.js";
import { createDemoStore } from "../src/client/demo/store.js";
import { memoryStorage } from "../src/client/demo/storage.js";
import type { EmployeeDTO, OrgResponse, SearchResponse, SessionResponse, UnitDTO } from "../src/shared/types.js";

describe("static demo store", () => {
  beforeEach(() => {
    bindDemoStore(createDemoStore(memoryStorage()));
  });

  it("loads the same synthetic companies, people and skills as the server seed", async () => {
    const org = await demoApi<OrgResponse>("/api/org");
    const companies = org.units.filter((unit) => unit.type === "company").map((unit) => unit.name);
    expect(companies).toEqual(["ООО «Северная звезда»", "АО «Полюс Консалтинг»"]);
    expect(org.units.some((unit) => unit.name === "Департамент разработки")).toBe(true);
    expect(org.units.some((unit) => unit.name === "Команда интерфейсов")).toBe(true);
    expect(org.employees).toHaveLength(18);
    const kim = org.employees.find((employee) => employee.fullName === "Ким Андрей Павлович");
    expect(kim?.skills.map((skill) => skill.label).sort()).toEqual(["Ceph", "Kubernetes"]);
    expect(kim?.telegram).toBe("a_kim");
    expect(kim?.email).toBe("a.kim@severnaya.example");
    expect(kim?.company).toBe("ООО «Северная звезда»");
    expect(kim?.managerName).toBe("Белова Марина Игоревна");
    const pchelkin = org.employees.find((employee) => employee.fullName === "Пчёлкин Артём Олегович");
    expect(pchelkin?.legalEntity).toBe("ООО «Северная звезда»");
  });

  it("adds a skill, folds spaces and rejects duplicates and the 30-skill cap", async () => {
    const org = await demoApi<OrgResponse>("/api/org");
    const lebedev = org.employees.find((employee) => employee.fullName === "Лебедев Сергей Игоревич")!;
    const added = await demoApi<EmployeeDTO>(`/api/employees/${lebedev.id}/skills`, {
      method: "POST",
      body: JSON.stringify({ label: "  Ручное   тестирование  " }),
    });
    expect(added.skills.map((skill) => skill.label)).toContain("Ручное тестирование");

    await expect(
      demoApi(`/api/employees/${lebedev.id}/skills`, {
        method: "POST",
        body: JSON.stringify({ label: "тестирование" }),
      }),
    ).rejects.toMatchObject({ status: 409, code: "DUPLICATE" });

    await expect(
      demoApi(`/api/employees/${lebedev.id}/skills`, {
        method: "POST",
        body: JSON.stringify({ label: "ТЕСТИРОВАНИЕ" }),
      }),
    ).rejects.toBeInstanceOf(ApiError);

    const current = await demoApi<EmployeeDTO>(`/api/employees/${lebedev.id}`);
    for (let i = current.skills.length; i < 30; i += 1) {
      await demoApi(`/api/employees/${lebedev.id}/skills`, {
        method: "POST",
        body: JSON.stringify({ label: `навык-${i}` }),
      });
    }
    await expect(
      demoApi(`/api/employees/${lebedev.id}/skills`, {
        method: "POST",
        body: JSON.stringify({ label: "ещё один" }),
      }),
    ).rejects.toMatchObject({ status: 409, code: "SKILL_LIMIT" });
  });

  it("searches base fields, skills and respects the company filter", async () => {
    const org = await demoApi<OrgResponse>("/api/org");
    const north = org.units.find((unit) => unit.name === "ООО «Северная звезда»")!;
    const pole = org.units.find((unit) => unit.name === "АО «Полюс Консалтинг»")!;

    const byName = await demoApi<SearchResponse>("/api/search?q=Пчёлкин");
    expect(byName.results.map((item) => item.fullName)).toEqual(["Пчёлкин Артём Олегович"]);

    const byEmail = await demoApi<SearchResponse>("/api/search?q=a.pchelkin@severnaya.example");
    expect(byEmail.results).toHaveLength(1);

    const skills = await demoApi<SearchResponse>("/api/search?q=Ceph&skills=1");
    expect(skills.results.map((item) => item.fullName).sort()).toEqual([
      "Егоров Павел Андреевич",
      "Ким Андрей Павлович",
      "Пчёлкин Артём Олегович",
    ]);
    expect(skills.results.every((item) => item.matchedSkills.includes("Ceph"))).toBe(true);

    const northSkills = await demoApi<SearchResponse>(`/api/search?q=Ceph&skills=1&companyId=${north.id}`);
    expect(northSkills.results).toHaveLength(3);

    const poleSkills = await demoApi<SearchResponse>(`/api/search?q=Ceph&skills=1&companyId=${pole.id}`);
    expect(poleSkills.results).toHaveLength(0);

    const polePeople = await demoApi<SearchResponse>(`/api/search?q=директор&companyId=${pole.id}`);
    expect(polePeople.results.every((item) => item.companyId === pole.id)).toBe(true);
    expect(polePeople.results.some((item) => item.fullName === "Смирнов Алексей Петрович")).toBe(true);
  });

  it("lets a demo administrator create, edit and delete units and employees, then reset", async () => {
    await expect(
      demoApi("/api/admin/units", {
        method: "POST",
        body: JSON.stringify({ type: "company", name: "ООО «Тест»", parentId: null }),
      }),
    ).rejects.toMatchObject({ status: 401 });

    const session = await demoApi<SessionResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ login: "демо", password: "demo" }),
    });
    expect(session.user?.login).toBe("демо");

    const company = await demoApi<UnitDTO>("/api/admin/units", {
      method: "POST",
      body: JSON.stringify({ type: "company", name: "ООО «Тестовая компания»", parentId: null }),
    });
    const department = await demoApi<UnitDTO>("/api/admin/units", {
      method: "POST",
      body: JSON.stringify({ type: "department", name: "Департамент проверки", parentId: company.id }),
    });
    const division = await demoApi<UnitDTO>("/api/admin/units", {
      method: "POST",
      body: JSON.stringify({ type: "division", name: "Отдел проверки", parentId: department.id }),
    });
    const team = await demoApi<UnitDTO>("/api/admin/units", {
      method: "POST",
      body: JSON.stringify({ type: "team", name: "Команда проверки", parentId: division.id }),
    });
    const created = await demoApi<EmployeeDTO>("/api/admin/employees", {
      method: "POST",
      body: JSON.stringify({
        fullName: "Тестов Иван Иванович",
        position: "Инженер",
        legalEntity: "ООО «Тестовая компания»",
        unitId: team.id,
        email: "ivan.testov@example.com",
        telegram: "@ivan_testov",
      }),
    });
    expect(created.telegram).toBe("ivan_testov");

    const renamed = await demoApi<UnitDTO>(`/api/admin/units/${team.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "Команда проверки 2" }),
    });
    expect(renamed.name).toBe("Команда проверки 2");

    const updated = await demoApi<EmployeeDTO>(`/api/admin/employees/${created.id}`, {
      method: "PATCH",
      body: JSON.stringify({ position: "Ведущий инженер" }),
    });
    expect(updated.position).toBe("Ведущий инженер");
    expect(updated.team).toBe("Команда проверки 2");

    const skill = await demoApi<EmployeeDTO>(`/api/employees/${created.id}/skills`, {
      method: "POST",
      body: JSON.stringify({ label: "проверка" }),
    });
    const skillId = skill.skills[0]!.id;
    const edited = await demoApi<EmployeeDTO>(`/api/employees/${created.id}/skills/${skillId}`, {
      method: "PATCH",
      body: JSON.stringify({ label: "проверка API" }),
    });
    expect(edited.skills[0]?.label).toBe("проверка API");

    await demoApi(`/api/admin/employees/${created.id}`, { method: "DELETE", body: JSON.stringify({}) });
    await demoApi(`/api/admin/units/${company.id}`, { method: "DELETE", body: JSON.stringify({ confirm: true }) });

    const afterDelete = await demoApi<OrgResponse>("/api/org");
    expect(afterDelete.units.some((unit) => unit.id === company.id)).toBe(false);
    expect(afterDelete.employees.some((employee) => employee.id === created.id)).toBe(false);

    await demoApi("/api/demo/reset", { method: "POST", body: JSON.stringify({}) });
    const restored = await demoApi<OrgResponse>("/api/org");
    expect(restored.employees).toHaveLength(18);
    expect(restored.units.filter((unit) => unit.type === "company")).toHaveLength(2);
    const me = await demoApi<SessionResponse>("/api/auth/me");
    expect(me.user?.login).toBe("демо");
  });
});
