import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ContactError, mailtoHref, normalizeEmail, normalizeTelegram, telegramHref } from "../../shared/contacts.js";
import { SkillError, normalizeSkillLabel } from "../../shared/skills.js";
import type { BlockKind, EmployeeDTO, LevelRecord, UnitDTO } from "../../shared/types.js";
import { ancestry, defaultLevelId } from "../format.js";
import { Avatar } from "./OrgChart.js";

export type EmployeeDraft = {
  fullName: string;
  position: string;
  email: string | null;
  telegram: string | null;
  legalEntity: string;
  unitId: string;
  managerId: string | null;
  skills: string[];
  file: File | null;
  removePhoto: boolean;
};

export type BlockFormDraft = {
  kind: BlockKind;
  levelId: string;
  name: string;
  parentId: string | null;
  employeeId: string | null;
  employee: EmployeeDraft | null;
};

export function EmployeeCard({
  employee,
  admin,
  photoUrl,
  onClose,
  onManager,
  onEdit,
  onDelete,
}: {
  employee: EmployeeDTO;
  admin: boolean;
  photoUrl?: string;
  onClose: () => void;
  onManager: (id: string) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <section className="drawer" role="dialog" aria-labelledby="employee-title" data-testid="employee-card">
      <header className="drawer-head">
        <p className="kicker">Карточка сотрудника</p>
        <button type="button" className="text-btn" onClick={onClose} aria-label="Закрыть карточку">
          Закрыть
        </button>
      </header>
      <div className="card-hero">
        <Avatar name={employee.fullName} photoUrl={photoUrl} large />
        <div>
          <h2 id="employee-title">{employee.fullName}</h2>
          <p className="position">{employee.position || "Должность не указана"}</p>
        </div>
      </div>
      <dl className="facts">
        <div>
          <dt>Руководитель</dt>
          <dd>
            {employee.managerId && employee.managerName ? (
              <button type="button" className="linkish" onClick={() => onManager(employee.managerId!)}>
                {employee.managerName}
              </button>
            ) : (
              "Не назначен"
            )}
          </dd>
        </div>
        <div>
          <dt>Команда</dt>
          <dd>{employee.team || "Не указано"}</dd>
        </div>
        <div>
          <dt>Отдел</dt>
          <dd>{employee.division || "Не указано"}</dd>
        </div>
        <div>
          <dt>Департамент</dt>
          <dd>{employee.department || "Не указано"}</dd>
        </div>
        <div>
          <dt>Почта</dt>
          <dd>
            <ContactLink kind="email" value={employee.email} />
          </dd>
        </div>
        <div>
          <dt>Telegram</dt>
          <dd>
            <ContactLink kind="telegram" value={employee.telegram} />
          </dd>
        </div>
        <div>
          <dt>Оформлен</dt>
          <dd>{employee.legalEntity}</dd>
        </div>
        <div>
          <dt>Компания</dt>
          <dd>{employee.company || "Не указано"}</dd>
        </div>
      </dl>
      <section className="skills" aria-labelledby="skills-title">
        <h3 id="skills-title">Сильные стороны и навыки</h3>
        {employee.skills.length === 0 ? <p className="muted">Пока не указаны</p> : null}
        <ul className="skill-list">
          {employee.skills.map((skill) => (
            <li key={skill.id} className="skill-chip">
              <span>{skill.label}</span>
            </li>
          ))}
        </ul>
      </section>
      {admin ? (
        <div className="drawer-actions">
          <button type="button" className="primary" onClick={onEdit}>
            Редактировать
          </button>
          <button type="button" className="danger" data-testid="employee-delete" onClick={onDelete}>
            Удалить
          </button>
        </div>
      ) : null}
    </section>
  );
}

function ContactLink({ kind, value }: { kind: "email" | "telegram"; value: string | null }) {
  if (!value) return <>Не указано</>;
  if (kind === "email") {
    const href = mailtoHref(value);
    return href ? <a href={href}>{value}</a> : <>{value}</>;
  }
  const href = telegramHref(value);
  const label = `@${value.replace(/^@+/, "")}`;
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  ) : (
    <>{label}</>
  );
}

export function EmployeeForm({
  mode,
  employee,
  units,
  employees,
  presetUnitId,
  photoUrl,
  onCancel,
  onSubmit,
}: {
  mode: "create" | "edit";
  employee?: EmployeeDTO;
  units: UnitDTO[];
  employees: EmployeeDTO[];
  presetUnitId?: string;
  photoUrl?: string;
  onCancel: () => void;
  onSubmit: (draft: EmployeeDraft) => Promise<void>;
}) {
  const parents = units.slice().sort((a, b) => a.displayName.localeCompare(b.displayName, "ru"));
  const [fullName, setFullName] = useState(employee?.fullName ?? "");
  const [position, setPosition] = useState(employee?.position ?? "");
  const [email, setEmail] = useState(employee?.email ?? "");
  const [telegram, setTelegram] = useState(employee?.telegram ? `@${employee.telegram}` : "");
  const [legalEntity, setLegalEntity] = useState(employee?.legalEntity ?? "");
  const [unitId, setUnitId] = useState(employee?.unitId ?? presetUnitId ?? parents[0]?.id ?? "");
  const [managerId, setManagerId] = useState(employee?.managerId ?? "");
  const [skillList, setSkillList] = useState(employee?.skills.map((skill) => skill.label) ?? []);
  const [skillDraft, setSkillDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const managerOptions = useMemo(
    () =>
      employees
        .filter((item) => item.id !== employee?.id)
        .slice()
        .sort((a, b) => a.fullName.localeCompare(b.fullName, "ru")),
    [employees, employee?.id],
  );

  const entities = useMemo(() => {
    const values = new Set<string>();
    for (const unit of units) if (unit.levelRole === "company") values.add(unit.name);
    for (const item of employees) if (item.legalEntity) values.add(item.legalEntity);
    return [...values];
  }, [units, employees]);

  function addSkill() {
    const raw = skillDraft.trim();
    if (!raw) return;
    try {
      const label = normalizeSkillLabel(raw);
      setSkillList((prev) => (prev.some((item) => item.toLocaleLowerCase("ru-RU") === label.toLocaleLowerCase("ru-RU")) ? prev : [...prev, label]));
      setSkillDraft("");
      setError(null);
    } catch (err) {
      setError(err instanceof SkillError ? err.message : "Проверьте навык");
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!fullName.trim() || !legalEntity.trim() || !unitId) {
      setError("Заполните ФИО, юридическое лицо и блок");
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setError("Фото больше 5 МБ");
      return;
    }
    let normalizedEmail: string | null;
    let normalizedTelegram: string | null;
    try {
      normalizedEmail = normalizeEmail(email);
      normalizedTelegram = normalizeTelegram(telegram);
    } catch (err) {
      setError(err instanceof ContactError ? err.message : "Проверьте почту и Telegram");
      return;
    }
    const skillLabels: string[] = [];
    try {
      for (const part of [...skillList, skillDraft]) {
        if (!part.trim()) continue;
        skillLabels.push(normalizeSkillLabel(part));
      }
    } catch (err) {
      setError(err instanceof SkillError ? err.message : "Проверьте навыки");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        fullName: fullName.trim(),
        position: position.trim(),
        email: normalizedEmail,
        telegram: normalizedTelegram,
        legalEntity: legalEntity.trim(),
        unitId,
        managerId: managerId || null,
        skills: skillLabels,
        file,
        removePhoto,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
      setBusy(false);
    }
  }

  return (
    <form className="drawer" onSubmit={submit}>
      <header className="drawer-head">
        <p className="kicker">{mode === "create" ? "Новый сотрудник" : "Редактирование"}</p>
        <button type="button" className="text-btn" onClick={onCancel}>
          Закрыть
        </button>
      </header>
      <h2>{mode === "create" ? "Добавить сотрудника" : fullName || "Сотрудник"}</h2>
      <label>
        ФИО
        <input value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={200} required />
      </label>
      <label>
        Должность
        <input value={position} onChange={(event) => setPosition(event.target.value)} maxLength={200} />
      </label>
      <label>
        Почта
        <input type="email" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} autoComplete="off" />
      </label>
      <label>
        Telegram
        <input value={telegram} onChange={(event) => setTelegram(event.target.value)} maxLength={64} autoComplete="off" placeholder="@username" spellCheck={false} />
      </label>
      <label>
        Родительский блок
        <select value={unitId} onChange={(event) => setUnitId(event.target.value)} required>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {ancestry(parent, units)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Руководитель
        <select data-testid="employee-manager" value={managerId} onChange={(event) => setManagerId(event.target.value)}>
          <option value="">Без руководителя</option>
          {managerOptions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.fullName} · {item.company}
            </option>
          ))}
        </select>
      </label>
      <label>
        Оформлен
        <input value={legalEntity} onChange={(event) => setLegalEntity(event.target.value)} list="legal-entities" maxLength={200} required />
      </label>
      <datalist id="legal-entities">
        {entities.map((entity) => (
          <option key={entity} value={entity} />
        ))}
      </datalist>
      <div className="skill-editor">
        <span>Сильные стороны и навыки</span>
        <ul className="skill-list">
          {skillList.map((skill) => (
            <li key={skill} className="skill-chip">
              <span>{skill}</span>
              <button type="button" aria-label={`Удалить навык ${skill}`} onClick={() => setSkillList((prev) => prev.filter((item) => item !== skill))}>
                Удалить
              </button>
            </li>
          ))}
        </ul>
        <div className="skill-add">
          <input
            data-testid="employee-skill-input"
            value={skillDraft}
            onChange={(event) => setSkillDraft(event.target.value)}
            placeholder="Новый навык"
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              addSkill();
            }}
          />
          <button type="button" onClick={addSkill}>
            Добавить
          </button>
        </div>
      </div>
      <p className="hint">Компания, департамент, отдел и команда берутся из уровней блоков над человеком.</p>
      <label className="file">
        Фото
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setRemovePhoto(false);
          }}
        />
      </label>
      {preview ? <img className="preview" src={preview} alt="Предпросмотр фото" /> : null}
      {!preview && photoUrl && !removePhoto ? <img className="preview" src={photoUrl} alt="Текущее фото" /> : null}
      {employee?.photoId && !preview ? (
        <button type="button" className="danger" data-testid="employee-remove-photo" onClick={() => setRemovePhoto(true)}>
          {removePhoto ? "Фото будет удалено" : "Удалить фото"}
        </button>
      ) : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="drawer-actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Сохраняем…" : "Сохранить"}
        </button>
        <button type="button" onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  );
}

export function BlockForm({
  mode,
  unit,
  units,
  employees,
  levels,
  presetParentId,
  onCancel,
  onSubmit,
  onDelete,
}: {
  mode: "create" | "edit";
  unit?: UnitDTO;
  units: UnitDTO[];
  employees: EmployeeDTO[];
  levels: LevelRecord[];
  presetParentId: string | null;
  onCancel: () => void;
  onSubmit: (draft: BlockFormDraft) => Promise<void>;
  onDelete?: () => void;
}) {
  const parents = units.filter((item) => item.id !== unit?.id);
  const placed = new Set(units.filter((item) => item.kind === "person" && item.employeeId && item.id !== unit?.id).map((item) => item.employeeId));
  const freeEmployees = employees.filter((item) => !placed.has(item.id)).slice().sort((a, b) => a.fullName.localeCompare(b.fullName, "ru"));
  const [kind, setKind] = useState<BlockKind>(unit?.kind ?? "structure");
  const [levelId, setLevelId] = useState(unit?.levelId ?? defaultLevelId(levels, unit?.kind ?? "structure"));
  const [name, setName] = useState(unit?.kind === "structure" ? unit.name : "");
  const [parentId, setParentId] = useState(unit?.parentId ?? presetParentId ?? "");
  const [employeeMode, setEmployeeMode] = useState<"pick" | "create">(unit?.employeeId || freeEmployees.length > 0 ? "pick" : "create");
  const [employeeId, setEmployeeId] = useState(unit?.employeeId ?? freeEmployees[0]?.id ?? "");
  const linked = employees.find((item) => item.id === (unit?.employeeId ?? employeeId));
  const [fullName, setFullName] = useState(linked?.fullName ?? "");
  const [position, setPosition] = useState(linked?.position ?? "");
  const [legalEntity, setLegalEntity] = useState(linked?.legalEntity ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function chooseKind(next: BlockKind) {
    setKind(next);
    setLevelId(defaultLevelId(levels, next));
    setError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!levelId) {
      setError("Выберите уровень");
      return;
    }
    if (kind === "structure" && !name.trim()) {
      setError("Укажите название");
      return;
    }
    if (kind === "person" && employeeMode === "pick" && !employeeId) {
      setError("Выберите сотрудника");
      return;
    }
    if (kind === "person" && employeeMode === "create" && (!fullName.trim() || !legalEntity.trim())) {
      setError("Укажите ФИО и юридическое лицо");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        kind,
        levelId,
        name: name.trim(),
        parentId: parentId || null,
        employeeId: kind === "person" && employeeMode === "pick" ? employeeId : unit?.employeeId ?? null,
        employee:
          kind === "person" && employeeMode === "create"
            ? {
                fullName: fullName.trim(),
                position: position.trim(),
                email: linked?.email ?? null,
                telegram: linked?.telegram ?? null,
                legalEntity: legalEntity.trim(),
                unitId: parentId || units[0]?.id || "",
                managerId: linked?.managerId ?? null,
                skills: linked?.skills.map((skill) => skill.label) ?? [],
                file: null,
                removePhoto: false,
              }
            : null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
      setBusy(false);
    }
  }

  return (
    <form className="drawer" onSubmit={submit} data-testid="block-form">
      <header className="drawer-head">
        <p className="kicker">{mode === "create" ? "Новый блок" : "Изменить блок"}</p>
        <button type="button" className="text-btn" onClick={onCancel}>
          Закрыть
        </button>
      </header>
      <h2>{mode === "create" ? "Добавить блок" : unit?.displayName || "Блок"}</h2>
      <div className="kind-toggle" role="radiogroup" aria-label="Вид блока" data-testid="block-kind-toggle">
        <button type="button" role="radio" aria-checked={kind === "person"} data-testid="block-kind-person" className={kind === "person" ? "active" : ""} onClick={() => chooseKind("person")}>
          Человек
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={kind === "structure"}
          data-testid="block-kind-structure"
          className={kind === "structure" ? "active" : ""}
          onClick={() => chooseKind("structure")}
        >
          Структура
        </button>
      </div>
      <label>
        Уровень
        <select data-testid="block-level" value={levelId} onChange={(event) => setLevelId(event.target.value)}>
          {levels
            .slice()
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((level) => (
              <option key={level.id} value={level.id}>
                {level.icon} {level.name}
              </option>
            ))}
        </select>
      </label>
      <label>
        Куда вложить
        <select data-testid="block-parent" value={parentId} onChange={(event) => setParentId(event.target.value)}>
          <option value="">Корень структуры</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {ancestry(parent, units)}
            </option>
          ))}
        </select>
      </label>
      {kind === "structure" ? (
        <label>
          Название
          <input data-testid="block-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={200} required />
        </label>
      ) : (
        <>
          <div className="kind-toggle slim" role="radiogroup" aria-label="Карточка сотрудника">
            <button type="button" className={employeeMode === "pick" ? "active" : ""} data-testid="person-pick" onClick={() => setEmployeeMode("pick")}>
              Выбрать сотрудника
            </button>
            <button type="button" className={employeeMode === "create" ? "active" : ""} data-testid="person-create" onClick={() => setEmployeeMode("create")}>
              Создать карточку
            </button>
          </div>
          {employeeMode === "pick" ? (
            <label>
              Сотрудник
              <select data-testid="person-employee" value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
                {freeEmployees.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.fullName}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label>
                ФИО
                <input data-testid="person-fullname" value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={200} />
              </label>
              <label>
                Должность
                <input value={position} onChange={(event) => setPosition(event.target.value)} maxLength={200} />
              </label>
              <label>
                Оформлен
                <input value={legalEntity} onChange={(event) => setLegalEntity(event.target.value)} maxLength={200} />
              </label>
            </>
          )}
          <p className="hint">Блок человека открывает карточку сотрудника: ФИО, фото и должность берутся из неё.</p>
        </>
      )}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="drawer-actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Сохраняем…" : "Сохранить"}
        </button>
        <button type="button" onClick={onCancel}>
          Отмена
        </button>
        {onDelete ? (
          <button type="button" className="danger" data-testid="unit-delete" onClick={onDelete}>
            Удалить
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function TokenModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (token: string) => Promise<void>;
}) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(token.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось проверить токен");
      setBusy(false);
    }
  }

  return (
    <div className="modal-scrim">
      <form className="modal wide" onSubmit={submit} role="dialog" aria-labelledby="token-title" data-testid="admin-token-modal">
        <p className="kicker">Админка GitHub Pages</p>
        <h2 id="token-title">Токен доступа к репозиторию</h2>
        <p className="hint">
          Создайте fine-grained personal access token только для этого репозитория: GitHub → Settings → Developer settings →
          Fine-grained tokens. Права: Contents — Read and write. Токен хранится только в этой вкладке и не пишется в
          localStorage.
        </p>
        <label>
          Personal access token
          <input
            data-testid="admin-token"
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
            required
          />
        </label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="drawer-actions">
          <button type="submit" className="primary" data-testid="admin-token-submit" disabled={busy}>
            {busy ? "Проверяем…" : "Войти в админку"}
          </button>
          <button type="button" onClick={onClose}>
            Отмена
          </button>
        </div>
      </form>
    </div>
  );
}

export function ConfirmDialog({
  title,
  text,
  busy,
  confirmLabel = "Удалить",
  onCancel,
  onConfirm,
}: {
  title: string;
  text: string;
  busy: boolean;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-scrim">
      <div className="modal" role="alertdialog" aria-labelledby="confirm-title" data-testid="confirm-dialog">
        <h2 id="confirm-title">{title}</h2>
        <p>{text}</p>
        <div className="drawer-actions">
          <button type="button" className="danger" data-testid="confirm-accept" onClick={onConfirm} disabled={busy}>
            {busy ? "Выполняем…" : confirmLabel}
          </button>
          <button type="button" onClick={onCancel}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToolsDrawer({
  dirty,
  busy,
  status,
  onClose,
  onSave,
  onRotate,
  onExportJson,
  onExportCsv,
  onImport,
  onDiscard,
}: {
  dirty: boolean;
  busy: boolean;
  status: string | null;
  onClose: () => void;
  onSave: () => Promise<void>;
  onRotate: (next: string) => Promise<void>;
  onExportJson: () => void;
  onExportCsv: () => void;
  onImport: (file: File) => Promise<void>;
  onDiscard: () => Promise<void>;
}) {
  const [nextPass, setNextPass] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <section className="drawer" role="dialog" aria-labelledby="tools-title" data-testid="admin-tools">
      <header className="drawer-head">
        <p className="kicker">Админка</p>
        <button type="button" className="text-btn" onClick={onClose}>
          Закрыть
        </button>
      </header>
      <h2 id="tools-title">Сохранение и данные</h2>
      <p className="hint">
        Правки живут в памяти, пока вы не сохраните их одним коммитом в репозиторий. После пуша в main сайт на GitHub Pages
        обновится примерно за минуту.
      </p>
      <div className="drawer-actions">
        <button type="button" className="primary" data-testid="admin-save" disabled={!dirty || busy} onClick={() => void onSave()}>
          {busy ? "Сохраняем…" : "Сохранить в GitHub"}
        </button>
        <button type="button" data-testid="admin-discard" disabled={!dirty || busy} onClick={() => void onDiscard()}>
          Сбросить черновик
        </button>
      </div>
      {status ? <p className="hint">{status}</p> : null}
      <h3>Импорт и экспорт</h3>
      <p className="hint">Экспорт расшифровывает структуру только на ваш компьютер. Не кладите эти файлы в репозиторий.</p>
      <div className="drawer-actions">
        <button type="button" onClick={onExportJson}>
          Скачать JSON
        </button>
        <button type="button" onClick={onExportCsv}>
          Скачать CSV
        </button>
      </div>
      <label className="file">
        Импорт JSON или CSV
        <input
          type="file"
          accept=".json,.csv,application/json,text/csv"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            void onImport(file).catch((err: unknown) => setError(err instanceof Error ? err.message : "Не удалось импортировать"));
          }}
        />
      </label>
      <h3>Смена парольной фразы</h3>
      <p className="hint">Все файлы будут заново зашифрованы одним коммитом. Сообщите новую фразу сотрудникам по защищённому каналу.</p>
      <label>
        Новая парольная фраза
        <input data-testid="admin-rotate-pass" type="password" value={nextPass} onChange={(event) => setNextPass(event.target.value)} autoComplete="new-password" />
      </label>
      <div className="drawer-actions">
        <button
          type="button"
          data-testid="admin-rotate"
          disabled={busy || nextPass.trim().length < 8}
          onClick={() => {
            setError(null);
            void onRotate(nextPass.trim()).catch((err: unknown) => setError(err instanceof Error ? err.message : "Не удалось сменить фразу"));
          }}
        >
          Перешифровать и сохранить
        </button>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </section>
  );
}

export function DeleteUnitDialog({
  unit,
  nestedUnits,
  employees,
  targets,
  busy,
  onCancel,
  onCascade,
  onReparent,
}: {
  unit: UnitDTO;
  nestedUnits: number;
  employees: number;
  targets: UnitDTO[];
  busy: boolean;
  onCancel: () => void;
  onCascade: () => void;
  onReparent: (targetId: string) => void;
}) {
  const [targetId, setTargetId] = useState(targets[0]?.id ?? "");
  const nonempty = nestedUnits > 0 || employees > 0;
  return (
    <div className="modal-scrim">
      <div className="modal wide" role="alertdialog" aria-labelledby="delete-unit-title" data-testid="delete-unit-dialog">
        <h2 id="delete-unit-title">Удалить «{unit.name}»?</h2>
        {nonempty ? (
          <p>
            Внутри {nestedUnits} вложенных блоков, из них людей: {employees}. Можно удалить всё вместе или перенести содержимое
            в другой блок.
          </p>
        ) : (
          <p>Блок будет удалён в черновике. Чтобы опубликовать изменение, сохраните коммит.</p>
        )}
        {nonempty && targets.length > 0 ? (
          <label>
            Перенести содержимое в
            <select data-testid="delete-unit-target" value={targetId} onChange={(event) => setTargetId(event.target.value)}>
              {targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="drawer-actions">
          {nonempty && targets.length > 0 ? (
            <button type="button" data-testid="delete-unit-reparent" disabled={busy || !targetId} onClick={() => onReparent(targetId)}>
              Перенести и удалить блок
            </button>
          ) : null}
          <button type="button" className="danger" data-testid="delete-unit-cascade" disabled={busy} onClick={onCascade}>
            {busy ? "Выполняем…" : nonempty ? "Удалить вместе с содержимым" : "Удалить"}
          </button>
          <button type="button" onClick={onCancel}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}
