import type { EmployeeDTO, UnitDTO, UnitType } from "../../shared/types.js";
import { ADD_LABEL, CHILD_KIND, UNIT_LABEL } from "../format.js";

export function StructurePanel({
  units,
  employees,
  onClose,
  onAddCompany,
  onEditUnit,
  onAddChild,
  onDeleteUnit,
  onReorderUnit,
  onEditEmployee,
  onDeleteEmployee,
}: {
  units: UnitDTO[];
  employees: EmployeeDTO[];
  onClose: () => void;
  onAddCompany: () => void;
  onEditUnit: (id: string) => void;
  onAddChild: (id: string) => void;
  onDeleteUnit: (unit: UnitDTO) => void;
  onReorderUnit: (id: string, direction: -1 | 1) => void;
  onEditEmployee: (id: string) => void;
  onDeleteEmployee: (employee: EmployeeDTO) => void;
}) {
  const companies = units
    .filter((unit) => unit.type === "company")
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
      <p className="hint">Здесь можно изменить, переставить и удалить любой блок или сотрудника. Правки публикуются кнопкой «Сохранить».</p>
      <button type="button" className="primary" data-testid="structure-add-company" onClick={onAddCompany}>
        Добавить компанию
      </button>
      <ul className="structure-tree">
        {companies.map((company) => (
          <UnitBranch
            key={company.id}
            unit={company}
            units={units}
            employees={employees}
            onEditUnit={onEditUnit}
            onAddChild={onAddChild}
            onDeleteUnit={onDeleteUnit}
            onReorderUnit={onReorderUnit}
            onEditEmployee={onEditEmployee}
            onDeleteEmployee={onDeleteEmployee}
          />
        ))}
      </ul>
    </aside>
  );
}

function UnitBranch({
  unit,
  units,
  employees,
  onEditUnit,
  onAddChild,
  onDeleteUnit,
  onReorderUnit,
  onEditEmployee,
  onDeleteEmployee,
}: {
  unit: UnitDTO;
  units: UnitDTO[];
  employees: EmployeeDTO[];
  onEditUnit: (id: string) => void;
  onAddChild: (id: string) => void;
  onDeleteUnit: (unit: UnitDTO) => void;
  onReorderUnit: (id: string, direction: -1 | 1) => void;
  onEditEmployee: (id: string) => void;
  onDeleteEmployee: (employee: EmployeeDTO) => void;
}) {
  const children = units.filter((item) => item.parentId === unit.id).slice().sort(compareUnits);
  const people = employees.filter((employee) => employee.unitId === unit.id).slice().sort((a, b) => a.fullName.localeCompare(b.fullName, "ru"));
  const childKind = CHILD_KIND[unit.type];

  return (
    <li>
      <div className="structure-row" data-testid={`structure-unit-${unit.id}`}>
        <div>
          <span className="node-kicker">{UNIT_LABEL[unit.type]}</span>
          <strong>{unit.name}</strong>
        </div>
        <div className="structure-actions">
          <button type="button" aria-label={`Выше: ${unit.name}`} onClick={() => onReorderUnit(unit.id, -1)}>
            ↑
          </button>
          <button type="button" aria-label={`Ниже: ${unit.name}`} onClick={() => onReorderUnit(unit.id, 1)}>
            ↓
          </button>
          <button type="button" data-testid={`structure-edit-${unit.id}`} onClick={() => onEditUnit(unit.id)}>
            Изменить
          </button>
          <button type="button" onClick={() => onAddChild(unit.id)}>
            + {ADD_LABEL[childKind]}
          </button>
          <button type="button" className="danger" data-testid={`structure-delete-${unit.id}`} onClick={() => onDeleteUnit(unit)}>
            Удалить
          </button>
        </div>
      </div>
      {children.length > 0 || people.length > 0 ? (
        <ul>
          {children.map((child) => (
            <UnitBranch
              key={child.id}
              unit={child}
              units={units}
              employees={employees}
              onEditUnit={onEditUnit}
              onAddChild={onAddChild}
              onDeleteUnit={onDeleteUnit}
              onReorderUnit={onReorderUnit}
              onEditEmployee={onEditEmployee}
              onDeleteEmployee={onDeleteEmployee}
            />
          ))}
          {people.map((employee) => (
            <li key={employee.id}>
              <div className="structure-row person" data-testid={`structure-employee-${employee.id}`}>
                <div>
                  <span className="node-kicker">Сотрудник</span>
                  <strong>{employee.fullName}</strong>
                  <span className="muted">{employee.position || "Должность не указана"}</span>
                </div>
                <div className="structure-actions">
                  <button type="button" data-testid={`structure-edit-employee-${employee.id}`} onClick={() => onEditEmployee(employee.id)}>
                    Изменить
                  </button>
                  <button
                    type="button"
                    className="danger"
                    data-testid={`structure-delete-employee-${employee.id}`}
                    onClick={() => onDeleteEmployee(employee)}
                  >
                    Удалить
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function compareUnits(a: UnitDTO, b: UnitDTO): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.name.localeCompare(b.name, "ru");
}

export function reparentTargets(unit: UnitDTO, units: UnitDTO[]): UnitDTO[] {
  return units
    .filter((item) => item.id !== unit.id && item.type === targetType(unit.type))
    .slice()
    .sort(compareUnits);
}

function targetType(type: UnitType): UnitType {
  return type;
}
