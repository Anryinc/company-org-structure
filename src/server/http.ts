import { timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "./config.js";
import { HttpError } from "./errors.js";

const CSRF_RE = /^[A-Za-z0-9_-]{43}$/;

export function applySecurityHeaders(reply: FastifyReply, config: AppConfig, url: string): void {
  const upgrade = config.cookieSecure ? "; upgrade-insecure-requests" : "";
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
  ].join("; ");
  reply.header("content-security-policy", csp + upgrade);
  reply.header("x-content-type-options", "nosniff");
  reply.header("x-frame-options", "DENY");
  reply.header("referrer-policy", "no-referrer");
  reply.header("x-dns-prefetch-control", "off");
  reply.header("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  reply.header("cross-origin-opener-policy", "same-origin");
  reply.header("cross-origin-resource-policy", "same-origin");
  reply.header("x-permitted-cross-domain-policies", "none");
  reply.header("x-robots-tag", "noindex, nofollow");
  if (url.startsWith("/api")) reply.header("cache-control", "no-store");
}

export function cookieOptions(config: AppConfig, maxAge?: number) {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.cookieSecure,
    ...(maxAge !== undefined ? { maxAge } : {}),
  };
}

export function sessionMaxAge(config: AppConfig): number {
  return Math.max(1, Math.floor(config.sessionAbsoluteMs / 1000));
}

export function clientIp(req: FastifyRequest): string {
  const ip = req.ip || "unknown";
  return ip.slice(0, 64);
}

export function readCookie(req: FastifyRequest, name: string): string | undefined {
  const value = req.cookies?.[name];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function assertSameOrigin(req: FastifyRequest, config: AppConfig): void {
  const allowed = new Set<string>();
  if (config.publicOrigin) allowed.add(config.publicOrigin);
  const host = headerString(req.headers.host);
  if (host) {
    allowed.add(`http://${host}`);
    allowed.add(`https://${host}`);
  }
  const origin = headerString(req.headers.origin);
  if (origin) {
    if (origin === "null" || !allowed.has(origin)) {
      throw new HttpError(403, "CSRF", "Запрос отклонён");
    }
    return;
  }
  const referer = headerString(req.headers.referer);
  if (referer) {
    try {
      const url = new URL(referer);
      const refOrigin = `${url.protocol}//${url.host}`;
      if (!allowed.has(refOrigin)) throw new HttpError(403, "CSRF", "Запрос отклонён");
      return;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(403, "CSRF", "Запрос отклонён");
    }
  }
  throw new HttpError(403, "CSRF", "Запрос отклонён");
}

export function assertDoubleSubmit(req: FastifyRequest): void {
  const cookie = readCookie(req, "csrf");
  const header = headerString(req.headers["x-csrf-token"]);
  if (!cookie || !header || !CSRF_RE.test(cookie) || !tokensEqual(cookie, header)) {
    throw new HttpError(403, "CSRF", "Запрос отклонён");
  }
}

export function assertSessionCsrf(req: FastifyRequest, sessionToken: string): void {
  const cookie = readCookie(req, "csrf");
  const header = headerString(req.headers["x-csrf-token"]);
  if (
    !cookie ||
    !header ||
    !CSRF_RE.test(header) ||
    !tokensEqual(header, cookie) ||
    !tokensEqual(header, sessionToken)
  ) {
    throw new HttpError(403, "CSRF", "Запрос отклонён");
  }
}

export function isCsrfToken(value: string): boolean {
  return CSRF_RE.test(value);
}

function tokensEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

function headerString(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  return undefined;
}
