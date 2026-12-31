import { test } from "node:test";
import assert from "node:assert/strict";
import type { Trace, TraceEvent } from "../schema/index.ts";
import { AttributionResult } from "../schema/index.ts";
import { scoreTrace, preview, replay } from "./index.ts";

const event = (
  id: string,
  type: TraceEvent["type"],
  parentIds: string[],
  scoreAfter?: number,
): TraceEvent => ({
  id,
  type,
  parentIds,
  sessionId: "s",
  summary: id,
  scoreAfter,
  timestamp: "t",
  actorId: type === "human_edit" ? "a" : "b",
});
const trace: Trace = {
  session: { id: "s", title: "Test", domain: "x", createdAt: "t", baselineScore: 42, finalScore: 88 },
  actors: [
    { id: "a", name: "A", role: "human" },
    { id: "b", name: "B", role: "agent" },
  ],
  events: [
    event("a", "agent_draft", [], 42),
    event("b", "human_edit", ["a"]),
    event("c", "agent_draft", ["a"]),
    event("d", "branch_prune", ["c"]),
    event("e", "evaluation", ["b", "d"], 88),
  ],
};
test("positive shares sum to 100% and credit conserves the measured gain", () => {
  const result = AttributionResult.parse(scoreTrace(trace));
  assert.equal(
    result.contributors.reduce((n, c) => n + c.sharePct, 0),
    100,
  );
  assert.equal(
    result.contributors.reduce((n, c) => n + c.marginalDelta, 0),
    46,
  );
  assert.equal(result.eventImpacts.c.isDeadEnd, true);
  assert.equal(result.eventImpacts.c.propagatedCredit, 0);
  assert.ok(result.eventImpacts.d.propagatedCredit > 0);
  assert.equal(result.eventImpacts.a.isDeadEnd, false);
  assert.deepEqual(scoreTrace(trace), scoreTrace(trace));
});
test("nearest checkpoint wins at merges, regressions remain signed", () => {
  const events = [
    ...trace.events,
    event("f", "human_edit", ["e"]),
    event("g", "evaluation", ["b", "e", "f"], 84),
  ];
  const r = scoreTrace({ ...trace, events, session: { ...trace.session, finalScore: 84 } });
  assert.equal(r.eventImpacts.g.directDelta, -4);
  assert.equal(r.eventImpacts.f.propagatedCredit, 0);
  assert.equal(r.totalGain, 42);
});
test("replay has no future credit and preview leaves the recorded evaluation intact", () => {
  const early = scoreTrace(replay(trace, 3));
  assert.ok(early.contributors.every((c) => c.sharePct === 0));
  const edited = { ...trace, events: [...trace.events, event("f", "human_edit", ["e"])] };
  assert.equal(scoreTrace(edited).eventImpacts.f.propagatedCredit, 0);
  assert.ok(scoreTrace(preview(edited)!).eventImpacts.f.propagatedCredit > 0);
  assert.deepEqual(edited.events[4].parentIds, ["b", "d"]);
});
test("invalid ancestry is rejected", () => {
  for (const parent of ["x", "missing"])
    assert.throws(() => scoreTrace({ ...trace, events: [event("x", "human_edit", [parent])] }));
});

test("a retained but unevaluated sibling protects shared ancestry from a prune", () => {
  const r = scoreTrace(replay(trace, 4));
  assert.equal(r.eventImpacts.a.isDeadEnd, false);
  assert.equal(r.eventImpacts.c.isDeadEnd, true);
  assert.equal(r.eventImpacts.d.propagatedCredit, 0);
});

test("merging equivalent-depth edits respects the declared type weights", () => {
  const events = [
    event("base", "agent_draft", [], 42),
    event("x", "constraint_injection", ["base"]),
    event("y", "human_edit", ["base"]),
    event("z", "human_critique", ["base"]),
    event("w", "agent_draft", ["base"]),
    event("end", "evaluation", ["x", "y", "z", "w"], 88),
  ];
  const { eventImpacts: impacts } = scoreTrace({ ...trace, events });
  assert.ok(impacts.x.propagatedCredit > impacts.y.propagatedCredit);
  assert.ok(impacts.y.propagatedCredit > impacts.z.propagatedCredit);
  assert.ok(impacts.z.propagatedCredit > impacts.w.propagatedCredit);
  assert.ok(
    Math.abs(Object.values(impacts).reduce((sum, value) => sum + value.propagatedCredit, 0) - 46) < 1e-6,
  );
});
