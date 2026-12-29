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

export const ACCENTS = ["#386340", "#2f6b4f", "#3d7a45", "#4d8a52", "#60996A"];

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

export function companyAccent(companyId: string | null, units: UnitDTO[]): string {
  const companies = units.filter((unit) => unit.type === "company");
  const index = Math.max(0, companies.findIndex((company) => company.id === companyId));
  return ACCENTS[index % ACCENTS.length] ?? ACCENTS[0]!;
}

export function appBase(): string {
  return import.meta.env.BASE_URL.endsWith("/") ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
}

export function isAdminPath(): boolean {
  const base = appBase().replace(/\/$/, "");
  const path = window.location.pathname.replace(/\/$/, "");
  return path === `${base}/admin` || path.endsWith("/admin");
}

export function isEmbedMode(): boolean {
  return new URLSearchParams(window.location.search).get("embed") === "1";
}

export function viewerHref(): string {
  return `${appBase()}${isEmbedMode() ? "?embed=1" : ""}`;
}

export function adminHref(): string {
  return `${appBase()}admin${isEmbedMode() ? "?embed=1" : ""}`;
}
