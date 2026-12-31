import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

// Support a single startup command from a fresh source archive.
if (!existsSync("node_modules/next/dist/bin/next")) {
  execFileSync(process.execPath, [process.env.npm_execpath, "ci", "--no-fund", "--no-audit"], {
    stdio: "inherit",
  });
}
process.env.WATCHPACK_POLLING ??= "1200";
process.env.NEXT_TELEMETRY_DISABLED ??= "1";
await import("./seed.ts");
process.argv.splice(1, 1, "next", "dev", "apps/web", "--webpack", "-H", "127.0.0.1");
await import("next/dist/bin/next");
