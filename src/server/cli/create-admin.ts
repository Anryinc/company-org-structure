import { configFromEnv } from "../config.js";
import { openDatabase } from "../db.js";
import { loadEnvFile } from "../envfile.js";
import { HttpError } from "../errors.js";
import { assertLogin, assertPasswordPolicy } from "../passwords.js";
import { createUser, findUserByLogin, updateUserPassword } from "../users.js";

loadEnvFile();

if (process.argv.slice(2).length > 0) {
  console.error("Пароль передаётся только через переменную окружения ADMIN_PASSWORD, не через аргументы командной строки.");
  process.exit(1);
}

const login = process.env.ADMIN_LOGIN?.trim() ?? "";
const password = process.env.ADMIN_PASSWORD ?? "";

if (!login || !password) {
  console.error("Задайте ADMIN_LOGIN и ADMIN_PASSWORD в окружении или в файле .env.");
  process.exit(1);
}

try {
  assertLogin(login);
  assertPasswordPolicy(password, login);
} catch (err) {
  console.error(err instanceof HttpError ? err.message : "Некорректные учётные данные");
  process.exit(1);
}

const config = configFromEnv();
const db = openDatabase(config.databasePath);

try {
  const existing = findUserByLogin(db, login);
  const update = process.env.UPDATE_ADMIN_PASSWORD === "1";
  if (existing && !update) {
    console.log(
      `Администратор «${existing.login}» уже существует. Чтобы сменить пароль, установите UPDATE_ADMIN_PASSWORD=1.`,
    );
  } else if (existing) {
    await updateUserPassword(db, existing.id, password, config.scrypt);
    console.log(`Пароль администратора «${existing.login}» обновлён.`);
  } else {
    await createUser(db, login, password, config.scrypt);
    console.log(`Администратор «${login}» создан.`);
  }
} catch (err) {
  console.error(err instanceof HttpError ? err.message : "Не удалось сохранить администратора");
  process.exitCode = 1;
} finally {
  db.close();
}
