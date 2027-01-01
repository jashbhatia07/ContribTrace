# Recorded scorer session

On 1 Jan 2027, Jash requested a sensitivity analysis that varied the scorer's hardcoded decay. Codex added the zero-decay regression check, ran it against the original scorer, implemented configurable decay, and reran the same check. The replay summarizes that actual run. Its code and output excerpts are limited to the public repository and selected test.

Run the verification from the root:

```sh
node --test --test-name-pattern='scoring accepts zero decay' packages/scorer/score.test.ts
```

The focused baseline run returned 25.15625 propagated points for event `b`, against an expected value of 0. After the change it passed. The test also checks that default scoring is unchanged after the configured call. The workbench records the observed binary pass rate, so those checkpoints are 0 and 100. This run verifies one behavior of the scorer.

The archive is immutable in the demo. The existing mutable `scrna-audit` sandbox starts with the illustrative research trace and retains the four-tool contract.
