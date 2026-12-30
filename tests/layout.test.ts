import { describe, expect, it } from "vitest";
import { activeDepth, buildLayout, expansionFor, fitView } from "../src/client/layout.js";
import type { EmployeeDTO, UnitDTO } from "../src/shared/types.js";

function unit(
  id: string,
  levelId: string,
  name: string,
  parentId: string | null,
  sortOrder = 0,
  kind: UnitDTO["kind"] = "structure",
  employeeId: string | null = null,
): UnitDTO {
  const role = levelId === "person" ? "person" : (levelId as UnitDTO["levelRole"]);
  return {
    id,
    kind,
    levelId,
    name,
    parentId,
    sortOrder,
    employeeId,
    levelName: name,
    levelColor: "#386340",
    levelIcon: "•",
    levelRole: role === "company" || role === "department" || role === "division" || role === "team" || role === "person" ? role : null,
    displayName: name,
  };
}

function employee(id: string, fullName: string, unitId: string, companyId: string): EmployeeDTO {
  return {
    id,
    fullName,
    position: "Инженер",
    email: null,
    telegram: null,
    legalEntity: "ООО «Демо»",
    unitId,
    managerId: null,
    managerName: null,
    photoId: null,
    skills: [],
    team: "Команда",
    division: "Отдел",
    department: "Департамент",
    company: "Компания",
    companyId,
    blockId: id,
  };
}

describe("org chart layout", () => {
  const units = [
    unit("c", "company", "Компания", null),
    unit("p", "person", "Орлов", "c", 1, "person", "e0"),
    unit("d", "department", "Департамент", "p"),
    unit("v", "division", "Отдел", "d"),
    unit("t", "team", "Команда", "v"),
    unit("e1b", "person", "Орлов Николай", "t", 1, "person", "e1"),
    unit("e2b", "person", "Белова Марина", "t", 2, "person", "e2"),
  ];
  const employees = [
    employee("e0", "Орлов", "c", "c"),
    employee("e1", "Орлов Николай", "t", "c"),
    employee("e2", "Белова Марина", "t", "c"),
  ];

  it("opens the tree until the chosen level is visible even when a person sits above a department", () => {
    expect(expansionFor("departments", units)).toEqual(new Set(["c", "p"]));
    expect(expansionFor("divisions", units)).toEqual(new Set(["c", "p", "d", "v"]));
    expect(expansionFor("employees", units).has("t")).toBe(true);
    expect(activeDepth(expansionFor("divisions", units), units)).toBe("divisions");
    expect(activeDepth(new Set(["c", "d"]), units)).toBeNull();
  });

  it("hides people until their branch is expanded and does not overlap nodes", () => {
    const collapsed = buildLayout({
      units,
      employees,
      expanded: expansionFor("divisions", units),
      companyId: null,
    });
    expect(collapsed.nodes.some((node) => node.employee?.id === "e1")).toBe(false);
    expect(collapsed.nodes.some((node) => node.id === "t")).toBe(true);

    const open = buildLayout({
      units,
      employees,
      expanded: expansionFor("employees", units),
      companyId: null,
    });
    const people = open.nodes.filter((node) => node.kind === "person" && node.employee?.id !== "e0");
    expect(people).toHaveLength(2);
    const company = open.nodes.find((node) => node.id === "c");
    const director = open.nodes.find((node) => node.id === "p");
    const department = open.nodes.find((node) => node.id === "d");
    const team = open.nodes.find((node) => node.id === "t");
    expect(company && director && department && team).toBeTruthy();
    expect(director!.y).toBeGreaterThan(company!.y + company!.height);
    expect(department!.y).toBeGreaterThan(director!.y + director!.height);
    expect(team!.y).toBeGreaterThan(department!.y + department!.height);
    for (const person of people) {
      expect(person.y).toBeGreaterThan(team!.y + team!.height);
    }
    const [left, right] = [...people].sort((a, b) => a.x - b.x);
    expect(left!.x + left!.width).toBeLessThan(right!.x);
    expect(left!.y).toBe(right!.y);
    for (let i = 0; i < open.nodes.length; i += 1) {
      for (let j = i + 1; j < open.nodes.length; j += 1) {
        expect(overlaps(open.nodes[i]!, open.nodes[j]!)).toBe(false);
      }
    }
  });

  it("keeps every root at the top and grows the next company sideways", () => {
    const extra = [...units, unit("c2", "company", "Вторая", null, 1), unit("d2", "department", "Смежный", "c2")];
    const layout = buildLayout({
      units: extra,
      employees,
      expanded: expansionFor("departments", extra),
      companyId: null,
    });
    const first = layout.nodes.find((node) => node.id === "c");
    const second = layout.nodes.find((node) => node.id === "c2");
    const child = layout.nodes.find((node) => node.id === "p");
    expect(first && second && child).toBeTruthy();
    expect(first!.y).toBe(second!.y);
    expect(second!.x).toBeGreaterThan(first!.x + first!.width);
    expect(child!.y).toBeGreaterThan(first!.y + first!.height);
  });

  it("fits a wide chart inside the viewport", () => {
    const view = fitView(2000, 800, 1000, 600);
    expect(view.scale).toBeLessThan(1);
    expect(view.scale).toBeGreaterThan(0.2);
  });
});

function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
