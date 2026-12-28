import type { UnitType } from "../../shared/types.js";

export type SeedUnit = {
  id: string;
  type: UnitType;
  name: string;
  parentId: string | null;
};

export type SeedEmployee = {
  id: string;
  fullName: string;
  position: string;
  unitId: string;
  legalEntity: string;
  email: string | null;
  telegram: string | null;
  managerId: string | null;
  skills: string[];
};

function id(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

/** Same synthetic Russian companies, people, contacts and skills as `src/server/cli/seed.ts`. */
export function demoSeed(): { units: SeedUnit[]; employees: SeedEmployee[] } {
  const units: SeedUnit[] = [];
  let unitSeq = 1;
  const unit = (type: UnitType, name: string, parentId: string | null) => {
    const next = { id: id(unitSeq), type, name, parentId };
    unitSeq += 1;
    units.push(next);
    return next.id;
  };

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

  const employees: SeedEmployee[] = [];
  let personSeq = 100;
  const person = (
    fullName: string,
    position: string,
    unitId: string,
    legalEntity: string,
    email: string | null,
    telegram: string | null,
  ) => {
    const next: SeedEmployee = {
      id: id(personSeq),
      fullName,
      position,
      unitId,
      legalEntity,
      email,
      telegram,
      managerId: null,
      skills: [],
    };
    personSeq += 1;
    employees.push(next);
    return next.id;
  };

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
    const row = byId.get(employeeId);
    if (row) row.skills = labels;
  }

  return { units, employees };
}
