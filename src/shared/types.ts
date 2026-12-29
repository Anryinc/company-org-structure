export type UnitType = "company" | "department" | "division" | "team";

export type UnitRecord = {
  id: string;
  type: UnitType;
  name: string;
  parentId: string | null;
  sortOrder: number;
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
  version: 1;
  units: UnitRecord[];
  employees: EmployeeRecord[];
};

export type UnitDTO = UnitRecord;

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
