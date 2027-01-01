# ContribTrace

**Who gets credit for stopping an AI agent from pursuing the wrong experiment?**

[Open the workbench](https://contribtrace.uniquevale128.chatgpt.site/) · [Try all four MCP tools in your browser](https://contribtrace.uniquevale128.chatgpt.site/try)

ContribTrace records decisions in human–AI research projects as a directed acyclic graph. It links edits, constraints and discarded branches to later evaluations. A deterministic heuristic estimates each contributor’s share of positive gains. The score alone cannot establish causation.

![A researcher spots donor leakage and an engineer cancels a parameter sweep. The discarded branch earns zero points and the decision to stop it earns 6.39.](docs/replay.gif)

```mermaid
flowchart LR
  Browser["Browser workbench"] --> HTTP["Streamable HTTP"]
  Client["MCP client"] --> HTTP
  Client --> Stdio["Local stdio"]
  HTTP --> Zod["Zod tool contracts"]
  Stdio --> Zod
  Zod --> D1["D1 · revision-checked writes"]
  Zod --> SQLite["SQLite · write transactions"]
  D1 --> DAG["Deterministic DAG scorer"]
  SQLite --> DAG
  DAG --> Replay["Replay, credit and sensitivity"]
```

### Engineering highlights

- **13 automated tests** across scoring, local SQLite/MCP and hosted sandbox behavior. Run `npm test`.
- **Guest isolation** uses a distinct session handle per visitor. The server rejects a reference to a private event from another guest session. Guest handles expire after one hour.
- **409 ms p95** for end-to-end sandbox reads after deployment on 1 Jan 2027. One client made 30 serial `list_session_events` calls after 5 warmups. Session setup and writes were excluded. Run `node scripts/benchmark-sandbox.mjs` to reproduce the protocol.

Select **Recorded coding session** to replay the zero-decay regression check from an actual Codex session. The researcher’s requirement, code change and before/after test outcomes were curated into five read-only events. The 0 → 100 score is the pass rate of **one test**. See [capture notes](docs/scorer-session.md).

Select **Attribution sensitivity** to see the central 90% range and rank stability across 200 seeded trials. Each trial varies intervention weights independently by ±30% and samples decay from 0.70–0.98. The **Shapley baseline** uses a separate, explicit coalition game. Each positive evaluation gain is unlocked by the full set of distinct contributors on eligible ancestor paths. In a random ordering, each is equally likely to complete that set, giving an exact Shapley split; these values add across checkpoints. The ranges describe sensitivity to model settings. Neither calculation estimates causal effects.

### Capture a workflow

Run `node scripts/capture-example.ts` to try a real local check through MCP. The adapter logs an intervention, runs the check, and records its measured result on the returned event ID. The example uses a disposable SQLite database and transmits a summary and pass/fail score to local stdio. See [the TypeScript adapter](packages/mcp-server/capture.ts) to wrap another workflow. An execution error leaves the intervention pending, so review the trace before rerunning.

## Try the live sandbox

Open the [MCP sandbox](https://contribtrace.uniquevale128.chatgpt.site/try) and select **Run all four tools**. It reads the nine-event trace, adds an edit, records an illustrative score of 92 and returns the ledger. Close the panel to see the new events in the graph. To inspect individual requests, expand **Run a single tool** and edit the JSON.

For clients that support session-aware MCP Streamable HTTP, use this public endpoint. No API key is needed.

```text
https://contribtrace.uniquevale128.chatgpt.site/sandbox
```

A client configuration for applications that accept an MCP server URL looks like this.

```json
{
  "mcpServers": {
    "contribtrace": {
      "url": "https://contribtrace.uniquevale128.chatgpt.site/sandbox"
    }
  }
}
```

Try asking your client the following question.

> List the events for scrna-audit and get its attribution ledger. Compare e4 and e6. Why does the discarded branch earn zero while the person who stopped it earns credit?

**Use synthetic data only.** Each successful guest initialization creates a separate one-hour sandbox. The browser keeps its session handle in memory. Reloading starts fresh. Anyone with a live handle can use its sandbox, so keep it private. The public session name `scrna-audit` identifies the example, never the visitor. The hosted service has no access to local SQLite files.

### Session behavior

- The guest endpoint negotiates MCP 2025-03-26, 2025-06-18 or 2025-11-25. Send the returned `Mcp-Session-Id` header on subsequent requests. Send HTTP DELETE with that header to end the session early. The server uses JSON responses and does not offer an SSE stream.
- One sandbox can append 32 events with a combined encoded size up to 60,000 bytes. Concurrent writes use a revision check. The server rejects references to another sandbox’s private events.
- Entries expire one hour after creation. Expired sessions become inaccessible immediately and are removed in bounded batches as new sessions start. This is a demonstration service with a shared capacity limit.
- The separate `/mcp` endpoint uses the Sites gateway and an authenticated, site-scoped user ID. It shares a temporary trace across that user's plugin calls. Only expose this route behind a gateway that authenticates the caller and controls identity headers. For direct hosting without that gateway, disable this route.

## Run locally

The local Next.js workbench and stdio server share one SQLite file. No login, model call or hosted service is required.

Use Node.js 22.18+ with npm. A recent Node 24 or 26 release is recommended. From the project root, run

```sh
npm run dev
```

Open [the workbench](http://127.0.0.1:3000). A fresh copy runs `npm ci` automatically if Next.js is missing. The initial dependency download needs access to the npm registry or a populated cache. After installation, replay and scoring work offline. To choose a different port, use `npm run dev -- -p 3100`.

The workbench opens at the end of **scRNA-seq Batch Correction Protocol & Confounder Audit**. This is a synthetic research review with illustrative scores. No biological analysis runs in the app.

- Press **Play** to replay the trace from the beginning. Use **Prev**, **Next** or the slider to inspect a prefix. Step 7 shows the first measured gain, from 42 to 76. Step 9 reaches 88.
- Click E03 to see the donor constraint. Compare E04, the discarded alternative, with E06, the decision to stop the sweep. Select a key event in the ledger to open its diff, direct change and propagated points.
- **Log Human Edit** appends to the latest stored event, even when browsing an earlier step. **Preview** temporarily asks how the last gain would have been split had the new revisions already been included. **Show recorded** restores measured credit. Scores and historical edges never change in a preview. The next evaluation on that path makes the edit eligible for measured credit.
- The browser checks for externally appended events every 3.5 seconds while visible and idle. It preserves an earlier replay position.

## Connect a local stdio client

The client launches its own stdio process on demand. The workbench runs independently. From the project root, use `npm run --silent mcp` for the stdio transport, or configure a client with the absolute path to the TypeScript entry point. When using MCP alone on a fresh copy, first run `npm ci`.

```json
{
  "mcpServers": {
    "contribtrace": {
      "command": "node",
      "args": ["/absolute/path/to/ContribTrace/packages/mcp-server/index.ts"]
    }
  }
}
```

The session ID is `scrna-audit`. Display labels such as E09 are ordinal positions. Use actual IDs from the event list for writes. The seeded final evaluation has ID `e9`. Subsequent IDs are UUIDs.

| Tool | Behavior |
| --- | --- |
| `list_session_events` | Takes a session ID and returns the session, actors and ordered DAG. |
| `log_intervention` | Appends a non-evaluation event. Returns its event ID and line counts. |
| `record_evaluation` | Records a score from 0 to 100, optionally with a numeric rubric. Returns the event ID and delta from baseline. |
| `get_attribution_ledger` | Returns the recorded, unprojected AttributionResult for a session ID. |

For example, call `log_intervention` with the following input on the untouched seed.

```json
{
  "sessionId": "scrna-audit",
  "parentIds": ["e9"],
  "actorId": "human_2",
  "type": "human_edit",
  "summary": "Clarify source table references",
  "beforeState": "See source tables.",
  "afterState": "Identify the source table for each claim."
}
```

To record an evaluation, pass the returned event ID in `parentIds` to `record_evaluation`. Supply `sessionId`, `actorId`, `summary` and a measured `scoreAfter`. Use a real result for your own work. A score reported by the caller is accepted as supplied.

For a prune, pass only the discarded tips as parents of `branch_prune`. Reference the surviving tip and the prune event together at the merge. The store checks actor and parent IDs and appends in SQLite transactions. An event can only reference existing events in the same session.

## How credit is assigned

Heuristic DAG credit propagation (marginal delta + ancestor path weighting). Not a counterfactual causal proof.

1. Compute the signed change from the nearest scored ancestor by edge count. The first listed parent wins equal-distance ties. Fall back to baseline if no score is reachable.
2. Walk backward from evaluated work. A prune ends the discarded path. Ancestors shared with a retained branch survive. Positive checkpoint changes are allocated once each. Evaluation nodes carry zero weight. A previous scored draft can receive credit as a boundary node, while an earlier evaluation stops propagation.
3. Split flow equally among active parents and multiply it by 0.9 per edge. Add flows at shared nodes. Multiply flow by the node weight and normalize within that gain. Constraints weigh 4, edits 3.5, critiques 2.5, prunes 2 and agent drafts 1.
4. Sum positive points by actor. The three highest-credit events become links. Allocate percentage tenths by largest remainder to total 100.0% when there are eligible gains. With no such gains, shares are zero. Signed regressions remain visible in the diff inspector and net gain. An evaluation with no eligible work has no recipient.

The seeded result attributes 51.1% to Dr. Maya Lin, 38.2% to Alex Rivera and 10.7% to LitSynth Agent. These shares reflect ancestry and chosen weights. A flawed draft may receive credit for being an ancestor of a correction. Pruning credit is a proxy for avoided work. No compute savings are measured. Gross positive credit may exceed net gain after a regression or independent evaluations.

## Storage and checks

The default file is `data/contribtrace.db`. Both entry points initialize it on first use and preserve subsequent edits. To try a second copy without changing the first, set `CONTRIBTRACE_DB` to the same new absolute file path for both processes. The database contains plaintext research material. Keep the server on loopback.

```sh
npm test
npm run typecheck
npm run build
npm start
```

The tests use temporary storage and include a real MCP client/server round trip. The production server uses the same default port as development. Stop the development process before starting production on that port.

The locked types and schemas live in `packages/schema`. Scoring and replay are in `packages/scorer`. The stdio adapter and store are in `packages/mcp-server`. The fixture and startup code live in `scripts`. The App Router UI and local HTTP API are in `apps/web`.

## Hosted build and verification

Run `npm run build:hosted` to produce the Worker ES module in `dist/server/index.js`. The Worker serves the bundled workbench and MCP routes. The D1 binding is named `DB`. Apply the SQL in `drizzle/` in order before serving requests. The public demo runs on Sites with the MCP capability enabled. Keep deployment IDs and credentials outside the repository.

Run `node scripts/check-remote.mjs` to exercise two real MCP clients against the demo. The test creates two temporary sandboxes, verifies that one client cannot use the other client’s new parent ID, checks that their scores differ, then terminates both sessions. Pass another Streamable HTTP URL as the first argument to test your own deployment.

The remote transport is implemented in [packages/hosted](packages/hosted). It reuses the same fixture, Zod contracts, line diff and scorer as the [local MCP server](packages/mcp-server). Local tests exercise the hosted SQL through an in-memory SQLite adapter.
