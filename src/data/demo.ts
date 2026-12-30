import { defaultLevels } from "../shared/levels.js";
import type { BlockKind, EmployeeRecord, OrgDocument, UnitRecord } from "../shared/types.js";

export const DEMO_PASSPHRASE = "demo-finframe-org";

function id(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

/** Synthetic fintech org. Fictional names and example emails only. */
export function demoDocument(): OrgDocument {
  const units: UnitRecord[] = [];
  let unitSeq = 1;
  const unit = (levelId: string, name: string, parentId: string | null, kind: BlockKind = "structure", employeeId: string | null = null) => {
    const next: UnitRecord = {
      id: id(unitSeq),
      kind,
      levelId,
      name,
      parentId,
      sortOrder: unitSeq,
      employeeId,
    };
    unitSeq += 1;
    units.push(next);
    return next.id;
  };

  const clearing = unit("company", "ООО «Северный Клиринг»", null);
  const clearingAdmin = unit("department", "Администрация", clearing);
  const clearingOffice = unit("division", "Аппарат управления", clearingAdmin);
  const clearingLead = unit("team", "Команда руководства", clearingOffice);

  const processing = unit("department", "Департамент процессинга", clearing);
  const processingOfficeDiv = unit("division", "Управление процессингом", processing);
  const processingOffice = unit("team", "Офис директора", processingOfficeDiv);
  const sbp = unit("division", "Отдел СБП-эквайринга", processing);
  const instant = unit("team", "Команда Instant маршрутизации", sbp);
  const acquiring = unit("team", "Команда эквайринга", sbp);
  const antifraud = unit("division", "Отдел антифрода", processing);
  const radar = unit("team", "Команда мониторинга операций", antifraud);

  const platform = unit("department", "Департамент платформы", clearing);
  const coreDiv = unit("division", "Отдел ядра", platform);
  const coreTeam = unit("team", "Команда платёжного ядра", coreDiv);
  const qualityDiv = unit("division", "Отдел качества", platform);
  const qa = unit("team", "Команда тестирования", qualityDiv);

  const vector = unit("company", "АО «Вектор Пэй»", null);
  const vectorAdmin = unit("department", "Администрация", vector);
  const vectorOfficeDiv = unit("division", "Аппарат управления", vectorAdmin);
  const vectorLead = unit("team", "Команда руководства", vectorOfficeDiv);
  const cross = unit("department", "Департамент трансграничных переводов", vector);
  const hubDiv = unit("division", "Отдел платёжного хаба", cross);
  const hubTeam = unit("team", "Команда маршрутизации переводов", hubDiv);
  const grapeTeam = unit("team", "Команда межстрановых выплат", hubDiv);
  const rates = unit("department", "Департамент курсов и расчётов", vector);
  const rateDiv = unit("division", "Отдел курсов", rates);
  const rateTeam = unit("team", "Команда Rate Hub", rateDiv);
  const creditDiv = unit("division", "Отдел кредитных сервисов", rates);
  const creditTeam = unit("team", "Команда расчётных графиков", creditDiv);

  const reserve = "ООО «Кадровый резерв»";
  const clearingLegal = "ООО «Северный Клиринг»";
  const vectorLegal = "АО «Вектор Пэй»";

  const employees: EmployeeRecord[] = [];
  let personSeq = 100;
  const person = (
    fullName: string,
    position: string,
    unitId: string,
    legalEntity: string,
    email: string | null,
    telegram: string | null,
    skills: string[],
  ) => {
    const next: EmployeeRecord = {
      id: id(personSeq),
      fullName,
      position,
      unitId,
      legalEntity,
      email,
      telegram,
      managerId: null,
      photoId: null,
      skills,
    };
    personSeq += 1;
    employees.push(next);
    return next.id;
  };

  const orlov = person("Орлов Николай Сергеевич", "Генеральный директор", clearing, clearingLegal, "n.orlov@severny.example", "n_orlov", ["стратегия", "переговоры"]);
  const orlovBlock = id(200);
  units.push({
    id: orlovBlock,
    kind: "person",
    levelId: "person",
    name: "Орлов Николай Сергеевич",
    parentId: clearing,
    sortOrder: 1,
    employeeId: orlov,
  });
  const admin = units.find((item) => item.id === clearingAdmin);
  if (admin) admin.parentId = orlovBlock;
  const belova = person("Белова Марина Игоревна", "Директор по процессингу", processingOffice, clearingLegal, "m.belova@severny.example", "m_belova", ["процессинг", "менторство"]);
  const kim = person("Ким Андрей Павлович", "Руководитель СБП-эквайринга", instant, clearingLegal, "a.kim@severny.example", "a_kim", ["СБП", "маршрутизация"]);
  const sokolova = person("Соколова Дарья Викторовна", "Тимлид Instant", instant, clearingLegal, "d.sokolova@severny.example", "d_sokolova", ["эквайринг", "СБП"]);
  const egorov = person("Егоров Павел Андреевич", "Инженер-программист", instant, reserve, "p.egorov@kadrovy.example", "p_egorov", ["Go", "Kafka"]);
  const morozova = person("Морозова Алина Сергеевна", "Инженер-программист", acquiring, reserve, "a.morozova@kadrovy.example", "a_morozova", ["Java", "эквайринг"]);
  const volkov = person("Волков Илья Дмитриевич", "Тимлид эквайринга", acquiring, clearingLegal, "i.volkov@severny.example", "i_volkov", ["процессинг", "наблюдаемость"]);
  const pchelkin = person("Пчёлкин Артём Олегович", "Инженер-программист", acquiring, clearingLegal, "a.pchelkin@severny.example", "artem_pchelkin", ["Python", "Ceph"]);
  const kuznetsova = person("Кузнецова Ольга Николаевна", "Руководитель антифрода", radar, clearingLegal, "o.kuznetsova@severny.example", "o_kuznetsova", ["антифрод", "аналитика"]);
  const lebedev = person("Лебедев Сергей Игоревич", "Аналитик мониторинга", radar, reserve, null, null, ["антифрод"]);
  const novikova = person("Новикова Елена Васильевна", "Руководитель платформы", coreTeam, clearingLegal, "e.novikova@severny.example", "e_novikova", ["архитектура", "Postgres"]);
  const fedorova = person("Фёдорова Карина Максимовна", "Инженер платформы", coreTeam, clearingLegal, "k.fedorova@severny.example", "k_fedorova", ["Go", "Redis"]);
  const sidorov = person("Сидоров Максим Олегович", "Руководитель качества", qa, clearingLegal, "m.sidorov@severny.example", "m_sidorov", ["качество", "автотесты"]);
  const romanova = person("Романова Дарья Ильинична", "Тестировщик", qa, reserve, "d.romanova@kadrovy.example", "d_romanova", ["тестирование"]);

  const smirnov = person("Смирнов Алексей Петрович", "Генеральный директор", vectorLead, vectorLegal, "a.smirnov@vectorpay.example", "a_smirnov", ["переговоры", "стратегия"]);
  const vasileva = person("Васильева Ирина Олеговна", "Директор трансграничных переводов", hubTeam, vectorLegal, "i.vasileva@vectorpay.example", "i_vasileva", ["переводы", "комплаенс"]);
  const popov = person("Попов Денис Аркадьевич", "Инженер маршрутизации", hubTeam, vectorLegal, "d.popov@vectorpay.example", "d_popov", ["маршрутизация", "Kafka"]);
  const zaytseva = person("Зайцева Ксения Романовна", "Аналитик выплат", grapeTeam, vectorLegal, "k.zaytseva@vectorpay.example", "k_zaytseva", ["переводы", "финансы"]);
  const mikhailov = person("Михайлов Глеб Андреевич", "Руководитель курсов", rateTeam, vectorLegal, "g.mikhailov@vectorpay.example", "g_mikhailov", ["курсы валют", "Rate Hub"]);
  const orlova = person("Орлова Вера Павловна", "Аналитик курсов", rateTeam, vectorLegal, "v.orlova@vectorpay.example", "v_orlova", ["финансы"]);
  const krylov = person("Крылов Иван Сергеевич", "Руководитель кредитных сервисов", creditTeam, vectorLegal, "i.krylov@vectorpay.example", "i_krylov", ["кредитные графики", "расчёты"]);
  const nikulina = person("Никулина Анна Павловна", "Аналитик расчётов", creditTeam, vectorLegal, "a.nikulina@vectorpay.example", "a_nikulina", ["расчёты"]);

  const byId = new Map(employees.map((item) => [item.id, item]));
  const link = (employeeId: string, managerId: string) => {
    const row = byId.get(employeeId);
    if (row) row.managerId = managerId;
  };
  link(belova, orlov);
  link(novikova, orlov);
  link(kim, belova);
  link(kuznetsova, belova);
  link(sokolova, kim);
  link(volkov, kim);
  link(egorov, sokolova);
  link(morozova, volkov);
  link(pchelkin, volkov);
  link(lebedev, kuznetsova);
  link(fedorova, novikova);
  link(sidorov, novikova);
  link(romanova, sidorov);
  link(vasileva, smirnov);
  link(mikhailov, smirnov);
  link(krylov, smirnov);
  link(popov, vasileva);
  link(zaytseva, vasileva);
  link(orlova, mikhailov);
  link(nikulina, krylov);

  let personBlockSeq = 201;
  for (const employee of employees) {
    if (employee.id === orlov) continue;
    units.push({
      id: id(personBlockSeq),
      kind: "person",
      levelId: "person",
      name: employee.fullName,
      parentId: employee.unitId,
      sortOrder: personBlockSeq,
      employeeId: employee.id,
    });
    personBlockSeq += 1;
  }

  return { version: 2, levels: defaultLevels(), units, employees };
}
