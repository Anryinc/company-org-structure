import { ContactError, normalizeEmail, normalizeTelegram } from "../shared/contacts.js";
import { fold } from "../shared/fold.js";
import { parseOrgDocument, SchemaError } from "../shared/schema.js";
import { SKILL_MAX_PER_EMPLOYEE, SkillError, normalizeSkillLabel } from "../shared/skills.js";
import type { EmployeeRecord, OrgDocument, UnitRecord, UnitType } from "../shared/types.js";

const PARENT_TYPE: Record<UnitType, UnitType | null> = {
  company: null,
  department: "company",
  division: "department",
  team: "division",
};

export class ModelError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ModelError";
    this.code = code;
  }
}

export type UnitDraft = { name: string; parentId: string | null };
export type EmployeeDraft = {
  fullName: string;
  position: string;
  email: string | null;
  telegram: string | null;
  legalEntity: string;
  unitId: string;
  managerId: string | null;
  skills?: string[];
};

export function cloneDocument(document: OrgDocument): OrgDocument {
  return structuredClone(document);
}

export function createUnit(document: OrgDocument, type: UnitType, draft: UnitDraft): UnitRecord {
  const name = draft.name.trim();
  if (!name) throw new ModelError("VALIDATION", "Укажите название");
  assertParent(document, type, draft.parentId);
  const siblings = document.units.filter((unit) => unit.parentId === draft.parentId);
  const sortOrder = siblings.reduce((max, unit) => Math.max(max, unit.sortOrder), 0) + 1;
  const unit: UnitRecord = {
    id: crypto.randomUUID(),
    type,
    name,
    parentId: draft.parentId,
    sortOrder,
  };
  document.units.push(unit);
  return unit;
}

export function updateUnit(document: OrgDocument, id: string, draft: UnitDraft): UnitRecord {
  const unit = unitById(document, id);
  const name = draft.name.trim();
  if (!name) throw new ModelError("VALIDATION", "Укажите название");
  if (draft.parentId !== unit.parentId) assertParent(document, unit.type, draft.parentId, unit.id);
  unit.name = name;
  unit.parentId = draft.parentId;
  return unit;
}

export function unitContents(document: OrgDocument, id: string): { units: number; employees: number } {
  const ids = descendantUnitIds(document, id);
  return {
    units: ids.length - 1,
    employees: document.employees.filter((employee) => ids.includes(employee.unitId)).length,
  };
}

export type UnitDeleteChoice = { mode: "cascade" } | { mode: "reparent"; targetId: string };

export function reorderUnit(document: OrgDocument, id: string, direction: -1 | 1): void {
  const unit = unitById(document, id);
  const siblings = document.units
    .filter((item) => item.parentId === unit.parentId)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "ru"));
  const index = siblings.findIndex((item) => item.id === id);
  const swap = siblings[index + direction];
  if (!swap) return;
  const currentOrder = unit.sortOrder;
  unit.sortOrder = swap.sortOrder;
  swap.sortOrder = currentOrder;
  if (unit.sortOrder === swap.sortOrder) {
    siblings.forEach((item, order) => {
      item.sortOrder = order + 1;
    });
    const nextIndex = index + direction;
    const current = siblings[index]!;
    siblings[index] = siblings[nextIndex]!;
    siblings[nextIndex] = current;
    siblings.forEach((item, order) => {
      item.sortOrder = order + 1;
    });
  }
}

export function deleteUnit(document: OrgDocument, id: string, choice: UnitDeleteChoice | boolean): string[] {
  const unit = unitById(document, id);
  const normalized: UnitDeleteChoice | null = choice === true ? { mode: "cascade" } : choice === false ? null : choice;
  const counts = unitContents(document, id);
  const nonempty = counts.units > 0 || counts.employees > 0;
  if (nonempty && !normalized) {
    throw new ModelError("CONFIRM_REQUIRED", "В блоке есть вложенные элементы или сотрудники. Выберите удаление или перенос.");
  }
  if (normalized?.mode === "reparent") {
    reparentContents(document, unit, normalized.targetId);
    const left = unitContents(document, id);
    if (left.units > 0 || left.employees > 0) {
      throw new ModelError("VALIDATION", "Не удалось перенести содержимое блока");
    }
  }
  const ids = descendantUnitIds(document, id);
  const employees = document.employees.filter((employee) => ids.includes(employee.unitId));
  const photoIds = employees.map((employee) => employee.photoId).filter((value): value is string => Boolean(value));
  const employeeIds = new Set(employees.map((employee) => employee.id));
  document.employees = document.employees.filter((employee) => !employeeIds.has(employee.id));
  for (const employee of document.employees) {
    if (employee.managerId && employeeIds.has(employee.managerId)) employee.managerId = null;
  }
  const remove = new Set(ids);
  document.units = document.units.filter((item) => !remove.has(item.id));
  return photoIds;
}

function reparentContents(document: OrgDocument, unit: UnitRecord, targetId: string): void {
  if (targetId === unit.id) throw new ModelError("VALIDATION", "Нельзя перенести содержимое в удаляемый блок");
  const target = unitById(document, targetId);
  const nested = new Set(descendantUnitIds(document, unit.id));
  if (nested.has(target.id)) throw new ModelError("VALIDATION", "Нельзя перенести содержимое внутрь удаляемого блока");
  if (unit.type === "team") {
    if (target.type !== "team") throw new ModelError("VALIDATION", "Сотрудников можно перенести только в другую команду");
    const moving = document.employees.filter((employee) => employee.unitId === unit.id);
    for (const employee of moving) employee.unitId = target.id;
    return;
  }
  if (target.type !== unit.type) {
    throw new ModelError("VALIDATION", "Содержимое можно перенести только в блок того же уровня");
  }
  const children = document.units.filter((item) => item.parentId === unit.id);
  let order = document.units
    .filter((item) => item.parentId === target.id)
    .reduce((max, item) => Math.max(max, item.sortOrder), 0);
  for (const child of children) {
    order += 1;
    child.parentId = target.id;
    child.sortOrder = order;
  }
}

export function createEmployee(document: OrgDocument, draft: EmployeeDraft): EmployeeRecord {
  const row = readEmployeeDraft(document, draft, null);
  const employee: EmployeeRecord = { id: crypto.randomUUID(), photoId: null, ...row };
  document.employees.push(employee);
  return employee;
}

export function updateEmployee(document: OrgDocument, id: string, draft: EmployeeDraft): EmployeeRecord {
  const current = employeeById(document, id);
  const row = readEmployeeDraft(document, draft, id);
  Object.assign(current, row);
  return current;
}

export function deleteEmployee(document: OrgDocument, id: string): string | null {
  const current = employeeById(document, id);
  const photoId = current.photoId;
  document.employees = document.employees.filter((employee) => employee.id !== id);
  for (const employee of document.employees) {
    if (employee.managerId === id) employee.managerId = null;
  }
  return photoId;
}

export function setEmployeePhoto(document: OrgDocument, id: string, photoId: string | null): string | null {
  const current = employeeById(document, id);
  const previous = current.photoId;
  current.photoId = photoId;
  return previous;
}

export function setEmployeeSkills(document: OrgDocument, id: string, labels: string[]): EmployeeRecord {
  const current = employeeById(document, id);
  const skills: string[] = [];
  const seen = new Set<string>();
  for (const raw of labels) {
    let label: string;
    try {
      label = normalizeSkillLabel(raw);
    } catch (err) {
      throw new ModelError("VALIDATION", err instanceof SkillError ? err.message : "Проверьте навык");
    }
    const folded = fold(label);
    if (seen.has(folded)) continue;
    seen.add(folded);
    skills.push(label);
  }
  if (skills.length > SKILL_MAX_PER_EMPLOYEE) {
    throw new ModelError("SKILL_LIMIT", "У сотрудника уже 30 навыков");
  }
  current.skills = skills;
  return current;
}

export function replaceDocument(next: unknown): OrgDocument {
  try {
    return parseOrgDocument(next);
  } catch (err) {
    throw new ModelError("VALIDATION", err instanceof SchemaError ? err.message : "Некорректный документ");
  }
}

function readEmployeeDraft(document: OrgDocument, draft: EmployeeDraft, selfId: string | null) {
  const fullName = draft.fullName.trim();
  const position = draft.position.trim();
  const legalEntity = draft.legalEntity.trim();
  if (!fullName) throw new ModelError("VALIDATION", "Укажите ФИО");
  if (!legalEntity) throw new ModelError("VALIDATION", "Укажите юридическое лицо");
  assertTeam(document, draft.unitId);
  assertManager(document, selfId, draft.managerId);
  let email: string | null;
  let telegram: string | null;
  try {
    email = normalizeEmail(draft.email);
    telegram = normalizeTelegram(draft.telegram);
  } catch (err) {
    throw new ModelError("VALIDATION", err instanceof ContactError ? err.message : "Проверьте почту и Telegram");
  }
  const skills = draft.skills ? setSkillsList(draft.skills) : selfId ? employeeById(document, selfId).skills : [];
  return { fullName, position, email, telegram, skills, legalEntity, unitId: draft.unitId, managerId: draft.managerId };
}

function setSkillsList(labels: string[]): string[] {
  const skills: string[] = [];
  const seen = new Set<string>();
  for (const raw of labels) {
    const label = normalizeSkillLabel(raw);
    const folded = fold(label);
    if (seen.has(folded)) continue;
    seen.add(folded);
    skills.push(label);
  }
  if (skills.length > SKILL_MAX_PER_EMPLOYEE) throw new ModelError("SKILL_LIMIT", "У сотрудника уже 30 навыков");
  return skills;
}

function unitById(document: OrgDocument, id: string): UnitRecord {
  const unit = document.units.find((item) => item.id === id);
  if (!unit) throw new ModelError("NOT_FOUND", "Блок не найден");
  return unit;
}

function employeeById(document: OrgDocument, id: string): EmployeeRecord {
  const employee = document.employees.find((item) => item.id === id);
  if (!employee) throw new ModelError("NOT_FOUND", "Сотрудник не найден");
  return employee;
}

function assertParent(document: OrgDocument, type: UnitType, parentId: string | null, selfId?: string): void {
  const expected = PARENT_TYPE[type];
  if (expected === null) {
    if (parentId) throw new ModelError("VALIDATION", "Компания размещается в корне");
    return;
  }
  if (!parentId) throw new ModelError("VALIDATION", "Укажите родительский блок");
  if (selfId && parentId === selfId) throw new ModelError("VALIDATION", "Нельзя переместить блок внутрь самого себя");
  const parent = document.units.find((unit) => unit.id === parentId);
  if (!parent || parent.type !== expected) throw new ModelError("VALIDATION", "Недопустимый уровень вложенности");
  if (!selfId) return;
  let current: UnitRecord | undefined = parent;
  const seen = new Set<string>();
  while (current) {
    if (current.id === selfId) throw new ModelError("VALIDATION", "Нельзя переместить блок внутрь самого себя");
    if (seen.has(current.id)) break;
    seen.add(current.id);
    current = current.parentId ? document.units.find((unit) => unit.id === current!.parentId) : undefined;
  }
}

function assertTeam(document: OrgDocument, unitId: string): void {
  const team = document.units.find((unit) => unit.id === unitId);
  if (!team || team.type !== "team") throw new ModelError("VALIDATION", "Сотрудник привязывается к команде");
}

function assertManager(document: OrgDocument, employeeId: string | null, managerId: string | null): void {
  if (!managerId) return;
  if (employeeId && managerId === employeeId) throw new ModelError("VALIDATION", "Сотрудник не может быть своим руководителем");
  let current: string | null = managerId;
  const seen = new Set<string>();
  for (let depth = 0; current && depth < 64; depth += 1) {
    if (employeeId && current === employeeId) throw new ModelError("VALIDATION", "В цепочке руководителей получился цикл");
    if (seen.has(current)) throw new ModelError("VALIDATION", "В цепочке руководителей получился цикл");
    seen.add(current);
    const row = document.employees.find((item) => item.id === current);
    if (!row) throw new ModelError("VALIDATION", "Руководитель не найден");
    current = row.managerId;
  }
}

function descendantUnitIds(document: OrgDocument, id: string): string[] {
  const ids: string[] = [];
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    ids.push(current);
    for (const child of document.units.filter((unit) => unit.parentId === current)) stack.push(child.id);
  }
  return ids;
}
