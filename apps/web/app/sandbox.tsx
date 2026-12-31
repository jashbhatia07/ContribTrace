import { useState } from "react";
import { Copy, Check, Play } from "lucide-react";
import type { Trace, AttributionResult } from "../../../packages/schema/index.ts";
const methods = [
  "list_session_events",
  "log_intervention",
  "record_evaluation",
  "get_attribution_ledger",
] as const;
type Method = (typeof methods)[number];
type Results = {
  list_session_events: Trace;
  log_intervention: { eventId: string };
  record_evaluation: { eventId: string };
  get_attribution_ledger: AttributionResult;
};
const sessionId = "scrna-audit";
const route = "/sandbox";

export function createSandbox() {
  let token = "",
    n = 0,
    connecting: Promise<void> | undefined;
  async function send(method: string, params: unknown) {
    const response = await fetch(route, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(token ? { "Mcp-Session-Id": token, "MCP-Protocol-Version": "2025-11-25" } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: method.startsWith("notifications/") ? undefined : ++n,
        method,
        params,
      }),
    });
    if (response.status === 202) return;
    if (response.status === 404) throw Error("Session expired. Reload to start a new sandbox.");
    const msg = await response.json();
    if (!response.ok || msg.error || msg.result?.isError)
      throw Error(msg.error?.message ?? msg.result?.content?.[0]?.text ?? "Request failed.");
    if (method === "initialize") {
      token = response.headers.get("Mcp-Session-Id") ?? "";
      if (!token) throw Error("The server did not issue a sandbox.");
    }
    return msg.result;
  }
  async function init() {
    await send("initialize", {
      protocolVersion: "2025-11-25",
      clientInfo: { name: "ContribTrace browser", version: "1" },
      capabilities: {},
    });
    await send("notifications/initialized", {});
    await send("tools/list", {});
  }
  return {
    async call<M extends Method>(name: M, args: unknown): Promise<Results[M]> {
      connecting ??= init().catch((err) => {
        connecting = undefined;
        throw err;
      });
      await connecting;
      return (await send("tools/call", { name, arguments: args })).structuredContent;
    },
  };
}
export type Sandbox = ReturnType<typeof createSandbox>;
function sample(method: Method, trace: Trace) {
  const parentIds = [trace.events.at(-1)!.id];
  if (method === "log_intervention")
    return {
      sessionId,
      parentIds,
      actorId: "human_2",
      type: "human_edit",
      summary: "Document the source of each exclusion",
      beforeState: "List exclusions.",
      afterState: "Link each exclusion to its source table.",
    };
  if (method === "record_evaluation")
    return {
      sessionId,
      parentIds,
      actorId: "agent_1",
      summary: "Synthetic source check passed",
      scoreAfter: Math.min(100, trace.session.finalScore + 4),
    };
  return { sessionId };
}
export function Playground({
  client,
  trace,
  onTrace,
}: {
  client: Sandbox;
  trace: Trace;
  onTrace: (next: Trace) => void;
}) {
  const [method, choose] = useState<Method>(methods[0]);
  const [args, edit] = useState(JSON.stringify(sample(method, trace), null, 2));
  const [result, show] = useState(""),
    [busy, wait] = useState(false),
    [error, report] = useState(""),
    [copied, copy] = useState(false);
  const endpoint = typeof window === "undefined" ? "" : window.location.origin + route;
  function change(m: Method) {
    choose(m);
    edit(JSON.stringify(sample(m, trace), null, 2));
    show("");
    report("");
  }
  async function run(sequence = false) {
    wait(true);
    report("");
    show("");
    try {
      if (sequence) {
        const current = await client.call("list_session_events", { sessionId });
        const intervention = await client.call("log_intervention", sample("log_intervention", current));
        const score = await client.call("record_evaluation", {
          ...sample("record_evaluation", current),
          parentIds: [intervention.eventId],
        });
        const ledger = await client.call("get_attribution_ledger", { sessionId });
        const fresh = await client.call("list_session_events", { sessionId });
        onTrace(fresh);
        const pts = ledger.eventImpacts[intervention.eventId].propagatedCredit;
        show(
          JSON.stringify(
            {
              events: fresh.events.length,
              scoreBefore: current.session.finalScore,
              scoreAfter: fresh.session.finalScore,
              creditForEdit: pts,
              intervention,
              score,
              contributors: ledger.contributors,
            },
            null,
            2,
          ),
        );
        edit(JSON.stringify(sample(method, fresh), null, 2));
      } else {
        const output = await client.call(method, JSON.parse(args));
        show(JSON.stringify(output, null, 2));
        if (
          method === "log_intervention" ||
          method === "record_evaluation" ||
          method === "list_session_events"
        ) {
          const fresh = await client.call("list_session_events", { sessionId });
          onTrace(fresh);
          edit(JSON.stringify(sample(method, fresh), null, 2));
        }
      }
    } catch (e) {
      report(e instanceof Error ? e.message : "Request failed.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="sandbox">
      <p>
        Your session starts with nine synthetic events and expires after one hour. Use sample data only.
        Reload to start fresh.
      </p>
      <button className="primary run-demo" disabled={busy} onClick={() => run(true)}>
        <Play size={15} />
        {busy ? "Running…" : "Run all four tools"}
      </button>
      <p className="meta">
        Read the trace, log an edit, simulate a four-point improvement and check who earned it. Close this
        panel to inspect the updated graph.
      </p>
      <p className="meta" role="status">
        {error && <span className="negative">{error}</span>}
      </p>
      {result && (
        <section className="output">
          <b>Server response</b>
          <pre tabIndex={0}>{result}</pre>
        </section>
      )}
      <details>
        <summary>Run a single tool</summary>
        <select
          aria-label="MCP tool"
          disabled={busy}
          value={method}
          onChange={(e) => change(e.target.value as Method)}
        >
          {methods.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <textarea
          aria-label="Tool arguments"
          disabled={busy}
          rows={6}
          value={args}
          onChange={(e) => edit(e.target.value)}
          spellCheck={false}
        />
        <button className="secondary" disabled={busy} onClick={() => run()}>
          Run tool
        </button>
      </details>
      <section className="connection">
        <b>Connect your MCP client</b>
        <p className="meta">Streamable HTTP · No API key · Each connection starts a separate sandbox.</p>
        <div className="endpoint">
          <code>{endpoint}</code>
          <button
            className="icon"
            title="Copy endpoint"
            aria-label="Copy endpoint"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(endpoint);
                copy(true);
                setTimeout(() => copy(false), 2000);
              } catch {
                report("Select the address and copy it manually.");
              }
            }}
          >
            {copied ? <Check /> : <Copy />}
          </button>
        </div>
      </section>
    </div>
  );
}
