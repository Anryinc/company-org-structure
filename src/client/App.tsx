import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { decryptBytes, decryptJson, decryptJsonWithKey, encryptBytes, encryptJson, parseEnvelope } from "../crypto/envelope.js";
import { base64ToBytes } from "../crypto/bytes.js";
import { exportCsv, exportJson, importCsv, importJson } from "../data/import-export.js";
import { hydrateOrg } from "../data/hydrate.js";
import {
  cloneDocument,
  createBlock,
  createEmployee,
  createLevel,
  deleteEmployee,
  deleteLevel,
  deleteUnit,
  ModelError,
  reorderLevel,
  reorderUnit,
  setEmployeePhoto,
  setEmployeeSkills,
  unitContents,
  updateBlock,
  updateEmployee,
  updateLevel,
  type UnitDeleteChoice,
} from "../data/model.js";
import { searchEmployees } from "../data/search.js";
import {
  buildCommitPlan,
  commitPlan,
  ConflictError,
  DATA_PATH,
  githubConfigFromEnv,
  photoPath,
  readBranchSha,
  readRepoFile,
} from "../github/commit.js";
import { parseOrgDocument } from "../shared/schema.js";
import type { EmployeeDTO, LevelRecord, OrgDocument, SearchHitDTO, UnitDTO } from "../shared/types.js";
import { BlockForm, ConfirmDialog, DeleteUnitDialog, EmployeeCard, EmployeeForm, TokenModal, ToolsDrawer, type BlockFormDraft, type EmployeeDraft } from "./components/Panels.js";
import { reparentTargets, StructurePanel } from "./components/StructurePanel.js";
import { OrgChart } from "./components/OrgChart.js";
import { UnlockScreen } from "./components/Unlock.js";
import { adminHref, appBase, isAdminPath, isEmbedMode, viewerHref } from "./format.js";
import { clearRememberedKey, loadRememberedKey, saveRememberedKey } from "./keystore.js";
import { activeDepth, buildLayout, expansionFor, setsEqual, type DepthLevel } from "./layout.js";
import { photoMime, processPhoto } from "./photos.js";

type Panel =
  | { kind: "employee"; id: string }
  | { kind: "employee-form"; mode: "create"; unitId: string }
  | { kind: "employee-form"; mode: "edit"; id: string }
  | { kind: "block-form"; mode: "create"; parentId: string | null }
  | { kind: "block-form"; mode: "edit"; id: string }
  | { kind: "tools" };

type ConfirmState = { title: string; text: string; confirmLabel?: string; run: () => Promise<void> };

const DEPTHS: Array<{ id: DepthLevel; label: string; testId: string }> = [
  { id: "departments", label: "Департаменты", testId: "depth-departments" },
  { id: "divisions", label: "Отделы/команды", testId: "depth-divisions" },
  { id: "employees", label: "Сотрудники", testId: "depth-employees" },
];

const TOKEN_KEY = "org.github.token";

export function App() {
  const embed = isEmbedMode();
  const adminRoute = isAdminPath();
  const [unlocked, setUnlocked] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(true);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [documentState, setDocumentState] = useState<OrgDocument | null>(null);
  const [dirty, setDirty] = useState(false);
  const [units, setUnits] = useState<UnitDTO[]>([]);
  const [employees, setEmployees] = useState<EmployeeDTO[]>([]);
  const [levels, setLevels] = useState<LevelRecord[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [pendingPhotos, setPendingPhotos] = useState<Record<string, Uint8Array>>({});
  const [deletedPhotos, setDeletedPhotos] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [focusSerial, setFocusSerial] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [unitDeleteId, setUnitDeleteId] = useState<string | null>(null);
  const [structureOpen, setStructureOpen] = useState(true);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [searchSkills, setSearchSkills] = useState(false);
  const [results, setResults] = useState<SearchHitDTO[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  const keyRef = useRef<CryptoKey | null>(null);
  const saltRef = useRef<Uint8Array | null>(null);
  const iterationsRef = useRef(600_000);
  const baseShaRef = useRef<string | null>(null);
  const [resultsBox, setResultsBox] = useState<{ top: number; left: number; width: number } | null>(null);

  const applyDocument = useCallback((next: OrgDocument, markDirty: boolean) => {
    const hydrated = hydrateOrg(next);
    setDocumentState(next);
    setUnits(hydrated.units);
    setEmployees(hydrated.employees);
    setLevels(hydrated.levels);
    if (!ready.current) {
      setExpanded(expansionFor("departments", hydrated.units));
      setFitSignal((value) => value + 1);
      ready.current = true;
    }
    if (markDirty) setDirty(true);
  }, []);

  const loadPhotos = useCallback(async (doc: OrgDocument, key: CryptoKey) => {
    const next: Record<string, string> = {};
    for (const employee of doc.employees) {
      if (!employee.photoId) continue;
      try {
        const response = await fetch(`${appBase()}data/photos/${employee.photoId}.enc`);
        if (!response.ok) continue;
        const envelope = parseEnvelope(await response.json());
        const bytes = await decryptBytes(envelope, key);
        const blob = new Blob([bytes.slice()], { type: photoMime(bytes) });
        next[employee.photoId] = URL.createObjectURL(blob);
      } catch {
        // Skip a broken photo and keep initials.
      }
    }
    setPhotoUrls((prev) => {
      for (const url of Object.values(prev)) URL.revokeObjectURL(url);
      return next;
    });
  }, []);

  const unlockWithPassphrase = useCallback(
    async (passphrase: string, remember: boolean) => {
      setUnlockBusy(true);
      setUnlockError(null);
      try {
        const envelope = parseEnvelope(await fetchEnvelope());
        const decrypted = await decryptJson<unknown>(envelope, passphrase);
        const parsed = parseOrgDocument(decrypted.value);
        keyRef.current = decrypted.key;
        saltRef.current = decrypted.salt;
        iterationsRef.current = envelope.iterations;
        applyDocument(parsed, false);
        await loadPhotos(parsed, decrypted.key);
        if (remember) await saveRememberedKey(decrypted.key);
        else await clearRememberedKey();
        setUnlocked(true);
        if (adminRoute) await openAdminFromSession();
      } catch (err) {
        setUnlockError(err instanceof Error ? err.message : "Не удалось открыть справочник");
      } finally {
        setUnlockBusy(false);
      }
    },
    [adminRoute, applyDocument, loadPhotos],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const remembered = await loadRememberedKey();
        if (!remembered || cancelled) {
          setUnlockBusy(false);
          return;
        }
        const envelope = parseEnvelope(await fetchEnvelope());
        const value = await decryptJsonWithKey<unknown>(envelope, remembered);
        const parsed = parseOrgDocument(value);
        if (cancelled) return;
        keyRef.current = remembered;
        saltRef.current = base64ToBytes(envelope.salt);
        iterationsRef.current = envelope.iterations;
        applyDocument(parsed, false);
        await loadPhotos(parsed, remembered);
        setUnlocked(true);
        if (adminRoute) await openAdminFromSession();
      } catch {
        await clearRememberedKey();
      } finally {
        if (!cancelled) setUnlockBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adminRoute, applyDocument, loadPhotos]);

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults([]);
      setSearchOpen(false);
      return;
    }
    const handle = window.setTimeout(() => {
      setResults(searchEmployees(employees, text, { companyId, skillsOnly: searchSkills }));
      setSearchOpen(true);
      setActiveResult(0);
    }, 120);
    return () => window.clearTimeout(handle);
  }, [query, companyId, searchSkills, employees]);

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
      setResultsBox({ top: toolbarBox.bottom + 6, left: searchBox.left, width: searchBox.width });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [searchOpen, results, searchSkills]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSearchOpen(false);
        setTokenOpen(false);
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
    const handle = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(handle);
  }, [toast]);

  const layout = useMemo(() => buildLayout({ units, employees, expanded, companyId }), [units, employees, expanded, companyId]);
  const depth = activeDepth(expanded, units);
  const companies = units.filter((unit) => unit.levelRole === "company").slice().sort((a, b) => a.sortOrder - b.sortOrder || a.displayName.localeCompare(b.displayName, "ru"));
  const admin = Boolean(adminRoute && token && unlocked);

  function mutate(recipe: (draft: OrgDocument) => void) {
    if (!documentState) return;
    const next = cloneDocument(documentState);
    recipe(next);
    applyDocument(next, true);
  }

  function focusEmployee(employee: EmployeeDTO) {
    if (companyId && employee.companyId !== companyId) setCompanyId(employee.companyId);
    setExpanded((prev) => {
      const next = new Set(prev);
      const byId = new Map(units.map((unit) => [unit.id, unit]));
      let current = employee.blockId ? byId.get(employee.blockId) : byId.get(employee.unitId);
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

  function chooseDepth(level: DepthLevel) {
    const target = expansionFor(level, units);
    setExpanded(setsEqual(expanded, target) ? new Set() : target);
    setFitSignal((value) => value + 1);
  }

  function addChild(id: string) {
    setPanel({ kind: "block-form", mode: "create", parentId: id });
  }

  async function saveEmployee(mode: "create" | "edit", id: string | null, draft: EmployeeDraft) {
    if (!documentState) return;
    const next = cloneDocument(documentState);
    let employeeId = id;
    if (mode === "create") {
      employeeId = createEmployee(next, draft).id;
    } else if (id) {
      updateEmployee(next, id, draft);
    }
    if (!employeeId) return;
    setEmployeeSkills(next, employeeId, draft.skills);
    if (draft.file) {
      const bytes = await processPhoto(draft.file);
      const photoId = crypto.randomUUID();
      const previous = setEmployeePhoto(next, employeeId, photoId);
      setPendingPhotos((prev) => ({ ...prev, [photoId]: bytes }));
      const url = URL.createObjectURL(new Blob([bytes.slice()], { type: photoMime(bytes) }));
      setPhotoUrls((prev) => ({ ...prev, [photoId]: url }));
      if (previous) setDeletedPhotos((prev) => [...prev, previous]);
    } else if (draft.removePhoto) {
      const previous = setEmployeePhoto(next, employeeId, null);
      if (previous) setDeletedPhotos((prev) => [...prev, previous]);
    }
    applyDocument(next, true);
    setSelectedId(employeeId);
    setPanel({ kind: "employee", id: employeeId });
    setToast("Карточка изменена. Сохраните коммит, чтобы опубликовать.");
  }

  async function saveBlock(mode: "create" | "edit", id: string | null, draft: BlockFormDraft) {
    if (!documentState) return;
    const next = cloneDocument(documentState);
    let employeeId = draft.employeeId;
    if (draft.kind === "person" && draft.employee) {
      if (mode === "edit" && employeeId) updateEmployee(next, employeeId, { ...draft.employee, unitId: draft.parentId || draft.employee.unitId });
      else employeeId = createEmployee(next, { ...draft.employee, unitId: draft.parentId || "" }).id;
    } else if (draft.kind === "person" && mode === "edit" && id && !employeeId) {
      throw new ModelError("VALIDATION", "Выберите сотрудника");
    }
    if (draft.kind === "person" && !employeeId) throw new ModelError("VALIDATION", "Выберите сотрудника");
    if (mode === "create") {
      if (draft.kind === "person" && draft.employee) {
        const created = next.units.find((unit) => unit.kind === "person" && unit.employeeId === employeeId);
        if (created) updateBlock(next, created.id, { ...draft, employeeId, name: draft.employee.fullName });
      } else {
        createBlock(next, { kind: draft.kind, levelId: draft.levelId, name: draft.name, parentId: draft.parentId, employeeId });
      }
    } else if (id) {
      updateBlock(next, id, { kind: draft.kind, levelId: draft.levelId, name: draft.name, parentId: draft.parentId, employeeId });
    }
    applyDocument(next, true);
    setPanel(null);
    setFitSignal((value) => value + 1);
    setToast("Блок изменён. Сохраните коммит, чтобы опубликовать.");
  }

  function askDeleteUnit(unit: UnitDTO) {
    const counts = documentState ? unitContents(documentState, unit.id) : { units: 0, employees: 0 };
    if (unit.kind === "person" && counts.units === 0 && unit.employeeId) {
      const employee = employees.find((item) => item.id === unit.employeeId);
      if (employee) {
        askDeleteEmployee(employee);
        return;
      }
    }
    setUnitDeleteId(unit.id);
  }

  function applyUnitDelete(unit: UnitDTO, choice: UnitDeleteChoice) {
    try {
      mutate((draft) => {
        const photos = deleteUnit(draft, unit.id, choice);
        setDeletedPhotos((prev) => [...prev, ...photos]);
      });
      setUnitDeleteId(null);
      setPanel(null);
      setToast("Блок удалён в черновике. Сохраните коммит, чтобы опубликовать.");
    } catch (err) {
      setToast(err instanceof ModelError ? err.message : "Не удалось удалить блок");
    }
  }

  function askDeleteEmployee(employee: EmployeeDTO) {
    setConfirm({
      title: `Удалить ${employee.fullName}?`,
      text: "Карточка и фото будут удалены. У подчинённых поле руководителя очистится.",
      run: async () => {
        mutate((draft) => {
          const photoId = deleteEmployee(draft, employee.id);
          if (photoId) setDeletedPhotos((prev) => [...prev, photoId]);
        });
        setPanel(null);
        setSelectedId(null);
        setToast("Сотрудник удалён в черновике");
      },
    });
  }

  async function ensureAdminSession(nextToken: string) {
    const config = githubConfigFromEnv();
    const sha = await readBranchSha(config, nextToken);
    const raw = await readRepoFile(config, nextToken, DATA_PATH);
    const envelope = parseEnvelope(JSON.parse(raw) as unknown);
    if (!keyRef.current) throw new Error("Сначала откройте справочник парольной фразой");
    const parsed = parseOrgDocument(await decryptJsonWithKey(envelope, keyRef.current));
    sessionStorage.setItem(TOKEN_KEY, nextToken);
    setToken(nextToken);
    baseShaRef.current = sha;
    saltRef.current = base64ToBytes(envelope.salt);
    iterationsRef.current = envelope.iterations;
    applyDocument(parsed, false);
    await loadPhotos(parsed, keyRef.current);
    setDirty(false);
    setPendingPhotos({});
    setDeletedPhotos([]);
    setTokenOpen(false);
    setToast("Админка открыта. Правки публикуются коммитом в main.");
  }

  async function openAdminFromSession() {
    const stored = sessionStorage.getItem(TOKEN_KEY);
    if (!stored) {
      setTokenOpen(true);
      return;
    }
    try {
      await ensureAdminSession(stored);
    } catch (err) {
      sessionStorage.removeItem(TOKEN_KEY);
      setToken(null);
      baseShaRef.current = null;
      setTokenOpen(true);
      setToast(err instanceof Error ? err.message : "Не удалось проверить токен GitHub");
    }
  }

  async function discardDraft() {
    if (!keyRef.current) throw new Error("Сначала откройте справочник парольной фразой");
    let parsed: OrgDocument;
    if (token) {
      const raw = await readRepoFile(githubConfigFromEnv(), token, DATA_PATH);
      parsed = parseOrgDocument(await decryptJsonWithKey(parseEnvelope(JSON.parse(raw) as unknown), keyRef.current));
    } else {
      const envelope = parseEnvelope(await fetchEnvelope());
      parsed = parseOrgDocument(await decryptJsonWithKey(envelope, keyRef.current));
    }
    applyDocument(parsed, false);
    setDirty(false);
    setPendingPhotos({});
    setDeletedPhotos([]);
    await loadPhotos(parsed, keyRef.current);
    setPanel(null);
    setToast("Черновик сброшен");
  }

  async function saveToGithub(nextPassphrase?: string) {
    if (!documentState || !keyRef.current || !saltRef.current) throw new Error("Нет открытых данных");
    if (!token) throw new Error("Нужен токен GitHub");
    setSaveBusy(true);
    setSaveStatus("Готовим зашифрованный коммит…");
    try {
      const config = githubConfigFromEnv();
      const sha = baseShaRef.current ?? (await readBranchSha(config, token));
      const previousKey = keyRef.current;
      let key = previousKey;
      let salt = saltRef.current;
      const iterations = iterationsRef.current;
      if (nextPassphrase) {
        const rotated = await encryptJson(documentState, nextPassphrase, { iterations });
        key = rotated.key;
        salt = rotated.salt;
        keyRef.current = key;
        saltRef.current = salt;
        await clearRememberedKey();
      }
      const org = nextPassphrase
        ? (await encryptJson(documentState, nextPassphrase, { iterations, salt })).envelope
        : await encryptBytes(new TextEncoder().encode(JSON.stringify(documentState)), key, salt, iterations);
      const photos = [];
      for (const employee of documentState.employees) {
        if (!employee.photoId) continue;
        const pending = pendingPhotos[employee.photoId];
        if (pending) {
          photos.push({ id: employee.photoId, envelope: await encryptBytes(pending, key, salt, iterations) });
        } else if (nextPassphrase) {
          const response = await fetch(`${appBase()}data/photos/${employee.photoId}.enc`);
          if (!response.ok) continue;
          const old = parseEnvelope(await response.json());
          const bytes = await decryptBytes(old, previousKey);
          photos.push({ id: employee.photoId, envelope: await encryptBytes(bytes, key, salt, iterations) });
        }
      }
      const needles = [
        ...documentState.employees.map((employee) => employee.fullName),
        ...documentState.employees.map((employee) => employee.email ?? ""),
        ...documentState.units.map((unit) => unit.name),
      ];
      const plan = buildCommitPlan({
        message: nextPassphrase ? "Сменить парольную фразу и перешифровать оргструктуру" : dirtyMessage(documentState),
        baseSha: sha,
        orgEnvelope: org,
        photos,
        deletedPhotoIds: deletedPhotos,
        plaintextNeedles: needles,
      });
      const result = await commitPlan(config, token, plan);
      baseShaRef.current = result.sha;
      setDirty(false);
      setPendingPhotos({});
      setDeletedPhotos([]);
      setSaveStatus("Коммит отправлен. Сайт на GitHub Pages обновится примерно через минуту.");
      setToast("Сохранено. Pages обновится примерно через минуту.");
    } catch (err) {
      if (err instanceof ConflictError) {
        setSaveStatus(err.message);
        throw err;
      }
      throw err;
    } finally {
      setSaveBusy(false);
    }
  }

  function download(name: string, text: string, type: string) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  const selected = employees.find((item) => item.id === (panel?.kind === "employee" ? panel.id : panel?.kind === "employee-form" && panel.mode === "edit" ? panel.id : selectedId));
  const editUnit = panel?.kind === "block-form" && panel.mode === "edit" ? units.find((unit) => unit.id === panel.id) : undefined;
  const deletingUnit = unitDeleteId ? units.find((unit) => unit.id === unitDeleteId) : undefined;
  const deletingCounts = deletingUnit && documentState ? unitContents(documentState, deletingUnit.id) : { units: 0, employees: 0 };

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  if (!unlocked) {
    return <UnlockScreen busy={unlockBusy} error={unlockError} onUnlock={unlockWithPassphrase} />;
  }

  return (
    <div className={embed ? "app embed" : "app"}>
      <header className="topbar">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          <div>
            <p className="kicker">Finframe · Оргструктура</p>
            <h1>{adminRoute ? "Админка" : "Справочник команд"}</h1>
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
              <input type="checkbox" data-testid="search-skills" checked={searchSkills} onChange={(event) => setSearchSkills(event.target.checked)} />
              Искать по навыкам
            </label>
          </div>
          {searchOpen ? (
            <ul
              id="search-results"
              role="listbox"
              className="search-results"
              style={resultsBox ? { top: resultsBox.top, left: resultsBox.left, width: resultsBox.width } : { visibility: "hidden" }}
            >
              {results.length === 0 ? <li className="muted">Никого не нашли</li> : null}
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
          {adminRoute ? (
            admin ? (
              <>
                <button type="button" data-testid="admin-tools-open" onClick={() => setPanel({ kind: "tools" })}>
                  Данные
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.removeItem(TOKEN_KEY);
                    setToken(null);
                    setPanel(null);
                    setToast("Токен удалён из этой вкладки");
                  }}
                >
                  Выйти
                </button>
              </>
            ) : (
              <button type="button" className="primary" data-testid="admin-login" onClick={() => setTokenOpen(true)}>
                Токен GitHub
              </button>
            )
          ) : embed ? null : (
            <a className="text-link" href={adminHref()}>
              Админка
            </a>
          )}
          {adminRoute ? (
            <a className="text-link" href={viewerHref()}>
              К схеме
            </a>
          ) : null}
        </div>
      </header>

      <div className="toolbar" ref={toolbarRef}>
        <div className="depth" role="group" aria-label="Глубина структуры">
          {DEPTHS.map((item) => (
            <button key={item.id} type="button" data-testid={item.testId} aria-pressed={depth === item.id} onClick={() => chooseDepth(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="chips" role="group" aria-label="Фильтр по компании">
          <button
            type="button"
            data-testid="company-all"
            aria-pressed={companyId === null}
            onClick={() => {
              setCompanyId(null);
              setFitSignal((value) => value + 1);
            }}
          >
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
        {embed ? null : <p className="hint view-hint">Колёсико меняет масштаб, перетаскивание фона — положение схемы.</p>}
      </div>

      {admin ? (
        <div className="adminbar">
          <span>{dirty ? "Есть несохранённые правки" : "Режим администратора"}</span>
          <div className="session">
            <button type="button" data-testid="structure-toggle" onClick={() => setStructureOpen((value) => !value)}>
              {structureOpen ? "Скрыть структуру" : "Структура"}
            </button>
            <button type="button" data-testid="admin-add-block" onClick={() => setPanel({ kind: "block-form", mode: "create", parentId: null })}>
              Добавить блок
            </button>
            <button
              type="button"
              data-testid="admin-discard-bar"
              disabled={!dirty || saveBusy}
              onClick={() => void discardDraft().catch((err: unknown) => setToast(err instanceof Error ? err.message : "Не удалось сбросить черновик"))}
            >
              Сбросить
            </button>
            <button type="button" className="primary" data-testid="admin-save-bar" disabled={!dirty || saveBusy} onClick={() => void saveToGithub().catch((err: unknown) => setToast(err instanceof Error ? err.message : "Не удалось сохранить"))}>
              Сохранить
            </button>
          </div>
        </div>
      ) : null}

      <main className={admin && structureOpen ? "stage with-structure" : "stage"}>
        {admin && structureOpen ? (
          <StructurePanel
            units={units}
            employees={employees}
            levels={levels}
            onClose={() => setStructureOpen(false)}
            onAddRoot={() => setPanel({ kind: "block-form", mode: "create", parentId: null })}
            onEditUnit={(id) => setPanel({ kind: "block-form", mode: "edit", id })}
            onOpenEmployee={(id) => {
              setSelectedId(id);
              setPanel({ kind: "employee-form", mode: "edit", id });
            }}
            onAddChild={addChild}
            onDeleteUnit={askDeleteUnit}
            onReorderUnit={(id, direction) => {
              mutate((draft) => reorderUnit(draft, id, direction));
              setFitSignal((value) => value + 1);
            }}
            onCreateLevel={(draft) => {
              try {
                mutate((next) => {
                  createLevel(next, draft);
                });
              } catch (err) {
                setToast(err instanceof ModelError ? err.message : "Не удалось добавить уровень");
              }
            }}
            onUpdateLevel={(id, draft) => {
              try {
                mutate((next) => {
                  updateLevel(next, id, draft);
                });
              } catch (err) {
                setToast(err instanceof ModelError ? err.message : "Не удалось изменить уровень");
              }
            }}
            onReorderLevel={(id, direction) => mutate((draft) => reorderLevel(draft, id, direction))}
            onDeleteLevel={(id) => {
              try {
                mutate((draft) => deleteLevel(draft, id));
              } catch (err) {
                setToast(err instanceof ModelError ? err.message : "Не удалось удалить уровень");
              }
            }}
          />
        ) : null}
        <OrgChart
          layout={layout}
          units={units}
          levels={levels}
          selectedId={selectedId}
          focusKey={focusKey}
          focusSerial={focusSerial}
          fitSignal={fitSignal}
          admin={admin}
          photoUrls={photoUrls}
          onToggle={(id) => {
            setExpanded((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
          }}
          onOpenEmployee={(id) => {
            setSelectedId(id);
            setPanel({ kind: "employee", id });
            setFocusKey(`employee:${id}`);
          }}
          onEditUnit={(id) => setPanel({ kind: "block-form", mode: "edit", id })}
          onAddChild={addChild}
          onDeleteUnit={(id) => {
            const unit = units.find((item) => item.id === id);
            if (unit) askDeleteUnit(unit);
          }}
        />
        {panel?.kind === "employee" && selected ? (
          <EmployeeCard
            employee={selected}
            admin={admin}
            photoUrl={selected.photoId ? photoUrls[selected.photoId] : undefined}
            onClose={() => setPanel(null)}
            onManager={(id) => {
              const manager = employees.find((item) => item.id === id);
              if (manager) focusEmployee(manager);
            }}
            onEdit={() => setPanel({ kind: "employee-form", mode: "edit", id: selected.id })}
            onDelete={() => askDeleteEmployee(selected)}
          />
        ) : null}
        {panel?.kind === "employee-form" ? (
          <EmployeeForm
            mode={panel.mode}
            employee={panel.mode === "edit" ? employees.find((item) => item.id === panel.id) : undefined}
            units={units}
            employees={employees}
            presetUnitId={panel.mode === "create" ? panel.unitId : undefined}
            photoUrl={
              panel.mode === "edit"
                ? (() => {
                    const photoId = employees.find((item) => item.id === panel.id)?.photoId;
                    return photoId ? photoUrls[photoId] : undefined;
                  })()
                : undefined
            }
            onCancel={() => setPanel(null)}
            onSubmit={(draft) => saveEmployee(panel.mode, panel.mode === "edit" ? panel.id : null, draft)}
          />
        ) : null}
        {panel?.kind === "block-form" ? (
          <BlockForm
            mode={panel.mode}
            unit={editUnit}
            units={units}
            employees={employees}
            levels={levels}
            presetParentId={panel.mode === "create" ? panel.parentId : null}
            onCancel={() => setPanel(null)}
            onSubmit={async (draft) => {
              await saveBlock(panel.mode, editUnit?.id ?? null, draft);
            }}
            onDelete={editUnit ? () => askDeleteUnit(editUnit) : undefined}
          />
        ) : null}
        {panel?.kind === "tools" && documentState ? (
          <ToolsDrawer
            dirty={dirty}
            busy={saveBusy}
            status={saveStatus}
            onClose={() => setPanel(null)}
            onSave={() => saveToGithub()}
            onRotate={(next) => saveToGithub(next)}
            onExportJson={() => download("org.json", exportJson(documentState), "application/json")}
            onExportCsv={() => download("org.csv", exportCsv(documentState), "text/csv")}
            onImport={async (file) => {
              const text = await file.text();
              const imported = file.name.toLowerCase().endsWith(".csv") ? importCsv(text) : importJson(text);
              applyDocument(imported, true);
              setToast("Структура импортирована в черновик");
            }}
            onDiscard={discardDraft}
          />
        ) : null}
      </main>

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
      {tokenOpen ? <TokenModal onClose={() => setTokenOpen(false)} onSubmit={ensureAdminSession} /> : null}
      {deletingUnit ? (
        <DeleteUnitDialog
          unit={deletingUnit}
          nestedUnits={deletingCounts.units}
          employees={deletingCounts.employees}
          targets={reparentTargets(deletingUnit, units)}
          busy={confirmBusy}
          onCancel={() => setUnitDeleteId(null)}
          onCascade={() => applyUnitDelete(deletingUnit, { mode: "cascade" })}
          onReparent={(targetId) => applyUnitDelete(deletingUnit, { mode: "reparent", targetId })}
        />
      ) : null}
      {confirm ? (
        <ConfirmDialog
          title={confirm.title}
          text={confirm.text}
          busy={confirmBusy}
          confirmLabel={confirm.confirmLabel}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirmBusy(true);
            void confirm
              .run()
              .then(() => setConfirm(null))
              .catch((err: unknown) => setToast(err instanceof ModelError ? err.message : "Не удалось выполнить действие"))
              .finally(() => setConfirmBusy(false));
          }}
        />
      ) : null}
    </div>
  );
}

async function fetchEnvelope(): Promise<unknown> {
  const response = await fetch(`${appBase()}data/org.enc.json`, { cache: "no-store" });
  if (!response.ok) throw new Error("Не удалось загрузить файл структуры");
  return response.json();
}

function dirtyMessage(document: OrgDocument): string {
  return `Обновить оргструктуру: ${document.units.length} блоков, ${document.employees.length} сотрудников`;
}
