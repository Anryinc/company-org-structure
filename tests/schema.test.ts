import { describe, expect, it } from "vitest";
import { demoDocument } from "../src/data/demo.js";
import { hydrateOrg } from "../src/data/hydrate.js";
import { parseOrgDocument, SchemaError } from "../src/shared/schema.js";

describe("org document schema", () => {
  it("accepts the synthetic demo document", () => {
    const parsed = parseOrgDocument(demoDocument());
    expect(parsed.version).toBe(2);
    expect(parsed.units.some((unit) => unit.levelId === "company")).toBe(true);
    expect(parsed.employees.length).toBeGreaterThan(10);
    expect(parsed.employees.every((employee) => (employee.email ?? "").includes("example") || employee.email === null)).toBe(true);
    const director = parsed.units.find((unit) => unit.kind === "person" && unit.name.includes("Орлов"));
    const admin = parsed.units.find((unit) => unit.name === "Администрация" && unit.parentId === director?.id);
    expect(director?.parentId).toBe(parsed.units.find((unit) => unit.name === "ООО «Северный Клиринг»")?.id);
    expect(admin).toBeTruthy();
  });

  it("migrates a version 1 document to explicit levels and person blocks", () => {
    const migrated = parseOrgDocument({
      version: 1,
      units: [
        { id: "00000000-0000-4000-8000-000000000001", type: "company", name: "Компания", parentId: null, sortOrder: 1 },
        { id: "00000000-0000-4000-8000-000000000002", type: "department", name: "Департамент", parentId: "00000000-0000-4000-8000-000000000001", sortOrder: 2 },
        { id: "00000000-0000-4000-8000-000000000003", type: "division", name: "Отдел", parentId: "00000000-0000-4000-8000-000000000002", sortOrder: 3 },
        { id: "00000000-0000-4000-8000-000000000004", type: "team", name: "Команда", parentId: "00000000-0000-4000-8000-000000000003", sortOrder: 4 },
      ],
      employees: [
        {
          id: "00000000-0000-4000-8000-000000000064",
          fullName: "Орлов Николай Сергеевич",
          position: "Директор",
          email: "n.orlov@severny.example",
          telegram: null,
          skills: [],
          legalEntity: "ООО «Северный Клиринг»",
          unitId: "00000000-0000-4000-8000-000000000004",
          managerId: null,
          photoId: null,
        },
      ],
    });
    expect(migrated.version).toBe(2);
    expect(migrated.levels.map((level) => level.id)).toEqual(["company", "department", "division", "team", "person"]);
    expect(migrated.units.find((unit) => unit.id === "00000000-0000-4000-8000-000000000002")?.levelId).toBe("department");
    const person = migrated.units.find((unit) => unit.kind === "person");
    expect(person?.employeeId).toBe("00000000-0000-4000-8000-000000000064");
    expect(person?.parentId).toBe("00000000-0000-4000-8000-000000000004");
    const card = hydrateOrg(migrated).employees[0]!;
    expect(card.team).toBe("Команда");
    expect(card.department).toBe("Департамент");
    expect(card.company).toBe("Компания");
  });

  it("rejects a cycle and a duplicated person block", () => {
    const document = demoDocument();
    document.units[1]!.parentId = document.units[1]!.id;
    expect(() => parseOrgDocument(document)).toThrow(SchemaError);

    const again = demoDocument();
    const person = again.units.find((unit) => unit.kind === "person")!;
    again.units.push({ ...person, id: "00000000-0000-4000-8000-000000000777" });
    expect(() => parseOrgDocument(again)).toThrow(/два блока/);
  });
});
