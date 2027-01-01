import type { Trace } from "../packages/schema/index.ts";

const id = "scorer-zero-decay";

// Curated from the actual Jan 1, 2027 Codex run. The two measurements are
// binary pass rates for the same single focused test. No chat export is used.
export const scorerSession: Trace = {
  session: {
    id,
    title: "Making attribution decay configurable",
    domain: "ContribTrace development · One regression test",
    createdAt: "2027-01-01T07:58:12Z",
    baselineScore: 0,
    finalScore: 100,
  },
  actors: [
    { id: "jash", name: "Jash Bhatia", role: "human", label: "Requested sensitivity analysis" },
    { id: "codex", name: "Codex", role: "agent", label: "Implemented and ran the regression check" },
  ],
  events: [
    {
      id: "requirement", sessionId: id, parentIds: [], timestamp: "2027-01-01T07:58:12Z",
      actorId: "jash", type: "constraint_injection",
      summary: "Requested configurable weight and decay sensitivity in the scorer.",
      afterState: "Explore alternative decay values while keeping recorded attribution at its defaults.",
    },
    {
      id: "test", sessionId: id, parentIds: ["requirement"], timestamp: "2027-01-01T07:58:12Z",
      actorId: "codex", type: "agent_draft",
      summary: "Added a test for zero decay and repeatable defaults.",
      afterState: "const isolated = Reflect.apply(scoreTrace, null, [trace, { decay: 0 }]);\nassert.equal(isolated.eventImpacts.b.propagatedCredit, 0);\nassert.deepEqual(scoreTrace(trace), before);",
    },
    {
      id: "baseline", sessionId: id, parentIds: ["test"], timestamp: "2027-01-01T07:58:12Z",
      actorId: "codex", type: "evaluation",
      summary: "Before the change, the test failed. Event b still got 25.15625 points.",
      scoreAfter: 0, rubricBreakdown: { testsPassed: 0, testsRun: 1 },
      afterState: "actual: 25.15625\nexpected: 0",
    },
    {
      id: "implementation", sessionId: id, parentIds: ["baseline", "requirement"],
      timestamp: "2027-01-01T07:58:29Z", actorId: "codex", type: "agent_draft",
      summary: "Used the supplied decay in the propagation loop and kept the default at 0.9.",
      beforeState: "export function scoreTrace(trace: Trace): AttributionResult {\n  // ...\n  for (const id of parents) flow.set(id, (flow.get(id) ?? 0) + (mass * 0.9) / parents.length);",
      afterState: "export function scoreTrace(trace: Trace, options: ScoringOptions = {}): AttributionResult {\n  const decay = options.decay ?? defaultDecay;\n  // ...\n  for (const id of parents) flow.set(id, (flow.get(id) ?? 0) + (mass * decay) / parents.length);",
    },
    {
      id: "verification", sessionId: id, parentIds: ["implementation"], timestamp: "2027-01-01T07:58:29Z",
      actorId: "codex", type: "evaluation",
      summary: "The same focused test passed. Default attribution stayed unchanged.",
      scoreAfter: 100, rubricBreakdown: { testsPassed: 1, testsRun: 1 },
      afterState: "✔ scoring accepts zero decay without changing recorded defaults\nℹ tests 1\nℹ pass 1\nℹ fail 0",
    },
  ],
};
