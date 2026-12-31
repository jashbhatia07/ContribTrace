import { getStore } from "../../../packages/mcp-server/store.ts";
import { sessionId } from "../../../scripts/fixture.ts";

export const db = () => getStore(process.env.CONTRIBTRACE_ROOT!);
export const loadTrace = () => db().list(sessionId);
