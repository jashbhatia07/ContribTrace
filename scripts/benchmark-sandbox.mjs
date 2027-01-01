import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const endpoint = new URL(process.argv[2] || "https://contribtrace.uniquevale128.chatgpt.site/sandbox");
const transport = new StreamableHTTPClientTransport(endpoint);
const client = new Client({ name: "contribtrace-latency-check", version: "1.0.0" });
const warmups = 5;
const sampleCount = 30;
const samples = [];
try {
  await client.connect(transport);
  for (let i = 0; i < warmups + sampleCount; i++) {
    const start = performance.now();
    const reply = await client.callTool({
      name: "list_session_events",
      arguments: { sessionId: "scrna-audit" },
    });
    const elapsed = performance.now() - start;
    assert.equal(reply.isError ?? false, false);
    assert.equal(reply.structuredContent?.events?.length, 9);
    if (i >= warmups) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  const percentile = (p) => Math.round(samples[Math.ceil(p * samples.length) - 1]);
  console.log(JSON.stringify({
    date: new Date().toISOString(), endpoint: endpoint.href, operation: "list_session_events",
    transport: "MCP streamable HTTP", warmups, samples: samples.length,
    p50Ms: percentile(.5), p95Ms: percentile(.95),
  }, null, 2));
} finally {
  if (transport.sessionId) await transport.terminateSession();
  await client.close();
}
