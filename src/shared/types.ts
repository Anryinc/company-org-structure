export type BlockKind = "person" | "structure";

export type LevelRole = "company" | "department" | "division" | "team" | "person";

/** Старые типы версии 1 совпадают с идентификаторами уровней по умолчанию. */
export type UnitType = "company" | "department" | "division" | "team";

export type LevelRecord = {
  id: string;
  name: string;
  color: string;
  icon: string;
  role: LevelRole | null;
  sortOrder: number;
};

export type UnitRecord = {
  id: string;
  kind: BlockKind;
  levelId: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  employeeId: string | null;
};

export type EmployeeRecord = {
  id: string;
  fullName: string;
  position: string;
  email: string | null;
  telegram: string | null;
  skills: string[];
  legalEntity: string;
  unitId: string;
  managerId: string | null;
  photoId: string | null;
};

export type OrgDocument = {
  version: 2;
  levels: LevelRecord[];
  units: UnitRecord[];
  employees: EmployeeRecord[];
};

export type UnitDTO = UnitRecord & {
  levelName: string;
  levelColor: string;
  levelIcon: string;
  levelRole: LevelRole | null;
  displayName: string;
};

export type SkillDTO = {
  id: string;
  label: string;
};

export type EmployeeDTO = {
  id: string;
  fullName: string;
  position: string;
  email: string | null;
  telegram: string | null;
  skills: SkillDTO[];
  legalEntity: string;
  unitId: string;
  managerId: string | null;
  managerName: string | null;
  photoId: string | null;
  team: string;
  division: string;
  department: string;
  company: string;
  companyId: string;
  blockId: string | null;
};

export type SearchHitDTO = EmployeeDTO & {
  matchedSkills: string[];
};

export type EncryptedEnvelope = {
  v: 1;
  alg: "AES-256-GCM";
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
};
