import { configFromEnv } from "../config.js";
import { openDatabase } from "../db.js";
import { loadEnvFile } from "../envfile.js";
import { HttpError } from "../errors.js";
import { addSkill, createEmployee, createUnit, updateEmployee } from "../org.js";
import { removePhotoFiles } from "../uploads.js";
import type Database from "better-sqlite3";

loadEnvFile();

const args = new Set(process.argv.slice(2));
const confirm = args.has("--confirm");
const force = args.has("--force");

if (!confirm) {
  console.error("Заполняет базу синтетическими данными. Запустите: npm run seed -- --confirm");
  process.exit(1);
}

const config = configFromEnv();
if (config.isProd && process.env.ALLOW_DEMO_SEED !== "1") {
  console.error("Демо-данные в production отключены. Для учебной базы задайте ALLOW_DEMO_SEED=1.");
  process.exit(1);
}

const db = openDatabase(config.databasePath);

try {
  const existing = db.prepare("SELECT COUNT(*) AS c FROM org_units").get() as { c: number };
  if (existing.c > 0 && !force) {
    console.error("В базе уже есть структура. Повторите с флагами --confirm --force, чтобы заменить только оргструктуру.");
    process.exitCode = 1;
  } else {
    if (existing.c > 0) await wipeOrg(db, config.uploadsPath);
    seed(db);
    const employees = db.prepare("SELECT COUNT(*) AS c FROM employees").get() as { c: number };
    const units = db.prepare("SELECT COUNT(*) AS c FROM org_units").get() as { c: number };
    console.log(`Загружены синтетические данные: блоков ${units.c}, сотрудников ${employees.c}. Учётные записи не создавались.`);
  }
} catch (err) {
  console.error(err instanceof HttpError ? err.message : "Не удалось загрузить демо-данные");
  process.exitCode = 1;
} finally {
  db.close();
}

async function wipeOrg(database: Database.Database, uploadsPath: string): Promise<void> {
  const photos = database.prepare("SELECT photo_id FROM employees WHERE photo_id IS NOT NULL").all() as Array<{
    photo_id: string;
  }>;
  const wipe = database.transaction(() => {
    database.prepare("UPDATE employees SET manager_id = NULL").run();
    database.prepare("DELETE FROM employees").run();
    for (const type of ["team", "division", "department", "company"]) {
      database.prepare("DELETE FROM org_units WHERE type = ?").run(type);
    }
  });
  wipe();
  await removePhotoFiles(
    uploadsPath,
    photos.map((row) => row.photo_id),
  );
}

function seed(database: Database.Database): void {
  const unit = (type: "company" | "department" | "division" | "team", name: string, parentId: string | null) =>
    createUnit(database, { type, name, parentId }).id;

  const north = unit("company", "ООО «Северная звезда»", null);
  const northAdmin = unit("department", "Администрация", north);
  const northOffice = unit("division", "Аппарат управления", northAdmin);
  const northLead = unit("team", "Команда руководства", northOffice);

  const engineering = unit("department", "Департамент разработки", north);
  const engOfficeDiv = unit("division", "Управление разработкой", engineering);
  const engOffice = unit("team", "Офис директора", engOfficeDiv);
  const platform = unit("division", "Отдел платформы", engineering);
  const uiTeam = unit("team", "Команда интерфейсов", platform);
  const services = unit("team", "Команда сервисов", platform);
  const quality = unit("division", "Отдел качества", engineering);
  const qa = unit("team", "Команда тестирования", quality);

  const people = unit("department", "Департамент персонала", north);
  const hiringDiv = unit("division", "Отдел подбора", people);
  const hiring = unit("team", "Команда найма", hiringDiv);

  const pole = unit("company", "АО «Полюс Консалтинг»", null);
  const poleAdmin = unit("department", "Администрация", pole);
  const poleOfficeDiv = unit("division", "Аппарат управления", poleAdmin);
  const poleLead = unit("team", "Команда руководства", poleOfficeDiv);
  const consulting = unit("department", "Департамент консалтинга", pole);
  const analytics = unit("division", "Отдел аналитики", consulting);
  const research = unit("team", "Команда исследований", analytics);
  const projects = unit("team", "Команда проектов", analytics);
  const operations = unit("department", "Департамент операций", pole);
  const supportDiv = unit("division", "Отдел поддержки", operations);
  const support = unit("team", "Команда сервиса", supportDiv);

  const reserve = "ООО «Кадровый резерв»";
  const northLegal = "ООО «Северная звезда»";
  const poleLegal = "АО «Полюс Консалтинг»";

  const person = (
    fullName: string,
    position: string,
    unitId: string,
    legalEntity: string,
    email: string | null,
    telegram: string | null,
  ) =>
    createEmployee(database, {
      fullName,
      position,
      legalEntity,
      unitId,
      managerId: null,
      email,
      telegram,
    }).id;

  const orlov = person("Орлов Николай Сергеевич", "Генеральный директор", northLead, northLegal, "n.orlov@severnaya.example", "@n_orlov");
  const belova = person("Белова Марина Игоревна", "Директор по разработке", engOffice, northLegal, "m.belova@severnaya.example", "m_belova");
  const kim = person("Ким Андрей Павлович", "Руководитель отдела платформы", services, northLegal, "a.kim@severnaya.example", "https://t.me/a_kim");
  const sokolova = person("Соколова Дарья Викторовна", "Тимлид интерфейсов", uiTeam, northLegal, "d.sokolova@severnaya.example", "@d_sokolova");
  const egorov = person("Егоров Павел Андреевич", "Инженер-программист", uiTeam, reserve, "p.egorov@kadrovy.example", "@p_egorov");
  const morozova = person("Морозова Алина Сергеевна", "Инженер-программист", uiTeam, reserve, "a.morozova@kadrovy.example", "@a_morozova");
  const volkov = person("Волков Илья Дмитриевич", "Тимлид сервисов", services, northLegal, "i.volkov@severnaya.example", "@i_volkov");
  const pchelkin = person("Пчёлкин Артём Олегович", "Инженер-программист", services, northLegal, "a.pchelkin@severnaya.example", "@artem_pchelkin");
  const kuznetsova = person("Кузнецова Ольга Николаевна", "Руководитель отдела качества", qa, northLegal, "o.kuznetsova@severnaya.example", "@o_kuznetsova");
  const lebedev = person("Лебедев Сергей Игоревич", "Тестировщик", qa, reserve, null, null);
  const novikova = person("Новикова Елена Васильевна", "Директор по персоналу", hiring, northLegal, "e.novikova@severnaya.example", "@e_novikova");
  const fedorova = person("Фёдорова Карина Максимовна", "Рекрутер", hiring, northLegal, "k.fedorova@severnaya.example", "@k_fedorova");

  const smirnov = person("Смирнов Алексей Петрович", "Генеральный директор", poleLead, poleLegal, "a.smirnov@polyus.example", "@a_smirnov");
  const vasileva = person("Васильева Ирина Олеговна", "Директор консалтинга", research, poleLegal, "i.vasileva@polyus.example", "@i_vasileva");
  const popov = person("Попов Денис Аркадьевич", "Аналитик", research, poleLegal, "d.popov@polyus.example", "@d_popov");
  const zaytseva = person("Зайцева Ксения Романовна", "Консультант", projects, poleLegal, "k.zaytseva@polyus.example", "@k_zaytseva");
  const mikhailov = person("Михайлов Глеб Андреевич", "Руководитель поддержки", support, poleLegal, "g.mikhailov@polyus.example", "@g_mikhailov");
  const orlova = person("Орлова Вера Павловна", "Специалист поддержки", support, poleLegal, "v.orlova@polyus.example", "@v_orlova");

  const link = (id: string, managerId: string) => updateEmployee(database, id, { managerId });
  link(belova, orlov);
  link(novikova, orlov);
  link(kim, belova);
  link(kuznetsova, belova);
  link(sokolova, kim);
  link(volkov, kim);
  link(egorov, sokolova);
  link(morozova, sokolova);
  link(pchelkin, volkov);
  link(lebedev, kuznetsova);
  link(fedorova, novikova);
  link(vasileva, smirnov);
  link(mikhailov, smirnov);
  link(popov, vasileva);
  link(zaytseva, vasileva);
  link(orlova, mikhailov);

  const skills: Array<[string, string[]]> = [
    [orlov, ["стратегия", "переговоры"]],
    [belova, ["архитектура", "менторство"]],
    [kim, ["Ceph", "Kubernetes"]],
    [sokolova, ["интерфейсы", "доступность"]],
    [egorov, ["Python", "Ceph"]],
    [morozova, ["TypeScript", "тестирование"]],
    [volkov, ["Go", "наблюдаемость"]],
    [pchelkin, ["Python", "Ceph"]],
    [kuznetsova, ["качество", "автотесты"]],
    [lebedev, ["тестирование"]],
    [novikova, ["найм", "переговоры"]],
    [fedorova, ["найм", "собеседования"]],
    [smirnov, ["переговоры", "стратегия"]],
    [vasileva, ["консалтинг", "переговоры"]],
    [popov, ["финансы", "аналитика"]],
    [zaytseva, ["финансы", "презентации"]],
    [mikhailov, ["поддержка", "диагностика"]],
    [orlova, ["поддержка"]],
  ];
  for (const [employeeId, labels] of skills) {
    for (const label of labels) addSkill(database, employeeId, label);
  }
}
