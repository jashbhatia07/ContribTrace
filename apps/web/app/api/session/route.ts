import { db, loadTrace } from "../../data";
import { intervention } from "../../../../../packages/schema/index.ts";

export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(loadTrace(), { headers: { "Cache-Control": "no-store" } });
}
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (
    (origin && new URL(origin).host !== request.headers.get("host")) ||
    !request.headers.get("content-type")?.startsWith("application/json")
  ) {
    return Response.json({ error: "Only same-origin JSON requests are accepted." }, { status: 403 });
  }
  try {
    const parsed = intervention
      .extend({ summary: intervention.shape.summary.max(160) })
      .parse(await request.json());
    const trace = loadTrace();
    if (
      parsed.sessionId !== trace.session.id ||
      parsed.type !== "human_edit" ||
      !trace.actors.some((a) => a.role === "human" && a.id === parsed.actorId) ||
      parsed.parentIds.length !== 1
    )
      throw Error("Invalid human edit");
    const { eventId } = db().log(parsed);
    return Response.json({ eventId, trace: loadTrace() }, { status: 201 });
  } catch {
    return Response.json(
      { error: "Check the contributor, summary and parent event, then try again." },
      { status: 400 },
    );
  }
}
