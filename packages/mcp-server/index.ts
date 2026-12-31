import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolve } from "node:path";
import { lookup, intervention, evaluation } from "../schema/index.ts";
import { scoreTrace } from "../scorer/index.ts";
import { getStore } from "./store.ts";

const store = getStore(resolve(import.meta.dirname, "../.."));
const server = new McpServer(
  { name: "contribtrace", version: "1.0.0" },
  {
    instructions:
      "The seeded sessionId is scrna-audit. Call list_session_events to find actor and parent IDs.",
  },
);
function result(data: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data };
}
server.registerTool(
  "log_intervention",
  {
    description:
      "Append an intervention. For branch_prune, parentIds are discarded tips. Merge the prune with retained work in a subsequent evaluation.",
    inputSchema: intervention,
  },
  (data) => result(store.log(data)),
);
server.registerTool(
  "record_evaluation",
  {
    description: "Record a measured score and optional rubric for the supplied parents.",
    inputSchema: evaluation,
  },
  (data) => result(store.evaluate(data)),
);
server.registerTool(
  "get_attribution_ledger",
  {
    description: "Compute measured attribution for a session. Pending edits earn credit after evaluation.",
    inputSchema: lookup,
  },
  ({ sessionId }) => result(scoreTrace(store.list(sessionId))),
);
server.registerTool(
  "list_session_events",
  {
    description: "Return the session, actors, and complete event DAG in insertion order.",
    inputSchema: lookup,
  },
  ({ sessionId }) => result(store.list(sessionId)),
);
await server.connect(new StdioServerTransport());
