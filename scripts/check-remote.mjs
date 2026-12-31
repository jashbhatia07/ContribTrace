import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const endpoint = new URL(process.argv[2] || "https://contribtrace.uniquevale128.chatgpt.site/sandbox");
const connect = async () => {
  const transport = new StreamableHTTPClientTransport(endpoint);
  const client = new Client({ name: "contribtrace-smoke-test", version: "1.0.0" });
  await client.connect(transport);
  const call = async (name, params = {}) =>
    client.callTool({ name, arguments: { sessionId: "scrna-audit", ...params } });
  const list = async () => (await call("list_session_events")).structuredContent;
  return { transport, client, call, list };
};
const a = await connect(),
  b = await connect();
try {
  assert.ok(
    a.transport.sessionId && b.transport.sessionId && a.transport.sessionId !== b.transport.sessionId,
    "Expected distinct sessions",
  );
  const { tools } = await a.client.listTools();
  console.log(
    "Discovered",
    tools.map((t) => t.name),
  );
  assert.equal(tools.length, 4);
  assert.equal((await a.list()).events.length, 9);
  const event = await a.call("log_intervention", {
    parentIds: ["e9"],
    actorId: "human_2",
    type: "human_edit",
    summary: "Synthetic test of source annotations",
  });
  assert.ok(event.structuredContent?.eventId, "Missing intervention ID");
  const eventId = event.structuredContent.eventId;
  const evaluation = {
    parentIds: [eventId],
    actorId: "agent_1",
    scoreAfter: 92,
    summary: "Synthetic review",
  };
  assert.equal((await b.call("record_evaluation", evaluation)).isError, true);
  console.log("Cross-session parent rejected");
  assert.equal((await a.call("record_evaluation", evaluation)).structuredContent.deltaFromBaseline, 50);
  const ledger = (await a.call("get_attribution_ledger")).structuredContent;
  assert.equal(ledger.eventImpacts[eventId].propagatedCredit, 4);
  const [ta, tb] = await Promise.all([a.list(), b.list()]);
  assert.deepEqual(
    [ta.events.length, ta.session.finalScore, tb.events.length, tb.session.finalScore],
    [11, 92, 9, 88],
  );
  console.log("A has 11 events and score 92. B has 9 events and score 88.");
} finally {
  for (const { transport, client } of [a, b]) {
    await transport.terminateSession();
    await client.close();
  }
}
