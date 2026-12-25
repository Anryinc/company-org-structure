import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { ContactError, normalizeEmail, normalizeTelegram } from "../shared/contacts.js";
import { SKILL_MAX_PER_EMPLOYEE, SkillError, normalizeSkillLabel } from "../shared/skills.js";
import type { EmployeeDTO, SearchHitDTO, SkillDTO, UnitDTO, UnitType } from "../shared/types.js";
import { HttpError } from "./errors.js";
import { fold, toLikePattern } from "./fold.js";

type UnitRow = {
  id: string;
  type: UnitType;
  name: string;
  name_folded: string;
  parent_id: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

type EmployeeJoinRow = {
  id: string;
  fullName: string;
  position: string;
  email: string | null;
  telegram: string | null;
  legalEntity: string;
  unitId: string;
  managerId: string | null;
  photoId: string | null;
  createdAt: number;
  updatedAt: number;
  team: string;
  division: string;
  department: string;
  company: string;
  companyId: string;
  managerName: string | null;
};

const PARENT_TYPE: Record<UnitType, UnitType | null> = {
  company: null,
  department: "company",
  division: "department",
  team: "division",
};

const EMPLOYEE_FROM = `
FROM employees e
JOIN org_units team ON team.id = e.unit_id AND team.type = 'team'
JOIN org_units division ON division.id = team.parent_id AND division.type = 'division'
JOIN org_units department ON department.id = division.parent_id AND department.type = 'department'
JOIN org_units company ON company.id = department.parent_id AND company.type = 'company'
LEFT JOIN employees m ON m.id = e.manager_id
`;

const EMPLOYEE_SELECT = `
SELECT
  e.id AS id,
  e.full_name AS fullName,
  e.position AS position,
  e.email AS email,
  e.telegram AS telegram,
  e.legal_entity AS legalEntity,
  e.unit_id AS unitId,
  e.manager_id AS managerId,
  e.photo_id AS photoId,
  e.created_at AS createdAt,
  e.updated_at AS updatedAt,
  team.name AS team,
  division.name AS division,
  department.name AS department,
  company.name AS company,
  company.id AS companyId,
  m.full_name AS managerName
${EMPLOYEE_FROM}
`;

export type UnitPatch = {
  name?: string;
  parentId?: string | null;
  sortOrder?: number;
};

export type EmployeeInput = {
  fullName: string;
  position?: string;
  email?: string | null;
  telegram?: string | null;
  legalEntity: string;
  unitId: string;
  managerId?: string | null;
};

export type EmployeePatch = {
  fullName?: string;
  position?: string;
  email?: string | null;
  telegram?: string | null;
  legalEntity?: string;
  unitId?: string;
  managerId?: string | null;
};

export function listOrg(db: Database.Database, companyId: string | null): { units: UnitDTO[]; employees: EmployeeDTO[] } {
  assertCompanyFilter(db, companyId);
  const rows = db
    .prepare("SELECT * FROM org_units ORDER BY sort_order ASC, name_folded ASC")
    .all() as UnitRow[];
  const visible = companyId ? rows.filter((row) => belongsToCompany(rows, row.id, companyId)) : rows;
  return {
    units: visible.map(toUnit),
    employees: queryEmployees(db, { companyId, pattern: null, limit: null }),
  };
}

export function searchEmployees(
  db: Database.Database,
  query: string,
  companyId: string | null,
  skillsOnly = false,
): SearchHitDTO[] {
  assertCompanyFilter(db, companyId);
  const pattern = toLikePattern(query);
  if (pattern === "%%") return [];
  if (skillsOnly) {
    const employees = queryEmployees(db, { companyId, pattern: null, skillPattern: pattern, limit: 30 });
    const needle = fold(query);
    return employees.map((employee) => ({
      ...employee,
      matchedSkills: employee.skills.filter((skill) => fold(skill.label).includes(needle)).map((skill) => skill.label),
    }));
  }
  const withoutAt = fold(query).replace(/^@+/, "");
  const telegramPattern = withoutAt && withoutAt !== fold(query) ? toLikePattern(withoutAt) : pattern;
  return queryEmployees(db, { companyId, pattern, telegramPattern, limit: 30 }).map((employee) => ({
    ...employee,
    matchedSkills: [],
  }));
}

export function getEmployee(db: Database.Database, id: string): EmployeeDTO | null {
  const row = db.prepare(`${EMPLOYEE_SELECT} WHERE e.id = ?`).get(id) as EmployeeJoinRow | undefined;
  if (!row) return null;
  return attachSkills(db, [toEmployee(row)])[0] ?? null;
}

export function createUnit(
  db: Database.Database,
  input: { type: UnitType; name: string; parentId: string | null },
): UnitDTO {
  const name = input.name.trim();
  assertParent(db, input.type, input.parentId);
  const now = Date.now();
  const id = randomUUID();
  const maxRow = (
    input.parentId
      ? db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS m FROM org_units WHERE parent_id = ?").get(input.parentId)
      : db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS m FROM org_units WHERE parent_id IS NULL").get()
  ) as { m: number };
  db.prepare(
    `INSERT INTO org_units (id, type, name, name_folded, parent_id, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.type, name, fold(name), input.parentId, maxRow.m + 1, now, now);
  return toUnit(mustUnit(db, id));
}

export function updateUnit(db: Database.Database, id: string, patch: UnitPatch): UnitDTO {
  const current = getUnit(db, id);
  if (!current) throw new HttpError(404, "NOT_FOUND", "Блок не найден");
  const name = patch.name !== undefined ? patch.name.trim() : current.name;
  const parentId = patch.parentId !== undefined ? patch.parentId : current.parent_id;
  const sortOrder = patch.sortOrder !== undefined ? patch.sortOrder : current.sort_order;
  if (!name) throw new HttpError(400, "VALIDATION", "Укажите название");
  if (patch.parentId !== undefined) assertParent(db, current.type, parentId, id);
  db.prepare(
    `UPDATE org_units
     SET name = ?, name_folded = ?, parent_id = ?, sort_order = ?, updated_at = ?
     WHERE id = ?`,
  ).run(name, fold(name), parentId, sortOrder, Date.now(), id);
  return toUnit(mustUnit(db, id));
}

export function deleteUnit(
  db: Database.Database,
  id: string,
  confirm: boolean,
): { photoIds: string[]; counts: { units: number; employees: number } } {
  const root = getUnit(db, id);
  if (!root) throw new HttpError(404, "NOT_FOUND", "Блок не найден");
  const unitIds: string[] = [];
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    unitIds.push(current);
    const children = db.prepare("SELECT id FROM org_units WHERE parent_id = ?").all(current) as Array<{ id: string }>;
    for (const child of children) stack.push(child.id);
  }
  const placeholders = unitIds.map(() => "?").join(",");
  const employees = db
    .prepare(`SELECT id, photo_id FROM employees WHERE unit_id IN (${placeholders})`)
    .all(...unitIds) as Array<{ id: string; photo_id: string | null }>;
  const counts = { units: unitIds.length - 1, employees: employees.length };
  if ((counts.units > 0 || counts.employees > 0) && !confirm) {
    throw new HttpError(
      409,
      "CONFIRM_REQUIRED",
      "В блоке есть вложенные элементы или сотрудники. Подтвердите удаление.",
      { counts },
    );
  }
  const employeeIds = employees.map((row) => row.id);
  const photoIds = employees.flatMap((row) => (row.photo_id ? [row.photo_id] : []));
  const remove = db.transaction(() => {
    if (employeeIds.length > 0) {
      const marks = employeeIds.map(() => "?").join(",");
      db.prepare(`UPDATE employees SET manager_id = NULL WHERE manager_id IN (${marks})`).run(...employeeIds);
      db.prepare(`DELETE FROM employees WHERE id IN (${marks})`).run(...employeeIds);
    }
    for (const unitId of [...unitIds].reverse()) {
      db.prepare("DELETE FROM org_units WHERE id = ?").run(unitId);
    }
  });
  remove();
  return { photoIds, counts };
}

export function createEmployee(db: Database.Database, input: EmployeeInput): EmployeeDTO {
  const fullName = input.fullName.trim();
  const position = (input.position ?? "").trim();
  const legalEntity = input.legalEntity.trim();
  const managerId = input.managerId ?? null;
  const contacts = readContacts(input.email, input.telegram);
  assertTeamPlacement(db, input.unitId);
  assertManager(db, null, managerId);
  const now = Date.now();
  const id = randomUUID();
  db.prepare(
    `INSERT INTO employees (
      id, full_name, name_folded, position, position_folded, email, email_folded, telegram, telegram_folded,
      legal_entity, legal_entity_folded, unit_id, manager_id, photo_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  ).run(
    id,
    fullName,
    fold(fullName),
    position,
    fold(position),
    contacts.email,
    folded(contacts.email),
    contacts.telegram,
    folded(contacts.telegram),
    legalEntity,
    fold(legalEntity),
    input.unitId,
    managerId,
    now,
    now,
  );
  const created = getEmployee(db, id);
  if (!created) throw new HttpError(500, "INTERNAL", "Не удалось сохранить сотрудника");
  return created;
}

export function updateEmployee(db: Database.Database, id: string, patch: EmployeePatch): EmployeeDTO {
  const current = getEmployee(db, id);
  if (!current) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
  const fullName = (patch.fullName ?? current.fullName).trim();
  const position = (patch.position ?? current.position).trim();
  const legalEntity = (patch.legalEntity ?? current.legalEntity).trim();
  const unitId = patch.unitId ?? current.unitId;
  const managerId = patch.managerId !== undefined ? patch.managerId : current.managerId;
  const contacts = readContacts(
    patch.email !== undefined ? patch.email : current.email,
    patch.telegram !== undefined ? patch.telegram : current.telegram,
  );
  if (!fullName) throw new HttpError(400, "VALIDATION", "Укажите ФИО");
  if (!legalEntity) throw new HttpError(400, "VALIDATION", "Укажите юридическое лицо");
  assertTeamPlacement(db, unitId);
  assertManager(db, id, managerId);
  db.prepare(
    `UPDATE employees
     SET full_name = ?, name_folded = ?, position = ?, position_folded = ?,
         email = ?, email_folded = ?, telegram = ?, telegram_folded = ?,
         legal_entity = ?, legal_entity_folded = ?, unit_id = ?, manager_id = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    fullName,
    fold(fullName),
    position,
    fold(position),
    contacts.email,
    folded(contacts.email),
    contacts.telegram,
    folded(contacts.telegram),
    legalEntity,
    fold(legalEntity),
    unitId,
    managerId,
    Date.now(),
    id,
  );
  const updated = getEmployee(db, id);
  if (!updated) throw new HttpError(500, "INTERNAL", "Не удалось обновить сотрудника");
  return updated;
}

export function deleteEmployee(db: Database.Database, id: string): { photoId: string | null } {
  const row = db.prepare("SELECT id, photo_id FROM employees WHERE id = ?").get(id) as
    | { id: string; photo_id: string | null }
    | undefined;
  if (!row) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
  const remove = db.transaction(() => {
    db.prepare("UPDATE employees SET manager_id = NULL WHERE manager_id = ?").run(id);
    db.prepare("DELETE FROM employees WHERE id = ?").run(id);
  });
  remove();
  return { photoId: row.photo_id };
}

export function setEmployeePhoto(db: Database.Database, employeeId: string, photoId: string): string | null {
  const row = db.prepare("SELECT photo_id FROM employees WHERE id = ?").get(employeeId) as
    | { photo_id: string | null }
    | undefined;
  if (!row) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
  db.prepare("UPDATE employees SET photo_id = ?, updated_at = ? WHERE id = ?").run(photoId, Date.now(), employeeId);
  return row.photo_id;
}

export function clearEmployeePhoto(db: Database.Database, employeeId: string): string | null {
  const row = db.prepare("SELECT photo_id FROM employees WHERE id = ?").get(employeeId) as
    | { photo_id: string | null }
    | undefined;
  if (!row) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
  db.prepare("UPDATE employees SET photo_id = NULL, updated_at = ? WHERE id = ?").run(Date.now(), employeeId);
  return row.photo_id;
}

export function employeeHasPhoto(db: Database.Database, photoId: string): boolean {
  const row = db.prepare("SELECT id FROM employees WHERE photo_id = ?").get(photoId) as { id: string } | undefined;
  return Boolean(row);
}

export function addSkill(db: Database.Database, employeeId: string, rawLabel: string): SkillDTO {
  if (!getEmployee(db, employeeId)) throw new HttpError(404, "NOT_FOUND", "Сотрудник не найден");
  const label = readSkillLabel(rawLabel);
  const folded = fold(label);
  const insert = db.transaction(() => {
    const count = db.prepare("SELECT COUNT(*) AS c FROM employee_skills WHERE employee_id = ?").get(employeeId) as {
      c: number;
    };
    if (count.c >= SKILL_MAX_PER_EMPLOYEE) {
      throw new HttpError(409, "SKILL_LIMIT", "У сотрудника уже 30 навыков");
    }
    const duplicate = db
      .prepare("SELECT id FROM employee_skills WHERE employee_id = ? AND label_folded = ?")
      .get(employeeId, folded) as { id: string } | undefined;
    if (duplicate) throw new HttpError(409, "DUPLICATE", "Такой навык уже есть");
    const id = randomUUID();
    db.prepare(
      "INSERT INTO employee_skills (id, employee_id, label, label_folded, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(id, employeeId, label, folded, Date.now());
    return { id, label };
  });
  return insert();
}

export function updateSkill(db: Database.Database, employeeId: string, skillId: string, rawLabel: string): SkillDTO {
  const current = db
    .prepare("SELECT id, label FROM employee_skills WHERE id = ? AND employee_id = ?")
    .get(skillId, employeeId) as { id: string; label: string } | undefined;
  if (!current) throw new HttpError(404, "NOT_FOUND", "Навык не найден");
  const label = readSkillLabel(rawLabel);
  const folded = fold(label);
  const duplicate = db
    .prepare("SELECT id FROM employee_skills WHERE employee_id = ? AND label_folded = ? AND id <> ?")
    .get(employeeId, folded, skillId) as { id: string } | undefined;
  if (duplicate) throw new HttpError(409, "DUPLICATE", "Такой навык уже есть");
  db.prepare("UPDATE employee_skills SET label = ?, label_folded = ? WHERE id = ?").run(label, folded, skillId);
  return { id: skillId, label };
}

export function deleteSkill(db: Database.Database, employeeId: string, skillId: string): void {
  const result = db.prepare("DELETE FROM employee_skills WHERE id = ? AND employee_id = ?").run(skillId, employeeId);
  if (result.changes === 0) throw new HttpError(404, "NOT_FOUND", "Навык не найден");
}

export function skillRateStatus(
  db: Database.Database,
  ip: string,
  config: { skillMaxAttempts: number; skillWindowMs: number },
  now = Date.now(),
): { limited: false } | { limited: true; retryAfter: number } {
  const since = now - config.skillWindowMs;
  db.prepare("DELETE FROM skill_attempts WHERE attempted_at < ?").run(since);
  const row = db
    .prepare("SELECT COUNT(*) AS c, MIN(attempted_at) AS oldest FROM skill_attempts WHERE ip = ? AND attempted_at >= ?")
    .get(ip.slice(0, 64), since) as { c: number; oldest: number | null };
  if (row.c < config.skillMaxAttempts) return { limited: false };
  const retryAfter =
    row.oldest === null ? Math.max(1, Math.ceil(config.skillWindowMs / 1000)) : Math.max(1, Math.ceil((row.oldest + config.skillWindowMs - now) / 1000));
  return { limited: true, retryAfter };
}

export function recordSkillAttempt(db: Database.Database, ip: string, now = Date.now()): void {
  db.prepare("INSERT INTO skill_attempts (ip, attempted_at) VALUES (?, ?)").run(ip.slice(0, 64), now);
}

function queryEmployees(
  db: Database.Database,
  opts: {
    companyId: string | null;
    pattern: string | null;
    telegramPattern?: string | null;
    skillPattern?: string | null;
    limit: number | null;
  },
): EmployeeDTO[] {
  const where: string[] = [];
  const params: Array<string | number | null> = [];
  if (opts.companyId) {
    where.push("company.id = ?");
    params.push(opts.companyId);
  }
  if (opts.pattern) {
    const columns = [
      "e.name_folded",
      "e.position_folded",
      "e.legal_entity_folded",
      "IFNULL(e.email_folded, '')",
      "IFNULL(e.telegram_folded, '')",
      "team.name_folded",
      "division.name_folded",
      "department.name_folded",
      "company.name_folded",
      "IFNULL(m.name_folded, '')",
    ];
    where.push(`(${columns.map((column) => `${column} LIKE ? ESCAPE '!'`).join(" OR ")})`);
    for (const column of columns) params.push(column.includes("telegram") ? (opts.telegramPattern ?? opts.pattern) : opts.pattern);
  }
  if (opts.skillPattern) {
    where.push(
      "EXISTS (SELECT 1 FROM employee_skills s WHERE s.employee_id = e.id AND s.label_folded LIKE ? ESCAPE '!')",
    );
    params.push(opts.skillPattern);
  }
  const sql = `${EMPLOYEE_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY e.name_folded ASC${
    opts.limit ? " LIMIT ?" : ""
  }`;
  if (opts.limit) params.push(opts.limit);
  const rows = db.prepare(sql).all(...params) as EmployeeJoinRow[];
  return attachSkills(db, rows.map(toEmployee));
}

function assertCompanyFilter(db: Database.Database, companyId: string | null): void {
  if (!companyId) return;
  const row = getUnit(db, companyId);
  if (!row) throw new HttpError(404, "NOT_FOUND", "Компания не найдена");
  if (row.type !== "company") throw new HttpError(400, "VALIDATION", "Фильтр ожидает компанию");
}

function belongsToCompany(rows: UnitRow[], id: string, companyId: string): boolean {
  const byId = new Map(rows.map((row) => [row.id, row]));
  let current = byId.get(id);
  let guard = 0;
  while (current && guard < 16) {
    if (current.id === companyId) return true;
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
    guard += 1;
  }
  return false;
}

function assertParent(db: Database.Database, type: UnitType, parentId: string | null, selfId?: string): void {
  const expected = PARENT_TYPE[type];
  if (expected === null) {
    if (parentId) throw new HttpError(400, "VALIDATION", "Компания размещается в корне");
    return;
  }
  if (!parentId) throw new HttpError(400, "VALIDATION", "Укажите родительский блок");
  if (selfId && parentId === selfId) {
    throw new HttpError(400, "VALIDATION", "Нельзя переместить блок внутрь самого себя");
  }
  const parent = getUnit(db, parentId);
  if (!parent || parent.type !== expected) {
    throw new HttpError(400, "VALIDATION", "Недопустимый уровень вложенности");
  }
  if (!selfId) return;
  let current: UnitRow | undefined = parent;
  const seen = new Set<string>();
  while (current) {
    if (current.id === selfId) throw new HttpError(400, "VALIDATION", "Нельзя переместить блок внутрь самого себя");
    if (seen.has(current.id)) break;
    seen.add(current.id);
    current = current.parent_id ? getUnit(db, current.parent_id) : undefined;
  }
}

function assertTeamPlacement(db: Database.Database, unitId: string): void {
  const team = getUnit(db, unitId);
  if (!team || team.type !== "team") {
    throw new HttpError(400, "VALIDATION", "Сотрудник привязывается к команде");
  }
  const division = team.parent_id ? getUnit(db, team.parent_id) : undefined;
  const department = division?.parent_id ? getUnit(db, division.parent_id) : undefined;
  const company = department?.parent_id ? getUnit(db, department.parent_id) : undefined;
  if (!division || division.type !== "division" || !department || department.type !== "department" || !company || company.type !== "company") {
    throw new HttpError(400, "VALIDATION", "Команда должна входить в отдел, департамент и компанию");
  }
}

function assertManager(db: Database.Database, employeeId: string | null, managerId: string | null): void {
  if (!managerId) return;
  if (employeeId && managerId === employeeId) {
    throw new HttpError(400, "VALIDATION", "Сотрудник не может быть своим руководителем");
  }
  let current: string | null = managerId;
  const seen = new Set<string>();
  for (let depth = 0; current && depth < 64; depth += 1) {
    if (employeeId && current === employeeId) {
      throw new HttpError(400, "VALIDATION", "В цепочке руководителей получился цикл");
    }
    if (seen.has(current)) throw new HttpError(400, "VALIDATION", "В цепочке руководителей получился цикл");
    seen.add(current);
    const row = db.prepare("SELECT manager_id FROM employees WHERE id = ?").get(current) as
      | { manager_id: string | null }
      | undefined;
    if (!row) throw new HttpError(400, "VALIDATION", "Руководитель не найден");
    current = row.manager_id;
  }
}

function getUnit(db: Database.Database, id: string): UnitRow | undefined {
  return db.prepare("SELECT * FROM org_units WHERE id = ?").get(id) as UnitRow | undefined;
}

function mustUnit(db: Database.Database, id: string): UnitRow {
  const row = getUnit(db, id);
  if (!row) throw new HttpError(500, "INTERNAL", "Блок не найден после сохранения");
  return row;
}

function toUnit(row: UnitRow): UnitDTO {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    parentId: row.parent_id,
    sortOrder: row.sort_order,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function readContacts(email: string | null | undefined, telegram: string | null | undefined): {
  email: string | null;
  telegram: string | null;
} {
  try {
    return { email: normalizeEmail(email), telegram: normalizeTelegram(telegram) };
  } catch (err) {
    if (err instanceof ContactError) throw new HttpError(400, "VALIDATION", err.message);
    throw err;
  }
}

function folded(value: string | null): string | null {
  return value ? fold(value) : null;
}

function readSkillLabel(raw: string): string {
  try {
    return normalizeSkillLabel(raw);
  } catch (err) {
    if (err instanceof SkillError) throw new HttpError(400, "VALIDATION", err.message);
    throw err;
  }
}

function attachSkills(db: Database.Database, employees: EmployeeDTO[]): EmployeeDTO[] {
  if (employees.length === 0) return employees;
  const marks = employees.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT id, employee_id AS employeeId, label FROM employee_skills
       WHERE employee_id IN (${marks}) ORDER BY label_folded ASC`,
    )
    .all(...employees.map((employee) => employee.id)) as Array<{ id: string; employeeId: string; label: string }>;
  const grouped = new Map<string, SkillDTO[]>();
  for (const row of rows) {
    const list = grouped.get(row.employeeId) ?? [];
    list.push({ id: row.id, label: row.label });
    grouped.set(row.employeeId, list);
  }
  return employees.map((employee) => ({ ...employee, skills: grouped.get(employee.id) ?? [] }));
}

function toEmployee(row: EmployeeJoinRow): EmployeeDTO {
  return {
    id: row.id,
    fullName: row.fullName,
    position: row.position,
    email: row.email,
    telegram: row.telegram,
    legalEntity: row.legalEntity,
    unitId: row.unitId,
    managerId: row.managerId,
    managerName: row.managerName,
    photoId: row.photoId,
    team: row.team,
    division: row.division,
    department: row.department,
    company: row.company,
    companyId: row.companyId,
    skills: [],
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}
