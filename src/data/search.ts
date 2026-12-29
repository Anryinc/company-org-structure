import { fold } from "../shared/fold.js";
import type { EmployeeDTO, SearchHitDTO } from "../shared/types.js";

export function searchEmployees(
  employees: EmployeeDTO[],
  query: string,
  options: { companyId?: string | null; skillsOnly?: boolean } = {},
): SearchHitDTO[] {
  const q = query.trim();
  if (!q) return [];
  const companyId = options.companyId ?? null;
  const scoped = employees.filter((employee) => !companyId || employee.companyId === companyId);
  if (options.skillsOnly) {
    const needle = fold(q);
    return scoped
      .filter((employee) => employee.skills.some((skill) => fold(skill.label).includes(needle)))
      .slice(0, 30)
      .map((employee) => ({
        ...employee,
        matchedSkills: employee.skills.filter((skill) => fold(skill.label).includes(needle)).map((skill) => skill.label),
      }));
  }
  return scoped
    .filter((employee) => matchesQuery(employee, q))
    .slice(0, 30)
    .map((employee) => ({ ...employee, matchedSkills: [] }));
}

function matchesQuery(employee: EmployeeDTO, query: string): boolean {
  const needle = fold(query);
  const telegramNeedle = needle.replace(/^@+/, "");
  const fields = [
    employee.fullName,
    employee.position,
    employee.legalEntity,
    employee.email ?? "",
    employee.telegram ?? "",
    employee.team,
    employee.division,
    employee.department,
    employee.company,
    employee.managerName ?? "",
  ];
  if (fields.some((field) => fold(field).includes(needle))) return true;
  if (telegramNeedle && telegramNeedle !== needle && fold(employee.telegram ?? "").includes(telegramNeedle)) return true;
  return false;
}
