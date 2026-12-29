import { normalizeEmail, normalizeTelegram } from "./contacts.js";
import { normalizeSkillLabel } from "./skills.js";
import type { EmployeeRecord, OrgDocument, UnitRecord, UnitType } from "./types.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNIT_TYPES: UnitType[] = ["company", "department", "division", "team"];
const PARENT_TYPE: Record<UnitType, UnitType | null> = {
  company: null,
  department: "company",
  division: "department",
  team: "division",
};

export class SchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SchemaError";
  }
}

export function parseOrgDocument(input: unknown): OrgDocument {
  if (!input || typeof input !== "object") throw new SchemaError("Документ структуры должен быть объектом");
  const raw = input as Record<string, unknown>;
  if (raw.version !== 1) throw new SchemaError("Поддерживается только версия документа 1");
  if (!Array.isArray(raw.units) || !Array.isArray(raw.employees)) {
    throw new SchemaError("В документе должны быть списки units и employees");
  }
  const units = raw.units.map((item, index) => parseUnit(item, index));
  const employees = raw.employees.map((item, index) => parseEmployee(item, index));
  validateTree(units, employees);
  return { version: 1, units, employees };
}

function parseUnit(input: unknown, index: number): UnitRecord {
  if (!input || typeof input !== "object") throw new SchemaError(`Блок #${index + 1} задан неверно`);
  const raw = input as Record<string, unknown>;
  const id = readUuid(raw.id, `Блок #${index + 1}: некорректный id`);
  const type = raw.type;
  if (typeof type !== "string" || !UNIT_TYPES.includes(type as UnitType)) {
    throw new SchemaError(`Блок ${id}: неизвестный тип`);
  }
  const name = readName(raw.name, `Блок ${id}: укажите название`);
  const parentId = raw.parentId == null ? null : readUuid(raw.parentId, `Блок ${id}: некорректный родитель`);
  const sortOrder = typeof raw.sortOrder === "number" && Number.isFinite(raw.sortOrder) ? raw.sortOrder : index + 1;
  return { id, type: type as UnitType, name, parentId, sortOrder };
}

function parseEmployee(input: unknown, index: number): EmployeeRecord {
  if (!input || typeof input !== "object") throw new SchemaError(`Сотрудник #${index + 1} задан неверно`);
  const raw = input as Record<string, unknown>;
  const id = readUuid(raw.id, `Сотрудник #${index + 1}: некорректный id`);
  const fullName = readName(raw.fullName, `Сотрудник ${id}: укажите ФИО`);
  const position = typeof raw.position === "string" ? raw.position.trim().slice(0, 200) : "";
  const legalEntity = readName(raw.legalEntity, `Сотрудник ${id}: укажите юридическое лицо`);
  const unitId = readUuid(raw.unitId, `Сотрудник ${id}: некорректная команда`);
  const managerId = raw.managerId == null || raw.managerId === "" ? null : readUuid(raw.managerId, `Сотрудник ${id}: некорректный руководитель`);
  const photoId = raw.photoId == null || raw.photoId === "" ? null : readUuid(raw.photoId, `Сотрудник ${id}: некорректное фото`);
  let email: string | null = null;
  let telegram: string | null = null;
  try {
    email = normalizeEmail(typeof raw.email === "string" ? raw.email : null);
    telegram = normalizeTelegram(typeof raw.telegram === "string" ? raw.telegram : null);
  } catch (err) {
    throw new SchemaError(err instanceof Error ? `Сотрудник ${id}: ${err.message}` : `Сотрудник ${id}: проверьте контакты`);
  }
  const skills = Array.isArray(raw.skills)
    ? raw.skills.map((skill, skillIndex) => {
        const label = typeof skill === "string" ? skill : skill && typeof skill === "object" && "label" in skill ? String((skill as { label: unknown }).label) : "";
        try {
          return normalizeSkillLabel(label);
        } catch (err) {
          throw new SchemaError(
            err instanceof Error ? `Сотрудник ${id}, навык #${skillIndex + 1}: ${err.message}` : `Сотрудник ${id}: некорректный навык`,
          );
        }
      })
    : [];
  return { id, fullName, position, email, telegram, skills, legalEntity, unitId, managerId, photoId };
}

function validateTree(units: UnitRecord[], employees: EmployeeRecord[]): void {
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  if (byId.size !== units.length) throw new SchemaError("Идентификаторы блоков должны быть уникальны");
  const employeeIds = new Set(employees.map((employee) => employee.id));
  if (employeeIds.size !== employees.length) throw new SchemaError("Идентификаторы сотрудников должны быть уникальны");

  for (const unit of units) {
    const expected = PARENT_TYPE[unit.type];
    if (expected === null) {
      if (unit.parentId) throw new SchemaError(`Компания «${unit.name}» должна быть в корне`);
      continue;
    }
    if (!unit.parentId) throw new SchemaError(`У блока «${unit.name}» нет родителя`);
    const parent = byId.get(unit.parentId);
    if (!parent || parent.type !== expected) {
      throw new SchemaError(`Блок «${unit.name}» вложен с нарушением иерархии`);
    }
  }

  for (const employee of employees) {
    const team = byId.get(employee.unitId);
    if (!team || team.type !== "team") throw new SchemaError(`Сотрудник «${employee.fullName}» должен быть в команде`);
    if (employee.managerId) {
      if (employee.managerId === employee.id) throw new SchemaError(`Сотрудник «${employee.fullName}» не может руководить собой`);
      if (!employeeIds.has(employee.managerId)) throw new SchemaError(`У сотрудника «${employee.fullName}» указан неизвестный руководитель`);
    }
  }

  for (const employee of employees) {
    const seen = new Set<string>();
    let current = employee.managerId;
    while (current) {
      if (current === employee.id) throw new SchemaError("В цепочке руководителей получился цикл");
      if (seen.has(current)) throw new SchemaError("В цепочке руководителей получился цикл");
      seen.add(current);
      current = employees.find((item) => item.id === current)?.managerId ?? null;
    }
  }
}

function readUuid(value: unknown, message: string): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new SchemaError(message);
  return value.toLowerCase();
}

function readName(value: unknown, message: string): string {
  if (typeof value !== "string") throw new SchemaError(message);
  const name = value.trim();
  if (!name || name.length > 200) throw new SchemaError(message);
  return name;
}
