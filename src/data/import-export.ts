import { parseOrgDocument } from "../shared/schema.js";
import type { BlockKind, EmployeeRecord, LevelRecord, LevelRole, OrgDocument, UnitRecord } from "../shared/types.js";
import { replaceDocument } from "./model.js";

export function exportJson(document: OrgDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function exportCsv(document: OrgDocument): string {
  const header = [
    "kind",
    "id",
    "levelId",
    "name",
    "parentId",
    "sortOrder",
    "employeeId",
    "fullName",
    "position",
    "email",
    "telegram",
    "legalEntity",
    "unitId",
    "managerId",
    "photoId",
    "skills",
    "color",
    "icon",
    "role",
  ];
  const rows = [header.join(",")];
  for (const level of document.levels) {
    rows.push(
      ["level", level.id, "", level.name, "", String(level.sortOrder), "", "", "", "", "", "", "", "", "", "", level.color, level.icon, level.role ?? ""]
        .map(csvCell)
        .join(","),
    );
  }
  for (const unit of document.units) {
    rows.push(
      [
        unit.kind === "person" ? "person" : "unit",
        unit.id,
        unit.levelId,
        unit.name,
        unit.parentId ?? "",
        String(unit.sortOrder),
        unit.employeeId ?? "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  for (const employee of document.employees) {
    rows.push(
      [
        "employee",
        employee.id,
        "",
        "",
        "",
        "",
        "",
        employee.fullName,
        employee.position,
        employee.email ?? "",
        employee.telegram ?? "",
        employee.legalEntity,
        employee.unitId,
        employee.managerId ?? "",
        employee.photoId ?? "",
        employee.skills.join(";"),
        "",
        "",
        "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${rows.join("\n")}\n`;
}

export function importJson(text: string): OrgDocument {
  return replaceDocument(JSON.parse(text) as unknown);
}

export function importCsv(text: string): OrgDocument {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("CSV пуст");
  const header = rows[0]!.map((cell) => cell.trim());
  const index = (name: string) => header.indexOf(name);
  const kindIdx = index("kind");
  if (kindIdx < 0) throw new Error("В CSV нет колонки kind");
  const legacy = index("type") >= 0 && index("levelId") < 0;
  const levels: LevelRecord[] = [];
  const units: UnitRecord[] = [];
  const employees: EmployeeRecord[] = [];
  for (const row of rows.slice(1)) {
    if (row.every((cell) => !cell.trim())) continue;
    const kind = row[kindIdx]?.trim();
    if (kind === "level") {
      levels.push({
        id: required(cell(row, index, "id"), "id уровня"),
        name: required(cell(row, index, "name"), "название уровня"),
        color: required(cell(row, index, "color"), "цвет уровня"),
        icon: required(cell(row, index, "icon"), "значок уровня"),
        role: emptyToNull(cell(row, index, "role")) as LevelRole | null,
        sortOrder: Number(cell(row, index, "sortOrder") || levels.length + 1),
      });
    } else if (kind === "unit" || kind === "person" || kind === "structure") {
      const blockKind: BlockKind = kind === "person" ? "person" : "structure";
      const levelId = legacy ? required(cell(row, index, "type"), "тип блока") : required(cell(row, index, "levelId"), "уровень блока");
      units.push({
        id: required(cell(row, index, "id"), "id блока"),
        kind: blockKind,
        levelId,
        name: cell(row, index, "name"),
        parentId: emptyToNull(cell(row, index, "parentId")),
        sortOrder: Number(cell(row, index, "sortOrder") || units.length + 1),
        employeeId: emptyToNull(cell(row, index, "employeeId")),
      });
    } else if (kind === "employee") {
      employees.push({
        id: required(cell(row, index, "id"), "id сотрудника"),
        fullName: required(cell(row, index, "fullName"), "ФИО"),
        position: cell(row, index, "position"),
        email: emptyToNull(cell(row, index, "email")),
        telegram: emptyToNull(cell(row, index, "telegram")),
        legalEntity: required(cell(row, index, "legalEntity"), "оформлен"),
        unitId: required(cell(row, index, "unitId"), "блок"),
        managerId: emptyToNull(cell(row, index, "managerId")),
        photoId: emptyToNull(cell(row, index, "photoId")),
        skills: cell(row, index, "skills")
          .split(";")
          .map((item) => item.trim())
          .filter(Boolean),
      });
    } else {
      throw new Error("Строка CSV должна иметь kind=level, unit, person или employee");
    }
  }
  if (legacy) {
    return parseOrgDocument({
      version: 1,
      units: units.map((unit) => ({
        id: unit.id,
        type: unit.levelId,
        name: unit.name,
        parentId: unit.parentId,
        sortOrder: unit.sortOrder,
      })),
      employees,
    });
  }
  return parseOrgDocument({ version: 2, levels, units, employees });
}

function cell(row: string[], index: (name: string) => number, name: string): string {
  const found = index(name);
  return found < 0 ? "" : (row[found] ?? "");
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cellValue = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cellValue += '"';
          i += 1;
        } else quoted = false;
      } else cellValue += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cellValue);
      cellValue = "";
    } else if (ch === "\n") {
      row.push(cellValue);
      rows.push(row);
      row = [];
      cellValue = "";
    } else if (ch !== "\r") cellValue += ch;
  }
  if (cellValue || row.length) {
    row.push(cellValue);
    rows.push(row);
  }
  return rows;
}

function required(value: string | undefined, label: string): string {
  const text = (value ?? "").trim();
  if (!text) throw new Error(`Не указано поле: ${label}`);
  return text;
}

function emptyToNull(value: string | undefined): string | null {
  const text = (value ?? "").trim();
  return text ? text : null;
}
