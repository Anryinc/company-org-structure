import { describe, expect, it } from "vitest";
import { demoDocument } from "../src/data/demo.js";
import { hydrateOrg } from "../src/data/hydrate.js";
import {
  cloneDocument,
  createBlock,
  createEmployee,
  createLevel,
  createUnit,
  deleteEmployee,
  deleteUnit,
  ModelError,
  reorderUnit,
  setEmployeePhoto,
  setEmployeeSkills,
  updateBlock,
  updateEmployee,
  updateLevel,
  updateUnit,
} from "../src/data/model.js";

describe("admin in-memory model", () => {
  it("creates, renames, reparents and deletes units", () => {
    const document = cloneDocument(demoDocument());
    const company = createUnit(document, "company", { name: "ООО «Тест Пэй»", parentId: null });
    const department = createUnit(document, "department", { name: "Департамент теста", parentId: company.id });
    const other = createUnit(document, "department", { name: "Смежный", parentId: company.id });
    updateUnit(document, department.id, { name: "Департамент платформы тест", parentId: company.id });
    expect(document.units.find((unit) => unit.id === department.id)?.name).toBe("Департамент платформы тест");
    const division = createUnit(document, "division", { name: "Отдел", parentId: department.id });
    updateUnit(document, division.id, { name: "Отдел", parentId: other.id });
    expect(document.units.find((unit) => unit.id === division.id)?.parentId).toBe(other.id);
    expect(() => deleteUnit(document, company.id, false)).toThrow(ModelError);
    deleteUnit(document, company.id, { mode: "cascade" });
    expect(document.units.some((unit) => unit.id === company.id)).toBe(false);
  });

  it("creates a person block and subordinates a department to it", () => {
    const document = cloneDocument(demoDocument());
    const company = document.units.find((unit) => unit.levelId === "company")!;
    const employee = createEmployee(document, {
      fullName: "Новиков Пётр Сергеевич",
      position: "Директор",
      email: null,
      telegram: null,
      legalEntity: "ООО «Северный Клиринг»",
      unitId: company.id,
      managerId: null,
    });
    const person = document.units.find((unit) => unit.employeeId === employee.id)!;
    const department = createBlock(document, {
      kind: "structure",
      levelId: "department",
      name: "Департамент при директоре",
      parentId: person.id,
      employeeId: null,
    });
    expect(department.parentId).toBe(person.id);
    updateBlock(document, department.id, {
      kind: "structure",
      levelId: "division",
      name: "Департамент при директоре",
      parentId: person.id,
      employeeId: null,
    });
    expect(document.units.find((unit) => unit.id === department.id)?.levelId).toBe("division");
    const card = hydrateOrg(document).employees.find((item) => item.id === employee.id)!;
    expect(card.company).toBe(company.name);
    expect(() =>
      createBlock(document, {
        kind: "person",
        levelId: "person",
        name: employee.fullName,
        parentId: company.id,
        employeeId: employee.id,
      }),
    ).toThrow(/два блока|уже стоит/);
  });

  it("reparents children of a person block and can reorder siblings", () => {
    const document = cloneDocument(demoDocument());
    const company = document.units.find((unit) => unit.levelId === "company")!;
    const director = document.units.find((unit) => unit.kind === "person" && unit.parentId === company.id)!;
    const child = document.units.find((unit) => unit.parentId === director.id)!;
    const target = document.units.find((unit) => unit.parentId === company.id && unit.kind === "structure")!;
    deleteUnit(document, director.id, { mode: "reparent", targetId: target.id });
    expect(document.units.some((unit) => unit.id === director.id)).toBe(false);
    expect(document.units.find((unit) => unit.id === child.id)?.parentId).toBe(target.id);

    const before = document.units
      .filter((unit) => unit.parentId === company.id)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((unit) => unit.id);
    reorderUnit(document, before[0]!, 1);
    const after = document.units
      .filter((unit) => unit.parentId === company.id)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((unit) => unit.id);
    expect(after[0]).toBe(before[1]);
    expect(after[1]).toBe(before[0]);
  });

  it("deletes an employee, clears manager links, photo and skills", () => {
    const document = cloneDocument(demoDocument());
    const manager = document.employees.find((employee) => employee.managerId === null)!;
    const report = document.employees.find((employee) => employee.managerId === manager.id)!;
    setEmployeePhoto(document, report.id, "00000000-0000-4000-8000-000000000999");
    setEmployeeSkills(document, report.id, ["Go"]);
    setEmployeeSkills(document, report.id, []);
    expect(document.employees.find((employee) => employee.id === report.id)?.skills).toEqual([]);
    const photoId = deleteEmployee(document, manager.id);
    expect(photoId).toBeNull();
    expect(document.employees.some((employee) => employee.id === manager.id)).toBe(false);
    expect(document.employees.find((employee) => employee.id === report.id)?.managerId).toBeNull();
  });

  it("creates and edits employees, skills and levels", () => {
    const document = cloneDocument(demoDocument());
    const team = document.units.find((unit) => unit.levelId === "team")!;
    const created = createEmployee(document, {
      fullName: "Тестов Иван Иванович",
      position: "Инженер",
      email: "i.testov@severny.example",
      telegram: "@i_testov",
      legalEntity: "ООО «Северный Клиринг»",
      unitId: team.id,
      managerId: null,
      skills: ["Go"],
    });
    updateEmployee(document, created.id, {
      fullName: "Тестов Иван Иванович",
      position: "Старший инженер",
      email: "i.testov@severny.example",
      telegram: "i_testov",
      legalEntity: "ООО «Северный Клиринг»",
      unitId: team.id,
      managerId: null,
    });
    setEmployeeSkills(document, created.id, ["Go", "Kafka"]);
    const row = document.employees.find((employee) => employee.id === created.id);
    expect(row?.position).toBe("Старший инженер");
    expect(row?.skills).toEqual(["Go", "Kafka"]);
    const level = createLevel(document, { name: "Направление", color: "#2f6b4f", icon: "Н", role: "department" });
    updateLevel(document, level.id, { name: "Практика", color: "#2f6b4f", icon: "П", role: "department" });
    expect(document.levels.find((item) => item.id === level.id)?.name).toBe("Практика");
  });
});
