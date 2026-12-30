import { useState, type FormEvent } from "react";
import { LEVEL_ROLES, ROLE_LABEL, sortedLevels } from "../../shared/levels.js";
import type { EmployeeDTO, LevelRecord, LevelRole, UnitDTO } from "../../shared/types.js";
import type { LevelDraft } from "../../data/model.js";

export function StructurePanel({
  units,
  employees,
  levels,
  onClose,
  onAddRoot,
  onEditUnit,
  onOpenEmployee,
  onAddChild,
  onDeleteUnit,
  onReorderUnit,
  onCreateLevel,
  onUpdateLevel,
  onReorderLevel,
  onDeleteLevel,
}: {
  units: UnitDTO[];
  employees: EmployeeDTO[];
  levels: LevelRecord[];
  onClose: () => void;
  onAddRoot: () => void;
  onEditUnit: (id: string) => void;
  onOpenEmployee: (id: string) => void;
  onAddChild: (id: string) => void;
  onDeleteUnit: (unit: UnitDTO) => void;
  onReorderUnit: (id: string, direction: -1 | 1) => void;
  onCreateLevel: (draft: LevelDraft) => void;
  onUpdateLevel: (id: string, draft: LevelDraft) => void;
  onReorderLevel: (id: string, direction: -1 | 1) => void;
  onDeleteLevel: (id: string) => void;
}) {
  const roots = units
    .filter((unit) => !unit.parentId)
    .slice()
    .sort(compareUnits);

  return (
    <aside className="structure" data-testid="structure-panel" aria-label="Структура компании">
      <header className="drawer-head">
        <div>
          <p className="kicker">Админка</p>
          <h2>Структура</h2>
        </div>
        <button type="button" className="text-btn" onClick={onClose}>
          Скрыть
        </button>
      </header>
      <p className="hint">Любой блок может быть человеком или структурой. Уровень задаётся в карточке блока и не зависит от глубины.</p>
      <button type="button" className="primary" data-testid="structure-add-company" onClick={onAddRoot}>
        Добавить блок
      </button>
      <ul className="structure-tree">
        {roots.map((unit) => (
          <UnitBranch
            key={unit.id}
            unit={unit}
            units={units}
            employees={employees}
            onEditUnit={onEditUnit}
            onOpenEmployee={onOpenEmployee}
            onAddChild={onAddChild}
            onDeleteUnit={onDeleteUnit}
            onReorderUnit={onReorderUnit}
          />
        ))}
      </ul>
      <LevelsEditor
        levels={levels}
        onCreateLevel={onCreateLevel}
        onUpdateLevel={onUpdateLevel}
        onReorderLevel={onReorderLevel}
        onDeleteLevel={onDeleteLevel}
      />
    </aside>
  );
}

function UnitBranch({
  unit,
  units,
  employees,
  onEditUnit,
  onOpenEmployee,
  onAddChild,
  onDeleteUnit,
  onReorderUnit,
}: {
  unit: UnitDTO;
  units: UnitDTO[];
  employees: EmployeeDTO[];
  onEditUnit: (id: string) => void;
  onOpenEmployee: (id: string) => void;
  onAddChild: (id: string) => void;
  onDeleteUnit: (unit: UnitDTO) => void;
  onReorderUnit: (id: string, direction: -1 | 1) => void;
}) {
  const children = units.filter((item) => item.parentId === unit.id).slice().sort(compareUnits);
  const employee = unit.employeeId ? employees.find((item) => item.id === unit.employeeId) : undefined;
  const person = unit.kind === "person";

  return (
    <li>
      <div
        className={person ? "structure-row person" : "structure-row"}
        data-testid={person && unit.employeeId ? `structure-employee-${unit.employeeId}` : `structure-unit-${unit.id}`}
      >
        <div>
          <span className="node-kicker">
            {unit.levelIcon} {unit.levelName}
          </span>
          <strong>{unit.displayName}</strong>
          {person ? <span className="muted">{employee?.position || "Должность не указана"}</span> : null}
        </div>
        <div className="structure-actions">
          <button type="button" aria-label={`Выше: ${unit.displayName}`} onClick={() => onReorderUnit(unit.id, -1)}>
            ↑
          </button>
          <button type="button" aria-label={`Ниже: ${unit.displayName}`} onClick={() => onReorderUnit(unit.id, 1)}>
            ↓
          </button>
          <button
            type="button"
            data-testid={person && unit.employeeId ? `structure-edit-employee-${unit.employeeId}` : `structure-edit-${unit.id}`}
            onClick={() => onEditUnit(unit.id)}
          >
            Изменить
          </button>
          {person && unit.employeeId ? (
            <button type="button" data-testid={`structure-card-employee-${unit.employeeId}`} onClick={() => onOpenEmployee(unit.employeeId!)}>
              Карточка
            </button>
          ) : null}
          <button type="button" onClick={() => onAddChild(unit.id)}>
            + Блок
          </button>
          <button
            type="button"
            className="danger"
            data-testid={person && unit.employeeId ? `structure-delete-employee-${unit.employeeId}` : `structure-delete-${unit.id}`}
            onClick={() => onDeleteUnit(unit)}
          >
            Удалить
          </button>
        </div>
      </div>
      {children.length > 0 ? (
        <ul>
          {children.map((child) => (
            <UnitBranch
              key={child.id}
              unit={child}
              units={units}
              employees={employees}
              onEditUnit={onEditUnit}
              onOpenEmployee={onOpenEmployee}
              onAddChild={onAddChild}
              onDeleteUnit={onDeleteUnit}
              onReorderUnit={onReorderUnit}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function LevelsEditor({
  levels,
  onCreateLevel,
  onUpdateLevel,
  onReorderLevel,
  onDeleteLevel,
}: {
  levels: LevelRecord[];
  onCreateLevel: (draft: LevelDraft) => void;
  onUpdateLevel: (id: string, draft: LevelDraft) => void;
  onReorderLevel: (id: string, direction: -1 | 1) => void;
  onDeleteLevel: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState("#386340");
  const [icon, setIcon] = useState("У");
  const [role, setRole] = useState<LevelRole | "">("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    try {
      onCreateLevel({ name, color, icon, role: role || null });
      setName("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось добавить уровень");
    }
  }

  return (
    <section className="levels-editor" data-testid="levels-editor">
      <h3>Уровни блоков</h3>
      <p className="hint">Название, цвет и значок видны на схеме. Назначение нужно кнопкам глубины и полям карточки.</p>
      <ul className="level-list">
        {sortedLevels(levels).map((level) => (
          <li key={level.id} data-testid={`level-row-${level.id}`}>
            <input
              aria-label={`Название уровня ${level.name}`}
              defaultValue={level.name}
              maxLength={200}
              onBlur={(event) => onUpdateLevel(level.id, { name: event.target.value, color: level.color, icon: level.icon, role: level.role })}
            />
            <input
              aria-label={`Цвет уровня ${level.name}`}
              type="color"
              value={level.color}
              onChange={(event) => onUpdateLevel(level.id, { name: level.name, color: event.target.value, icon: level.icon, role: level.role })}
            />
            <input
              aria-label={`Значок уровня ${level.name}`}
              value={level.icon}
              maxLength={4}
              onChange={(event) => onUpdateLevel(level.id, { name: level.name, color: level.color, icon: event.target.value, role: level.role })}
            />
            <select
              aria-label={`Назначение уровня ${level.name}`}
              value={level.role ?? ""}
              onChange={(event) =>
                onUpdateLevel(level.id, {
                  name: level.name,
                  color: level.color,
                  icon: level.icon,
                  role: (event.target.value || null) as LevelRole | null,
                })
              }
            >
              <option value="">Без назначения</option>
              {LEVEL_ROLES.map((item) => (
                <option key={item} value={item}>
                  {ROLE_LABEL[item]}
                </option>
              ))}
            </select>
            <button type="button" aria-label={`Выше уровень ${level.name}`} onClick={() => onReorderLevel(level.id, -1)}>
              ↑
            </button>
            <button type="button" aria-label={`Ниже уровень ${level.name}`} onClick={() => onReorderLevel(level.id, 1)}>
              ↓
            </button>
            <button type="button" className="danger" onClick={() => onDeleteLevel(level.id)}>
              Удалить
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={submit}>
        <label>
          Новый уровень
          <input data-testid="level-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={200} />
        </label>
        <div className="level-new">
          <input aria-label="Цвет нового уровня" type="color" value={color} onChange={(event) => setColor(event.target.value)} />
          <input aria-label="Значок нового уровня" value={icon} maxLength={4} onChange={(event) => setIcon(event.target.value)} />
          <select aria-label="Назначение нового уровня" value={role} onChange={(event) => setRole(event.target.value as LevelRole | "")}>
            <option value="">Без назначения</option>
            {LEVEL_ROLES.map((item) => (
              <option key={item} value={item}>
                {ROLE_LABEL[item]}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" data-testid="level-add">
          Добавить уровень
        </button>
        {error ? <p className="form-error">{error}</p> : null}
      </form>
    </section>
  );
}

function compareUnits(a: UnitDTO, b: UnitDTO): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.displayName.localeCompare(b.displayName, "ru");
}

export function reparentTargets(unit: UnitDTO, units: UnitDTO[]): UnitDTO[] {
  const nested = new Set<string>();
  const stack = [unit.id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    nested.add(current);
    for (const child of units.filter((item) => item.parentId === current)) stack.push(child.id);
  }
  return units
    .filter((item) => !nested.has(item.id))
    .slice()
    .sort(compareUnits);
}
