import type { EmployeeDTO, EmployeeRecord, OrgDocument, UnitDTO, UnitRecord } from "../shared/types.js";

export function hydrateOrg(document: OrgDocument): { units: UnitDTO[]; employees: EmployeeDTO[] } {
  const units = document.units.slice();
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const employeesById = new Map(document.employees.map((employee) => [employee.id, employee]));
  const employees = document.employees.map((employee) => toEmployee(employee, byId, employeesById));
  return { units, employees };
}

export function toEmployee(
  employee: EmployeeRecord,
  units: Map<string, UnitRecord>,
  employees: Map<string, EmployeeRecord>,
): EmployeeDTO {
  const team = units.get(employee.unitId);
  const division = team?.parentId ? units.get(team.parentId) : undefined;
  const department = division?.parentId ? units.get(division.parentId) : undefined;
  const company = department?.parentId ? units.get(department.parentId) : undefined;
  if (!team || team.type !== "team" || !division || !department || !company) {
    throw new Error("Сотрудник привязан к неполной иерархии");
  }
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
    team: team.name,
    division: division.name,
    department: department.name,
    company: company.name,
    companyId: company.id,
  };
}
