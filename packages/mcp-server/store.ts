import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { Actor, Session, TraceEvent, intervention, evaluation, type Trace } from "../schema/index.ts";
import { diff } from "../schema/diff.ts";
import { fixture } from "../../scripts/fixture.ts";

export function openStore(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, body TEXT NOT NULL, actors TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, session TEXT NOT NULL, id TEXT UNIQUE, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS event_session ON events(session, seq);`);
  function transaction<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const insert = db.prepare("INSERT INTO events(session,id,body) VALUES(?,?,?)");
  function save(e: TraceEvent) {
    insert.run(e.sessionId, e.id, JSON.stringify(TraceEvent.parse(e)));
  }
  transaction(() => {
    const { session, actors, events } = fixture;
    const seeded = db
      .prepare("INSERT OR IGNORE INTO sessions VALUES(?,?,?)")
      .run(session.id, JSON.stringify(Session.parse(session)), JSON.stringify(Actor.array().parse(actors)));
    if (seeded.changes) events.forEach(save);
  });

  function list(sessionId: string): Trace {
    const row = db.prepare("SELECT body,actors FROM sessions WHERE id=?").get(sessionId);
    if (!row) throw Error("Unknown session");
    const events = db
      .prepare("SELECT body FROM events WHERE session=? ORDER BY seq")
      .all(sessionId)
      .map((row) => TraceEvent.parse(JSON.parse(String(row.body))));
    const session = Session.parse(JSON.parse(String(row.body)));
    session.finalScore =
      events.findLast((e) => e.scoreAfter !== undefined)?.scoreAfter ?? session.baselineScore;
    return { session, actors: Actor.array().parse(JSON.parse(String(row.actors))), events };
  }
  function append(input: Omit<TraceEvent, "timestamp" | "id">) {
    const trace = list(input.sessionId);
    if (!trace.actors.some((a) => a.id === input.actorId)) throw Error("Unknown actor");
    if (new Set(input.parentIds).size !== input.parentIds.length) throw Error("Duplicate parent");
    if (input.parentIds.some((id) => !trace.events.some((e) => e.id === id))) throw Error("Unknown parent");
    if (input.type === "branch_prune" && !input.parentIds.length) throw Error("Specify the discarded tip");
    const eventId = randomUUID();
    save({ ...input, id: eventId, timestamp: new Date().toISOString() });
    return { eventId, baseline: trace.session.baselineScore };
  }
  function log(input: unknown) {
    const data = intervention.parse(input);
    const { diffStats } = diff(data.beforeState, data.afterState);
    return transaction(() => ({ eventId: append({ ...data, diffStats }).eventId, diffStats }));
  }
  function evaluate(input: unknown) {
    const data = evaluation.parse(input);
    return transaction(() => {
      const { eventId, baseline } = append({ ...data, type: "evaluation" });
      return { eventId, deltaFromBaseline: data.scoreAfter - baseline };
    });
  }
  return { list, log, evaluate, close: () => db.close() };
}

let connection: ReturnType<typeof openStore> | undefined;
export function getStore(root: string) {
  return (connection ??= openStore(process.env.CONTRIBTRACE_DB || resolve(root, "data/contribtrace.db")));
}
