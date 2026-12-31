import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { rpc, type Database } from "./rpc.ts";
import { AttributionResult, type Trace } from "../schema/index.ts";

export function testDB() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../../drizzle/0000_sandboxes.sql", import.meta.url), "utf8"));
  const db: Database = {
    prepare(query: string) {
      const statement = sql.prepare(query);
      let args: (string | number)[] = [];
      return {
        bind(...values) {
          args = values;
          return this;
        },
        async first<T>() {
          return (statement.get(...args) as T | undefined) ?? null;
        },
        async run() {
          return { meta: { changes: Number(statement.run(...args).changes) } };
        },
      };
    },
  };
  return { sql, db };
}
const origin = "https://example.test",
  sessionId = "scrna-audit";
test("sandbox separation, lifecycle and validation with two real MCP clients", async () => {
  const { db, sql } = testDB();
  const fetcher: typeof fetch = async (input, init) => rpc(new Request(input, init), db);
  const client = async () => {
    const transport = new StreamableHTTPClientTransport(new URL(origin + "/sandbox"), { fetch: fetcher });
    const c = new Client({ name: "test", version: "1.0" });
    await c.connect(transport);
    const run = async (name: string, params: Record<string, unknown> = {}) =>
      c.callTool({ name, arguments: { sessionId, ...params } });
    const list = async () => (await run("list_session_events")).structuredContent as Trace;
    return { transport, c, run, list };
  };
  const [a, b] = await Promise.all([client(), client()]);
  try {
    assert.ok(a.transport.sessionId);
    assert.notEqual(a.transport.sessionId, b.transport.sessionId);
    assert.equal((await a.c.listTools()).tools.length, 4);
    assert.equal((await a.list()).events.length, 9);
    const edit = {
      actorId: "human_2",
      parentIds: ["e9"],
      type: "human_edit",
      summary: "Clarify citations",
    };
    const e = (await a.run("log_intervention", edit)).structuredContent as { eventId: string };
    assert.ok(e.eventId);
    const check = {
      actorId: "agent_1",
      parentIds: [e.eventId],
      scoreAfter: 92,
      summary: "Checked sources",
    };
    assert.equal((await b.run("record_evaluation", check)).isError, true);
    assert.equal((await a.run("record_evaluation", { ...check, scoreAfter: 101 })).isError, true);
    assert.ok(!(await a.run("record_evaluation", check)).isError);
    assert.equal(
      AttributionResult.parse((await a.run("get_attribution_ledger")).structuredContent).eventImpacts[
        e.eventId
      ].propagatedCredit,
      4,
    );
    assert.equal((await a.list()).events.length, 11);
    assert.equal((await b.list()).session.finalScore, 88);
    assert.equal((await b.list()).events.length, 9);
    await a.transport.terminateSession();
    assert.equal(sql.prepare("SELECT count(*) AS n FROM sandboxes").get()?.n, 1);
    sql.exec("UPDATE sandboxes SET expires=0");
    await assert.rejects(() => b.list(), /404|expired/);
  } finally {
    await a.c.close();
    await b.c.close();
    sql.close();
  }
});
test("unauthenticated traffic cannot choose a shared trace or spoof a native account", async () => {
  const { db, sql } = testDB();
  const post = (path: string, headers: Record<string, string>, name = "list_session_events", args = {}) =>
    rpc(
      new Request(origin + path, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({
          id: 1,
          jsonrpc: "2.0",
          method: "tools/call",
          params: { name, arguments: { sessionId, ...args } },
        }),
      }),
      db,
    );
  assert.equal((await post("/sandbox", { "oai-authenticated-user-id": "a" })).status, 400);
  assert.equal((await post("/sandbox", { origin: "https://untrusted.example" })).status, 403);
  assert.equal((await post("/mcp", {})).status, 401);
  const user1 = { "oai-authenticated-user-id": "test1" },
    user2 = { "oai-authenticated-user-id": "test2" };
  await post("/mcp", user1, "log_intervention", {
    actorId: "human_1",
    type: "human_edit",
    parentIds: ["e9"],
    summary: "Recheck notes",
  });
  assert.equal((await (await post("/mcp", user1)).json()).result.structuredContent.events.length, 10);
  assert.equal((await (await post("/mcp", user2)).json()).result.structuredContent.events.length, 9);
  sql.close();
});
