import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LevelRecord, UnitDTO } from "../../shared/types.js";
import { companyAccent, initials } from "../format.js";
import { sortedLevels } from "../../shared/levels.js";
import { fitView, type ChartLayout } from "../layout.js";

type View = { x: number; y: number; scale: number };

type Props = {
  layout: ChartLayout;
  units: UnitDTO[];
  levels: LevelRecord[];
  selectedId: string | null;
  focusKey: string | null;
  focusSerial: number;
  fitSignal: number;
  admin: boolean;
  photoUrls: Record<string, string>;
  onToggle: (id: string) => void;
  onOpenEmployee: (id: string) => void;
  onEditUnit: (id: string) => void;
  onAddChild: (id: string) => void;
  onDeleteUnit: (id: string) => void;
};

export function OrgChart({
  layout,
  units,
  levels,
  selectedId,
  focusKey,
  focusSerial,
  fitSignal,
  admin,
  photoUrls,
  onToggle,
  onOpenEmployee,
  onEditUnit,
  onAddChild,
  onDeleteUnit,
}: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 32, y: 32, scale: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [animated, setAnimated] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; vx: number; vy: number } | null>(null);
  const seenFit = useRef(0);
  const seenFocus = useRef(0);
  const byKey = useMemo(() => new Map(layout.nodes.map((node) => [node.key, node])), [layout.nodes]);
  const reduceMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function animateTo(next: View) {
    setAnimated(!reduceMotion);
    viewRef.current = next;
    setView(next);
    window.setTimeout(() => setAnimated(false), 480);
  }

  function fit() {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    animateTo(fitView(layout.width, layout.height, rect.width, rect.height));
  }

  useLayoutEffect(() => {
    if (fitSignal === seenFit.current) return;
    if (!viewportRef.current || layout.width < 40) return;
    seenFit.current = fitSignal;
    const rect = viewportRef.current.getBoundingClientRect();
    animateTo(fitView(layout.width, layout.height, rect.width, rect.height));
  }, [fitSignal, layout.width, layout.height]);

  useLayoutEffect(() => {
    if (focusSerial === 0 || focusSerial === seenFocus.current) return;
    const node = layout.nodes.find((item) => item.key === focusKey);
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!node || !rect) return;
    seenFocus.current = focusSerial;
    const narrow = window.matchMedia("(max-width: 800px)").matches;
    const viewW = Math.max(220, rect.width - (narrow ? 0 : 440));
    const viewH = narrow ? Math.max(160, rect.height * 0.4) : rect.height;
    const scale = Math.min(1.15, Math.max(viewRef.current.scale, 0.9));
    animateTo({
      scale,
      x: viewW / 2 - (node.x + node.width / 2) * scale,
      y: viewH / 2 - (node.y + node.height / 2) * scale,
    });
  }, [focusSerial, focusKey, layout]);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;
      const current = viewRef.current;
      const factor = event.deltaY < 0 ? 1.08 : 0.92;
      const scale = clamp(current.scale * factor, 0.2, 2.2);
      const worldX = (mx - current.x) / current.scale;
      const worldY = (my - current.y) / current.scale;
      const next = { scale, x: mx - worldX * scale, y: my - worldY * scale };
      viewRef.current = next;
      setAnimated(false);
      setView(next);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  function zoomBy(factor: number) {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const current = viewRef.current;
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const scale = clamp(current.scale * factor, 0.2, 2.2);
    const worldX = (mx - current.x) / current.scale;
    const worldY = (my - current.y) / current.scale;
    animateTo({ scale, x: mx - worldX * scale, y: my - worldY * scale });
  }

  return (
    <div
      className="viewport"
      ref={viewportRef}
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest("button, a, input, label")) return;
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          vx: viewRef.current.x,
          vy: viewRef.current.y,
        };
        setAnimated(false);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const state = drag.current;
        if (!state || state.id !== event.pointerId) return;
        const next = {
          ...viewRef.current,
          x: state.vx + event.clientX - state.x,
          y: state.vy + event.clientY - state.y,
        };
        viewRef.current = next;
        setView(next);
      }}
      onPointerUp={(event) => {
        if (drag.current?.id === event.pointerId) drag.current = null;
      }}
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest("button, a, input, label")) return;
        fit();
      }}
    >
      <div
        className={animated ? "world animated" : "world"}
        style={{
          width: layout.width,
          height: layout.height,
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        }}
      >
        <svg className="edges" width={layout.width} height={layout.height} aria-hidden="true">
          {layout.edges.map((edge, index) => {
            const from = byKey.get(edge.from);
            const to = byKey.get(edge.to);
            if (!from || !to) return null;
            const x1 = from.x + from.width / 2;
            const y1 = from.y + from.height;
            const x2 = to.x + to.width / 2;
            const y2 = to.y;
            const mid = (y1 + y2) / 2;
            const d = `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
            return (
              <g key={`${edge.from}-${edge.to}`}>
                <path className="edge-line" d={d} />
                {reduceMotion ? null : (
                  <circle className="edge-pulse" r="3.2">
                    <animateMotion dur={`${2.8 + (index % 5) * 0.25}s`} repeatCount="indefinite" path={d} />
                  </circle>
                )}
              </g>
            );
          })}
        </svg>
        {layout.nodes.map((node) => {
          const companyId = node.employee?.companyId || companyOf(node.unit, units);
          const accent = node.unit?.levelColor || companyAccent(companyId, units);
          const focused = node.id === selectedId || node.key === focusKey || node.employee?.id === selectedId;
          const person = node.kind === "person";
          return (
            <div
              key={node.key}
              className={focused ? "node focused" : "node"}
              data-type={person ? "person" : (node.unit?.levelRole ?? "structure")}
              data-kind={person ? "person" : "structure"}
              style={{
                left: node.x,
                top: node.y,
                width: node.width,
                height: node.height,
                ["--accent" as string]: accent,
                background: person || node.unit?.levelRole === "company" ? undefined : undefined,
              }}
            >
              {person && node.employee ? (
                <>
                  <button
                    type="button"
                    className="node-main person"
                    data-testid={`employee-${node.employee.id}`}
                    onClick={() => onOpenEmployee(node.employee!.id)}
                  >
                    <Avatar name={node.employee.fullName} photoUrl={node.employee.photoId ? photoUrls[node.employee.photoId] : undefined} />
                    <span className="person-copy">
                      <span className="node-kicker">
                        {node.unit?.levelIcon} {node.unit?.levelName}
                      </span>
                      <span className="node-title" title={node.employee.fullName}>
                        {node.employee.fullName}
                      </span>
                      <span className="node-kicker">{node.employee.position || "Сотрудник"}</span>
                    </span>
                  </button>
                  {node.childCount > 0 ? (
                    <button
                      type="button"
                      className="person-expand"
                      data-testid={`unit-${node.id}`}
                      aria-expanded={node.expanded}
                      aria-label={node.expanded ? "Свернуть подчинённых" : "Показать подчинённых"}
                      onClick={() => onToggle(node.id)}
                    >
                      {node.expanded ? "−" : node.childCount}
                    </button>
                  ) : null}
                </>
              ) : node.unit ? (
                <button
                  type="button"
                  className={node.childCount > 0 && !node.expanded ? "node-main has-count" : "node-main"}
                  data-testid={`unit-${node.id}`}
                  aria-expanded={node.expanded}
                  onClick={() => onToggle(node.id)}
                >
                  <span className="node-kicker">
                    {node.unit.levelIcon} {node.unit.levelName}
                  </span>
                  <span className="node-title" title={node.unit.displayName}>
                    {node.unit.displayName}
                  </span>
                  {!node.expanded && node.childCount > 0 ? <span className="count">{node.childCount}</span> : null}
                </button>
              ) : null}
              {admin && node.unit ? (
                <span className="node-tools">
                  <button type="button" data-testid={`unit-edit-${node.id}`} aria-label={`Изменить: ${node.unit.displayName}`} onClick={() => onEditUnit(node.id)}>
                    Изм.
                  </button>
                  <button type="button" aria-label={`Добавить внутрь: ${node.unit.displayName}`} onClick={() => onAddChild(node.id)}>
                    +
                  </button>
                  <button type="button" data-testid={`unit-delete-${node.id}`} aria-label={`Удалить: ${node.unit.displayName}`} onClick={() => onDeleteUnit(node.id)}>
                    Удал.
                  </button>
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="zoombar" role="group" aria-label="Управление видом">
        <button type="button" onClick={() => zoomBy(1.15)} aria-label="Приблизить">
          +
        </button>
        <button type="button" onClick={() => zoomBy(0.87)} aria-label="Отдалить">
          −
        </button>
        <button type="button" onClick={fit} aria-label="Вписать в экран">
          Вписать
        </button>
        <button type="button" onClick={() => animateTo({ x: 24, y: 24, scale: 1 })} aria-label="Сбросить вид">
          Сброс
        </button>
      </div>
      <ul className="legend">
        {sortedLevels(levels).map((level) => (
          <li key={level.id}>
            <i style={{ background: level.color }} /> {level.name}
          </li>
        ))}
      </ul>
      {layout.nodes.length === 0 ? (
        <div className="empty">
          <h2>Структура пока пуста</h2>
          <p>Здесь появится дерево компании: департаменты, отделы, команды и сотрудники.</p>
        </div>
      ) : null}
    </div>
  );
}

export function Avatar({ name, photoUrl, large = false }: { name: string; photoUrl?: string; large?: boolean }) {
  const [broken, setBroken] = useState(false);
  const className = large ? "avatar lg" : "avatar";
  if (photoUrl && !broken) {
    return <img className={className} src={photoUrl} alt="" onError={() => setBroken(true)} />;
  }
  return (
    <span className={`${className} fallback`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

function companyOf(unit: UnitDTO | undefined, units: UnitDTO[]): string | null {
  if (!unit) return null;
  const byId = new Map(units.map((item) => [item.id, item]));
  let current: UnitDTO | undefined = unit;
  let guard = 0;
  while (current && guard < 64) {
    if (current.levelRole === "company") return current.id;
    current = current.parentId ? byId.get(current.parentId) : undefined;
    guard += 1;
    if (guard > 64) break;
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
