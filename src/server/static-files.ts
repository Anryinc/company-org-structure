import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import type { FastifyReply } from "fastify";
import { HttpError } from "./errors.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

type Resolved = { file: string; rel: string } | "spa" | "bad";

export function resolveStatic(root: string, urlPath: string): Resolved {
  const pathOnly = urlPath.split("?")[0] ?? "/";
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathOnly);
  } catch {
    return "bad";
  }
  if (decoded.includes("\0")) return "bad";
  const rel = decoded.replace(/^\/+/, "");
  if (!rel) return "spa";
  if (rel.split("/").some((part) => part === ".." || part === "." || part === "")) return "bad";
  const rootResolved = resolve(root);
  const file = resolve(rootResolved, rel);
  if (file !== rootResolved && !file.startsWith(rootResolved + sep)) return "bad";
  return { file, rel };
}

export async function sendStatic(reply: FastifyReply, root: string, urlPath: string): Promise<FastifyReply> {
  const resolved = resolveStatic(root, urlPath);
  if (resolved === "bad") throw new HttpError(400, "BAD_REQUEST", "Некорректный путь");
  const indexFile = join(resolve(root), "index.html");
  if (resolved !== "spa") {
    try {
      const info = await stat(resolved.file);
      if (info.isFile()) return sendFile(reply, resolved.file, extname(resolved.file), resolved.rel.startsWith("assets/"));
    } catch {
      if (extname(resolved.rel)) throw new HttpError(404, "NOT_FOUND", "Не найдено");
    }
  }
  try {
    await stat(indexFile);
  } catch {
    throw new HttpError(404, "NOT_FOUND", "Не найдено");
  }
  return sendFile(reply, indexFile, ".html", false);
}

function sendFile(reply: FastifyReply, file: string, ext: string, immutable: boolean): FastifyReply {
  const type = MIME[ext] ?? "application/octet-stream";
  reply.header("content-type", type);
  reply.header("x-content-type-options", "nosniff");
  reply.header("cache-control", immutable ? "public, max-age=31536000, immutable" : "no-cache");
  return reply.send(createReadStream(file));
}
