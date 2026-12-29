import { describe, expect, it } from "vitest";
import { demoDocument } from "../src/data/demo.js";
import {
  cloneDocument,
  createEmployee,
  createUnit,
  deleteUnit,
  ModelError,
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
    deleteUnit(document, company.id, true);
    expect(document.units.some((unit) => unit.id === company.id)).toBe(false);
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
