import type { UnitDTO, UnitType } from "../shared/types.js";

export const UNIT_LABEL: Record<UnitType, string> = {
  company: "Компания",
  department: "Департамент",
  division: "Отдел",
  team: "Команда",
};

export const CHILD_KIND: Record<UnitType, UnitType | "employee"> = {
  company: "department",
  department: "division",
  division: "team",
  team: "employee",
};

export const ADD_LABEL: Record<UnitType | "employee", string> = {
  company: "Компания",
  department: "Департамент",
  division: "Отдел",
  team: "Команда",
  employee: "Сотрудник",
};

export const PARENT_TYPE: Record<UnitType, UnitType | null> = {
  company: null,
  department: "company",
  division: "department",
  team: "division",
};

export const ACCENTS = ["#0f6e68", "#1d4e89", "#a15c38", "#3e6b4f", "#6a4c93"];

export const ACTION_LABEL: Record<string, string> = {
  "auth.login": "Вход",
  "auth.logout": "Выход",
  "auth.login.failure": "Неудачный вход",
  "auth.login.rate_limited": "Блокировка входа",
  "auth.password_change": "Смена пароля",
  "unit.create": "Создание блока",
  "unit.update": "Изменение блока",
  "unit.delete": "Удаление блока",
  "employee.create": "Создание сотрудника",
  "employee.update": "Изменение сотрудника",
  "employee.delete": "Удаление сотрудника",
  "employee.photo": "Обновление фото",
  "employee.photo_delete": "Удаление фото",
  "skill.add": "Добавление навыка",
  "skill.update": "Изменение навыка",
  "skill.delete": "Удаление навыка",
  "skill.add.rate_limited": "Блокировка навыков",
};

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const second = parts[1]?.[0] ?? "";
  return (first + second).toLocaleUpperCase("ru-RU") || "?";
}

export function ancestry(unit: UnitDTO, units: UnitDTO[]): string {
  const byId = new Map(units.map((item) => [item.id, item]));
  const names = [unit.name];
  let current = unit.parentId ? byId.get(unit.parentId) : undefined;
  let guard = 0;
  while (current && guard < 8) {
    names.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
    guard += 1;
  }
  return names.join(" · ");
}

export function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}

export function companyAccent(companyId: string | null, units: UnitDTO[]): string {
  const companies = units.filter((unit) => unit.type === "company");
  const index = Math.max(0, companies.findIndex((company) => company.id === companyId));
  return ACCENTS[index % ACCENTS.length] ?? ACCENTS[0]!;
}
