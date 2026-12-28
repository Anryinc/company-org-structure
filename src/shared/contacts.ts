/** Optional work contacts. Values are normalized before storage and before any link is built. */

export class ContactError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContactError";
  }
}

const EMAIL =
  /^(?=.{3,254}$)[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z]{2,24})+$/;

const TELEGRAM = /^[a-z][a-z0-9_]{4,31}$/;

export function normalizeEmail(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = value.trim().toLowerCase();
  if (!text) return null;
  if (text.length > 254 || /[\s<>]/.test(text) || text.includes(":") || !EMAIL.test(text)) {
    throw new ContactError("Укажите почту в виде name@company.ru");
  }
  return text;
}

export function normalizeTelegram(value: string | null | undefined): string | null {
  if (value == null) return null;
  let text = value.trim();
  if (!text) return null;
  if (text.length > 80 || /[\s<>]/.test(text) || /javascript:/i.test(text)) {
    throw new ContactError("Укажите Telegram как @username");
  }
  const link = text.match(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/([A-Za-z][A-Za-z0-9_]{4,31})\/?$/i);
  if (link) text = link[1] ?? "";
  else text = text.replace(/^@+/, "");
  text = text.toLowerCase();
  if (!TELEGRAM.test(text)) throw new ContactError("Telegram: 5–32 символа, латиница, цифры и _. Например, @ivanov");
  return text;
}

export function mailtoHref(email: string): string | null {
  try {
    const normalized = normalizeEmail(email);
    return normalized ? `mailto:${normalized}` : null;
  } catch {
    return null;
  }
}

export function telegramHref(username: string): string | null {
  if (!TELEGRAM.test(username)) return null;
  return `https://t.me/${username}`;
}
