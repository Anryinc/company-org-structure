import { buildApp } from "./app.js";
import { loadEnvFile } from "./envfile.js";

loadEnvFile();

const { app, db, config } = await buildApp();

if (config.isProd && !config.cookieSecure) {
  app.log.warn(
    "COOKIE_SECURE=false в production. Для персональных данных включите HTTPS и флаг Secure у cookie.",
  );
}
if (config.isProd && config.trustProxy && !config.publicOrigin) {
  app.log.warn("TRUST_PROXY включён без PUBLIC_ORIGIN. Укажите публичный адрес для проверки CSRF.");
}

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, "остановка");
  await app.close();
  db.close();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

try {
  await app.listen({ port: config.port, host: config.host });
} catch (err) {
  app.log.error({ message: err instanceof Error ? err.message : "listen failed" }, "сервер не запущен");
  db.close();
  process.exit(1);
}
