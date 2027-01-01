import type { Trace, TraceEvent } from "../schema/index.ts";
import { defaultDecay, scoreTrace, weights, type ScoringOptions } from "./index.ts";

export const trialCount = 200;
export const trialSeed = 217;
export const weightVariation = 0.3;
export const minDecay = 0.7;
export const maxDecay = 0.98;

function randomGenerator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function quantile(sorted: number[], q: number) {
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  return sorted[lower] + (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower);
}

// Each checkpoint is a unanimity game over the distinct actors who supplied its
// eligible interventions. Their coalition unlocks its observed gain only when
// every required actor is present. In a random ordering, each has the same
// chance of completing that coalition. Additivity sums these exact shares.
export function shapleyBaseline(trace: Trace, recorded = scoreTrace(trace)) {
  const nodes = new Map(trace.events.map((event) => [event.id, event]));
  const points = new Map(trace.actors.map((actor) => [actor.id, 0]));
  let total = 0;
  for (const endpoint of trace.events) {
    const gain = recorded.eventImpacts[endpoint.id].directDelta;
    if (gain <= 0 || endpoint.type !== "evaluation") continue;
    const actors = new Set<string>();
    const seen = new Set<string>();
    const queue = [endpoint.id];
    while (queue.length) {
      const id = queue.pop()!;
      if (seen.has(id) || recorded.eventImpacts[id].isDeadEnd) continue;
      seen.add(id);
      const event = nodes.get(id) as TraceEvent;
      if (event !== endpoint && event.type === "evaluation") continue;
      if (weights[event.type] > 0) actors.add(event.actorId);
      if (event.type !== "branch_prune" && (event === endpoint || event.scoreAfter === undefined))
        for (const parent of event.parentIds) queue.push(parent);
    }
    if (!actors.size) continue;
    total += gain;
    for (const id of actors) points.set(id, points.get(id)! + gain / actors.size);
  }
  return new Map([...points].map(([id, value]) => [id, total ? 100 * value / total : 0]));
}

function ranks(shares: number[]) {
  return shares.map((share) => 1 + shares.filter((other) => other > share).length);
}

export function analyzeRobustness(trace: Trace) {
  const baseline = scoreTrace(trace, { decay: defaultDecay });
  if (!baseline.contributors.some((entry) => entry.sharePct > 0)) return null;
  const ids = baseline.contributors.map((entry) => entry.actorId);
  const defaults = baseline.contributors.map((entry) => entry.sharePct);
  const originalRanks = ranks(defaults);
  const comparison = shapleyBaseline(trace, baseline);
  const random = randomGenerator(trialSeed);
  const values = ids.map(() => [] as number[]);
  const heldRank = ids.map(() => 0);
  let heldOrder = 0;
  for (let draw = 0; draw < trialCount; draw++) {
    const perturbed: ScoringOptions["weights"] = {};
    for (const [kind, weight] of Object.entries(weights)) {
      perturbed[kind as TraceEvent["type"]] = weight * (1 + (2 * random() - 1) * weightVariation);
    }
    const decay = minDecay + (maxDecay - minDecay) * random();
    const sampled = new Map(
      scoreTrace(trace, { decay, weights: perturbed }).contributors.map((entry) => [
        entry.actorId,
        entry.sharePct,
      ]),
    );
    const shares = ids.map((id) => sampled.get(id)!);
    const sampledRanks = ranks(shares);
    if (sampledRanks.every((rank, i) => rank === originalRanks[i])) heldOrder++;
    shares.forEach((share, i) => {
      values[i].push(share);
      if (sampledRanks[i] === originalRanks[i]) heldRank[i]++;
    });
  }
  return {
    draws: trialCount,
    orderStability: heldOrder / trialCount,
    rows: ids.map((actorId, i) => {
      const sorted = values[i].sort((a, b) => a - b);
      return {
        actorId,
        baseline: defaults[i],
        p05: quantile(sorted, 0.05),
        p95: quantile(sorted, 0.95),
        rankStability: heldRank[i] / trialCount,
        shapley: comparison.get(actorId)!,
      };
    }),
  };
}
