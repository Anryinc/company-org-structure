import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { rename, unlink, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import sharp from "sharp";
import { HttpError } from "./errors.js";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type ImageKind = "jpeg" | "png" | "webp";

export function detectImage(buf: Buffer): ImageKind | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= PNG.length && PNG.every((byte, index) => buf[index] === byte)) return "png";
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

export async function normalizeUpload(buf: Buffer, maxBytes: number): Promise<Buffer> {
  if (buf.length === 0) throw new HttpError(400, "NO_FILE", "Выберите файл");
  if (buf.length > maxBytes) throw new HttpError(413, "TOO_LARGE", "Файл больше 5 МБ");
  if (!detectImage(buf)) {
    throw new HttpError(400, "UNSUPPORTED_TYPE", "Допустимы только изображения JPEG, PNG или WebP");
  }
  try {
    const out = await sharp(buf, {
      failOn: "error",
      limitInputPixels: 16_000_000,
      animated: false,
      pages: 1,
    })
      .rotate()
      .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    if (out.length === 0 || out.length > maxBytes) {
      throw new HttpError(400, "INVALID_IMAGE", "Файл не является корректным изображением");
    }
    return out;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "INVALID_IMAGE", "Файл не является корректным изображением");
  }
}

export function resolvePhotoPath(uploadsPath: string, photoId: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(photoId)) {
    throw new HttpError(400, "VALIDATION", "Некорректный идентификатор фото");
  }
  const root = resolve(uploadsPath);
  const file = resolve(root, `${photoId}.webp`);
  if (file !== root && !file.startsWith(root + sep)) {
    throw new HttpError(400, "VALIDATION", "Некорректный идентификатор фото");
  }
  return file;
}

export async function savePhoto(uploadsPath: string, bytes: Buffer, maxBytes: number): Promise<string> {
  const normalized = await normalizeUpload(bytes, maxBytes);
  const id = randomUUID();
  const root = resolve(uploadsPath);
  mkdirSync(root, { recursive: true });
  const target = resolvePhotoPath(root, id);
  const tmp = resolve(root, `.${id}.tmp`);
  await writeFile(tmp, normalized, { flag: "wx" });
  try {
    await rename(tmp, target);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
  return id;
}

export async function removePhotoFiles(uploadsPath: string, photoIds: Array<string | null>): Promise<void> {
  await Promise.all(
    photoIds.map(async (photoId) => {
      if (!photoId) return;
      try {
        await unlink(resolvePhotoPath(uploadsPath, photoId));
      } catch {
        // The row is already gone; a missing file should not fail the request.
      }
    }),
  );
}
