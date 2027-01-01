"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  BookOpen,
  Plus,
  Pause,
  Play,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  X,
  ArrowRight,
  ChartNoAxesColumn,
  Bot,
  Info,
  ChevronDown,
} from "lucide-react";
import type { Trace, AttributionResult } from "../../../packages/schema/index.ts";
import { methodology, preview, replay, scoreTrace, weights } from "../../../packages/scorer/index.ts";
import { analyzeRobustness } from "../../../packages/scorer/robustness.ts";
import { scorerSession } from "../../../scripts/scorer-session.ts";
import { Playground, type Sandbox } from "./sandbox";
import { Lineage, signed, tag } from "./lineage";

function Ledger({
  trace,
  ledger,
  select,
  showMethod,
}: {
  trace: Trace;
  ledger: AttributionResult;
  select: (id: string) => void;
  showMethod: () => void;
}) {
  const people = ledger.contributors.map((c) => ({
    ...c,
    ...trace.actors.find((a) => a.id === c.actorId)!,
  }));
  const sum = (role: string) => people.filter((a) => a.role === role).reduce((n, a) => n + a.sharePct, 0);
  const human = sum("human"),
    agent = sum("agent");
  const empty = !human && !agent;
  return (
    <section className="panel ledger">
      <div className="panel-head">
        <ChartNoAxesColumn className="head-icon" />
        <h2>Attribution ledger</h2>
        <button className="icon ml-auto" onClick={showMethod} aria-label="How attribution works">
          <Info />
        </button>
      </div>
      <div className="breakdown">
        <div className="gain-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="52" fill="none" stroke="#303443" strokeWidth="11" />
            {[human, agent].map(
              (value, i) =>
                value > 0 && (
                  <circle
                    key={i}
                    pathLength={100}
                    cx="60"
                    cy="60"
                    r="52"
                    fill="none"
                    stroke={i ? "var(--blue)" : "var(--purple)"}
                    strokeWidth="11"
                    strokeDasharray={`${Math.max(0.1, value - (value === 100 ? 0 : 1))} 100`}
                    strokeDashoffset={i ? -human : 0}
                    transform="rotate(-90 60 60)"
                  />
                ),
            )}
          </svg>
          <div>
            <b>{signed(ledger.totalGain)}</b>
            <span>Total gain</span>
          </div>
        </div>
        <div className="role-list">
          <div className="human">
            <i />
            Human<span>{human.toFixed(1)}%</span>
          </div>
          <div className="agent">
            <i />
            AI agent<span>{agent.toFixed(1)}%</span>
          </div>
        </div>
      </div>
      <div className="contributors">
        {empty && <p className="no-gain">Credit appears after a positive evaluation.</p>}
        {people.map((c) => (
          <article key={c.id} className={`contributor ${c.role}`}>
            <div className="flex items-center gap-3">
              <span className="avatar">
                {c.role === "agent" ? (
                  <Bot size={21} />
                ) : (
                  c.name
                    .replace("Dr. ", "")
                    .split(" ")
                    .map((n) => n[0])
                    .join("")
                )}
              </span>
              <div className="min-w-0">
                <h3>{c.name}</h3>
                <div className="meta">{c.label}</div>
              </div>
              <div className="amount ml-auto">
                <b>{c.sharePct.toFixed(1)}%</b>
                <span>
                  {c.marginalDelta > 0 ? "+" : ""}
                  {c.marginalDelta.toFixed(1)} pts
                </span>
              </div>
            </div>
            <div className="track">
              <div style={{ width: c.sharePct + "%" }} />
            </div>
            <p>{c.rationale}</p>
            {!!c.keyEventIds.length && (
              <div className="keys flex items-center gap-2">
                Key events
                {c.keyEventIds.map((id) => (
                  <button
                    key={id}
                    title={trace.events.find((e) => e.id === id)?.summary}
                    onClick={() => select(id)}
                  >
                    {tag(trace.events.findIndex((e) => e.id === id))}
                  </button>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
      <footer>
        <Info size={16} className="shrink-0" />
        <p>{ledger.methodologyNote}</p>
      </footer>
    </section>
  );
}

function Modal({ close, title, children }: { close: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal-body">
        <div className="flex items-center justify-between mb-5">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close dialog" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Method() {
  return (
    <div className="method">
      <p>{methodology}</p>
      <h3>Measured changes</h3>
      <p>
        Compare each checkpoint with its closest scored ancestor by edge count. The first listed parent
        breaks ties. With no earlier score, use the baseline. Total gain is the latest score minus baseline.
      </p>
      <h3>How points move</h3>
      <p>
        Each positive change flows back to the previous checkpoint. Split evenly at merges, discount by 10%
        per edge, then apply these weights and divide the change proportionally.
      </p>
      <div className="weights">
        {Object.entries(weights).map(([k, v]) => (
          <div key={k}>
            {k.replaceAll("_", " ")} <b>{v}×</b>
          </div>
        ))}
      </div>
      <p>
        A prune earns points for avoided work. Its discarded path stops receiving credit. Shares divide
        positive points only, so after a regression their sum in points can exceed net gain.
      </p>
      <h3>Pending edits</h3>
      <p>
        Preview reassigns the last measured gain as if later edits had been included. Recorded attribution
        stays unchanged until another evaluation. The research example uses illustrative rubric results.
        The coding trace uses the pass rate of one focused regression test.
      </p>
    </div>
  );
}

function Robustness({ trace }: { trace: Trace }) {
  const result = useMemo(() => analyzeRobustness(trace), [trace]);
  const percent = (n: number) => n.toFixed(1) + "%";
  return (
    <div className="method">
      <p>Recorded replay steps only. The analysis leaves the ledger and its defaults unchanged.</p>
      {!result ? <p>Advance to a measured gain to compare attribution shares.</p> : (
        <>
          <p>
            Each of {result.draws} seeded trials varies the intervention weights independently by
            ±30% and samples decay uniformly from 0.70 to 0.98. Bands show the 5th to 95th
            percentiles under those choices.
          </p>
          <p><strong>{percent(100 * result.orderStability)}</strong> of draws preserved the full rank order.</p>
          <div className="robust-scroll" tabIndex={0} aria-label="Scrollable attribution comparison">
            <table className="robust-table">
              <thead>
                <tr><th scope="col">Contributor</th><th scope="col">Default</th><th scope="col">Sensitivity band</th><th scope="col">Same rank</th><th scope="col">Shapley</th></tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.actorId}>
                    <th scope="row">{trace.actors.find((actor) => actor.id === row.actorId)?.name}</th>
                    <td>{percent(row.baseline)}</td>
                    <td>{percent(row.p05)}–{percent(row.p95)}</td>
                    <td>{percent(100 * row.rankStability)}</td>
                    <td>{percent(row.shapley)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            The Shapley baseline divides each checkpoint’s gain among the distinct contributors
            on its eligible paths. It assumes that the full group is needed for the observed gain.
            The bands describe sensitivity to input settings. Causal effects remain unmeasured.
          </p>
        </>
      )}
    </div>
  );
}

function EditForm({
  sandbox,
  trace,
  close,
  saved,
}: {
  trace: Trace;
  close: () => void;
  sandbox?: Sandbox;
  saved: (trace: Trace, id: string) => void;
}) {
  const [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const parent = trace.events.at(-1)!;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!String(form.get("summary")).trim()) {
      setError("Enter a short summary.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (sandbox) {
        const { eventId } = await sandbox.call("log_intervention", {
          sessionId: trace.session.id,
          parentIds: [parent.id],
          type: "human_edit",
          ...Object.fromEntries(form),
        });
        saved(await sandbox.call("list_session_events", { sessionId: trace.session.id }), eventId);
        return;
      }
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: trace.session.id,
          parentIds: [parent.id],
          type: "human_edit",
          ...Object.fromEntries(form),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      saved(data.trace, data.eventId);
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error ? err.message : "Unable to save. Please retry.");
    }
  }
  return (
    <form onSubmit={submit}>
      <label>
        Contributor
        <div className="relative">
          <select
            name="actorId"
            defaultValue={
              trace.actors.find(
                (a) =>
                  a.role === "human" &&
                  a.id !==
                    trace.events.findLast((e) => e.type === "human_edit" || e.type === "human_critique")
                      ?.actorId,
              )?.id
            }
          >
            {trace.actors
              .filter((a) => a.role === "human")
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
          <ChevronDown className="absolute right-3 top-3 pointer-events-none" size={17} />
        </div>
      </label>
      <label>
        Summary
        <input required name="summary" placeholder="What did you change?" maxLength={160} />
      </label>
      <label>
        Before <span>Optional</span>
        <textarea name="beforeState" placeholder="Original text or code" rows={3} />
      </label>
      <label>
        After <span>Optional</span>
        <textarea name="afterState" placeholder="Revised text or code" rows={3} />
      </label>
      <p className="meta">
        Appends to {tag(trace.events.length - 1)} · {parent.summary}. A preview will redistribute the last
        gain until a new evaluation is recorded.{" "}
        {sandbox && "Use synthetic data only. Edits go to your temporary server session."}
      </p>
      {error && (
        <p role="alert" className="negative">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3 mt-5">
        <button className="secondary" type="button" onClick={close}>
          Cancel
        </button>
        <button className="primary" disabled={saving} type="submit">
          {saving ? "Saving…" : "Save edit"}
        </button>
      </div>
    </form>
  );
}

export default function Workbench({
  initial,
  sandbox,
  startOpen = false,
}: {
  initial: Trace;
  sandbox?: Sandbox;
  startOpen?: boolean;
}) {
  const [live, setData] = useState(initial),
    [step, setStep] = useState(initial.events.length);
  const [showRecordedRun, setShowRecordedRun] = useState(false);
  const data = showRecordedRun ? scorerSession : live;
  const [playing, setPlaying] = useState(false),
    [selected, setSelected] = useState<string | null>(null);
  const [modal, setModal] = useState<"method" | "edit" | "mcp" | "robustness" | null>(startOpen ? "mcp" : null),
    [project, setProject] = useState(true);
  const total = data.events.length;
  const trace = useMemo(() => replay(data, step), [data, step]);
  const pending = useMemo(() => (step === total ? preview(trace) : null), [trace, step, total]);
  const projected = Boolean(project && pending);
  const ledger = useMemo(() => scoreTrace(project && pending ? pending : trace), [project, pending, trace]);
  const { title, baselineScore, finalScore } = trace.session;
  const left = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing) return;
    if (step >= total) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setStep((x) => x + 1), 1550);
    return () => clearTimeout(timer);
  }, [playing, step, total]);
  useEffect(() => {
    if (sandbox || modal || playing || showRecordedRun) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/session", { cache: "no-store" });
        if (!res.ok) return;
        const fresh: Trace = await res.json();
        if (!cancelled && fresh.events.length > total) {
          setData(fresh);
          setStep((s) => (s === total ? fresh.events.length : s));
          setProject(false);
        }
      } catch {
        /* retain the loaded trace during a local server restart */
      }
    }, 3500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [total, modal, playing, sandbox, showRecordedRun]);
  function move(n: number) {
    setStep(n);
    setSelected(null);
    setPlaying(false);
  }
  function select(id: string | null) {
    setSelected(id);
    setPlaying(false);
  }
  function open(m: "edit" | "method" | "mcp" | "robustness") {
    setPlaying(false);
    setModal(m);
  }
  function inspect(id: string) {
    select(id);
    if (window.innerWidth < 960) left.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  return (
    <>
      <header>
        <div className="wrap nav flex items-center">
          <div className="brand flex items-center">
            <svg
              width="30"
              height="32"
              viewBox="0 0 36 36"
              fill="none"
              stroke="currentColor"
              strokeWidth="3.6"
              strokeLinecap="round"
            >
              <path d="M8 11v13m3-6h7a9 9 0 0 0 9-9" />
              <circle cx="8" cy="7" r="4" />
              <circle cx="8" cy="28" r="4" />
              <circle cx="27" cy="6" r="4" />
            </svg>
            ContribTrace
          </div>
          <span className="local">
            <i />
            {sandbox ? "Interactive demo" : "Local session"}
          </span>
          <button aria-label="Methodology" className="method-btn ml-auto" onClick={() => open("method")}>
            <BookOpen size={17} />
            <span>Methodology</span>
          </button>
          <button className="primary" onClick={() => open("edit")} disabled={showRecordedRun}>
            <Plus size={18} />
            Log Human Edit
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="trace-controls">
          <label>
            Trace
            <select value={showRecordedRun ? "recorded" : "synthetic"} onChange={(event) => {
              const recorded = event.target.value === "recorded";
              setShowRecordedRun(recorded);
              move(recorded ? scorerSession.events.length : live.events.length);
            }}>
              <option value="synthetic">Synthetic research audit</option>
              <option value="recorded">Recorded coding session</option>
            </select>
          </label>
          <button className="secondary" onClick={() => open("robustness")}>Attribution sensitivity</button>
        </div>
        {showRecordedRun && <p className="trace-context">Read-only coding trace · 1 Jan 2027 · Score = pass rate of one regression test</p>}
        <div className="title-line">
          <h1>{title}</h1>
          <div className="score-pill" aria-label="Baseline to final score">
            {baselineScore}
            <ArrowRight size={16} />
            <b>{finalScore}</b>
            <span>({signed(ledger.totalGain)})</span>
          </div>
        </div>
        {sandbox && !showRecordedRun && (
          <div className="guide">
            <button
              onClick={() => {
                move(9);
                inspect("e6");
              }}
            >
              Inspect the decision to stop the sweep <b>E06</b>
            </button>
            <button className="secondary mcp-trigger" onClick={() => open("mcp")}>
              Try MCP
            </button>
          </div>
        )}
        <div className="player">
          <div className="buttons flex items-center">
            <button disabled={step === 1} onClick={() => move(step - 1)}>
              <ChevronLeft size={16} />
              Prev
            </button>
            <button
              className="play"
              onClick={() => {
                if (!playing && step === total) setStep(1);
                setSelected(null);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
              {playing ? "Pause" : "Play"}
            </button>
            <button disabled={step === total} onClick={() => move(step + 1)}>
              Next
              <ChevronRight size={16} />
            </button>
          </div>
          <div
            className="timeline"
            style={{ "--progress": ((step - 1) / (total - 1)) * 100 + "%" } as CSSProperties}
          >
            <div className="rail">
              {data.events.map((e, i) => (
                <i
                  key={e.id}
                  className={i < step ? "filled" : ""}
                  style={{ left: (i / (total - 1)) * 100 + "%" }}
                />
              ))}
            </div>
            <input
              type="range"
              min={1}
              max={total}
              value={step}
              aria-label="Replay step"
              onChange={(e) => move(+e.target.value)}
            />
          </div>
          <span className="step">
            Step <b>{step}</b> of {total}
          </span>
          <button
            className="icon"
            title="Restart replay"
            aria-label="Restart replay"
            onClick={() => move(1)}
          >
            <RotateCcw />
          </button>
        </div>
        {pending && (
          <div className="notice">
            <Info size={17} />
            <span>
              {projected
                ? "Preview · Pending edits share the last gain. No new score recorded."
                : "Recorded credit · Pending edits await evaluation."}
            </span>
            <button onClick={() => setProject(!project)}>
              {projected ? "Show recorded" : "Preview credit"}
            </button>
          </div>
        )}
        <div className="panes">
          <div className="left" ref={left}>
            <Lineage {...{ trace, ledger, selected, select, projected }} />
          </div>
          <Ledger {...{ trace, ledger }} select={inspect} showMethod={() => open("method")} />
        </div>
      </main>
      {modal && (
        <Modal
          title={
            modal === "mcp"
              ? "MCP sandbox"
              : modal === "method"
                ? "Attribution methodology"
                : modal === "robustness" ? "Attribution sensitivity" : "Log Human Edit"
          }
          close={() => setModal(null)}
        >
          {modal === "mcp" && sandbox ? (
            <Playground
              client={sandbox}
              trace={data}
              onTrace={(next) => {
                setData(next);
                move(next.events.length);
                setProject(false);
              }}
            />
          ) : modal === "method" ? (
            <Method />
          ) : modal === "robustness" ? (
            <Robustness trace={trace} />
          ) : (
            <EditForm
              sandbox={sandbox}
              trace={data}
              close={() => setModal(null)}
              saved={(next, id) => {
                setData(next);
                setStep(next.events.length);
                setProject(true);
                setModal(null);
                inspect(id);
              }}
            />
          )}
        </Modal>
      )}
    </>
  );
}
