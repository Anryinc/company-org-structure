import { describe, expect, it } from "vitest";
import { demoDocument } from "../src/data/demo.js";
import { parseOrgDocument, SchemaError } from "../src/shared/schema.js";

describe("org document schema", () => {
  it("accepts the synthetic demo document", () => {
    const parsed = parseOrgDocument(demoDocument());
    expect(parsed.units.some((unit) => unit.type === "company")).toBe(true);
    expect(parsed.employees.length).toBeGreaterThan(10);
    expect(parsed.employees.every((employee) => (employee.email ?? "").includes("example") || employee.email === null)).toBe(true);
  });

  it("rejects a broken hierarchy", () => {
    const document = demoDocument();
    document.units[1]!.parentId = document.units[1]!.id;
    expect(() => parseOrgDocument(document)).toThrow(SchemaError);
  });
});
