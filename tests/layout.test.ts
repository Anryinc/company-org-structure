import { describe, expect, it } from "vitest";
import { activeDepth, buildLayout, expansionFor, fitView } from "../src/client/layout.js";
import type { EmployeeDTO, UnitDTO } from "../src/shared/types.js";

const now = "2026-01-01T00:00:00.000Z";

function unit(id: string, type: UnitDTO["type"], name: string, parentId: string | null, sortOrder = 0): UnitDTO {
  return { id, type, name, parentId, sortOrder, createdAt: now, updatedAt: now };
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
    createdAt: now,
    updatedAt: now,
  };
}

describe("org chart layout", () => {
  const units = [
    unit("c", "company", "Компания", null),
    unit("d", "department", "Департамент", "c"),
    unit("v", "division", "Отдел", "d"),
    unit("t", "team", "Команда", "v"),
  ];
  const employees = [employee("e1", "Орлов Николай", "t", "c"), employee("e2", "Белова Марина", "t", "c")];

  it("opens the tree to the selected depth and highlights that level", () => {
    expect([...expansionFor("departments", units)]).toEqual(["c"]);
    expect(expansionFor("divisions", units)).toEqual(new Set(["c", "d", "v"]));
    expect(expansionFor("employees", units).size).toBe(4);
    expect(activeDepth(expansionFor("divisions", units), units)).toBe("divisions");
    expect(activeDepth(new Set(["c", "d"]), units)).toBeNull();
  });

  it("hides employees until their team is expanded and does not overlap nodes", () => {
    const collapsed = buildLayout({
      units,
      employees,
      expanded: expansionFor("divisions", units),
      companyId: null,
    });
    expect(collapsed.nodes.some((node) => node.kind === "employee")).toBe(false);
    expect(collapsed.nodes.some((node) => node.id === "t")).toBe(true);

    const open = buildLayout({
      units,
      employees,
      expanded: expansionFor("employees", units),
      companyId: null,
    });
    const people = open.nodes.filter((node) => node.kind === "employee");
    expect(people).toHaveLength(2);
    const company = open.nodes.find((node) => node.id === "c");
    const department = open.nodes.find((node) => node.id === "d");
    const team = open.nodes.find((node) => node.id === "t");
    expect(company && department && team).toBeTruthy();
    expect(department!.y).toBeGreaterThan(company!.y + company!.height);
    expect(team!.y).toBeGreaterThan(department!.y + department!.height);
    for (const person of people) {
      expect(person.y).toBeGreaterThan(team!.y + team!.height);
    }
    const [left, right] = [...people].sort((a, b) => a.x - b.x);
    expect(left!.x + left!.width).toBeLessThan(right!.x);
    expect(left!.y).toBe(right!.y);
    const spanMid = (left!.x + right!.x + right!.width) / 2;
    expect(Math.abs(spanMid - (team!.x + team!.width / 2))).toBeLessThan(1);
    for (let i = 0; i < open.nodes.length; i += 1) {
      for (let j = i + 1; j < open.nodes.length; j += 1) {
        expect(overlaps(open.nodes[i]!, open.nodes[j]!)).toBe(false);
      }
    }
  });

  it("keeps every company at the top and grows the next company sideways", () => {
    const extra = [
      ...units,
      unit("c2", "company", "Вторая", null, 1),
      unit("d2", "department", "Смежный", "c2"),
    ];
    const layout = buildLayout({
      units: extra,
      employees,
      expanded: expansionFor("departments", extra),
      companyId: null,
    });
    const first = layout.nodes.find((node) => node.id === "c");
    const second = layout.nodes.find((node) => node.id === "c2");
    const child = layout.nodes.find((node) => node.id === "d");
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
