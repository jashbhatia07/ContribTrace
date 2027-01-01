import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createCapture } from "../packages/mcp-server/capture.ts";

const root = resolve(import.meta.dirname, "..");
const temporary = await mkdtemp(join(tmpdir(), "contribtrace-capture-"));
const client = new Client({ name: "local-check", version: "1.0.0" });
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [resolve(root, "packages/mcp-server/index.ts")],
    cwd: root,
    env: { CONTRIBTRACE_DB: join(temporary, "demo.sqlite") },
  }));
  // Seeded sandbox for this example. Capture only the explicit summary and test
  // outcome. Shell output, source files and environment values stay local.
  const capture = createCapture(client, {
    sessionId: "scrna-audit", actorId: "agent_1", parentIds: ["e9"],
  });
  const result = await capture.run({
    change: { type: "agent_draft", summary: "Run the zero-decay regression check." },
    execute: async () => {
      const { status, error } = spawnSync(process.execPath, [
        "--test", "--test-name-pattern=scoring accepts zero decay", "packages/scorer/score.test.ts",
      ], { cwd: root, stdio: "ignore" });
      if (error || status === null) throw new Error("Could not run the local check", { cause: error });
      return status === 0;
    },
    evaluate: (passed) => ({ scoreAfter: passed ? 100 : 0, rubricBreakdown: { passed: Number(passed) } }),
    evaluationSummary: "Measured pass rate for one focused scorer test in an isolated example session.",
  });
  const check = await client.callTool({ name: "list_session_events", arguments: { sessionId: "scrna-audit" } });
  const trace = check.structuredContent as { events: Array<{ id: string; parentIds: string[]; scoreAfter?: number }> };
  assert.equal(trace.events.length, 11);
  assert.deepEqual(trace.events[10].parentIds, [trace.events[9].id]);
  assert.equal(trace.events[10].scoreAfter, result ? 100 : 0);
  console.log(`Captured intervention and evaluation ${capture.parentIds[0]} via local MCP. Check ${result ? "passed" : "failed"}.`);
  if (!result) process.exitCode = 1;
} finally {
  await client.close();
  await rm(temporary, { force: true, recursive: true });
}
