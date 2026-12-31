import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  GitFork,
  Bot,
  BadgeCheck,
  Scissors,
  MessageSquareText,
  ShieldCheck,
  FilePenLine,
  Minus,
  Plus,
  Maximize,
  X,
  SquareCode,
} from "lucide-react";
import type { Trace, AttributionResult, TraceEvent } from "../../../packages/schema/index.ts";
import { diff } from "../../../packages/schema/diff.ts";

const icons = {
  agent_draft: Bot,
  human_edit: FilePenLine,
  human_critique: MessageSquareText,
  constraint_injection: ShieldCheck,
  branch_prune: Scissors,
  evaluation: BadgeCheck,
};
const titles = {
  agent_draft: "Agent draft",
  human_edit: "Human edit",
  human_critique: "Human critique",
  constraint_injection: "Constraint",
  branch_prune: "Branch prune",
  evaluation: "Evaluation",
};
export const tag = (index: number) => "E" + String(index + 1).padStart(2, "0");
export const signed = (n: number) => (n > 0 ? "+" : "") + Number(n.toFixed(2));
type Props = {
  trace: Trace;
  ledger: AttributionResult;
  selected: string | null;
  select: (id: string | null) => void;
  projected: boolean;
};

function Inspector({ trace, ledger, selected, select, projected }: Props) {
  const i = trace.events.findIndex((n) => n.id === selected);
  const e = trace.events[i],
    close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, [selected]);
  if (!e) return null;
  const impact = ledger.eventImpacts[e.id],
    { rows, diffStats } = diff(e.beforeState, e.afterState);
  return (
    <section className="inspector" aria-label="Diff inspector">
      <div className="flex items-center gap-2">
        <SquareCode size={18} />
        <h3>Diff inspector</h3>
        <span className="tag">{tag(i)}</span>
        <button
          className="icon ml-auto"
          aria-label="Close inspector"
          onClick={() => select(null)}
          ref={close}
        >
          <X />
        </button>
      </div>
      <div className="inspector-body">
        <h4>{e.summary}</h4>
        <p className="meta">
          {titles[e.type]} · {trace.actors.find((a) => a.id === e.actorId)?.name} ·{" "}
          {new Date(e.timestamp).toISOString().slice(11, 16)} UTC {impact.isDeadEnd && "· Dead end"}
        </p>
        <div className="stats">
          <div>
            Score after<strong>{e.scoreAfter ?? "—"}</strong>
          </div>
          <div>
            Direct delta<strong>{signed(impact.directDelta)}</strong>
          </div>
          <div>
            {projected ? "Projected" : "Propagated"} credit
            <strong>{signed(impact.propagatedCredit)} pts</strong>
          </div>
        </div>
        <div className="flex gap-3 items-center mb-2 meta">
          <b>Before / after</b>
          <span className="positive">+{diffStats.linesAdded}</span>
          <span className="negative">−{diffStats.linesRemoved}</span>
        </div>
        <pre>
          {rows.length
            ? rows.map((r, k) => (
                <span key={k} className={r.kind === "+" ? "added" : r.kind === "-" ? "removed" : ""}>
                  {r.kind} {r.text}
                  {"\n"}
                </span>
              ))
            : "No text change recorded."}
        </pre>
        {e.rubricBreakdown && (
          <div className="rubric">
            {Object.entries(e.rubricBreakdown).map(([k, v]) => (
              <span key={k}>
                {k.replace(/([A-Z])/g, " $1")} <b>{v}</b>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

type Box = {
  x: number;
  y: number;
  e: TraceEvent;
  index: number;
  card: number;
  nodeHeight: number;
  branch: boolean;
};
function mapGraph(trace: Trace, width: number, height: number) {
  const levels = new Map<string, number>(),
    groups: TraceEvent[][] = [];
  for (const e of trace.events) {
    const level = Math.max(-1, ...e.parentIds.map((p) => levels.get(p) ?? -1)) + 1;
    levels.set(e.id, level);
    (groups[level] ??= []).push(e);
  }
  const columns = Math.max(1, ...groups.map((r) => r.length));
  const narrow = width < 550;
  const nodeHeight = narrow ? 62 : 54;
  const card = narrow
    ? Math.max(135, Math.floor((width - 36) / 2))
    : Math.min(300, Math.max(246, Math.floor((width - 80) / 2)));
  const spacing = narrow ? 12 : Math.max(28, Math.min(80, width * 0.075));
  const gap = Math.min(
    45,
    Math.max(23, (height - 52 - nodeHeight * groups.length) / Math.max(1, groups.length - 1)),
  );
  const w = Math.max(width, columns * card + (columns - 1) * spacing + (narrow ? 24 : 20));
  const h = Math.max(height, groups.length * nodeHeight + (groups.length - 1) * gap + 42);
  const y0 = Math.min(34, (h - groups.length * nodeHeight - (groups.length - 1) * gap) / 2);
  const boxes = new Map<string, Box>();
  groups.forEach((group, l) =>
    group.forEach((e, k) =>
      boxes.set(e.id, {
        x: w / 2 + (k - (group.length - 1) / 2) * (card + spacing),
        y: y0 + l * (nodeHeight + gap),
        e,
        index: trace.events.indexOf(e),
        nodeHeight,
        branch: group.length > 1,
        card: group.length === 1 ? Math.min(300, width - 22) : card,
      }),
    ),
  );
  return { w, h, boxes };
}
function edge(a: Box, b: Box) {
  const x = a.x,
    y = a.y + a.nodeHeight,
    X = b.x,
    Y = b.y;
  if (x === X) return `M${x},${y}V${Y}`;
  const mid = (Y + y) / 2,
    r = Math.min(10, (Y - y) / 2 - 1),
    s = Math.sign(X - x);
  return `M${x},${y} V${mid - r} Q${x},${mid} ${x + s * r},${mid} H${X - s * r} Q${X},${mid} ${X},${mid + r} V${Y}`;
}
export function Lineage(props: Props) {
  const { trace, ledger, selected, select } = props;
  const view = useRef<HTMLDivElement>(null);
  const [size, resize] = useState([720, 580]);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(false);
  useLayoutEffect(() => {
    const el = view.current!;
    const observer = new ResizeObserver(() => resize([el.clientWidth, el.clientHeight]));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const [width, height] = size;
  const { w, h, boxes } = mapGraph(trace, width, height);
  const base = Math.min(1, width / w);
  const scale = fit ? Math.min(base, height / h) : zoom * (width < 500 ? 1 : base);
  const entries = [...boxes.values()];
  const dead = (id: string) => ledger.eventImpacts[id].isDeadEnd;
  useLayoutEffect(() => {
    const el = view.current!;
    const focus = boxes.get(selected ?? "") ?? entries.at(-1);
    if (!focus) return;
    el.scrollLeft = focus.x * scale - width / 2;
    if (selected) el.scrollTop = focus.y * scale - 54;
    else el.scrollTop = el.scrollHeight;
  }, [trace.events.length, width, height, scale, selected]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);
  function adjust(factor: number) {
    setZoom(Math.min(1.7, Math.max(0.45, (fit ? scale / base : zoom) + factor)));
    setFit(false);
  }
  return (
    <section className="panel lineage">
      <div className="panel-head">
        <GitFork className="head-icon" />
        <h2>Event lineage</h2>
        <span className="count">
          {trace.events.length} {trace.events.length === 1 ? "event" : "events"}
        </span>
        <div className="zoom ml-auto flex items-center gap-1">
          <button className="icon" aria-label="Zoom out" onClick={() => adjust(-0.1)}>
            <Minus />
          </button>
          <button
            className="zoom-val"
            title="Reset zoom"
            onClick={() => {
              setZoom(1);
              setFit(false);
            }}
          >
            {Math.round(scale * 100)}%
          </button>
          <button className="icon" aria-label="Zoom in" onClick={() => adjust(0.1)}>
            <Plus />
          </button>
          <i />
          <button
            className="icon"
            aria-label="Fit graph"
            onClick={() => {
              select(null);
              setFit(true);
            }}
          >
            <Maximize />
          </button>
        </div>
      </div>
      <div className="canvas">
        <div
          ref={view}
          className={selected ? "viewport inspecting" : "viewport"}
          tabIndex={0}
          aria-label="Scrollable lineage graph"
        >
          <div style={{ width: w * scale, height: h * scale, marginInline: "auto", position: "relative" }}>
            <div className="graph" style={{ width: w, height: h, transform: `scale(${scale})` }}>
              <svg width={w} height={h} className="absolute inset-0" aria-hidden="true">
                {entries.flatMap((b) =>
                  b.e.parentIds.map((p) => {
                    const a = boxes.get(p)!;
                    const cut = dead(b.e.id) || dead(a.e.id) || b.e.type === "branch_prune";
                    return (
                      <path
                        key={p + b.e.id}
                        d={edge(a, b)}
                        fill="none"
                        stroke={cut ? "#ae6b67" : "#606a80"}
                        strokeDasharray={cut ? "5 4" : undefined}
                        strokeWidth="1.6"
                      />
                    );
                  }),
                )}
              </svg>
              {entries.map(({ x, y, e, index, card, nodeHeight, branch }) => {
                const actor = trace.actors.find((a) => a.id === e.actorId)!;
                const tone =
                  dead(e.id) || e.type === "branch_prune"
                    ? "pruned"
                    : e.type === "evaluation"
                      ? "eval"
                      : actor.role;
                const Icon = icons[e.type];
                return (
                  <button
                    key={e.id}
                    className={`node ${branch ? "branch" : ""} ${tone} ${dead(e.id) ? "dead" : ""} ${selected === e.id ? "selected" : ""}`}
                    style={{ left: x - card / 2, top: y, width: card, height: nodeHeight }}
                    aria-pressed={selected === e.id}
                    title={e.summary}
                    onClick={() => select(e.id === selected ? null : e.id)}
                  >
                    <span className="node-icon">
                      <Icon size={18} />
                    </span>
                    <span className="node-label">
                      <strong>{e.summary}</strong>
                      <small>
                        <span>{tag(index)}</span> · {actor.name}
                      </small>
                    </span>
                    {e.scoreAfter != null && <span className="score">{e.scoreAfter}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        {selected && <Inspector {...props} />}
      </div>
      <div className="legend">
        {["Human", "AI agent", "Evaluation", "Pruned"].map((s, i) => (
          <span key={s} className={["human", "agent", "eval", "pruned"][i]}>
            <i />
            {s}
          </span>
        ))}
      </div>
    </section>
  );
}
