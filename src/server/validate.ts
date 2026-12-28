import { z } from "zod";
import { HttpError } from "./errors.js";

const unitType = z.enum(["company", "department", "division", "team"]);

export const loginSchema = z
  .object({
    login: z.string().trim().min(1, "Укажите логин").max(64),
    password: z.string().min(1, "Укажите пароль").max(200),
  })
  .strict();

export const createUnitSchema = z
  .object({
    type: unitType,
    name: z.string().trim().min(1, "Укажите название").max(200, "Название слишком длинное"),
    parentId: z.string().uuid("Некорректный родительский блок").nullable(),
  })
  .strict();

export const updateUnitSchema = z
  .object({
    name: z.string().trim().min(1, "Укажите название").max(200).optional(),
    parentId: z.string().uuid("Некорректный родительский блок").nullable().optional(),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Нет изменений" });

export const deleteSchema = z
  .object({
    confirm: z.boolean().optional(),
  })
  .strict();

export const createEmployeeSchema = z
  .object({
    fullName: z.string().trim().min(1, "Укажите ФИО").max(200),
    position: z.string().trim().max(200).optional(),
    email: z.string().max(320).nullable().optional(),
    telegram: z.string().max(80).nullable().optional(),
    legalEntity: z.string().trim().min(1, "Укажите юридическое лицо").max(200),
    unitId: z.string().uuid("Некорректная команда"),
    managerId: z.string().uuid("Некорректный руководитель").nullable().optional(),
  })
  .strict();

export const updateEmployeeSchema = z
  .object({
    fullName: z.string().trim().min(1, "Укажите ФИО").max(200).optional(),
    position: z.string().trim().max(200).optional(),
    email: z.string().max(320).nullable().optional(),
    telegram: z.string().max(80).nullable().optional(),
    legalEntity: z.string().trim().min(1, "Укажите юридическое лицо").max(200).optional(),
    unitId: z.string().uuid("Некорректная команда").optional(),
    managerId: z.string().uuid("Некорректный руководитель").nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Нет изменений" });

export const skillSchema = z
  .object({
    label: z.string().max(200, "Навык слишком длинный"),
  })
  .strict();

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z.string().min(12, "Пароль не короче 12 символов").max(200),
  })
  .strict();

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw new HttpError(400, "VALIDATION", "Проверьте правильность полей", {
      fields: result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

export function queryValue(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

export function parseUuid(value: string | undefined, message: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) throw new HttpError(400, "VALIDATION", message);
  return parsed.data.toLowerCase();
}
