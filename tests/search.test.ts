import { describe, expect, it } from "vitest";
import { hydrateOrg } from "../src/data/hydrate.js";
import { searchEmployees } from "../src/data/search.js";
import { demoDocument } from "../src/data/demo.js";

describe("search and company filter", () => {
  const { employees, units } = hydrateOrg(demoDocument());
  const pchelkin = employees.find((employee) => employee.fullName === "Пчёлкин Артём Олегович")!;
  const vector = units.find((unit) => unit.name === "АО «Вектор Пэй»")!;
  const clearing = units.find((unit) => unit.name === "ООО «Северный Клиринг»")!;

  it("finds employees by every card field and folds yo", () => {
    const queries = [
      "пчелкин",
      "ПЧЁЛКИН",
      "инженер-программист",
      "волков",
      "эквайринга",
      "СБП-эквайринга",
      "процессинга",
      "северный",
      "северный клиринг",
      "a.pchelkin@severny.example",
      "@artem_pchelkin",
      "artem_pchelkin",
    ];
    for (const q of queries) {
      const ids = searchEmployees(employees, q).map((item) => item.id);
      expect(ids, q).toContain(pchelkin.id);
    }
  });

  it("searches base fields or skills, but not both at once", () => {
    expect(searchEmployees(employees, "пчелкин").map((item) => item.id)).toContain(pchelkin.id);
    expect(searchEmployees(employees, "ceph").map((item) => item.id)).not.toContain(pchelkin.id);
    const bySkill = searchEmployees(employees, "ceph", { skillsOnly: true }).find((item) => item.id === pchelkin.id);
    expect(bySkill?.matchedSkills).toEqual(["Ceph"]);
    expect(searchEmployees(employees, "пчелкин", { skillsOnly: true })).toEqual([]);
    expect(searchEmployees(employees, "ceph", { skillsOnly: true, companyId: vector.id })).toEqual([]);
    const sameCompany = searchEmployees(employees, "python", { skillsOnly: true, companyId: clearing.id });
    expect(sameCompany.find((item) => item.id === pchelkin.id)?.matchedSkills).toEqual(["Python"]);
  });

  it("filters search by company", () => {
    expect(searchEmployees(employees, "пчелкин", { companyId: vector.id })).toEqual([]);
    const found = searchEmployees(employees, "клиринг", { companyId: clearing.id });
    expect(found.every((item) => item.companyId === clearing.id)).toBe(true);
  });
});
