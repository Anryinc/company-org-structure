export type ScryptParams = { N: number; r: number; p: number };

/** OWASP-recommended scrypt cost (N = 2^17, r = 8, p = 1). */
export const DEFAULT_SCRYPT: ScryptParams = { N: 131072, r: 8, p: 1 };

const ALLOWED_SCRYPT_N = [16384, 32768, 65536, 131072];

export type AppConfig = {
  nodeEnv: string;
  isProd: boolean;
  host: string;
  port: number;
  databasePath: string;
  uploadsPath: string;
  publicOrigin: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  sessionTtlMs: number;
  sessionAbsoluteMs: number;
  loginMaxAttempts: number;
  loginMaxPerLogin: number;
  loginWindowMs: number;
  skillMaxAttempts: number;
  skillWindowMs: number;
  scrypt: ScryptParams;
  serveStatic: boolean;
  staticDir: string;
  maxUploadBytes: number;
};

function intFrom(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV?.trim() || "development";
  const isProd = nodeEnv === "production";
  const cookieRaw = env.COOKIE_SECURE?.trim();
  const cookieSecure = cookieRaw === undefined || cookieRaw === "" ? isProd : cookieRaw === "true";
  const requestedN = intFrom(env.SCRYPT_N, DEFAULT_SCRYPT.N, 16384, 131072);
  const N = ALLOWED_SCRYPT_N.includes(requestedN) ? requestedN : DEFAULT_SCRYPT.N;
  return {
    nodeEnv,
    isProd,
    host: env.HOST?.trim() || "0.0.0.0",
    port: intFrom(env.PORT, 3000, 1, 65535),
    databasePath: env.DATABASE_PATH?.trim() || "./data/org.db",
    uploadsPath: env.UPLOADS_PATH?.trim() || "./data/uploads",
    publicOrigin: (env.PUBLIC_ORIGIN?.trim() || "").replace(/\/$/, ""),
    cookieSecure,
    trustProxy: env.TRUST_PROXY === "true",
    sessionTtlMs: intFrom(env.SESSION_TTL_HOURS, 12, 1, 168) * 60 * 60 * 1000,
    sessionAbsoluteMs: intFrom(env.SESSION_ABSOLUTE_HOURS, 24, 1, 336) * 60 * 60 * 1000,
    loginMaxAttempts: intFrom(env.LOGIN_MAX_ATTEMPTS, 5, 3, 50),
    loginMaxPerLogin: intFrom(env.LOGIN_MAX_PER_ACCOUNT, 10, 3, 100),
    loginWindowMs: intFrom(env.LOGIN_WINDOW_MINUTES, 15, 1, 1440) * 60 * 1000,
    skillMaxAttempts: intFrom(env.SKILL_MAX_ATTEMPTS, 12, 3, 100),
    skillWindowMs: intFrom(env.SKILL_WINDOW_MINUTES, 15, 1, 1440) * 60 * 1000,
    scrypt: { N, r: 8, p: 1 },
    serveStatic: isProd,
    staticDir: env.STATIC_DIR?.trim() || "dist/client",
    maxUploadBytes: 5 * 1024 * 1024,
  };
}
