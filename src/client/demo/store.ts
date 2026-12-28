import { ContactError, normalizeEmail, normalizeTelegram } from "../../shared/contacts.js";
import { fold } from "../../shared/fold.js";
import { SKILL_MAX_PER_EMPLOYEE, SkillError, normalizeSkillLabel } from "../../shared/skills.js";
import type {
  AuditEntryDTO,
  EmployeeDTO,
  SearchHitDTO,
  SkillDTO,
  UnitDTO,
  UnitType,
} from "../../shared/types.js";
import { DemoError } from "./errors.js";
import { demoSeed } from "./seed.js";
import { DEMO_STORAGE_KEY, type DemoStorage } from "./storage.js";

const PARENT_TYPE: Record<UnitType, UnitType | null> = {
  company: null,
  department: "company",
  division: "department",
  team: "division",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const STATE_VERSION = 1;

type UnitRecord = {
  id: string;
  type: UnitType;
  name: string;
  parentId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

type EmployeeRecord = {
  id: string;
  fullName: string;
  position: string;
  email: string | null;
  telegram: string | null;
  legalEntity: string;
  unitId: string;
  managerId: string | null;
  photoId: string | null;
  createdAt: string;
  updatedAt: string;
};

type SkillRecord = {
  id: string;
  employeeId: string;
  label: string;
};

type DemoState = {
  version: number;
  units: UnitRecord[];
  employees: EmployeeRecord[];
  skills: SkillRecord[];
  photos: Record<string, string>;
  admin: boolean;
  audit: AuditEntryDTO[];
};

export type DemoStore = ReturnType<typeof createDemoStore>;

export function createDemoStore(storage: DemoStorage) {
  let state = load(storage);

  function persist(): void {
    try {
      storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      throw new DemoError(507, "STORAGE", "Не удалось сохранить демо-данные в браузере. Сбросьте демо или удалите крупные фото.");
    }
  }

  function now(): string {
    return new Date().toISOString();
  }

  function newId(): string {
    return crypto.randomUUID();
  }

  function audit(action: string, entityType: string | null, entityId: string | null): void {
    state.audit.unshift({
      id: newId(),
      createdAt: now(),
      actorLogin: state.admin ? "демо" : null,
      action,
      entityType,
      entityId,
      ip: null,
    });
    state.audit = state.audit.slice(0, 200);
  }

  function requireAdmin(): void {
    if (!state.admin) throw new DemoError(401, "UNAUTHORIZED", "Требуется авторизация");
  }

  function unitById(id: string): UnitRecord | undefined {
    return state.units.find((unit) => unit.id === id);
  }

  function employeeById(id: string): EmployeeRecord | undefined {
    return state.employees.find((employee) => employee.id === id);
  }

  function skillsOf(employeeId: string): SkillDTO[] {
    return state.skills
      .filter((skill) => skill.employeeId === employeeId)
      .slice()
      .sort((a, b) => fold(a.label).localeCompare(fold(b.label), "ru"))
      .map((skill) => ({ id: skill.id, label: skill.label }));
  }

  function ancestryNames(unitId: string): {
    team: string;
    division: string;
    department: string;
    company: string;
    companyId: string;
  } {
    const team = unitById(unitId);
    const division = team?.parentId ? unitById(team.parentId) : undefined;
    const department = division?.parentId ? unitById(division.parentId) : undefined;
    const company = department?.parentId ? unitById(department.parentId) : undefined;
    if (!team || team.type !== "team" || !division || !department || !company) {
      throw new DemoError(400, "VALIDATION", "Команда должна входить в отдел, департамент и компанию");
    }
    return {
      team: team.name,
      division: division.name,
      department: department.name,
      company: company.name,
      companyId: company.id,
    };
  }

  function toEmployee(row: EmployeeRecord): EmployeeDTO {
    const place = ancestryNames(row.unitId);
    const manager = row.managerId ? employeeById(row.managerId) : undefined;
    return {
      id: row.id,
      fullName: row.fullName,
      position: row.position,
      email: row.email,
      telegram: row.telegram,
      skills: skillsOf(row.id),
      legalEntity: row.legalEntity,
      unitId: row.unitId,
      managerId: row.managerId,
      managerName: manager?.fullName ?? null,
      photoId: row.photoId,
      team: place.team,
      division: place.division,
      department: place.department,
      company: place.company,
      companyId: place.companyId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  function toUnit(row: UnitRecord): UnitDTO {
    return {
      id: row.id,
      type: row.type,
      name: row.name,
      parentId: row.parentId,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  function belongsToCompany(unitId: string, companyId: string): boolean {
    let current = unitById(unitId);
    let guard = 0;
    while (current && guard < 16) {
      if (current.id === companyId) return true;
      current = current.parentId ? unitById(current.parentId) : undefined;
      guard += 1;
    }
    return false;
  }

  function assertCompanyFilter(companyId: string | null): void {
    if (!companyId) return;
    const row = unitById(companyId);
    if (!row) throw new DemoError(404, "NOT_FOUND", "Компания не найдена");
    if (row.type !== "company") throw new DemoError(400, "VALIDATION", "Фильтр ожидает компанию");
  }

  function assertParent(type: UnitType, parentId: string | null, selfId?: string): void {
    const expected = PARENT_TYPE[type];
    if (expected === null) {
      if (parentId) throw new DemoError(400, "VALIDATION", "Компания размещается в корне");
      return;
    }
    if (!parentId) throw new DemoError(400, "VALIDATION", "Укажите родительский блок");
    if (selfId && parentId === selfId) {
      throw new DemoError(400, "VALIDATION", "Нельзя переместить блок внутрь самого себя");
    }
    const parent = unitById(parentId);
    if (!parent || parent.type !== expected) {
      throw new DemoError(400, "VALIDATION", "Недопустимый уровень вложенности");
    }
    if (!selfId) return;
    let current: UnitRecord | undefined = parent;
    const seen = new Set<string>();
    while (current) {
      if (current.id === selfId) throw new DemoError(400, "VALIDATION", "Нельзя переместить блок внутрь самого себя");
      if (seen.has(current.id)) break;
      seen.add(current.id);
      current = current.parentId ? unitById(current.parentId) : undefined;
    }
  }

  function assertTeamPlacement(unitId: string): void {
    const team = unitById(unitId);
    if (!team || team.type !== "team") {
      throw new DemoError(400, "VALIDATION", "Сотрудник привязывается к команде");
    }
    ancestryNames(unitId);
  }

  function assertManager(employeeId: string | null, managerId: string | null): void {
    if (!managerId) return;
    if (employeeId && managerId === employeeId) {
      throw new DemoError(400, "VALIDATION", "Сотрудник не может быть своим руководителем");
    }
    let current: string | null = managerId;
    const seen = new Set<string>();
    for (let depth = 0; current && depth < 64; depth += 1) {
      if (employeeId && current === employeeId) {
        throw new DemoError(400, "VALIDATION", "В цепочке руководителей получился цикл");
      }
      if (seen.has(current)) throw new DemoError(400, "VALIDATION", "В цепочке руководителей получился цикл");
      seen.add(current);
      const row = employeeById(current);
      if (!row) throw new DemoError(400, "VALIDATION", "Руководитель не найден");
      current = row.managerId;
    }
  }

  function readContacts(email: string | null | undefined, telegram: string | null | undefined) {
    try {
      return { email: normalizeEmail(email), telegram: normalizeTelegram(telegram) };
    } catch (err) {
      if (err instanceof ContactError) throw new DemoError(400, "VALIDATION", err.message);
      throw err;
    }
  }

  function readSkillLabel(raw: string): string {
    try {
      return normalizeSkillLabel(raw);
    } catch (err) {
      if (err instanceof SkillError) throw new DemoError(400, "VALIDATION", err.message);
      throw err;
    }
  }

  function parseUuid(value: string | undefined, message: string): string {
    if (!value || !UUID.test(value)) throw new DemoError(400, "VALIDATION", message);
    return value.toLowerCase();
  }

  function listEmployees(companyId: string | null): EmployeeDTO[] {
    return state.employees
      .map(toEmployee)
      .filter((employee) => !companyId || employee.companyId === companyId)
      .sort((a, b) => fold(a.fullName).localeCompare(fold(b.fullName), "ru"));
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

  return {
    parseUuid,

    session() {
      return {
        user: state.admin ? { login: "демо" } : null,
        csrfToken: "demo-csrf",
      };
    },

    login() {
      state.admin = true;
      audit("auth.login", "user", null);
      persist();
      return this.session();
    },

    logout() {
      requireAdmin();
      audit("auth.logout", "user", null);
      state.admin = false;
      persist();
      return { ok: true };
    },

    listOrg(companyId: string | null) {
      assertCompanyFilter(companyId);
      const units = state.units
        .filter((unit) => !companyId || belongsToCompany(unit.id, companyId))
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder || fold(a.name).localeCompare(fold(b.name), "ru"))
        .map(toUnit);
      return { units, employees: listEmployees(companyId) };
    },

    search(query: string, companyId: string | null, skillsOnly: boolean): SearchHitDTO[] {
      assertCompanyFilter(companyId);
      const q = query.trim();
      if (!q) return [];
      if (q.length > 100) throw new DemoError(400, "VALIDATION", "Слишком длинный запрос");
      const employees = listEmployees(companyId);
      if (skillsOnly) {
        const needle = fold(q);
        return employees
          .filter((employee) => employee.skills.some((skill) => fold(skill.label).includes(needle)))
          .slice(0, 30)
          .map((employee) => ({
            ...employee,
            matchedSkills: employee.skills.filter((skill) => fold(skill.label).includes(needle)).map((skill) => skill.label),
          }));
      }
      return employees
        .filter((employee) => matchesQuery(employee, q))
        .slice(0, 30)
        .map((employee) => ({ ...employee, matchedSkills: [] }));
    },

    getEmployee(id: string): EmployeeDTO {
      const row = employeeById(parseUuid(id, "Некорректный идентификатор сотрудника"));
      if (!row) throw new DemoError(404, "NOT_FOUND", "Сотрудник не найден");
      return toEmployee(row);
    },

    addSkill(employeeId: string, rawLabel: string): EmployeeDTO {
      const id = parseUuid(employeeId, "Некорректный идентификатор сотрудника");
      if (!employeeById(id)) throw new DemoError(404, "NOT_FOUND", "Сотрудник не найден");
      const label = readSkillLabel(rawLabel);
      const folded = fold(label);
      const current = state.skills.filter((skill) => skill.employeeId === id);
      if (current.length >= SKILL_MAX_PER_EMPLOYEE) {
        throw new DemoError(409, "SKILL_LIMIT", "У сотрудника уже 30 навыков");
      }
      if (current.some((skill) => fold(skill.label) === folded)) {
        throw new DemoError(409, "DUPLICATE", "Такой навык уже есть");
      }
      const skill = { id: newId(), employeeId: id, label };
      state.skills.push(skill);
      audit("skill.add", "skill", skill.id);
      persist();
      return toEmployee(employeeById(id)!);
    },

    updateSkill(employeeId: string, skillId: string, rawLabel: string): EmployeeDTO {
      requireAdmin();
      const id = parseUuid(employeeId, "Некорректный идентификатор сотрудника");
      const sid = parseUuid(skillId, "Некорректный идентификатор навыка");
      const current = state.skills.find((skill) => skill.id === sid && skill.employeeId === id);
      if (!current) throw new DemoError(404, "NOT_FOUND", "Навык не найден");
      const label = readSkillLabel(rawLabel);
      const folded = fold(label);
      if (state.skills.some((skill) => skill.employeeId === id && skill.id !== sid && fold(skill.label) === folded)) {
        throw new DemoError(409, "DUPLICATE", "Такой навык уже есть");
      }
      current.label = label;
      audit("skill.update", "skill", sid);
      persist();
      return toEmployee(employeeById(id)!);
    },

    deleteSkill(employeeId: string, skillId: string): EmployeeDTO {
      requireAdmin();
      const id = parseUuid(employeeId, "Некорректный идентификатор сотрудника");
      const sid = parseUuid(skillId, "Некорректный идентификатор навыка");
      const before = state.skills.length;
      state.skills = state.skills.filter((skill) => !(skill.id === sid && skill.employeeId === id));
      if (state.skills.length === before) throw new DemoError(404, "NOT_FOUND", "Навык не найден");
      audit("skill.delete", "skill", sid);
      persist();
      const row = employeeById(id);
      if (!row) throw new DemoError(404, "NOT_FOUND", "Сотрудник не найден");
      return toEmployee(row);
    },

    createUnit(input: { type: UnitType; name: string; parentId: string | null }): UnitDTO {
      requireAdmin();
      const name = input.name.trim();
      if (!name) throw new DemoError(400, "VALIDATION", "Укажите название");
      assertParent(input.type, input.parentId);
      const stamp = now();
      const siblings = state.units.filter((unit) => unit.parentId === input.parentId);
      const sortOrder = siblings.reduce((max, unit) => Math.max(max, unit.sortOrder), 0) + 1;
      const unit: UnitRecord = {
        id: newId(),
        type: input.type,
        name,
        parentId: input.parentId,
        sortOrder,
        createdAt: stamp,
        updatedAt: stamp,
      };
      state.units.push(unit);
      audit("unit.create", "unit", unit.id);
      persist();
      return toUnit(unit);
    },

    updateUnit(id: string, patch: { name?: string; parentId?: string | null; sortOrder?: number }): UnitDTO {
      requireAdmin();
      const unitId = parseUuid(id, "Некорректный идентификатор блока");
      const current = unitById(unitId);
      if (!current) throw new DemoError(404, "NOT_FOUND", "Блок не найден");
      const name = patch.name !== undefined ? patch.name.trim() : current.name;
      const parentId = patch.parentId !== undefined ? patch.parentId : current.parentId;
      if (!name) throw new DemoError(400, "VALIDATION", "Укажите название");
      if (patch.parentId !== undefined) assertParent(current.type, parentId, unitId);
      current.name = name;
      current.parentId = parentId;
      if (patch.sortOrder !== undefined) current.sortOrder = patch.sortOrder;
      current.updatedAt = now();
      audit("unit.update", "unit", unitId);
      persist();
      return toUnit(current);
    },

    deleteUnit(id: string, confirm: boolean): { ok: true } {
      requireAdmin();
      const unitId = parseUuid(id, "Некорректный идентификатор блока");
      const root = unitById(unitId);
      if (!root) throw new DemoError(404, "NOT_FOUND", "Блок не найден");
      const unitIds: string[] = [];
      const stack = [unitId];
      while (stack.length > 0) {
        const current = stack.pop()!;
        unitIds.push(current);
        for (const child of state.units.filter((unit) => unit.parentId === current)) stack.push(child.id);
      }
      const employees = state.employees.filter((employee) => unitIds.includes(employee.unitId));
      const counts = { units: unitIds.length - 1, employees: employees.length };
      if ((counts.units > 0 || counts.employees > 0) && !confirm) {
        throw new DemoError(409, "CONFIRM_REQUIRED", "В блоке есть вложенные элементы или сотрудники. Подтвердите удаление.", {
          counts,
        });
      }
      const employeeIds = new Set(employees.map((employee) => employee.id));
      for (const employee of employees) {
        if (employee.photoId) delete state.photos[employee.photoId];
      }
      state.employees = state.employees.filter((employee) => !employeeIds.has(employee.id));
      for (const employee of state.employees) {
        if (employee.managerId && employeeIds.has(employee.managerId)) employee.managerId = null;
      }
      state.skills = state.skills.filter((skill) => !employeeIds.has(skill.employeeId));
      const remove = new Set(unitIds);
      state.units = state.units.filter((unit) => !remove.has(unit.id));
      audit("unit.delete", "unit", unitId);
      persist();
      return { ok: true };
    },

    createEmployee(input: {
      fullName: string;
      position?: string;
      email?: string | null;
      telegram?: string | null;
      legalEntity: string;
      unitId: string;
      managerId?: string | null;
    }): EmployeeDTO {
      requireAdmin();
      const fullName = input.fullName.trim();
      const position = (input.position ?? "").trim();
      const legalEntity = input.legalEntity.trim();
      if (!fullName) throw new DemoError(400, "VALIDATION", "Укажите ФИО");
      if (!legalEntity) throw new DemoError(400, "VALIDATION", "Укажите юридическое лицо");
      const contacts = readContacts(input.email, input.telegram);
      const unitId = parseUuid(input.unitId, "Некорректная команда");
      const managerId = input.managerId ? parseUuid(input.managerId, "Некорректный руководитель") : null;
      assertTeamPlacement(unitId);
      assertManager(null, managerId);
      const stamp = now();
      const row: EmployeeRecord = {
        id: newId(),
        fullName,
        position,
        email: contacts.email,
        telegram: contacts.telegram,
        legalEntity,
        unitId,
        managerId,
        photoId: null,
        createdAt: stamp,
        updatedAt: stamp,
      };
      state.employees.push(row);
      audit("employee.create", "employee", row.id);
      persist();
      return toEmployee(row);
    },

    updateEmployee(
      id: string,
      patch: {
        fullName?: string;
        position?: string;
        email?: string | null;
        telegram?: string | null;
        legalEntity?: string;
        unitId?: string;
        managerId?: string | null;
      },
    ): EmployeeDTO {
      requireAdmin();
      const employeeId = parseUuid(id, "Некорректный идентификатор сотрудника");
      const current = employeeById(employeeId);
      if (!current) throw new DemoError(404, "NOT_FOUND", "Сотрудник не найден");
      const fullName = (patch.fullName ?? current.fullName).trim();
      const position = (patch.position ?? current.position).trim();
      const legalEntity = (patch.legalEntity ?? current.legalEntity).trim();
      const unitId = patch.unitId ? parseUuid(patch.unitId, "Некорректная команда") : current.unitId;
      const managerId =
        patch.managerId !== undefined
          ? patch.managerId
            ? parseUuid(patch.managerId, "Некорректный руководитель")
            : null
          : current.managerId;
      const contacts = readContacts(
        patch.email !== undefined ? patch.email : current.email,
        patch.telegram !== undefined ? patch.telegram : current.telegram,
      );
      if (!fullName) throw new DemoError(400, "VALIDATION", "Укажите ФИО");
      if (!legalEntity) throw new DemoError(400, "VALIDATION", "Укажите юридическое лицо");
      assertTeamPlacement(unitId);
      assertManager(employeeId, managerId);
      current.fullName = fullName;
      current.position = position;
      current.email = contacts.email;
      current.telegram = contacts.telegram;
      current.legalEntity = legalEntity;
      current.unitId = unitId;
      current.managerId = managerId;
      current.updatedAt = now();
      audit("employee.update", "employee", employeeId);
      persist();
      return toEmployee(current);
    },

    deleteEmployee(id: string): { ok: true } {
      requireAdmin();
      const employeeId = parseUuid(id, "Некорректный идентификатор сотрудника");
      const current = employeeById(employeeId);
      if (!current) throw new DemoError(404, "NOT_FOUND", "Сотрудник не найден");
      if (current.photoId) delete state.photos[current.photoId];
      state.employees = state.employees.filter((employee) => employee.id !== employeeId);
      for (const employee of state.employees) {
        if (employee.managerId === employeeId) employee.managerId = null;
      }
      state.skills = state.skills.filter((skill) => skill.employeeId !== employeeId);
      audit("employee.delete", "employee", employeeId);
      persist();
      return { ok: true };
    },

    async setPhoto(employeeId: string, file: Blob): Promise<EmployeeDTO> {
      requireAdmin();
      const id = parseUuid(employeeId, "Некорректный идентификатор сотрудника");
      const current = employeeById(id);
      if (!current) throw new DemoError(404, "NOT_FOUND", "Сотрудник не найден");
      const dataUrl = await blobToPhotoDataUrl(file);
      const photoId = newId();
      if (current.photoId) delete state.photos[current.photoId];
      state.photos[photoId] = dataUrl;
      current.photoId = photoId;
      current.updatedAt = now();
      audit("employee.photo", "employee", id);
      persist();
      return toEmployee(current);
    },

    clearPhoto(employeeId: string): EmployeeDTO {
      requireAdmin();
      const id = parseUuid(employeeId, "Некорректный идентификатор сотрудника");
      const current = employeeById(id);
      if (!current) throw new DemoError(404, "NOT_FOUND", "Сотрудник не найден");
      if (current.photoId) delete state.photos[current.photoId];
      current.photoId = null;
      current.updatedAt = now();
      audit("employee.photo_delete", "employee", id);
      persist();
      return toEmployee(current);
    },

    photoUrl(photoId: string): string | null {
      return state.photos[photoId] ?? null;
    },

    listAudit(limit: number): AuditEntryDTO[] {
      requireAdmin();
      return state.audit.slice(0, Math.min(200, Math.max(1, limit)));
    },

    changePassword(): { ok: true; csrfToken: string } {
      requireAdmin();
      audit("auth.password_change", "user", null);
      persist();
      return { ok: true, csrfToken: "demo-csrf" };
    },

    reset() {
      const admin = state.admin;
      state = seededState();
      state.admin = admin;
      persist();
      return this.listOrg(null);
    },
  };
}

function load(storage: DemoStorage): DemoState {
  const raw = storage.getItem(DEMO_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as DemoState;
      if (parsed && parsed.version === STATE_VERSION && Array.isArray(parsed.units) && Array.isArray(parsed.employees)) {
        return {
          version: STATE_VERSION,
          units: parsed.units,
          employees: parsed.employees,
          skills: Array.isArray(parsed.skills) ? parsed.skills : [],
          photos: parsed.photos && typeof parsed.photos === "object" ? parsed.photos : {},
          admin: Boolean(parsed.admin),
          audit: Array.isArray(parsed.audit) ? parsed.audit : [],
        };
      }
    } catch {
      // Fall through to a fresh seed if the saved payload is unreadable.
    }
  }
  const fresh = seededState();
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(fresh));
  return fresh;
}

function seededState(): DemoState {
  const seed = demoSeed();
  const stamp = new Date().toISOString();
  const units: UnitRecord[] = seed.units.map((unit, index) => ({
    ...unit,
    sortOrder: index + 1,
    createdAt: stamp,
    updatedAt: stamp,
  }));
  const employees: EmployeeRecord[] = [];
  const skills: SkillRecord[] = [];
  let skillSeq = 1;
  for (const person of seed.employees) {
    let email: string | null = null;
    let telegram: string | null = null;
    try {
      email = normalizeEmail(person.email);
      telegram = normalizeTelegram(person.telegram);
    } catch {
      email = person.email;
      telegram = person.telegram;
    }
    employees.push({
      id: person.id,
      fullName: person.fullName,
      position: person.position,
      email,
      telegram,
      legalEntity: person.legalEntity,
      unitId: person.unitId,
      managerId: person.managerId,
      photoId: null,
      createdAt: stamp,
      updatedAt: stamp,
    });
    for (const label of person.skills) {
      skills.push({
        id: `00000000-0000-4000-9000-${skillSeq.toString(16).padStart(12, "0")}`,
        employeeId: person.id,
        label,
      });
      skillSeq += 1;
    }
  }
  return {
    version: STATE_VERSION,
    units,
    employees,
    skills,
    photos: {},
    admin: false,
    audit: [],
  };
}

async function blobToPhotoDataUrl(file: Blob): Promise<string> {
  if (file.size === 0) throw new DemoError(400, "NO_FILE", "Выберите файл");
  if (file.size > MAX_PHOTO_BYTES) throw new DemoError(413, "TOO_LARGE", "Файл больше 5 МБ");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectImage(bytes);
  if (!kind) throw new DemoError(400, "UNSUPPORTED_TYPE", "Допустимы только изображения JPEG, PNG или WebP");
  const mime = kind === "jpeg" ? "image/jpeg" : kind === "png" ? "image/png" : "image/webp";
  if (typeof document !== "undefined") {
    try {
      return await resizeToDataUrl(bytes, mime);
    } catch {
      // Keep the original bytes if canvas is unavailable.
    }
  }
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

function detectImage(buf: Uint8Array): "jpeg" | "png" | "webp" | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function resizeToDataUrl(bytes: Uint8Array, mime: string): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImage(url);
    const max = 800;
    const scale = Math.min(1, max / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const webp = canvas.toDataURL("image/webp", 0.82);
    if (webp.startsWith("data:image/webp")) return webp;
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image"));
    image.src = url;
  });
}
