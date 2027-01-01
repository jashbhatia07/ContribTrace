import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { evaluation, intervention } from "../schema/index.ts";
import type { z } from "zod";

type Intervention = Omit<z.input<typeof intervention>, "sessionId" | "actorId" | "parentIds">;
type Evaluation = Pick<z.input<typeof evaluation>, "scoreAfter" | "rubricBreakdown">;

/** Runs a trusted local workflow with explicit summaries and a tracked MCP parent. */
export function createCapture(
  client: Pick<Client, "callTool">,
  context: { sessionId: string; actorId: string; parentIds: string[] },
) {
  let parents = [...context.parentIds];
  let active = false;

  async function append(name: string, data: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: data });
    const content = result.structuredContent;
    const eventId = content && typeof content === "object" && "eventId" in content
      ? content.eventId : undefined;
    if (result.isError || typeof eventId !== "string")
      throw new Error(`ContribTrace could not confirm ${name}. Inspect the session before retrying.`);
    parents = [eventId];
  }

  return {
    async run<T>({
      change, execute, evaluate, evaluationSummary,
    }: {
      change: Intervention;
      execute: () => Promise<T>;
      evaluate: (result: T) => Evaluation;
      evaluationSummary: string;
    }): Promise<T> {
      if (active) throw new Error("One workflow at a time per capture");
      active = true;
      try {
        await append("log_intervention", intervention.parse({
          ...change, sessionId: context.sessionId, actorId: context.actorId, parentIds: parents,
        }));
        const output = await execute();
        await append("record_evaluation", evaluation.parse({
          ...evaluate(output), summary: evaluationSummary, sessionId: context.sessionId,
          actorId: context.actorId, parentIds: parents,
        }));
        return output;
      } finally {
        active = false;
      }
    },
    get parentIds() { return [...parents]; },
  };
}
