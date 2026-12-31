import { z } from "zod";

export const score = z.number().min(0).max(100);
const id = z.string().trim().min(1);
const rubric = z.record(z.string(), z.number());
const lines = z.number().int().nonnegative();
export const Session = z.strictObject({
  id,
  title: z.string(),
  domain: z.string(),
  createdAt: z.string(),
  baselineScore: score,
  finalScore: score,
});
export type Session = z.infer<typeof Session>;

export const Actor = z.strictObject({
  id,
  name: z.string(),
  role: z.enum(["human", "agent"]),
  label: z.string().optional(),
});
export type Actor = z.infer<typeof Actor>;

export const TraceEvent = z.strictObject({
  id,
  sessionId: id,
  parentIds: z.array(id),
  timestamp: z.string(),
  actorId: id,
  type: z.enum([
    "agent_draft",
    "human_edit",
    "human_critique",
    "constraint_injection",
    "branch_prune",
    "evaluation",
  ]),
  summary: z.string().trim().min(1),
  beforeState: z.string().optional(),
  afterState: z.string().optional(),
  diffStats: z.strictObject({ linesAdded: lines, linesRemoved: lines }).optional(),
  scoreAfter: score.optional(),
  rubricBreakdown: rubric.optional(),
});
export type TraceEvent = z.infer<typeof TraceEvent>;

export const AttributionResult = z.strictObject({
  sessionId: id,
  totalGain: z.number(),
  contributors: z.array(
    z.strictObject({
      actorId: id,
      sharePct: z.number(),
      marginalDelta: z.number(),
      keyEventIds: z.array(id),
      rationale: z.string(),
    }),
  ),
  eventImpacts: z.record(
    z.string(),
    z.strictObject({
      directDelta: z.number(),
      propagatedCredit: z.number(),
      isDeadEnd: z.boolean(),
    }),
  ),
  methodologyNote: z.string(),
});
export type AttributionResult = z.infer<typeof AttributionResult>;

export const lookup = z.strictObject({ sessionId: id });
export const intervention = TraceEvent.pick({
  sessionId: true,
  parentIds: true,
  actorId: true,
  summary: true,
  beforeState: true,
  afterState: true,
}).extend({ type: TraceEvent.shape.type.exclude(["evaluation"]) });
export const evaluation = TraceEvent.pick({
  sessionId: true,
  parentIds: true,
  actorId: true,
  summary: true,
  scoreAfter: true,
  rubricBreakdown: true,
}).extend({ scoreAfter: score });
export type Trace = { session: Session; actors: Actor[]; events: TraceEvent[] };
