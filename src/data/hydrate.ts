import type { EmployeeDTO, EmployeeRecord, LevelRecord, LevelRole, OrgDocument, UnitDTO, UnitRecord } from "../shared/types.js";

export function hydrateOrg(document: OrgDocument): { units: UnitDTO[]; employees: EmployeeDTO[]; levels: LevelRecord[] } {
  const levels = document.levels.slice();
  const units = document.units.map((unit) => toUnit(unit, levels, document.employees));
  const byId = new Map(document.units.map((unit) => [unit.id, unit]));
  const employeesById = new Map(document.employees.map((employee) => [employee.id, employee]));
  const employees = document.employees.map((employee) => toEmployee(employee, byId, employeesById, levels));
  return { units, employees, levels };
}

export function toUnit(unit: UnitRecord, levels: LevelRecord[], employees: EmployeeRecord[]): UnitDTO {
  const level = levels.find((item) => item.id === unit.levelId);
  const employee = unit.employeeId ? employees.find((item) => item.id === unit.employeeId) : undefined;
  return {
    ...unit,
    levelName: level?.name ?? "Блок",
    levelColor: level?.color ?? "#386340",
    levelIcon: level?.icon ?? "•",
    levelRole: level?.role ?? null,
    displayName: unit.kind === "person" ? (employee?.fullName ?? unit.name) : unit.name,
  };
}

export function toEmployee(
  employee: EmployeeRecord,
  units: Map<string, UnitRecord>,
  employees: Map<string, EmployeeRecord>,
  levels: LevelRecord[],
): EmployeeDTO {
  const block = [...units.values()].find((unit) => unit.kind === "person" && unit.employeeId === employee.id);
  const startId = block?.parentId ?? employee.unitId;
  const chain = ancestryChain(startId, units);
  const company = nearestRole(chain, levels, "company");
  const manager = employee.managerId ? employees.get(employee.managerId) : undefined;
  return {
    id: employee.id,
    fullName: employee.fullName,
    position: employee.position,
    email: employee.email,
    telegram: employee.telegram,
    skills: employee.skills.map((label, index) => ({ id: `${employee.id}:${index}`, label })),
    legalEntity: employee.legalEntity,
    unitId: employee.unitId,
    managerId: employee.managerId,
    managerName: manager?.fullName ?? null,
    photoId: employee.photoId,
    team: nearestRole(chain, levels, "team")?.name ?? "",
    division: nearestRole(chain, levels, "division")?.name ?? "",
    department: nearestRole(chain, levels, "department")?.name ?? "",
    company: company?.name ?? "",
    companyId: company?.id ?? "",
    blockId: block?.id ?? null,
  };
}

export function ancestryChain(startId: string | null, units: Map<string, UnitRecord>): UnitRecord[] {
  const chain: UnitRecord[] = [];
  let current = startId ? units.get(startId) : undefined;
  const seen = new Set<string>();
  while (current && !seen.has(current.id) && chain.length < 64) {
    seen.add(current.id);
    chain.push(current);
    current = current.parentId ? units.get(current.parentId) : undefined;
  }
  return chain;
}

export function nearestRole(chain: UnitRecord[], levels: LevelRecord[], role: LevelRole): UnitRecord | undefined {
  const levelIds = new Set(levels.filter((level) => level.role === role).map((level) => level.id));
  return chain.find((unit) => unit.kind === "structure" && levelIds.has(unit.levelId));
}

export function companyIdOf(unit: UnitRecord, units: Map<string, UnitRecord>, levels: LevelRecord[]): string | null {
  const chain = [unit, ...ancestryChain(unit.parentId, units)];
  return nearestRole(chain, levels, "company")?.id ?? null;
}
