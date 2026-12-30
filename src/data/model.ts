import { ContactError, normalizeEmail, normalizeTelegram } from "../shared/contacts.js";
import { fold } from "../shared/fold.js";
import { defaultLevels, levelByRole } from "../shared/levels.js";
import { parseOrgDocument, SchemaError } from "../shared/schema.js";
import { SKILL_MAX_PER_EMPLOYEE, SkillError, normalizeSkillLabel } from "../shared/skills.js";
import type { BlockKind, EmployeeRecord, LevelRecord, LevelRole, OrgDocument, UnitRecord } from "../shared/types.js";

export class ModelError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ModelError";
    this.code = code;
  }
}

export type BlockDraft = {
  kind: BlockKind;
  levelId: string;
  name: string;
  parentId: string | null;
  employeeId: string | null;
};

export type UnitDraft = { name: string; parentId: string | null; levelId?: string };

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

export type LevelDraft = {
  name: string;
  color: string;
  icon: string;
  role: LevelRole | null;
};

export function cloneDocument(document: OrgDocument): OrgDocument {
  return structuredClone(document);
}

export function createBlock(document: OrgDocument, draft: BlockDraft): UnitRecord {
  const kind = draft.kind;
  const level = levelById(document, draft.levelId);
  assertParent(document, draft.parentId);
  const siblings = document.units.filter((unit) => unit.parentId === draft.parentId);
  const sortOrder = siblings.reduce((max, unit) => Math.max(max, unit.sortOrder), 0) + 1;
  let name = draft.name.trim();
  let employeeId: string | null = null;
  if (kind === "person") {
    if (!draft.employeeId) throw new ModelError("VALIDATION", "Выберите сотрудника");
    const employee = employeeById(document, draft.employeeId);
    assertUniquePerson(document, employee.id);
    employeeId = employee.id;
    name = employee.fullName;
    employee.unitId = homeUnitId(document, draft.parentId) ?? employee.unitId;
  } else if (!name) {
    throw new ModelError("VALIDATION", "Укажите название");
  }
  const unit: UnitRecord = {
    id: crypto.randomUUID(),
    kind,
    levelId: level.id,
    name,
    parentId: draft.parentId,
    sortOrder,
    employeeId,
  };
  document.units.push(unit);
  return unit;
}

export function createUnit(document: OrgDocument, type: string, draft: UnitDraft): UnitRecord {
  const levelId = draft.levelId ?? type;
  return createBlock(document, {
    kind: "structure",
    levelId,
    name: draft.name,
    parentId: draft.parentId,
    employeeId: null,
  });
}

export function updateBlock(document: OrgDocument, id: string, draft: BlockDraft): UnitRecord {
  const unit = unitById(document, id);
  levelById(document, draft.levelId);
  if (draft.parentId !== unit.parentId) assertParent(document, draft.parentId, unit.id);
  else if (draft.parentId) assertParent(document, draft.parentId, unit.id);
  unit.kind = draft.kind;
  unit.levelId = draft.levelId;
  unit.parentId = draft.parentId;
  if (draft.kind === "person") {
    if (!draft.employeeId) throw new ModelError("VALIDATION", "Выберите сотрудника");
    const employee = employeeById(document, draft.employeeId);
    assertUniquePerson(document, employee.id, unit.id);
    unit.employeeId = employee.id;
    unit.name = employee.fullName;
    employee.unitId = homeUnitId(document, draft.parentId) ?? employee.unitId;
  } else {
    const name = draft.name.trim();
    if (!name) throw new ModelError("VALIDATION", "Укажите название");
    unit.name = name;
    unit.employeeId = null;
  }
  return unit;
}

export function updateUnit(document: OrgDocument, id: string, draft: UnitDraft): UnitRecord {
  const unit = unitById(document, id);
  return updateBlock(document, id, {
    kind: unit.kind,
    levelId: draft.levelId ?? unit.levelId,
    name: draft.name,
    parentId: draft.parentId,
    employeeId: unit.employeeId,
  });
}

export function unitContents(document: OrgDocument, id: string): { units: number; employees: number } {
  const ids = descendantUnitIds(document, id);
  const nested = document.units.filter((unit) => ids.includes(unit.id) && unit.id !== id);
  return {
    units: nested.length,
    employees: nested.filter((unit) => unit.kind === "person").length,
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
  const nonempty = counts.units > 0;
  if (nonempty && !normalized) {
    throw new ModelError("CONFIRM_REQUIRED", "В блоке есть вложенные элементы. Выберите удаление или перенос.");
  }
  if (normalized?.mode === "reparent") {
    reparentContents(document, unit, normalized.targetId);
    const left = unitContents(document, id);
    if (left.units > 0) throw new ModelError("VALIDATION", "Не удалось перенести содержимое блока");
  }
  const ids = descendantUnitIds(document, id);
  const remove = new Set(ids);
  const employeeIds = new Set(
    document.units.filter((item) => remove.has(item.id) && item.kind === "person" && item.employeeId).map((item) => item.employeeId!),
  );
  const photos = document.employees
    .filter((employee) => employeeIds.has(employee.id))
    .map((employee) => employee.photoId)
    .filter((value): value is string => Boolean(value));
  document.employees = document.employees.filter((employee) => !employeeIds.has(employee.id));
  for (const employee of document.employees) {
    if (employee.managerId && employeeIds.has(employee.managerId)) employee.managerId = null;
  }
  document.units = document.units.filter((item) => !remove.has(item.id));
  return photos;
}

function reparentContents(document: OrgDocument, unit: UnitRecord, targetId: string): void {
  if (targetId === unit.id) throw new ModelError("VALIDATION", "Нельзя перенести содержимое в удаляемый блок");
  const target = unitById(document, targetId);
  const nested = new Set(descendantUnitIds(document, unit.id));
  if (nested.has(target.id)) throw new ModelError("VALIDATION", "Нельзя перенести содержимое внутрь удаляемого блока");
  const children = document.units.filter((item) => item.parentId === unit.id);
  let order = document.units
    .filter((item) => item.parentId === target.id)
    .reduce((max, item) => Math.max(max, item.sortOrder), 0);
  for (const child of children) {
    order += 1;
    child.parentId = target.id;
    child.sortOrder = order;
    if (child.kind === "person" && child.employeeId) {
      const employee = document.employees.find((item) => item.id === child.employeeId);
      if (employee) employee.unitId = homeUnitId(document, target.id) ?? employee.unitId;
    }
  }
}

export function createEmployee(document: OrgDocument, draft: EmployeeDraft): EmployeeRecord {
  const row = readEmployeeDraft(document, draft, null);
  const employee: EmployeeRecord = { id: crypto.randomUUID(), photoId: null, ...row, unitId: row.unitId || crypto.randomUUID() };
  document.employees.push(employee);
  const personLevel = levelByRole(document.levels, "person") ?? document.levels[0];
  if (!personLevel) throw new ModelError("VALIDATION", "Сначала добавьте уровень");
  const parentId = draft.unitId && document.units.some((unit) => unit.id === draft.unitId) ? draft.unitId : null;
  const block = createBlock(document, {
    kind: "person",
    levelId: personLevel.id,
    name: employee.fullName,
    parentId,
    employeeId: employee.id,
  });
  if (!parentId) employee.unitId = block.id;
  return employee;
}

export function updateEmployee(document: OrgDocument, id: string, draft: EmployeeDraft): EmployeeRecord {
  const current = employeeById(document, id);
  const row = readEmployeeDraft(document, draft, id);
  Object.assign(current, row);
  const block = document.units.find((unit) => unit.kind === "person" && unit.employeeId === id);
  if (block) {
    block.name = current.fullName;
    if (block.parentId !== draft.unitId) {
      assertParent(document, draft.unitId, block.id);
      block.parentId = draft.unitId;
    }
  }
  return current;
}

export function deleteEmployee(document: OrgDocument, id: string): string | null {
  const current = employeeById(document, id);
  const photoId = current.photoId;
  const block = document.units.find((unit) => unit.kind === "person" && unit.employeeId === id);
  if (block) {
    const children = document.units.filter((unit) => unit.parentId === block.id);
    for (const child of children) child.parentId = block.parentId;
    document.units = document.units.filter((unit) => unit.id !== block.id);
  }
  document.employees = document.employees.filter((employee) => employee.id !== id);
  for (const employee of document.employees) {
    if (employee.managerId === id) employee.managerId = null;
    if (employee.unitId === block?.id) employee.unitId = block.parentId ?? employee.unitId;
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

export function createLevel(document: OrgDocument, draft: LevelDraft): LevelRecord {
  const row = readLevelDraft(draft);
  const sortOrder = document.levels.reduce((max, level) => Math.max(max, level.sortOrder), 0) + 1;
  const level: LevelRecord = { id: crypto.randomUUID(), sortOrder, ...row };
  document.levels.push(level);
  return level;
}

export function updateLevel(document: OrgDocument, id: string, draft: LevelDraft): LevelRecord {
  const level = levelById(document, id);
  Object.assign(level, readLevelDraft(draft));
  return level;
}

export function reorderLevel(document: OrgDocument, id: string, direction: -1 | 1): void {
  const levels = document.levels.slice().sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "ru"));
  const index = levels.findIndex((level) => level.id === id);
  const swap = levels[index + direction];
  if (index < 0 || !swap) return;
  const current = levels[index]!;
  const order = current.sortOrder;
  current.sortOrder = swap.sortOrder;
  swap.sortOrder = order;
  if (current.sortOrder === swap.sortOrder) {
    levels.forEach((level, next) => {
      level.sortOrder = next + 1;
    });
    levels[index] = swap;
    levels[index + direction] = current;
    levels.forEach((level, next) => {
      level.sortOrder = next + 1;
    });
  }
}

export function deleteLevel(document: OrgDocument, id: string): void {
  levelById(document, id);
  if (document.levels.length <= 1) throw new ModelError("VALIDATION", "Должен остаться хотя бы один уровень");
  if (document.units.some((unit) => unit.levelId === id)) {
    throw new ModelError("VALIDATION", "Сначала назначьте блокам другой уровень");
  }
  document.levels = document.levels.filter((level) => level.id !== id);
}

export function replaceDocument(next: unknown): OrgDocument {
  try {
    return parseOrgDocument(next);
  } catch (err) {
    throw new ModelError("VALIDATION", err instanceof SchemaError ? err.message : "Некорректный документ");
  }
}

export function ensureLevels(document: OrgDocument): void {
  if (document.levels.length === 0) document.levels = defaultLevels();
}

function readEmployeeDraft(document: OrgDocument, draft: EmployeeDraft, selfId: string | null) {
  const fullName = draft.fullName.trim();
  const position = draft.position.trim();
  const legalEntity = draft.legalEntity.trim();
  if (!fullName) throw new ModelError("VALIDATION", "Укажите ФИО");
  if (!legalEntity) throw new ModelError("VALIDATION", "Укажите юридическое лицо");
  if (draft.unitId) assertHome(document, draft.unitId);
  else if (selfId) assertHome(document, employeeById(document, selfId).unitId);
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

function readLevelDraft(draft: LevelDraft): Omit<LevelRecord, "id" | "sortOrder"> {
  const name = draft.name.trim();
  const icon = draft.icon.trim();
  const color = draft.color.trim().toLowerCase();
  if (!name) throw new ModelError("VALIDATION", "Укажите название уровня");
  if (!/^#[0-9a-f]{6}$/.test(color)) throw new ModelError("VALIDATION", "Цвет уровня задайте как #RRGGBB");
  if (!icon || icon.length > 4) throw new ModelError("VALIDATION", "Укажите короткий значок уровня");
  return { name, color, icon, role: draft.role };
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

function levelById(document: OrgDocument, id: string): LevelRecord {
  const level = document.levels.find((item) => item.id === id);
  if (!level) throw new ModelError("VALIDATION", "Выберите уровень блока");
  return level;
}

function assertParent(document: OrgDocument, parentId: string | null, selfId?: string): void {
  if (!parentId) return;
  if (selfId && parentId === selfId) throw new ModelError("VALIDATION", "Нельзя переместить блок внутрь самого себя");
  const parent = document.units.find((unit) => unit.id === parentId);
  if (!parent) throw new ModelError("VALIDATION", "Родительский блок не найден");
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

function assertHome(document: OrgDocument, unitId: string): void {
  if (!document.units.some((unit) => unit.id === unitId)) {
    throw new ModelError("VALIDATION", "Выберите блок, куда входит сотрудник");
  }
}

function assertUniquePerson(document: OrgDocument, employeeId: string, selfId?: string): void {
  const existing = document.units.find((unit) => unit.kind === "person" && unit.employeeId === employeeId && unit.id !== selfId);
  if (existing) throw new ModelError("VALIDATION", "Этот сотрудник уже стоит в структуре. Один человек не может занимать два блока.");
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

function homeUnitId(document: OrgDocument, parentId: string | null): string | null {
  let current = parentId ? document.units.find((unit) => unit.id === parentId) : undefined;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    if (current.kind === "structure") return current.id;
    seen.add(current.id);
    current = current.parentId ? document.units.find((unit) => unit.id === current!.parentId) : undefined;
  }
  return parentId;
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
