import { rpc, type Database } from "./rpc.ts";
declare const WORKBENCH_HTML: string;
export default {
  async fetch(request: Request, env: { DB: Database }) {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp" || pathname === "/sandbox") return rpc(request, env.DB);
    if (pathname !== "/" && pathname !== "/try") return new Response("Not found", { status: 404 });
    return new Response(WORKBENCH_HTML, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
};
