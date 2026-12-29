import type { EncryptedEnvelope } from "../shared/types.js";
import { asBufferSource, base64ToBytes, bytesToBase64, randomBytes, utf8Decode, utf8Encode } from "./bytes.js";

export const KDF_ITERATIONS = 600_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;

export class CryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CryptoError";
  }
}

export type DeriveOptions = {
  iterations?: number;
  salt?: Uint8Array;
  extractable?: boolean;
};

export async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number, extractable = false): Promise<CryptoKey> {
  if (!passphrase) throw new CryptoError("Укажите парольную фразу");
  const material = await crypto.subtle.importKey("raw", asBufferSource(utf8Encode(passphrase)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: asBufferSource(salt), iterations },
    material,
    { name: "AES-GCM", length: 256 },
    extractable,
    ["encrypt", "decrypt"],
  );
}

export async function encryptBytes(
  plaintext: Uint8Array,
  key: CryptoKey,
  salt: Uint8Array,
  iterations: number,
): Promise<EncryptedEnvelope> {
  const iv = randomBytes(IV_BYTES);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv: asBufferSource(iv) }, key, asBufferSource(plaintext));
  return {
    v: 1,
    alg: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
  };
}

export async function decryptBytes(envelope: EncryptedEnvelope, key: CryptoKey): Promise<Uint8Array> {
  assertEnvelope(envelope);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: asBufferSource(base64ToBytes(envelope.iv)) },
      key,
      asBufferSource(base64ToBytes(envelope.ciphertext)),
    );
    return new Uint8Array(plain);
  } catch {
    throw new CryptoError("Неверная парольная фраза или повреждённый файл");
  }
}

export async function encryptJson(
  value: unknown,
  passphrase: string,
  options: DeriveOptions = {},
): Promise<{ envelope: EncryptedEnvelope; key: CryptoKey; salt: Uint8Array }> {
  const iterations = options.iterations ?? KDF_ITERATIONS;
  const salt = options.salt ?? randomBytes(SALT_BYTES);
  const key = await deriveKey(passphrase, salt, iterations, options.extractable ?? false);
  const envelope = await encryptBytes(utf8Encode(JSON.stringify(value)), key, salt, iterations);
  return { envelope, key, salt };
}

export async function decryptJson<T>(envelope: EncryptedEnvelope, passphrase: string): Promise<{ value: T; key: CryptoKey; salt: Uint8Array }> {
  assertEnvelope(envelope);
  const salt = base64ToBytes(envelope.salt);
  const key = await deriveKey(passphrase, salt, envelope.iterations, false);
  const bytes = await decryptBytes(envelope, key);
  try {
    return { value: JSON.parse(utf8Decode(bytes)) as T, key, salt };
  } catch {
    throw new CryptoError("Расшифрованные данные повреждены");
  }
}

export async function decryptJsonWithKey<T>(envelope: EncryptedEnvelope, key: CryptoKey): Promise<T> {
  const bytes = await decryptBytes(envelope, key);
  try {
    return JSON.parse(utf8Decode(bytes)) as T;
  } catch {
    throw new CryptoError("Расшифрованные данные повреждены");
  }
}

export function parseEnvelope(input: unknown): EncryptedEnvelope {
  if (!input || typeof input !== "object") throw new CryptoError("Файл данных повреждён");
  const raw = input as Record<string, unknown>;
  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations: Number(raw.iterations),
    salt: String(raw.salt ?? ""),
    iv: String(raw.iv ?? ""),
    ciphertext: String(raw.ciphertext ?? ""),
  };
  assertEnvelope(envelope);
  if (raw.v !== 1 || raw.alg !== "AES-256-GCM" || raw.kdf !== "PBKDF2-SHA256") {
    throw new CryptoError("Неподдерживаемый формат шифрования");
  }
  return envelope;
}

export function envelopeContainsPlaintext(serialized: string, needles: string[]): boolean {
  const haystack = serialized.toLocaleLowerCase("ru-RU");
  return needles.some((needle) => needle && haystack.includes(needle.toLocaleLowerCase("ru-RU")));
}

function assertEnvelope(envelope: EncryptedEnvelope): void {
  if (envelope.v !== 1 || envelope.alg !== "AES-256-GCM" || envelope.kdf !== "PBKDF2-SHA256") {
    throw new CryptoError("Неподдерживаемый формат шифрования");
  }
  if (!Number.isInteger(envelope.iterations) || envelope.iterations < 1) {
    throw new CryptoError("Некорректные параметры ключа");
  }
  if (!envelope.salt || !envelope.iv || !envelope.ciphertext) {
    throw new CryptoError("Файл данных повреждён");
  }
}
