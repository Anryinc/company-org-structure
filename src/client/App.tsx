import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AuditEntryDTO, EmployeeDTO, OrgResponse, SearchHitDTO, SearchResponse, SessionResponse, UnitDTO, UnitType } from "../shared/types.js";
import { ApiError, api, setCsrf } from "./api.js";
import { AuditList, ConfirmDialog, EmployeeCard, EmployeeForm, LoginModal, PasswordModal, UnitForm } from "./components/Panels.js";
import { OrgChart } from "./components/OrgChart.js";
import { isStaticDemo } from "./demo-flag.js";
import { CHILD_KIND } from "./format.js";
import { activeDepth, buildLayout, expansionFor, setsEqual, type DepthLevel } from "./layout.js";

type Panel =
  | { kind: "employee"; id: string }
  | { kind: "employee-form"; mode: "create"; unitId: string }
  | { kind: "employee-form"; mode: "edit"; id: string }
  | { kind: "unit-form"; mode: "create"; unitType: UnitType; parentId: string | null }
  | { kind: "unit-form"; mode: "edit"; id: string }
  | { kind: "audit" };

type ConfirmState = { title: string; text: string; run: () => Promise<void> };

const DEPTHS: Array<{ id: DepthLevel; label: string; testId: string }> = [
  { id: "departments", label: "Департаменты", testId: "depth-departments" },
  { id: "divisions", label: "Отделы/команды", testId: "depth-divisions" },
  { id: "employees", label: "Сотрудники", testId: "depth-employees" },
];

export function App() {
  const [units, setUnits] = useState<UnitDTO[]>([]);
  const [employees, setEmployees] = useState<EmployeeDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loginName, setLoginName] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [focusSerial, setFocusSerial] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [searchSkills, setSearchSkills] = useState(false);
  const [results, setResults] = useState<SearchHitDTO[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const [audit, setAudit] = useState<AuditEntryDTO[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  const [resultsBox, setResultsBox] = useState<{ top: number; left: number; width: number } | null>(null);

  const loadOrg = useCallback(async () => {
    const data = await api<OrgResponse>("/api/org");
    setUnits(data.units);
    setEmployees(data.employees);
    if (!ready.current) {
      setExpanded(expansionFor("departments", data.units));
      setFitSignal((value) => value + 1);
      ready.current = true;
    }
    return data;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await api<SessionResponse>("/api/auth/me");
        if (cancelled) return;
        setCsrf(me.csrfToken);
        setLoginName(me.user?.login ?? null);
        if (isStaticDemo && wantsAdminPath() && !me.user) setLoginOpen(true);
        await loadOrg();
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Не удалось загрузить структуру");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadOrg]);

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults([]);
      setSearchOpen(false);
      setSearching(false);
      return;
    }
    setSearching(true);
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams({ q: text });
      if (companyId) params.set("companyId", companyId);
      if (searchSkills) params.set("skills", "1");
      api<SearchResponse>(`/api/search?${params.toString()}`)
        .then((data) => {
          setResults(data.results);
          setSearchOpen(true);
          setActiveResult(0);
        })
        .catch((err: unknown) => {
          setResults([]);
          setToast(err instanceof Error ? err.message : "Поиск не удался");
        })
        .finally(() => setSearching(false));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [query, companyId, searchSkills]);

  useLayoutEffect(() => {
    if (!searchOpen) {
      setResultsBox(null);
      return;
    }
    const place = () => {
      const search = searchWrapRef.current;
      const toolbar = toolbarRef.current;
      if (!search || !toolbar) return;
      const searchBox = search.getBoundingClientRect();
      const toolbarBox = toolbar.getBoundingClientRect();
      setResultsBox({
        top: toolbarBox.bottom + 6,
        left: searchBox.left,
        width: searchBox.width,
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [searchOpen, results, searching, searchSkills]);

  useEffect(() => {
    if (panel?.kind !== "audit") return;
    let cancelled = false;
    api<{ entries: AuditEntryDTO[] }>("/api/admin/audit?limit=40")
      .then((data) => {
        if (!cancelled) setAudit(data.entries);
      })
      .catch((err: unknown) => setToast(err instanceof Error ? err.message : "Журнал недоступен"));
    return () => {
      cancelled = true;
    };
  }, [panel]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSearchOpen(false);
        setLoginOpen(false);
        setPasswordOpen(false);
        setConfirm(null);
        setPanel(null);
      }
      const target = event.target as HTMLElement | null;
      const typing = target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (!searchWrapRef.current?.contains(event.target as Node)) setSearchOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const handle = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(handle);
  }, [toast]);

  const layout = useMemo(
    () => buildLayout({ units, employees, expanded, companyId }),
    [units, employees, expanded, companyId],
  );
  const depth = activeDepth(expanded, units);
  const companies = units.filter((unit) => unit.type === "company").slice().sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "ru"));
  const admin = Boolean(loginName);
  const seenAdmin = useRef<boolean | null>(null);
  useEffect(() => {
    if (seenAdmin.current === null) {
      seenAdmin.current = admin;
      return;
    }
    if (seenAdmin.current === admin) return;
    seenAdmin.current = admin;
    setFitSignal((value) => value + 1);
  }, [admin]);

  function focusEmployee(employee: EmployeeDTO) {
    if (companyId && employee.companyId !== companyId) setCompanyId(employee.companyId);
    setExpanded((prev) => {
      const next = new Set(prev);
      const byId = new Map(units.map((unit) => [unit.id, unit]));
      let current = byId.get(employee.unitId);
      while (current) {
        next.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      return next;
    });
    setSelectedId(employee.id);
    setPanel({ kind: "employee", id: employee.id });
    setFocusKey(`employee:${employee.id}`);
    setFocusSerial((value) => value + 1);
    setSearchOpen(false);
    setQuery("");
  }

  function openEmployee(id: string) {
    const employee = employees.find((item) => item.id === id);
    if (!employee) return;
    setSelectedId(id);
    setPanel({ kind: "employee", id });
    setFocusKey(`employee:${id}`);
  }

  async function refresh(parentId?: string | null) {
    await loadOrg();
    if (parentId) setExpanded((prev) => new Set(prev).add(parentId));
    setFitSignal((value) => value + 1);
  }

  function chooseDepth(level: DepthLevel) {
    const target = expansionFor(level, units);
    setExpanded(setsEqual(expanded, target) ? new Set() : target);
    setFitSignal((value) => value + 1);
  }

  function addChild(id: string) {
    const unit = units.find((item) => item.id === id);
    if (!unit) return;
    const child = CHILD_KIND[unit.type];
    if (child === "employee") setPanel({ kind: "employee-form", mode: "create", unitId: id });
    else setPanel({ kind: "unit-form", mode: "create", unitType: child, parentId: id });
  }

  async function saveUnit(mode: "create" | "edit", unitType: UnitType, id: string | null, draft: { name: string; parentId: string | null }) {
    if (mode === "create") {
      await api("/api/admin/units", {
        method: "POST",
        body: JSON.stringify({ type: unitType, name: draft.name, parentId: draft.parentId }),
      });
    } else if (id) {
      await api(`/api/admin/units/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: draft.name, parentId: draft.parentId }),
      });
    }
    await refresh(draft.parentId);
    setPanel(null);
    setToast("Блок сохранён");
  }

  async function saveEmployee(
    mode: "create" | "edit",
    id: string | null,
    draft: {
      fullName: string;
      position: string;
      email: string | null;
      telegram: string | null;
      legalEntity: string;
      unitId: string;
      managerId: string | null;
      file: File | null;
      removePhoto: boolean;
    },
  ) {
    const payload = {
      fullName: draft.fullName,
      position: draft.position,
      email: draft.email,
      telegram: draft.telegram,
      legalEntity: draft.legalEntity,
      unitId: draft.unitId,
      managerId: draft.managerId,
    };
    let employeeId = id;
    if (mode === "create") {
      const created = await api<EmployeeDTO>("/api/admin/employees", { method: "POST", body: JSON.stringify(payload) });
      employeeId = created.id;
    } else if (id) {
      await api(`/api/admin/employees/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
    }
    if (!employeeId) return;
    if (draft.file) {
      const form = new FormData();
      form.set("photo", draft.file);
      await api(`/api/admin/employees/${employeeId}/photo`, { method: "POST", body: form });
    } else if (draft.removePhoto) {
      await api(`/api/admin/employees/${employeeId}/photo`, { method: "DELETE", body: JSON.stringify({}) });
    }
    await refresh(draft.unitId);
    setSelectedId(employeeId);
    setPanel({ kind: "employee", id: employeeId });
    setToast("Карточка сохранена");
  }

  function askDeleteUnit(unit: UnitDTO) {
    setConfirm({
      title: `Удалить «${unit.name}»?`,
      text: "Если внутри есть вложенные блоки или сотрудники, они будут удалены вместе с фотографиями. Это действие нельзя отменить.",
      run: async () => {
        await api(`/api/admin/units/${unit.id}`, { method: "DELETE", body: JSON.stringify({ confirm: true }) });
        await refresh();
        setPanel(null);
        setToast("Блок удалён");
      },
    });
  }

  function askDeleteEmployee(employee: EmployeeDTO) {
    setConfirm({
      title: `Удалить ${employee.fullName}?`,
      text: "Карточка и фото будут удалены. У подчинённых это поле руководителя очистится.",
      run: async () => {
        await api(`/api/admin/employees/${employee.id}`, { method: "DELETE", body: JSON.stringify({}) });
        await refresh();
        setPanel(null);
        setSelectedId(null);
        setToast("Сотрудник удалён");
      },
    });
  }

  const selected = employees.find((item) => item.id === (panel?.kind === "employee" ? panel.id : panel?.kind === "employee-form" && panel.mode === "edit" ? panel.id : selectedId));
  const editUnit = panel?.kind === "unit-form" && panel.mode === "edit" ? units.find((unit) => unit.id === panel.id) : undefined;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          <div>
            <p className="kicker">{isStaticDemo ? "Демонстрационный справочник" : "Внутренний справочник"}</p>
            <h1>Оргструктура</h1>
          </div>
        </div>
        <div className="search" ref={searchWrapRef}>
          <label className="sr" htmlFor="employee-search">
            Поиск сотрудника
          </label>
          <div className="search-row">
            <input
              id="employee-search"
              ref={searchRef}
              data-testid="search-input"
              role="combobox"
              aria-expanded={searchOpen}
              aria-controls="search-results"
              aria-autocomplete="list"
              placeholder={searchSkills ? "Навык или сильная сторона" : "ФИО, должность, почта, Telegram, отдел, компания"}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onFocus={() => {
                if (results.length > 0) setSearchOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveResult((index) => Math.min(results.length - 1, index + 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveResult((index) => Math.max(0, index - 1));
                } else if (event.key === "Enter" && searchOpen && results[activeResult]) {
                  event.preventDefault();
                  focusEmployee(results[activeResult]);
                }
              }}
            />
            <label className="skill-toggle">
              <input
                type="checkbox"
                data-testid="search-skills"
                checked={searchSkills}
                onChange={(event) => setSearchSkills(event.target.checked)}
              />
              Искать по навыкам
            </label>
          </div>
          {searchOpen ? (
            <ul
              id="search-results"
              role="listbox"
              className="search-results"
              style={
                resultsBox
                  ? { top: resultsBox.top, left: resultsBox.left, width: resultsBox.width }
                  : { visibility: "hidden" }
              }
            >
              {searching ? <li className="muted">Ищем…</li> : null}
              {!searching && results.length === 0 ? <li className="muted">Никого не нашли</li> : null}
              {results.map((item, index) => (
                <li key={item.id} id={`search-opt-${index}`} role="option" aria-selected={index === activeResult}>
                  <button type="button" onMouseEnter={() => setActiveResult(index)} onClick={() => focusEmployee(item)}>
                    <strong>{item.fullName}</strong>
                    {searchSkills ? (
                      <span className="matched-skills">{item.matchedSkills.join(", ")}</span>
                    ) : (
                      <span>{[item.position, item.team, item.department, item.company].filter(Boolean).join(" · ")}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="session">
          {loginName ? (
            <>
              <span className="who">{loginName}</span>
              <button type="button" onClick={() => setPanel({ kind: "audit" })}>
                Журнал
              </button>
              {isStaticDemo ? null : (
                <button type="button" onClick={() => setPasswordOpen(true)}>
                  Пароль
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) })
                    .then(() => api<SessionResponse>("/api/auth/me"))
                    .then((me) => {
                      setCsrf(me.csrfToken);
                      setLoginName(null);
                      setPanel(null);
                      setToast("Вы вышли из режима администратора");
                    })
                    .catch((err: unknown) => setToast(err instanceof Error ? err.message : "Не удалось выйти"));
                }}
              >
                Выйти
              </button>
            </>
          ) : (
            <button type="button" className="primary" data-testid="login-open" onClick={() => setLoginOpen(true)}>
              Войти
            </button>
          )}
        </div>
      </header>

      <div className="toolbar" ref={toolbarRef}>
        <div className="depth" role="group" aria-label="Глубина структуры">
          {DEPTHS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={item.testId}
              aria-pressed={depth === item.id}
              onClick={() => chooseDepth(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="chips" role="group" aria-label="Фильтр по компании">
          <button type="button" data-testid="company-all" aria-pressed={companyId === null} onClick={() => { setCompanyId(null); setFitSignal((value) => value + 1); }}>
            Все компании
          </button>
          {companies.map((company) => (
            <button
              key={company.id}
              type="button"
              data-company-name={company.name}
              aria-pressed={companyId === company.id}
              onClick={() => {
                setCompanyId(company.id);
                setFitSignal((value) => value + 1);
              }}
            >
              {company.name}
            </button>
          ))}
        </div>
        <p className="hint view-hint">Колёсико меняет масштаб, перетаскивание фона — положение схемы.</p>
      </div>

      {isStaticDemo ? (
        <div className="demobar" data-testid="demo-banner">
          <span>Демо-режим GitHub Pages: данные хранятся только в вашем браузере</span>
          <button
            type="button"
            data-testid="demo-reset"
            onClick={() => {
              void api("/api/demo/reset", { method: "POST", body: JSON.stringify({}) })
                .then(() => loadOrg())
                .then(() => {
                  setPanel(null);
                  setSelectedId(null);
                  setFitSignal((value) => value + 1);
                  setToast("Демо-данные сброшены");
                })
                .catch((err: unknown) => setToast(err instanceof Error ? err.message : "Не удалось сбросить демо"));
            }}
          >
            Сбросить демо
          </button>
        </div>
      ) : null}

      {admin ? (
        <div className="adminbar">
          <span>{isStaticDemo ? "Демо-режим администратора" : "Режим администратора"}</span>
          <button type="button" onClick={() => setPanel({ kind: "unit-form", mode: "create", unitType: "company", parentId: null })}>
            Добавить компанию
          </button>
        </div>
      ) : null}

      <main className="stage" aria-busy={loading}>
        {loading ? <div className="empty"><h2>Собираем структуру…</h2></div> : null}
        {loadError ? (
          <div className="empty">
            <h2>Не удалось открыть структуру</h2>
            <p>{loadError}</p>
            <button type="button" className="primary" onClick={() => window.location.reload()}>
              Повторить
            </button>
          </div>
        ) : null}
        {!loading && !loadError ? (
          <OrgChart
            layout={layout}
            units={units}
            selectedId={selectedId}
            focusKey={focusKey}
            focusSerial={focusSerial}
            fitSignal={fitSignal}
            admin={admin}
            onToggle={(id) => {
              setExpanded((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              });
            }}
            onOpenEmployee={openEmployee}
            onEditUnit={(id) => setPanel({ kind: "unit-form", mode: "edit", id })}
            onAddChild={addChild}
          />
        ) : null}
        {panel?.kind === "employee" && selected ? (
          <EmployeeCard
            employee={selected}
            admin={admin}
            onClose={() => setPanel(null)}
            onManager={(id) => {
              const manager = employees.find((item) => item.id === id);
              if (manager) focusEmployee(manager);
            }}
            onEdit={() => setPanel({ kind: "employee-form", mode: "edit", id: selected.id })}
            onDelete={() => askDeleteEmployee(selected)}
            onChanged={(employee) => {
              setEmployees((prev) => prev.map((item) => (item.id === employee.id ? employee : item)));
            }}
          />
        ) : null}
        {panel?.kind === "employee-form" ? (
          <EmployeeForm
            mode={panel.mode}
            employee={panel.mode === "edit" ? employees.find((item) => item.id === panel.id) : undefined}
            units={units}
            employees={employees}
            presetUnitId={panel.mode === "create" ? panel.unitId : undefined}
            onCancel={() => setPanel(null)}
            onSubmit={(draft) => saveEmployee(panel.mode, panel.mode === "edit" ? panel.id : null, draft)}
            onChanged={(employee) => {
              setEmployees((prev) => prev.map((item) => (item.id === employee.id ? employee : item)));
            }}
          />
        ) : null}
        {panel?.kind === "unit-form" ? (
          <UnitForm
            mode={panel.mode}
            unitType={panel.mode === "create" ? panel.unitType : (editUnit?.type ?? "company")}
            unit={editUnit}
            units={units}
            presetParentId={panel.mode === "create" ? panel.parentId : null}
            onCancel={() => setPanel(null)}
            onSubmit={(draft) =>
              saveUnit(panel.mode, panel.mode === "create" ? panel.unitType : (editUnit?.type ?? "company"), panel.mode === "edit" ? panel.id : null, draft)
            }
            onDelete={editUnit ? () => askDeleteUnit(editUnit) : undefined}
          />
        ) : null}
        {panel?.kind === "audit" ? <AuditList entries={audit} onClose={() => setPanel(null)} /> : null}
      </main>

      {toast ? <div className="toast" role="status">{toast}</div> : null}
      {loginOpen ? (
        <LoginModal
          demo={isStaticDemo}
          onClose={() => setLoginOpen(false)}
          onSubmit={async (login, password) => {
            const session = await api<SessionResponse>("/api/auth/login", {
              method: "POST",
              body: JSON.stringify({ login, password }),
            });
            setCsrf(session.csrfToken);
            setLoginName(session.user?.login ?? login);
            setLoginOpen(false);
            setToast(isStaticDemo ? "Открыт локальный демо-режим администратора" : "Вы вошли как администратор");
          }}
        />
      ) : null}
      {passwordOpen && !isStaticDemo ? (
        <PasswordModal
          onClose={() => setPasswordOpen(false)}
          onSubmit={async (currentPassword, newPassword) => {
            const result = await api<{ csrfToken: string }>("/api/admin/password", {
              method: "POST",
              body: JSON.stringify({ currentPassword, newPassword }),
            });
            setCsrf(result.csrfToken);
            setPasswordOpen(false);
            setToast("Пароль обновлён");
          }}
        />
      ) : null}
      {confirm ? (
        <ConfirmDialog
          title={confirm.title}
          text={confirm.text}
          busy={confirmBusy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirmBusy(true);
            void confirm
              .run()
              .then(() => setConfirm(null))
              .catch((err: unknown) => setToast(err instanceof ApiError ? err.message : "Не удалось удалить"))
              .finally(() => setConfirmBusy(false));
          }}
        />
      ) : null}
    </div>
  );
}

function wantsAdminPath(): boolean {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const path = window.location.pathname.replace(/\/$/, "");
  return path === `${base}/admin` || path.endsWith("/admin");
}
