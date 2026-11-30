import { candidateSettings } from "@portal/auth";
import { checkJobId, clientAddress, withinRate } from "@portal/db";
import { countView } from "../../../../lib/data";

// One view of a live job today (S12): { jobId }, sent once by the job page in the browser (CP1: the page is cached, so the server no longer counts it).
// Order: Origin, body cap, JSON, id check, then the rate count and the view, so a bad request runs no statement. A closed, hidden, under-review or
// unknown job counts nothing and gets the same answer as a counted one, so the route cannot tell which jobs exist. Open to visitors; no session read.
const VIEW_RATE = { windowMs: 60_000, max: 60 }; // per client address, as the visitor's read limit
const MAX_BODY = 200; // characters; { "jobId": "<18 digits>" } is 30
const no = (status: number, code: string) => Response.json({ code }, { status });

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(candidateSettings(process.env).baseURL).origin) return no(403, "BAD_ORIGIN");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return no(413, "BODY_TOO_LARGE");
  const raw = await request.text();
  if (raw.length > MAX_BODY) return no(413, "BODY_TOO_LARGE");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return no(400, "BAD_REQUEST"); }
  const body = checkJobId(parsed);
  if (!body) return no(400, "BAD_REQUEST");
  if (!(await withinRate("candidate_rate_limit", `view:ip:${clientAddress(request.headers)}`, VIEW_RATE))) return no(429, "TOO_MANY_REQUESTS");
  await countView(body.jobId);
  return Response.json({ ok: true });
}
