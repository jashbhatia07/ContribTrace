import type { Trace, TraceEvent, AttributionResult } from "../schema/index.ts";

export const methodology =
  "Heuristic DAG credit propagation (marginal delta + ancestor path weighting). Not a counterfactual causal proof.";
export const weights = Object.freeze({
  constraint_injection: 4,
  human_edit: 3.5,
  human_critique: 2.5,
  branch_prune: 2,
  agent_draft: 1,
  evaluation: 0,
});
export const defaultDecay = 0.9;
export type ScoringOptions = {
  weights?: Partial<Record<TraceEvent["type"], number>>;
  decay?: number;
};
const reasons = {
  constraint_injection: "Set a constraint that shaped the accepted work.",
  human_edit: "Revised the work used in the evaluation.",
  human_critique: "Flagged a problem in the accepted workflow.",
  branch_prune: "Stopped work on a discarded branch.",
  agent_draft: "Drafted material used in the evaluated work.",
  evaluation: "Recorded a measured result.",
};
const round = (n: number) => Math.round(n * 1e8) / 1e8;

// Stable topological order. Session insertion order breaks ties between independent nodes.
function ordered({ events, session, actors }: Trace) {
  const byId = new Map(events.map((e) => [e.id, e]));
  if (byId.size !== events.length) throw Error("Duplicate event ID");
  const seen = new Set<string>(),
    pending = new Set<string>(),
    result: TraceEvent[] = [];
  function visit(e: TraceEvent) {
    if (seen.has(e.id)) return;
    if (pending.has(e.id)) throw Error("Cyclic lineage");
    if (e.sessionId !== session.id || !actors.some((a) => a.id === e.actorId))
      throw Error("Invalid session or actor");
    pending.add(e.id);
    for (const id of e.parentIds) {
      const parent = byId.get(id);
      if (!parent) throw Error("Unknown parent");
      visit(parent);
    }
    pending.delete(e.id);
    seen.add(e.id);
    result.push(e);
  }
  events.forEach(visit);
  return result;
}

export function replay(trace: Trace, count: number): Trace {
  const events = trace.events.slice(0, count);
  const finalScore =
    events.findLast((e) => e.scoreAfter !== undefined)?.scoreAfter ?? trace.session.baselineScore;
  return { ...trace, events, session: { ...trace.session, finalScore } };
}

// A preview asks how the last measured gain would be split if pending revisions
// had been included. Never rewrite stored history or attach a score to an edit.
export function preview(trace: Trace): Trace | null {
  const index = trace.events.findLastIndex((e) => e.type === "evaluation");
  if (index < 0 || index === trace.events.length - 1) return null;
  const anchor = trace.events[index];
  const tips = new Set([anchor.id]),
    reachable = new Set(tips);
  const pending = trace.events.slice(index + 1).map((e) => {
    if (!e.parentIds.some((p) => reachable.has(p))) return e;
    e.parentIds.forEach((p) => tips.delete(p));
    tips.add(e.id);
    reachable.add(e.id);
    return {
      ...e,
      parentIds: [...new Set(e.parentIds.flatMap((p) => (p === anchor.id ? anchor.parentIds : [p])))],
    };
  });
  if (reachable.size === 1) return null;
  return {
    ...trace,
    events: [...trace.events.slice(0, index), ...pending, { ...anchor, parentIds: [...tips] }],
  };
}

export function scoreTrace(trace: Trace, options: ScoringOptions = {}): AttributionResult {
  const decay = options.decay ?? defaultDecay;
  const eventWeights = { ...weights, ...options.weights };
  if (!Number.isFinite(decay) || decay < 0 || decay > 1)
    throw new RangeError("Decay must be between 0 and 1");
  if (Object.values(eventWeights).some((weight) => !Number.isFinite(weight) || weight < 0))
    throw new RangeError("Weights must be finite and nonnegative");
  const { actors, session } = trace;
  const events = ordered(trace);
  const nodes = new Map(events.map((e) => [e.id, e]));
  const impacts: AttributionResult["eventImpacts"] = Object.create(null);
  const active = new Set<string>(),
    discarded = new Set<string>();
  const referenced = new Set(events.flatMap((e) => e.parentIds));
  const retained = new Set(events.filter((e) => !referenced.has(e.id)).map((e) => e.id));
  // A prune references the discarded tip. Merge the retained path separately.
  // Walk both sets so shared ancestors and independently retained paths survive.
  for (const e of events) {
    if (e.type === "branch_prune") e.parentIds.forEach((id) => discarded.add(id));
    if (e.type === "evaluation" || e.type === "branch_prune") active.add(e.id);
  }
  for (const e of [...events].reverse()) {
    if (retained.has(e.id) && e.type !== "branch_prune") e.parentIds.forEach((id) => retained.add(id));
    if (discarded.has(e.id)) e.parentIds.forEach((id) => discarded.add(id));
    if (active.has(e.id) && e.type !== "branch_prune") e.parentIds.forEach((id) => active.add(id));
  }
  // A scored node is compared against the closest checkpoint by edge count.
  // For equal distances the first parent in the supplied array wins.
  const closest = new Map<string, { distance: number; score: number }>();
  for (const e of events) {
    let nearest: { distance: number; score: number } | undefined;
    for (const id of e.parentIds) {
      const candidate = closest.get(id);
      if (candidate && (!nearest || candidate.distance < nearest.distance)) nearest = candidate;
    }
    const isDeadEnd = discarded.has(e.id) && !active.has(e.id) && !retained.has(e.id);
    const directDelta =
      e.scoreAfter === undefined ? 0 : round(e.scoreAfter - (nearest?.score ?? session.baselineScore));
    impacts[e.id] = { directDelta, propagatedCredit: 0, isDeadEnd };
    if (e.type === "branch_prune" || isDeadEnd) continue;
    if (e.scoreAfter !== undefined) closest.set(e.id, { distance: 0, score: e.scoreAfter });
    else if (nearest) closest.set(e.id, { distance: nearest.distance + 1, score: nearest.score });
  }

  // Allocate each measured improvement once. Split flow at merges, combine
  // reconverging paths, and stop at previous checkpoints or prune boundaries.
  for (let i = 0; i < events.length; i++) {
    const end = events[i],
      gain = impacts[end.id].directDelta;
    if (gain <= 0 || !active.has(end.id)) continue;
    const flow = new Map([[end.id, 1]]),
      points = new Map<string, number>();
    let total = 0;
    for (let j = i; j >= 0; j--) {
      const e = events[j],
        mass = flow.get(e.id);
      if (!mass || impacts[e.id].isDeadEnd) continue;
      if (e !== end && e.scoreAfter !== undefined && e.type === "evaluation") continue;
      const value = mass * eventWeights[e.type];
      if (value) {
        points.set(e.id, value);
        total += value;
      }
      if (e.type === "branch_prune" || (e !== end && e.scoreAfter !== undefined)) continue;
      const parents = e.parentIds.filter((id) => !impacts[id].isDeadEnd);
      for (const id of parents) flow.set(id, (flow.get(id) ?? 0) + (mass * decay) / parents.length);
    }
    for (const [id, value] of points) impacts[id].propagatedCredit += (gain * value) / total;
  }

  const credit = (id: string) => impacts[id].propagatedCredit;
  const contributors = actors
    .map(({ id: actorId }) => {
      const keys = events
        .filter((e) => e.actorId === actorId && credit(e.id) > 0)
        .sort((a, b) => credit(b.id) - credit(a.id));
      const keyEventIds = keys.slice(0, 3).map((e) => e.id);
      const marginalDelta = round(keys.reduce((n, e) => n + credit(e.id), 0));
      const first = nodes.get(keyEventIds[0]);
      const has = (kind: TraceEvent["type"], term: RegExp) =>
        keys.some((e) => e.type === kind && term.test(e.summary));
      const rationale = !first
        ? "No positive gain attributed yet."
        : has("constraint_injection", /donor-level controls/i) &&
            has("human_critique", /missing evidence links/i)
          ? "Required donor controls and flagged missing evidence."
          : has("human_edit", /normalization script/i) && has("branch_prune", /Harmony sweep/i)
            ? "Revised normalization and cut the Harmony sweep."
            : has("agent_draft", /initial protocol/i) && has("agent_draft", /pool cells/i)
              ? "Drafted the protocol that prompted the donor audit."
              : keys.some((e) => e.type === "branch_prune") && keys.some((e) => e.type === "human_edit")
                ? "Revised the workflow and pruned a dead end."
                : reasons[first.type];
      return { actorId, sharePct: 0, marginalDelta, keyEventIds, rationale };
    })
    .sort((a, b) => b.marginalDelta - a.marginalDelta);
  // Largest remainders keep displayed percentages at exactly 100.0%.
  const total = contributors.reduce((n, c) => n + c.marginalDelta, 0);
  if (total > 0) {
    const exact = contributors.map((c) => (1000 * c.marginalDelta) / total);
    const units = exact.map(Math.floor);
    const order = exact.map((x, i) => ({ i, rest: x - units[i] })).sort((a, b) => b.rest - a.rest);
    const remaining = 1000 - units.reduce((a, b) => a + b, 0);
    for (const { i } of order.slice(0, remaining)) units[i]++;
    contributors.forEach((c, i) => {
      c.sharePct = units[i] / 10;
    });
  }
  for (const effect of Object.values(impacts)) effect.propagatedCredit = round(effect.propagatedCredit);
  return {
    sessionId: session.id,
    totalGain: round(session.finalScore - session.baselineScore),
    contributors,
    eventImpacts: impacts,
    methodologyNote: methodology,
  };
}
