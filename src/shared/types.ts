export type UnitType = "company" | "department" | "division" | "team";

export type UnitDTO = {
  id: string;
  type: UnitType;
  name: string;
  parentId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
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
  createdAt: string;
  updatedAt: string;
};

export type OrgResponse = {
  units: UnitDTO[];
  employees: EmployeeDTO[];
};

export type SearchHitDTO = EmployeeDTO & {
  matchedSkills: string[];
};

export type SearchResponse = {
  results: SearchHitDTO[];
};

export type UserDTO = {
  login: string;
};

export type SessionResponse = {
  user: UserDTO | null;
  csrfToken: string;
};

export type AuditEntryDTO = {
  id: string;
  createdAt: string;
  actorLogin: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  ip: string | null;
};

export type AuditResponse = {
  entries: AuditEntryDTO[];
};
