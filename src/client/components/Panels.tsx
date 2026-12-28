import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ContactError, mailtoHref, normalizeEmail, normalizeTelegram, telegramHref } from "../../shared/contacts.js";
import { SkillError, normalizeSkillLabel } from "../../shared/skills.js";
import type { AuditEntryDTO, EmployeeDTO, UnitDTO, UnitType } from "../../shared/types.js";
import { api } from "../api.js";
import { ACTION_LABEL, ADD_LABEL, PARENT_TYPE, UNIT_LABEL, ancestry, formatWhen } from "../format.js";
import { Avatar } from "./OrgChart.js";

type EmployeeDraft = {
  fullName: string;
  position: string;
  email: string | null;
  telegram: string | null;
  legalEntity: string;
  unitId: string;
  managerId: string | null;
  file: File | null;
  removePhoto: boolean;
};

type UnitDraft = { name: string; parentId: string | null };

export function EmployeeCard({
  employee,
  admin,
  onClose,
  onManager,
  onEdit,
  onDelete,
  onChanged,
}: {
  employee: EmployeeDTO;
  admin: boolean;
  onClose: () => void;
  onManager: (id: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  onChanged: (employee: EmployeeDTO) => void;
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
        <Avatar name={employee.fullName} photoId={employee.photoId} large />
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
          <dd>{employee.team}</dd>
        </div>
        <div>
          <dt>Отдел</dt>
          <dd>{employee.division}</dd>
        </div>
        <div>
          <dt>Департамент</dt>
          <dd>{employee.department}</dd>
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
          <dd>{employee.company}</dd>
        </div>
      </dl>
      <SkillEditor employee={employee} admin={admin} onChanged={onChanged} />
      {admin ? (
        <div className="drawer-actions">
          <button type="button" className="primary" onClick={onEdit}>
            Редактировать
          </button>
          <button type="button" className="danger" onClick={onDelete}>
            Удалить
          </button>
        </div>
      ) : null}
    </section>
  );
}

function SkillEditor({
  employee,
  admin,
  onChanged,
}: {
  employee: EmployeeDTO;
  admin: boolean;
  onChanged: (employee: EmployeeDTO) => void;
}) {
  const [label, setLabel] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add() {
    let normalized: string;
    try {
      normalized = normalizeSkillLabel(label);
    } catch (err) {
      setError(err instanceof SkillError ? err.message : "Проверьте навык");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api<EmployeeDTO>(`/api/employees/${employee.id}/skills`, {
        method: "POST",
        body: JSON.stringify({ label: normalized }),
      });
      onChanged(updated);
      setLabel("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось добавить навык");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(skillId: string) {
    let normalized: string;
    try {
      normalized = normalizeSkillLabel(editLabel);
    } catch (err) {
      setError(err instanceof SkillError ? err.message : "Проверьте навык");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api<EmployeeDTO>(`/api/employees/${employee.id}/skills/${skillId}`, {
        method: "PATCH",
        body: JSON.stringify({ label: normalized }),
      });
      onChanged(updated);
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось изменить навык");
    } finally {
      setBusy(false);
    }
  }

  async function remove(skillId: string) {
    setBusy(true);
    setError(null);
    try {
      const updated = await api<EmployeeDTO>(`/api/employees/${employee.id}/skills/${skillId}`, {
        method: "DELETE",
        body: JSON.stringify({}),
      });
      onChanged(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить навык");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="skills" aria-labelledby="skills-title">
      <h3 id="skills-title">Сильные стороны и навыки</h3>
      {employee.skills.length === 0 ? <p className="muted">Пока не указаны</p> : null}
      <ul className="skill-list">
        {employee.skills.map((skill) => (
          <li key={skill.id} className="skill-chip">
            {admin && editingId === skill.id ? (
              <div className="skill-edit">
                <input
                  value={editLabel}
                  onChange={(event) => setEditLabel(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.stopPropagation();
                      void saveEdit(skill.id);
                    }
                  }}
                  maxLength={50}
                  aria-label={`Новое название: ${skill.label}`}
                />
                <button type="button" disabled={busy} onClick={() => void saveEdit(skill.id)}>
                  Сохранить
                </button>
              </div>
            ) : (
              <>
                <span>{skill.label}</span>
                {admin ? (
                  <>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => {
                        setEditingId(skill.id);
                        setEditLabel(skill.label);
                      }}
                    >
                      Изменить
                    </button>
                    <button type="button" className="text-btn" disabled={busy} onClick={() => void remove(skill.id)}>
                      Удалить
                    </button>
                  </>
                ) : null}
              </>
            )}
          </li>
        ))}
      </ul>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="skill-add">
        <label className="sr" htmlFor={`skill-label-${employee.id}`}>
          Новый навык
        </label>
        <input
          id={`skill-label-${employee.id}`}
          data-testid="skill-input"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              void add();
            }
          }}
          maxLength={50}
          placeholder="Например, Ceph или найм"
          autoComplete="off"
        />
        <button type="button" className="primary" data-testid="skill-add" disabled={busy} onClick={() => void add()}>
          Добавить
        </button>
      </div>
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
  onCancel,
  onSubmit,
  onChanged,
}: {
  mode: "create" | "edit";
  employee?: EmployeeDTO;
  units: UnitDTO[];
  employees: EmployeeDTO[];
  presetUnitId?: string;
  onCancel: () => void;
  onSubmit: (draft: EmployeeDraft) => Promise<void>;
  onChanged?: (employee: EmployeeDTO) => void;
}) {
  const teams = units.filter((unit) => unit.type === "team");
  const [fullName, setFullName] = useState(employee?.fullName ?? "");
  const [position, setPosition] = useState(employee?.position ?? "");
  const [email, setEmail] = useState(employee?.email ?? "");
  const [telegram, setTelegram] = useState(employee?.telegram ? `@${employee.telegram}` : "");
  const [legalEntity, setLegalEntity] = useState(employee?.legalEntity ?? "");
  const [unitId, setUnitId] = useState(employee?.unitId ?? presetUnitId ?? teams[0]?.id ?? "");
  const [managerId, setManagerId] = useState(employee?.managerId ?? "");
  const [managerQuery, setManagerQuery] = useState(employee?.managerName ?? "");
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

  const managerOptions = useMemo(() => {
    const q = managerQuery.trim().toLocaleLowerCase("ru-RU");
    return employees
      .filter((item) => item.id !== employee?.id)
      .filter((item) => !q || item.fullName.toLocaleLowerCase("ru-RU").includes(q))
      .slice(0, 8);
  }, [employees, employee?.id, managerQuery]);

  const entities = useMemo(() => {
    const values = new Set<string>();
    for (const unit of units) if (unit.type === "company") values.add(unit.name);
    for (const item of employees) if (item.legalEntity) values.add(item.legalEntity);
    return [...values];
  }, [units, employees]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!fullName.trim() || !legalEntity.trim() || !unitId) {
      setError("Заполните ФИО, юридическое лицо и команду");
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setError("Фото больше 5 МБ");
      return;
    }
    if (file && file.type && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Допустимы только JPEG, PNG или WebP");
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
      {mode === "edit" && employee && onChanged ? <SkillEditor employee={employee} admin onChanged={onChanged} /> : null}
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
        <input
          type="email"
          inputMode="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          maxLength={254}
          autoComplete="off"
          placeholder="name@company.ru"
        />
      </label>
      <label>
        Telegram
        <input
          value={telegram}
          onChange={(event) => setTelegram(event.target.value)}
          maxLength={64}
          autoComplete="off"
          placeholder="@username"
          spellCheck={false}
        />
      </label>
      <label>
        Команда
        <select value={unitId} onChange={(event) => setUnitId(event.target.value)} required>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {ancestry(team, units)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Руководитель
        <input
          value={managerQuery}
          onChange={(event) => {
            setManagerQuery(event.target.value);
            setManagerId("");
          }}
          placeholder="Начните вводить ФИО"
          autoComplete="off"
        />
      </label>
      {managerQuery && !managerId ? (
        <ul className="suggest">
          {managerOptions.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  setManagerId(item.id);
                  setManagerQuery(item.fullName);
                }}
              >
                {item.fullName}
                <span>{item.company}</span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => {
                setManagerId("");
                setManagerQuery("");
              }}
            >
              Без руководителя
            </button>
          </li>
        </ul>
      ) : null}
      <label>
        Оформлен
        <input
          value={legalEntity}
          onChange={(event) => setLegalEntity(event.target.value)}
          list="legal-entities"
          maxLength={200}
          required
        />
      </label>
      <datalist id="legal-entities">
        {entities.map((entity) => (
          <option key={entity} value={entity} />
        ))}
      </datalist>
      <p className="hint">Компания, отдел и департамент берутся из выбранной команды.</p>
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
      {employee?.photoId && !preview ? (
        <label className="check">
          <input type="checkbox" checked={removePhoto} onChange={(event) => setRemovePhoto(event.target.checked)} />
          Удалить текущее фото
        </label>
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

export function UnitForm({
  mode,
  unitType,
  unit,
  units,
  presetParentId,
  onCancel,
  onSubmit,
  onDelete,
}: {
  mode: "create" | "edit";
  unitType: UnitType;
  unit?: UnitDTO;
  units: UnitDTO[];
  presetParentId: string | null;
  onCancel: () => void;
  onSubmit: (draft: UnitDraft) => Promise<void>;
  onDelete?: () => void;
}) {
  const parentType = PARENT_TYPE[unitType];
  const parents = units.filter((item) => item.type === parentType);
  const [name, setName] = useState(unit?.name ?? "");
  const [parentId, setParentId] = useState(unit?.parentId ?? presetParentId ?? parents[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Укажите название");
      return;
    }
    if (parentType && !parentId) {
      setError("Выберите родительский блок");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ name: name.trim(), parentId: parentType ? parentId : null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
      setBusy(false);
    }
  }

  return (
    <form className="drawer" onSubmit={submit}>
      <header className="drawer-head">
        <p className="kicker">{UNIT_LABEL[unitType]}</p>
        <button type="button" className="text-btn" onClick={onCancel}>
          Закрыть
        </button>
      </header>
      <h2>{mode === "create" ? `Новый блок: ${ADD_LABEL[unitType].toLocaleLowerCase("ru-RU")}` : "Изменить блок"}</h2>
      <label>
        Название
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={200} required />
      </label>
      {parentType ? (
        <label>
          Куда вложить
          <select value={parentId ?? ""} onChange={(event) => setParentId(event.target.value)}>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {ancestry(parent, units)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="hint">Компания находится в корне структуры.</p>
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
          <button type="button" className="danger" onClick={onDelete}>
            Удалить
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function AuditList({ entries, onClose }: { entries: AuditEntryDTO[]; onClose: () => void }) {
  return (
    <section className="drawer" role="dialog" aria-labelledby="audit-title">
      <header className="drawer-head">
        <p className="kicker">Безопасность</p>
        <button type="button" className="text-btn" onClick={onClose}>
          Закрыть
        </button>
      </header>
      <h2 id="audit-title">Журнал действий</h2>
      <ul className="audit">
        {entries.length === 0 ? <li>Записей пока нет</li> : null}
        {entries.map((entry) => (
          <li key={entry.id}>
            <strong>{ACTION_LABEL[entry.action] ?? entry.action}</strong>
            <span>
              {formatWhen(entry.createdAt)}
              {entry.actorLogin ? ` · ${entry.actorLogin}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LoginModal({
  onClose,
  onSubmit,
  demo = false,
}: {
  onClose: () => void;
  onSubmit: (login: string, password: string) => Promise<void>;
  demo?: boolean;
}) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(demo ? "демо" : login.trim(), demo ? "demo" : password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось войти");
      setBusy(false);
    }
  }

  return (
    <div className="modal-scrim">
      <form className="modal" onSubmit={submit} role="dialog" aria-labelledby="login-title">
        <p className="kicker">{demo ? "Локальная демонстрация" : "Только для сотрудников с правами"}</p>
        <h2 id="login-title">{demo ? "Демо-режим администратора" : "Вход для администратора"}</h2>
        {demo ? (
          <p className="hint">
            Это не настоящая защита: данные и правки остаются только в этом браузере. Нажмите кнопку, чтобы проверить
            создание, правку и удаление блоков, сотрудников, навыков и фото.
          </p>
        ) : (
          <>
            <label>
              Логин
              <input
                data-testid="login-name"
                value={login}
                onChange={(event) => setLogin(event.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label>
              Пароль
              <input
                data-testid="login-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
          </>
        )}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="drawer-actions">
          <button type="submit" className="primary" data-testid="login-submit" disabled={busy}>
            {busy ? "Открываем…" : demo ? "Войти в демо-админку" : "Войти"}
          </button>
          <button type="button" onClick={onClose}>
            Отмена
          </button>
        </div>
      </form>
    </div>
  );
}

export function PasswordModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (currentPassword: string, newPassword: string) => Promise<void>;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(currentPassword, newPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сменить пароль");
      setBusy(false);
    }
  }

  return (
    <div className="modal-scrim">
      <form className="modal" onSubmit={submit} role="dialog" aria-labelledby="password-title">
        <h2 id="password-title">Смена пароля</h2>
        <p className="hint">Не короче 12 символов. После смены другие сессии этого администратора завершатся.</p>
        <label>
          Текущий пароль
          <input
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        <label>
          Новый пароль
          <input
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            minLength={12}
            required
          />
        </label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="drawer-actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Сохраняем…" : "Обновить пароль"}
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
  onCancel,
  onConfirm,
}: {
  title: string;
  text: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-scrim">
      <div className="modal" role="alertdialog" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <p>{text}</p>
        <div className="drawer-actions">
          <button type="button" className="danger" onClick={onConfirm} disabled={busy}>
            {busy ? "Удаляем…" : "Удалить"}
          </button>
          <button type="button" onClick={onCancel}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}
