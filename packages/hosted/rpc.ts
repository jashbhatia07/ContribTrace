import { z } from "zod";
import { fixture, sessionId } from "../../scripts/fixture.ts";
import { intervention, evaluation, lookup, type TraceEvent } from "../schema/index.ts";
import { diff } from "../schema/diff.ts";
import { replay, scoreTrace } from "../scorer/index.ts";

interface Statement {
  bind(...values: (number | string)[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Database {
  prepare(query: string): Statement;
}
const methods = [
  ["list_session_events", "Read the current sandbox's session, actors and DAG.", lookup],
  ["get_attribution_ledger", "Calculate attribution from recorded evaluations.", lookup],
  [
    "log_intervention",
    "Append an intervention. For a prune, supply only discarded tips as parents.",
    intervention,
  ],
  ["record_evaluation", "Record a synthetic evaluation and its change from baseline.", evaluation],
] as const;
const tools = methods.map(([name, description, schema]) => ({
  name,
  description,
  inputSchema: z.toJSONSchema(schema, { target: "draft-7" }),
  annotations: { readOnlyHint: schema === lookup, destructiveHint: false, openWorldHint: false },
}));
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const capabilities = { tools: {} };
const info = { name: "contribtrace", version: "1.1.0" };
const lifetime = 3600000;
const now = () => Date.now();
class InputError extends Error {}
async function digest(key: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function start(db: Database, key: string) {
  const ts = now();
  await db
    .prepare("DELETE FROM sandboxes WHERE id IN (SELECT id FROM sandboxes WHERE expires<=? LIMIT 64)")
    .bind(ts)
    .run();
  await db
    .prepare(
      "INSERT OR IGNORE INTO sandboxes(id,expires) SELECT ?,? WHERE (SELECT count(*) FROM sandboxes)<2000",
    )
    .bind(key, ts + lifetime)
    .run();
}
async function state(db: Database, key: string) {
  return db
    .prepare("SELECT revision,changes FROM sandboxes WHERE id=? AND expires>?")
    .bind(key, now())
    .first<{ revision: number; changes: string }>();
}
type Row = NonNullable<Awaited<ReturnType<typeof state>>>;
async function call(db: Database, key: string, row: Row, name: string, args: unknown) {
  const changes: TraceEvent[] = JSON.parse(row.changes);
  const events = [...fixture.events, ...changes];
  const trace = replay({ ...fixture, events }, events.length);
  if (name === "list_session_events" || name === "get_attribution_ledger") {
    if (lookup.parse(args).sessionId !== sessionId) throw new InputError("Use sessionId scrna-audit.");
    return name === "list_session_events" ? trace : scoreTrace(trace);
  }
  if (name !== "log_intervention" && name !== "record_evaluation") throw new InputError("Unknown tool.");
  const data =
    name === "record_evaluation"
      ? { ...evaluation.parse(args), type: "evaluation" as const }
      : intervention.parse(args);
  if (data.sessionId !== sessionId || !fixture.actors.some((a) => a.id === data.actorId))
    throw new InputError("Unknown session or actor.");
  if (
    !data.parentIds.length ||
    data.parentIds.length > 8 ||
    new Set(data.parentIds).size !== data.parentIds.length ||
    data.parentIds.some((p) => !events.some((e) => e.id === p))
  )
    throw new InputError("Supply 1–8 distinct parents from this sandbox.");
  if (row.revision >= 32 || data.summary.length > 200 || JSON.stringify(data).length > 5000)
    throw new InputError("Limit reached. Use a shorter input or start a fresh sandbox.");
  const eventId = crypto.randomUUID();
  const stats = data.type === "evaluation" ? undefined : diff(data.beforeState, data.afterState).diffStats;
  changes.push({ ...data, id: eventId, timestamp: new Date().toISOString(), diffStats: stats });
  const next = JSON.stringify(changes);
  if (new TextEncoder().encode(next).length > 60000)
    throw new InputError("Sandbox is full. Reconnect for a fresh session.");
  const result = await db
    .prepare("UPDATE sandboxes SET changes=?,revision=revision+1 WHERE id=? AND revision=? AND expires>?")
    .bind(next, key, row.revision, now())
    .run();
  if (!result.meta.changes)
    throw new InputError("Concurrent update or expired session. Refresh the event list before retrying.");
  return data.type === "evaluation"
    ? { eventId, deltaFromBaseline: data.scoreAfter - fixture.session.baselineScore }
    : { eventId, diffStats: stats };
}
async function boundedBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw Error();
  const decoder = new TextDecoder();
  let n = 0,
    raw = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if ((n += value.length) > 16384) {
      await reader.cancel();
      throw Error();
    }
    raw += decoder.decode(value, { stream: true });
  }
  return JSON.parse(raw + decoder.decode());
}

// JSON-only Streamable HTTP on /sandbox. The Sites plugin uses the separate
// stateless /mcp route with identity supplied by its authenticated gateway.
export async function rpc(request: Request, db: Database) {
  const url = new URL(request.url),
    native = url.pathname === "/mcp";
  const origin = request.headers.get("origin");
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  let id: string | number | null = null;
  const send = (body: unknown, status = 200) => Response.json(body, { status, headers });
  const ok = (result: unknown) => send({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string, status = 400) =>
    send({ jsonrpc: "2.0", id, error: { code, message } }, status);
  if (origin && origin !== url.origin) return fail(-32000, "Origin not allowed.", 403);
  const sid = request.headers.get("mcp-session-id");
  const user = native ? request.headers.get("oai-authenticated-user-id") : null;
  const key = native
    ? user
      ? await digest("site:" + user)
      : null
    : sid && /^[a-f0-9-]{72}$/.test(sid)
      ? await digest("guest:" + sid)
      : null;
  try {
    if (request.method === "DELETE" && !native && key) {
      await db.prepare("DELETE FROM sandboxes WHERE id=?").bind(key).run();
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "POST") {
      headers.set("allow", native ? "POST" : "POST, DELETE");
      return fail(-32600, "Use Streamable HTTP POST.", 405);
    }
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
      return fail(-32600, "Expected JSON.", 415);
    let msg;
    try {
      msg = await boundedBody(request);
    } catch {
      return fail(-32700, "Expected a JSON request of at most 16 KiB.");
    }
    if (
      msg?.jsonrpc !== "2.0" ||
      typeof msg.method !== "string" ||
      (msg.id !== undefined && !["string", "number"].includes(typeof msg.id))
    )
      return fail(-32600, "Invalid request.");
    id = msg.id ?? null;
    if (msg.method === "server/discover")
      return ok({
        supportedVersions: native ? ["2026-07-28", ...versions] : versions,
        serverInfo: info,
        capabilities,
      });
    if (msg.method === "initialize") {
      if (!native) {
        const token = crypto.randomUUID() + crypto.randomUUID();
        const hash = await digest("guest:" + token);
        await start(db, hash);
        if (!(await state(db, hash))) return fail(-32000, "Sandbox capacity reached. Try later.", 503);
        headers.set("Mcp-Session-Id", token);
      }
      return ok({
        protocolVersion: versions.includes(msg.params?.protocolVersion)
          ? msg.params.protocolVersion
          : versions[0],
        serverInfo: info,
        capabilities,
        instructions:
          "Use scrna-audit. Start with list_session_events. Synthetic data only. Session expires in one hour.",
      });
    }
    if (msg.method === "tools/list") return ok({ tools });
    if (msg.method === "ping") return ok({});
    if (msg.method.startsWith("notifications/") && id === null)
      return new Response(null, { status: 202, headers });
    if (msg.method !== "tools/call") return fail(-32601, "Unknown method.", 200);
    if (id === null) return fail(-32600, "Request ID required.");
    if (!key)
      return fail(
        -32000,
        native
          ? "A signed-in Site user is required."
          : "Initialize a sandbox and return the Mcp-Session-Id header.",
        native ? 401 : 400,
      );
    let row = await state(db, key);
    if (native && !row) {
      await start(db, key);
      row = await state(db, key);
    }
    if (!row) return fail(-32001, "Unknown or expired session. Reinitialize.", 404);
    try {
      const result = await call(db, key, row, msg.params?.name, msg.params?.arguments);
      return ok({ structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] });
    } catch (error) {
      if (!(error instanceof InputError || error instanceof z.ZodError)) throw error;
      return ok({
        isError: true,
        content: [
          {
            type: "text",
            text:
              error instanceof InputError
                ? error.message
                : "Invalid tool arguments. Check tools/list for required fields.",
          },
        ],
      });
    }
  } catch {
    return fail(-32603, "Sandbox temporarily unavailable.", 503);
  }
}
