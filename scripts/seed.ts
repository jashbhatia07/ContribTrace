import { resolve } from "node:path";
import { getStore } from "../packages/mcp-server/store.ts";
import { sessionId } from "./fixture.ts";
const store = getStore(resolve(import.meta.dirname, ".."));
const trace = store.list(sessionId);
console.log(`ContribTrace · ${sessionId} · ${trace.events.length} events`);
store.close();
