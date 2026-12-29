import { describe, expect, it } from "vitest";
import { demoDocument } from "../src/data/demo.js";
import {
  cloneDocument,
  createEmployee,
  createUnit,
  deleteEmployee,
  deleteUnit,
  ModelError,
  reorderUnit,
  setEmployeePhoto,
  setEmployeeSkills,
  updateEmployee,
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

  it("reparents children instead of deleting them and can reorder siblings", () => {
    const document = cloneDocument(demoDocument());
    const company = document.units.find((unit) => unit.type === "company")!;
    const departments = document.units.filter((unit) => unit.parentId === company.id);
    const source = departments[0]!;
    const target = departments[1]!;
    const child = document.units.find((unit) => unit.parentId === source.id)!;
    deleteUnit(document, source.id, { mode: "reparent", targetId: target.id });
    expect(document.units.some((unit) => unit.id === source.id)).toBe(false);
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

  it("creates and edits employees and skills", () => {
    const document = cloneDocument(demoDocument());
    const team = document.units.find((unit) => unit.type === "team")!;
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
  });
});
