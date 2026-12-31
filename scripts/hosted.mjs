import { build } from "esbuild";
import fs from "node:fs";
const read = (filename) => fs.readFileSync(filename, "utf8");
const compiled = "apps/web/.next/static/";
const cssFiles = fs.readdirSync(compiled + "css").filter((f) => f.endsWith(".css"));
let css = cssFiles
  .map((file) => read(compiled + "css/" + file))
  .join("\n")
  .replace(/@font-face\{[^}]+\}/g, (rule) => (rule.includes("inter-latin-wght-normal.") ? rule : ""))
  .replace(
    /url\(\/_next\/static\/media\/([^\)]+)\)/g,
    (_, name) =>
      "url(data:font/woff2;base64," + fs.readFileSync(compiled + "media/" + name).toString("base64") + ")",
  );
const options = {
  bundle: true,
  minify: true,
  platform: "browser",
  target: "es2022",
  legalComments: "inline",
  define: { "process.env.NODE_ENV": '"production"' },
};
const result = await build({
  ...options,
  entryPoints: ["packages/hosted/browser.tsx"],
  jsx: "automatic",
  write: false,
});
const script = result.outputFiles[0].text.replaceAll("</script", "<\\/script");
const notices = [
  "@fontsource-variable/inter/LICENSE",
  "react/LICENSE",
  "react-dom/LICENSE",
  "lucide-react/LICENSE",
  "tailwindcss/LICENSE",
]
  .map((f) => read("node_modules/" + f))
  .join("\n")
  .replaceAll("-->", "");
const icon = fs.readFileSync("apps/web/app/icon.svg").toString("base64");
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'self'">
<link rel="icon" href="data:image/svg+xml;base64,${icon}"><meta name="robots" content="noindex,nofollow">
<meta name="description" content="Trace the human decisions behind an AI research project. Try four live MCP tools in an isolated sandbox.">
<title>ContribTrace · Interactive replay and MCP sandbox</title><style>${css}</style></head>
<body><div id="app"></div><script>${script}</script><!--${notices}--></body></html>`;
await build({
  ...options,
  entryPoints: ["packages/hosted/worker.ts"],
  format: "esm",
  outfile: "dist/server/index.js",
  define: { ...options.define, WORKBENCH_HTML: JSON.stringify(page) },
});
