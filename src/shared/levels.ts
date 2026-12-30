import type { LevelRecord, LevelRole } from "./types.js";

export const LEVEL_ROLES: LevelRole[] = ["company", "department", "division", "team", "person"];

export const ROLE_LABEL: Record<LevelRole, string> = {
  company: "Компания",
  department: "Департамент",
  division: "Отдел",
  team: "Команда",
  person: "Человек",
};

export function defaultLevels(): LevelRecord[] {
  return [
    { id: "company", name: "Компания", color: "#386340", icon: "К", role: "company", sortOrder: 1 },
    { id: "department", name: "Департамент", color: "#2f6b4f", icon: "Д", role: "department", sortOrder: 2 },
    { id: "division", name: "Отдел", color: "#3d7a45", icon: "О", role: "division", sortOrder: 3 },
    { id: "team", name: "Команда", color: "#4d8a52", icon: "Км", role: "team", sortOrder: 4 },
    { id: "person", name: "Человек", color: "#1f4d38", icon: "Ч", role: "person", sortOrder: 5 },
  ];
}

export function levelByRole(levels: LevelRecord[], role: LevelRole): LevelRecord | undefined {
  return levels.find((level) => level.role === role);
}

export function sortedLevels(levels: LevelRecord[]): LevelRecord[] {
  return levels.slice().sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "ru"));
}
