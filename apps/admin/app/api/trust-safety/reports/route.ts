// Trust and safety reports queue (#91, #214 c). GET lists the open reports or shows one (?id=); POST hides the job, clears or upholds (which opens
// a case). Every call needs a signed-in staff member; the trust_and_safety role check is inside each database call.
import { staffSettings } from "@portal/auth";
import { clearReport, getPool, getReport, hideReportedJob, listReports, upholdReport } from "@portal/db";
import { checkOrigin } from "../../../../lib/account-review";
import { refusal } from "../../../../lib/refusal";
import { readQuery } from "../../../../lib/admin-api";
import { requireStaff } from "../../../../lib/staff";
import { checkLength, parseBody, REPORT_ACTIONS } from "../../../../lib/trust-safety";
import { clearJobPages } from "@portal/db/revalidate";
import { after } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const staff = await requireStaff(request.headers);
    const q = readQuery(request.url, ["id", "after"]);
    const id = q.id ?? null;
    if (id !== null) {
      const found = await getReport(getPool(), staff, id);
      return found ? Response.json({ item: found }) : Response.json({ error: "not_found" }, { status: 404 });
    }
    return Response.json(await listReports(getPool(), staff, { after: q.after }));
  } catch (e) {
    return refusal(e, "reports");
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request.headers.get("origin"), new URL(staffSettings(process.env).baseURL).origin);
    checkLength(request.headers.get("content-length"));
    const staff = await requireStaff(request.headers);
    const b = parseBody(await request.text(), REPORT_ACTIONS);
    const db = getPool();
    const id = b.reportId as string;
    // CP1 (#91: hidden "at once"): a hide, a clear that brought a job back, and an uphold (it closes the hidden job; an instant ban hides them all) clear the cached job pages
    if (b.action === "hide") { await hideReportedJob(db, staff, id); clearJobPages(after); }
    else if (b.action === "clear") { if (await clearReport(db, staff, id)) clearJobPages(after); }
    else {
      const input = { caseKind: b.caseKind as string, reasonCode: b.reasonCode as string, noticeSummary: b.noticeSummary as string | undefined };
      const r = await upholdReport(db, staff, id, input);
      clearJobPages(after);
      return Response.json({ ok: true, ...r });
    }
    return Response.json({ ok: true });
  } catch (e) {
    return refusal(e, "reports");
  }
}
