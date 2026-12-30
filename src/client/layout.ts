import type { EmployeeDTO, UnitDTO } from "../shared/types.js";

export type DepthLevel = "departments" | "divisions" | "employees";

export type ChartNode = {
  key: string;
  kind: "unit" | "person";
  id: string;
  parentKey: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  unit?: UnitDTO;
  employee?: EmployeeDTO;
  childCount: number;
  expanded: boolean;
};

export type ChartEdge = { from: string; to: string };

export type ChartLayout = {
  nodes: ChartNode[];
  edges: ChartEdge[];
  width: number;
  height: number;
};

const GAP_X = 28;
const GAP_Y = 78;
const ROOT_GAP = 72;
const PAD = 32;

export function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

export function expansionFor(level: DepthLevel, units: UnitDTO[]): Set<string> {
  const children = childrenMap(units);
  const next = new Set<string>();
  for (const unit of units) {
    if (level === "employees") {
      if ((children.get(unit.id) ?? []).length > 0) next.add(unit.id);
      continue;
    }
    if (isStop(unit, level, children)) continue;
    if (hasStopDescendant(unit.id, level, children, units)) next.add(unit.id);
  }
  return next;
}

export function activeDepth(expanded: Set<string>, units: UnitDTO[]): DepthLevel | null {
  const levels: DepthLevel[] = ["departments", "divisions", "employees"];
  for (const level of levels) {
    if (setsEqual(expanded, expansionFor(level, units))) return level;
  }
  return null;
}

export function buildLayout(opts: {
  units: UnitDTO[];
  employees: EmployeeDTO[];
  expanded: Set<string>;
  companyId: string | null;
}): ChartLayout {
  const units = filterUnits(opts.units, opts.companyId).slice().sort(compareUnits);
  const byParent = new Map<string | null, UnitDTO[]>();
  const visible = new Set(units.map((unit) => unit.id));
  for (const unit of units) {
    const parentId = unit.parentId && visible.has(unit.parentId) ? unit.parentId : null;
    const list = byParent.get(parentId) ?? [];
    list.push(unit);
    byParent.set(parentId, list);
  }
  for (const list of byParent.values()) list.sort(compareUnits);

  const employeesById = new Map(opts.employees.map((employee) => [employee.id, employee]));
  const roots = (byParent.get(null) ?? []).map((unit) => blockNode(unit, null));

  let x = PAD;
  for (const root of roots) {
    measure(root);
    place(root, x, PAD);
    x += root.subtreeWidth + ROOT_GAP;
  }

  const nodes: ChartNode[] = [];
  const edges: ChartEdge[] = [];
  const collect = (node: Draft) => {
    nodes.push({
      key: node.key,
      kind: node.kind,
      id: node.id,
      parentKey: node.parentKey,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      unit: node.unit,
      employee: node.employee,
      childCount: node.childCount,
      expanded: node.expanded,
    });
    for (const child of node.children) {
      edges.push({ from: node.key, to: child.key });
      collect(child);
    }
  };
  for (const root of roots) collect(root);

  let width = PAD * 2;
  let height = PAD * 2;
  for (const node of nodes) {
    width = Math.max(width, node.x + node.width + PAD);
    height = Math.max(height, node.y + node.height + PAD);
  }
  return { nodes, edges, width, height };

  function blockNode(unit: UnitDTO, parentKey: string | null): Draft {
    const expanded = opts.expanded.has(unit.id);
    const size = sizeOf(unit);
    const childUnits = byParent.get(unit.id) ?? [];
    const children: Draft[] = [];
    const key = unit.kind === "person" && unit.employeeId ? `employee:${unit.employeeId}` : `unit:${unit.id}`;
    if (expanded) {
      for (const child of childUnits) children.push(blockNode(child, key));
    }
    return {
      key,
      kind: unit.kind === "person" ? "person" : "unit",
      id: unit.id,
      parentKey,
      width: size.w,
      height: size.h,
      unit,
      employee: unit.employeeId ? employeesById.get(unit.employeeId) : undefined,
      children,
      expanded,
      childCount: childUnits.length,
      x: 0,
      y: 0,
      subtreeWidth: 0,
    };
  }
}

type Draft = {
  key: string;
  kind: "unit" | "person";
  id: string;
  parentKey: string | null;
  width: number;
  height: number;
  unit?: UnitDTO;
  employee?: EmployeeDTO;
  children: Draft[];
  expanded: boolean;
  childCount: number;
  x: number;
  y: number;
  subtreeWidth: number;
};

function sizeOf(unit: UnitDTO): { w: number; h: number } {
  if (unit.kind === "person") return { w: 292, h: 92 };
  if (unit.levelRole === "company") return { w: 280, h: 86 };
  if (unit.levelRole === "division") return { w: 260, h: 78 };
  if (unit.levelRole === "team") return { w: 248, h: 74 };
  return { w: 280, h: 86 };
}

function isStop(unit: UnitDTO, level: DepthLevel, children: Map<string, UnitDTO[]>): boolean {
  if (level === "departments") return unit.levelRole === "department";
  if (level === "divisions") {
    if (unit.levelRole === "team") return true;
    if (unit.levelRole === "division") return !hasRoleDescendant(unit.id, "team", children);
    return false;
  }
  return unit.kind === "person";
}

function hasStopDescendant(id: string, level: DepthLevel, children: Map<string, UnitDTO[]>, units: UnitDTO[]): boolean {
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const stack = [...(children.get(id) ?? [])];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (isStop(current, level, children)) return true;
    stack.push(...(children.get(current.id) ?? []));
    void byId;
  }
  return false;
}

function hasRoleDescendant(id: string, role: UnitDTO["levelRole"], children: Map<string, UnitDTO[]>): boolean {
  const stack = [...(children.get(id) ?? [])];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.levelRole === role) return true;
    stack.push(...(children.get(current.id) ?? []));
  }
  return false;
}

function childrenMap(units: UnitDTO[]): Map<string, UnitDTO[]> {
  const map = new Map<string, UnitDTO[]>();
  for (const unit of units) {
    if (!unit.parentId) continue;
    const list = map.get(unit.parentId) ?? [];
    list.push(unit);
    map.set(unit.parentId, list);
  }
  return map;
}

function measure(node: Draft): number {
  if (node.children.length === 0) {
    node.subtreeWidth = node.width;
    return node.subtreeWidth;
  }
  let total = 0;
  for (const child of node.children) total += measure(child);
  total += GAP_X * (node.children.length - 1);
  node.subtreeWidth = Math.max(node.width, total);
  return node.subtreeWidth;
}

function place(node: Draft, xLeft: number, y: number): void {
  node.y = y;
  if (node.children.length === 0) {
    node.x = xLeft;
    return;
  }
  let childrenTotal = 0;
  for (const child of node.children) childrenTotal += child.subtreeWidth;
  childrenTotal += GAP_X * (node.children.length - 1);
  const childrenLeft = xLeft + (node.subtreeWidth - childrenTotal) / 2;
  node.x = xLeft + (node.subtreeWidth - node.width) / 2;
  let cursor = childrenLeft;
  const childY = y + node.height + GAP_Y;
  for (const child of node.children) {
    place(child, cursor, childY);
    cursor += child.subtreeWidth + GAP_X;
  }
}

function filterUnits(units: UnitDTO[], companyId: string | null): UnitDTO[] {
  if (!companyId) return units;
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const inside = (id: string) => {
    let current = byId.get(id);
    let guard = 0;
    while (current && guard < 64) {
      if (current.id === companyId) return true;
      current = current.parentId ? byId.get(current.parentId) : undefined;
      guard += 1;
    }
    return false;
  };
  return units.filter((unit) => inside(unit.id));
}

function compareUnits(a: UnitDTO, b: UnitDTO): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.displayName.localeCompare(b.displayName, "ru");
}

export function fitView(contentW: number, contentH: number, viewW: number, viewH: number) {
  const margin = 28;
  if (contentW <= 0 || contentH <= 0 || viewW <= margin * 2 || viewH <= margin * 2) {
    return { x: 24, y: 24, scale: 1 };
  }
  const scale = Math.min((viewW - margin * 2) / contentW, (viewH - margin * 2) / contentH, 1.15);
  const safe = Math.max(0.2, scale);
  return {
    x: (viewW - contentW * safe) / 2,
    y: (viewH - contentH * safe) / 2,
    scale: safe,
  };
}
