export class SkillError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkillError";
  }
}

export const SKILL_MAX_LENGTH = 50;
export const SKILL_MAX_PER_EMPLOYEE = 30;

/** Reject control characters, then trim and collapse spaces. */
export function normalizeSkillLabel(value: string): string {
  if (/[\u0000-\u001F\u007F]/.test(value)) {
    throw new SkillError("Навык не должен содержать управляющие символы");
  }
  const label = value.trim().replace(/\s+/g, " ");
  if (label.length < 1 || label.length > SKILL_MAX_LENGTH) {
    throw new SkillError("Навык: от 1 до 50 символов");
  }
  return label;
}
