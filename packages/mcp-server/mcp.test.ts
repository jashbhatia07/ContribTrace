import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openStore } from "./store.ts";
import { AttributionResult, type Trace } from "../schema/index.ts";

test("stdio tools and web store share a seeded, append-only session", async () => {
  const dir = mkdtempSync(join(tmpdir(), "contribtrace-"));
  const path = join(dir, "test.db");
  const client = new Client({ name: "test-client", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(import.meta.dirname, "index.ts")],
    env: { CONTRIBTRACE_DB: path },
  });
  const store = openStore(path);
  const sessionId = "scrna-audit";
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: { sessionId, ...args } });
    assert.ok(!r.isError, JSON.stringify(r.content));
    return r.structuredContent as Record<string, unknown>;
  };
  try {
    await client.connect(transport);
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), [
      "get_attribution_ledger",
      "list_session_events",
      "log_intervention",
      "record_evaluation",
    ]);
    const initial = (await call("list_session_events")) as Trace;
    assert.equal(initial.events.length, 9);
    assert.equal(AttributionResult.parse(await call("get_attribution_ledger")).totalGain, 46);
    const edit = await call("log_intervention", {
      parentIds: ["e9"],
      actorId: "human_2",
      type: "human_edit",
      summary: "Clarify table legend",
      beforeState: "Caption\nLegend",
      afterState: "Caption\nLegend revised\nSources",
    });
    assert.deepEqual(edit.diffStats, { linesAdded: 2, linesRemoved: 1 });
    assert.equal(store.list(sessionId).events.at(-1)?.id, edit.eventId);
    const measurement = await call("record_evaluation", {
      parentIds: [edit.eventId],
      actorId: "agent_1",
      summary: "Review passed",
      scoreAfter: 93,
      rubricBreakdown: { accuracy: 0.93 },
    });
    assert.equal(measurement.deltaFromBaseline, 51);
    const ledger = AttributionResult.parse(await call("get_attribution_ledger"));
    assert.equal(ledger.eventImpacts[String(edit.eventId)].propagatedCredit, 5);
    assert.throws(() =>
      store.log({
        sessionId,
        parentIds: ["missing"],
        actorId: "human_1",
        type: "human_edit",
        summary: "x",
      }),
    );
    assert.equal(store.list(sessionId).events.length, 11);
  } finally {
    store.close();
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
