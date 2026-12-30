import type { LevelRecord, UnitDTO } from "../shared/types.js";

export const ACCENTS = ["#386340", "#2f6b4f", "#3d7a45", "#4d8a52", "#60996A"];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const second = parts[1]?.[0] ?? "";
  return (first + second).toLocaleUpperCase("ru-RU") || "?";
}

export function ancestry(unit: UnitDTO, units: UnitDTO[]): string {
  const byId = new Map(units.map((item) => [item.id, item]));
  const names = [unit.displayName];
  let current = unit.parentId ? byId.get(unit.parentId) : undefined;
  let guard = 0;
  while (current && guard < 64) {
    names.unshift(current.displayName);
    current = current.parentId ? byId.get(current.parentId) : undefined;
    guard += 1;
  }
  return names.join(" · ");
}

export function companyAccent(companyId: string | null, units: UnitDTO[]): string {
  const companies = units.filter((unit) => unit.levelRole === "company");
  const index = Math.max(0, companies.findIndex((company) => company.id === companyId));
  return ACCENTS[index % ACCENTS.length] ?? ACCENTS[0]!;
}

export function defaultLevelId(levels: LevelRecord[], kind: "person" | "structure"): string {
  if (kind === "person") return levels.find((level) => level.role === "person")?.id ?? levels[0]?.id ?? "";
  return levels.find((level) => level.role === "department")?.id ?? levels.find((level) => level.role !== "person")?.id ?? levels[0]?.id ?? "";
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
