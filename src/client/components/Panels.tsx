import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ContactError, mailtoHref, normalizeEmail, normalizeTelegram, telegramHref } from "../../shared/contacts.js";
import { SkillError, normalizeSkillLabel } from "../../shared/skills.js";
import type { EmployeeDTO, UnitDTO, UnitType } from "../../shared/types.js";
import { ADD_LABEL, PARENT_TYPE, UNIT_LABEL, ancestry } from "../format.js";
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

type UnitDraft = { name: string; parentId: string | null };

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
          <button type="button" className="danger" onClick={onDelete}>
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
  onCancel,
  onSubmit,
}: {
  mode: "create" | "edit";
  employee?: EmployeeDTO;
  units: UnitDTO[];
  employees: EmployeeDTO[];
  presetUnitId?: string;
  onCancel: () => void;
  onSubmit: (draft: EmployeeDraft) => Promise<void>;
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
  const [skills, setSkills] = useState(employee?.skills.map((skill) => skill.label).join(", ") ?? "");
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
      for (const part of skills.split(/[,;]/)) {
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
        <input value={legalEntity} onChange={(event) => setLegalEntity(event.target.value)} list="legal-entities" maxLength={200} required />
      </label>
      <datalist id="legal-entities">
        {entities.map((entity) => (
          <option key={entity} value={entity} />
        ))}
      </datalist>
      <label>
        Сильные стороны и навыки
        <input value={skills} onChange={(event) => setSkills(event.target.value)} placeholder="через запятую" />
      </label>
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
      <div className="modal" role="alertdialog" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <p>{text}</p>
        <div className="drawer-actions">
          <button type="button" className="danger" onClick={onConfirm} disabled={busy}>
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
        <input type="password" value={nextPass} onChange={(event) => setNextPass(event.target.value)} autoComplete="new-password" />
      </label>
      <div className="drawer-actions">
        <button
          type="button"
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
