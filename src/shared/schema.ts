import { normalizeEmail, normalizeTelegram } from "./contacts.js";
import { defaultLevels, LEVEL_ROLES } from "./levels.js";
import { normalizeSkillLabel } from "./skills.js";
import type {
  BlockKind,
  EmployeeRecord,
  LevelRecord,
  LevelRole,
  OrgDocument,
  UnitRecord,
  UnitType,
} from "./types.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEVEL_ID = /^[a-z][a-z0-9-]{0,40}$/i;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const UNIT_TYPES: UnitType[] = ["company", "department", "division", "team"];
const KINDS: BlockKind[] = ["person", "structure"];

export class SchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SchemaError";
  }
}

export function parseOrgDocument(input: unknown): OrgDocument {
  if (!input || typeof input !== "object") throw new SchemaError("Документ структуры должен быть объектом");
  const raw = input as Record<string, unknown>;
  if (raw.version === 1 || (raw.version == null && !Array.isArray(raw.levels))) {
    return parseOrgDocument(migrateVersion1(raw));
  }
  if (raw.version !== 2) throw new SchemaError("Поддерживаются версии документа 1 и 2");
  if (!Array.isArray(raw.levels) || !Array.isArray(raw.units) || !Array.isArray(raw.employees)) {
    throw new SchemaError("В документе должны быть списки levels, units и employees");
  }
  const levels = raw.levels.map((item, index) => parseLevel(item, index));
  const units = raw.units.map((item, index) => parseUnit(item, index));
  const employees = raw.employees.map((item, index) => parseEmployee(item, index));
  const placed = ensurePersonBlocks(units, employees, levels);
  validateDocument(levels, placed, employees);
  return { version: 2, levels, units: placed, employees };
}

export function migrateVersion1(raw: Record<string, unknown>): OrgDocument {
  if (!Array.isArray(raw.units) || !Array.isArray(raw.employees)) {
    throw new SchemaError("В документе должны быть списки units и employees");
  }
  const levels = defaultLevels();
  const units: UnitRecord[] = raw.units.map((item, index) => {
    if (!item || typeof item !== "object") throw new SchemaError(`Блок #${index + 1} задан неверно`);
    const unit = item as Record<string, unknown>;
    const id = readUuid(unit.id, `Блок #${index + 1}: некорректный id`);
    const type = unit.type;
    if (typeof type !== "string" || !UNIT_TYPES.includes(type as UnitType)) {
      throw new SchemaError(`Блок ${id}: неизвестный тип`);
    }
    return {
      id,
      kind: "structure",
      levelId: type,
      name: readName(unit.name, `Блок ${id}: укажите название`),
      parentId: unit.parentId == null ? null : readUuid(unit.parentId, `Блок ${id}: некорректный родитель`),
      sortOrder: typeof unit.sortOrder === "number" && Number.isFinite(unit.sortOrder) ? unit.sortOrder : index + 1,
      employeeId: null,
    };
  });
  const employees = raw.employees.map((item, index) => parseEmployee(item, index));
  return { version: 2, levels, units: ensurePersonBlocks(units, employees, levels), employees };
}

function parseLevel(input: unknown, index: number): LevelRecord {
  if (!input || typeof input !== "object") throw new SchemaError(`Уровень #${index + 1} задан неверно`);
  const raw = input as Record<string, unknown>;
  const id = readLevelId(raw.id, `Уровень #${index + 1}: некорректный id`);
  const name = readName(raw.name, `Уровень ${id}: укажите название`);
  const color = typeof raw.color === "string" && COLOR.test(raw.color) ? raw.color.toLowerCase() : "";
  if (!color) throw new SchemaError(`Уровень «${name}»: укажите цвет в формате #RRGGBB`);
  const icon = typeof raw.icon === "string" ? raw.icon.trim() : "";
  if (!icon || icon.length > 4) throw new SchemaError(`Уровень «${name}»: укажите короткий значок`);
  const role = raw.role == null || raw.role === "" ? null : raw.role;
  if (role !== null && (typeof role !== "string" || !LEVEL_ROLES.includes(role as LevelRole))) {
    throw new SchemaError(`Уровень «${name}»: неизвестное назначение`);
  }
  const sortOrder = typeof raw.sortOrder === "number" && Number.isFinite(raw.sortOrder) ? raw.sortOrder : index + 1;
  return { id, name, color, icon, role: role as LevelRole | null, sortOrder };
}

function parseUnit(input: unknown, index: number): UnitRecord {
  if (!input || typeof input !== "object") throw new SchemaError(`Блок #${index + 1} задан неверно`);
  const raw = input as Record<string, unknown>;
  const id = readUuid(raw.id, `Блок #${index + 1}: некорректный id`);
  const kind = raw.kind;
  if (typeof kind !== "string" || !KINDS.includes(kind as BlockKind)) {
    throw new SchemaError(`Блок ${id}: выберите вид «Человек» или «Структура»`);
  }
  const levelId = readLevelId(raw.levelId, `Блок ${id}: некорректный уровень`);
  const parentId = raw.parentId == null ? null : readUuid(raw.parentId, `Блок ${id}: некорректный родитель`);
  const sortOrder = typeof raw.sortOrder === "number" && Number.isFinite(raw.sortOrder) ? raw.sortOrder : index + 1;
  const employeeId = raw.employeeId == null || raw.employeeId === "" ? null : readUuid(raw.employeeId, `Блок ${id}: некорректный сотрудник`);
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 200) : "";
  if (kind === "structure" && !name) throw new SchemaError(`Блок ${id}: укажите название`);
  if (kind === "person" && !employeeId) throw new SchemaError(`Блок ${id}: выберите сотрудника`);
  if (kind === "structure" && employeeId) throw new SchemaError(`Блок ${id}: структурный блок не ссылается на сотрудника`);
  return { id, kind: kind as BlockKind, levelId, name, parentId, sortOrder, employeeId };
}

function parseEmployee(input: unknown, index: number): EmployeeRecord {
  if (!input || typeof input !== "object") throw new SchemaError(`Сотрудник #${index + 1} задан неверно`);
  const raw = input as Record<string, unknown>;
  const id = readUuid(raw.id, `Сотрудник #${index + 1}: некорректный id`);
  const fullName = readName(raw.fullName, `Сотрудник ${id}: укажите ФИО`);
  const position = typeof raw.position === "string" ? raw.position.trim().slice(0, 200) : "";
  const legalEntity = readName(raw.legalEntity, `Сотрудник ${id}: укажите юридическое лицо`);
  const unitId = readUuid(raw.unitId, `Сотрудник ${id}: некорректный блок`);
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

function ensurePersonBlocks(units: UnitRecord[], employees: EmployeeRecord[], levels: LevelRecord[]): UnitRecord[] {
  const next = units.slice();
  const linked = new Set(next.filter((unit) => unit.kind === "person" && unit.employeeId).map((unit) => unit.employeeId));
  const personLevel = levels.find((level) => level.role === "person") ?? levels.find((level) => level.id === "person");
  if (!personLevel) return next;
  let order = next.reduce((max, unit) => Math.max(max, unit.sortOrder), 0);
  for (const employee of employees) {
    if (linked.has(employee.id)) continue;
    order += 1;
    next.push({
      id: crypto.randomUUID(),
      kind: "person",
      levelId: personLevel.id,
      name: employee.fullName,
      parentId: employee.unitId,
      sortOrder: order,
      employeeId: employee.id,
    });
  }
  return next;
}

function validateDocument(levels: LevelRecord[], units: UnitRecord[], employees: EmployeeRecord[]): void {
  if (levels.length === 0) throw new SchemaError("Добавьте хотя бы один уровень");
  const levelIds = new Set(levels.map((level) => level.id));
  if (levelIds.size !== levels.length) throw new SchemaError("Идентификаторы уровней должны быть уникальны");

  const byId = new Map(units.map((unit) => [unit.id, unit]));
  if (byId.size !== units.length) throw new SchemaError("Идентификаторы блоков должны быть уникальны");
  const employeeIds = new Set(employees.map((employee) => employee.id));
  if (employeeIds.size !== employees.length) throw new SchemaError("Идентификаторы сотрудников должны быть уникальны");

  const personOwners = new Map<string, string>();
  for (const unit of units) {
    if (!levelIds.has(unit.levelId)) throw new SchemaError(`У блока «${unit.name || unit.id}» неизвестный уровень`);
    if (unit.parentId) {
      if (unit.parentId === unit.id) throw new SchemaError(`Блок «${labelOf(unit, employees)}» нельзя вложить в самого себя`);
      if (!byId.has(unit.parentId)) throw new SchemaError(`У блока «${labelOf(unit, employees)}» нет родителя`);
    }
    if (unit.kind === "person") {
      if (!unit.employeeId || !employeeIds.has(unit.employeeId)) {
        throw new SchemaError("Блок человека должен ссылаться на карточку сотрудника");
      }
      const previous = personOwners.get(unit.employeeId);
      if (previous) throw new SchemaError("Один сотрудник не может занимать два блока человека");
      personOwners.set(unit.employeeId, unit.id);
    }
  }

  for (const unit of units) {
    const seen = new Set<string>();
    let current = unit.parentId;
    while (current) {
      if (current === unit.id) throw new SchemaError("В структуре получился цикл");
      if (seen.has(current)) throw new SchemaError("В структуре получился цикл");
      seen.add(current);
      current = byId.get(current)?.parentId ?? null;
    }
  }

  for (const employee of employees) {
    if (!byId.has(employee.unitId)) throw new SchemaError(`Сотрудник «${employee.fullName}» привязан к неизвестному блоку`);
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

function labelOf(unit: UnitRecord, employees: EmployeeRecord[]): string {
  if (unit.kind === "person" && unit.employeeId) {
    return employees.find((employee) => employee.id === unit.employeeId)?.fullName ?? unit.name ?? unit.id;
  }
  return unit.name || unit.id;
}

function readUuid(value: unknown, message: string): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new SchemaError(message);
  return value.toLowerCase();
}

function readLevelId(value: unknown, message: string): string {
  if (typeof value !== "string") throw new SchemaError(message);
  const id = value.trim();
  if (UUID.test(id)) return id.toLowerCase();
  if (LEVEL_ID.test(id)) return id;
  throw new SchemaError(message);
}

function readName(value: unknown, message: string): string {
  if (typeof value !== "string") throw new SchemaError(message);
  const name = value.trim();
  if (!name || name.length > 200) throw new SchemaError(message);
  return name;
}
