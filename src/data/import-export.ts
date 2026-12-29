import { parseOrgDocument } from "../shared/schema.js";
import type { EmployeeRecord, OrgDocument, UnitRecord, UnitType } from "../shared/types.js";
import { replaceDocument } from "./model.js";

const UNIT_TYPES: UnitType[] = ["company", "department", "division", "team"];

export function exportJson(document: OrgDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function exportCsv(document: OrgDocument): string {
  const header = [
    "kind",
    "id",
    "type",
    "name",
    "parentId",
    "sortOrder",
    "fullName",
    "position",
    "email",
    "telegram",
    "legalEntity",
    "unitId",
    "managerId",
    "photoId",
    "skills",
  ];
  const rows = [header.join(",")];
  for (const unit of document.units) {
    rows.push(
      [
        "unit",
        unit.id,
        unit.type,
        unit.name,
        unit.parentId ?? "",
        String(unit.sortOrder),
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
        employee.fullName,
        employee.position,
        employee.email ?? "",
        employee.telegram ?? "",
        employee.legalEntity,
        employee.unitId,
        employee.managerId ?? "",
        employee.photoId ?? "",
        employee.skills.join(";"),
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
  const index = (name: string) => {
    const found = header.indexOf(name);
    if (found < 0) throw new Error(`В CSV нет колонки ${name}`);
    return found;
  };
  const kindIdx = index("kind");
  const units: UnitRecord[] = [];
  const employees: EmployeeRecord[] = [];
  for (const row of rows.slice(1)) {
    if (row.every((cell) => !cell.trim())) continue;
    const kind = row[kindIdx]?.trim();
    if (kind === "unit") {
      const type = row[index("type")]?.trim() as UnitType;
      if (!UNIT_TYPES.includes(type)) throw new Error("Неизвестный тип блока в CSV");
      units.push({
        id: required(row[index("id")], "id блока"),
        type,
        name: required(row[index("name")], "название блока"),
        parentId: emptyToNull(row[index("parentId")]),
        sortOrder: Number(row[index("sortOrder")] || units.length + 1),
      });
    } else if (kind === "employee") {
      employees.push({
        id: required(row[index("id")], "id сотрудника"),
        fullName: required(row[index("fullName")], "ФИО"),
        position: row[index("position")] ?? "",
        email: emptyToNull(row[index("email")]),
        telegram: emptyToNull(row[index("telegram")]),
        legalEntity: required(row[index("legalEntity")], "оформлен"),
        unitId: required(row[index("unitId")], "команда"),
        managerId: emptyToNull(row[index("managerId")]),
        photoId: emptyToNull(row[index("photoId")]),
        skills: (row[index("skills")] ?? "")
          .split(";")
          .map((item) => item.trim())
          .filter(Boolean),
      });
    } else {
      throw new Error("Строка CSV должна иметь kind=unit или kind=employee");
    }
  }
  return parseOrgDocument({ version: 1, units, employees });
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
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
