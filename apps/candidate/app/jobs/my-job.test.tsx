// Unit (CP1): the cached job page's client pieces with a fake fetch, no network and no database. What the browser asks (the view once for everyone, the
// candidate routes only with the hint cookie), how their answers become the reader's state, and the S20 state of the 404 page from the saved-job answer.
// The fetch effects themselves need a DOM, which the repo's tests do not have; the functions they call are tested here (as marks.test.tsx does).
import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MyJobFromApi, SaveButton, myJob, sendView } from "./client";
import { ClosedJob } from "./closed";
import { SavedJobGone, goneOf, jobOfPath } from "./[job]/gone";

type Call = { url: string; init?: RequestInit };
const fake = (answers: Record<string, [number, unknown] | Error>) => {
  const calls: Call[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const a = answers[url.split("?")[0]!] ?? [404, { code: "NOT_FOUND" }];
    if (a instanceof Error) throw a;
    return new Response(JSON.stringify(a[1]), { status: a[0], headers: { "content-type": "application/json" } });
  };
  return { f, calls };
};
const PROMPTS = { prompts: [{ clickId: "8", jobId: "8", title: "Other", employerName: "B", county: null }, { clickId: "501", jobId: "7", title: "Staff Nurse", employerName: "Example Care Ltd", county: "Cork" }] };
const ALL = { "/api/candidate/job": [200, { job: { saved: true, stage: "applied", live: true } }], "/api/candidate/profile": [200, { profile: { degreeBox: "none" } }], "/api/candidate/did-you-apply": [200, PROMPTS] } as Record<string, [number, unknown]>;

describe("the view count", () => {
  it("is one same-origin POST of the job id, kept alive, and a failure is swallowed", async () => {
    const { f, calls } = fake({ "/api/job/view": [200, { ok: true }] });
    await sendView("7", f);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("/api/job/view");
    expect(calls[0]!.init).toMatchObject({ method: "POST", credentials: "same-origin", keepalive: true, body: '{"jobId":"7"}', headers: { "content-type": "application/json" } });
    await expect(sendView("7", fake({ "/api/job/view": new Error("offline") }).f)).resolves.toBeUndefined();
  });
});

describe("the reader's own state (MyJob)", () => {
  it("security: a visitor (no exact cand_in=1) makes no request at all", async () => {
    for (const cookie of ["", "cand_in=0", "xcand_in=1", "cand_in=10", "candidate.session_token=abc"]) {
      const { f, calls } = fake(ALL);
      expect(await myJob("7", true, cookie, f), cookie).toBeNull();
      expect(calls, cookie).toEqual([]);
    }
  });
  it("with the hint: saved, stage, the profile's degree and this job's prompt, from the three routes (the profile only for a Critical Skills job)", async () => {
    let { f, calls } = fake(ALL);
    expect(await myJob("7", true, "a=b; cand_in=1", f)).toEqual({ signedIn: true, saved: true, stage: "applied", degree: "none", prompt: { clickId: "501", title: "Staff Nurse", employerName: "Example Care Ltd", county: "Cork" } });
    expect(calls.map((c) => c.url).sort()).toEqual(["/api/candidate/did-you-apply", "/api/candidate/job?id=7", "/api/candidate/profile"]);
    expect(calls.every((c) => c.init?.credentials === "same-origin" && !c.init?.method)).toBe(true);
    ({ f, calls } = fake(ALL));
    expect((await myJob("7", false, "cand_in=1", f))?.degree).toBeNull();
    expect(calls.map((c) => c.url)).not.toContain("/api/candidate/profile");
  });
  it("a job neither saved nor tracked (404) is signed in with nothing of it; a hint left from an ended session (401) is a visitor; a refusal or failure keeps the switch", async () => {
    expect(await myJob("7", false, "cand_in=1", fake({ ...ALL, "/api/candidate/job": [404, { code: "JOB_NOT_FOUND" }], "/api/candidate/did-you-apply": [200, { prompts: [] }] }).f))
      .toEqual({ signedIn: true, saved: false, stage: null, degree: null, prompt: null });
    expect(await myJob("7", true, "cand_in=1", fake({ "/api/candidate/job": [401, { code: "NO_SESSION" }] }).f)).toEqual({ signedIn: false, saved: false, stage: null, degree: null, prompt: null });
    for (const a of [[429, { code: "TOO_MANY_REQUESTS" }], [500, null], new Error("offline")] as ([number, unknown] | Error)[])
      expect(await myJob("7", true, "cand_in=1", fake({ ...ALL, "/api/candidate/job": a }).f)).toBeNull();
  });
  it("hostile input: an id is sent encoded, and a malformed answer gives no mark, stage, degree or prompt", async () => {
    const { f, calls } = fake({});
    await myJob("1&x=2#", false, "cand_in=1", f);
    expect(calls[0]!.url).toBe("/api/candidate/job?id=1%26x%3D2%23");
    for (const prompts of [{ prompts: "x" }, { prompts: [null, 7] }, "<script>"])
      expect(await myJob("7", true, "cand_in=1", fake({ "/api/candidate/job": [200, { job: { saved: "yes" } }], "/api/candidate/profile": [200, "<script>"], "/api/candidate/did-you-apply": [200, prompts] }).f))
        .toEqual({ signedIn: true, saved: false, stage: null, degree: null, prompt: null });
  });
  it("the server render of the page piece holds no mark and makes no request", () => {
    expect(html(<MyJobFromApi jobId="7" degree><SaveButton jobId="7" title="A" saved={false} /></MyJobFromApi>)).toBe(html(<SaveButton jobId="7" title="A" saved={false} />));
  });
});

describe("S20 on the 404 page (SavedJobGone)", () => {
  it("reads a job id only from a job page address", () => {
    for (const [p, id] of [["/jobs/staff-nurse-cork-42", "42"], ["/jobs/42/", "42"], ["/jobs/x-9", "9"]] as const) expect(jobOfPath(p), p).toBe(id);
    for (const p of [null, "", "/jobs", "/jobs/abc", "/companies/x-42", "/jobs/a/b-42", "/jobs/" + "9".repeat(19), "/x/jobs/1"]) expect(jobOfPath(p), String(p)).toBeNull();
  });
  it("takes the S20 state only from a job of the candidate's own that is not live, and words it with the similar jobs", () => {
    const similar = [{ jobId: "3", title: "Care Assistant", employerName: "B" }];
    const g = goneOf({ job: { live: false, reason: "hidden_after_report", title: "Staff Nurse", employerName: "Example Care Ltd" }, similar });
    expect(g).toEqual({ reason: "hidden_after_report", title: "Staff Nurse", employerName: "Example Care Ltd", similar });
    const h = html(<ClosedJob reason={g!.reason} title={g!.title} employerName={g!.employerName} similar={[]} signedIn />);
    expect(h).toContain("Hidden for now");
    expect(h).not.toContain("data-join");
    for (const b of [null, "x", {}, { job: { live: true, title: "T" } }, { job: { live: "false", title: "T" } }, { job: { live: false, title: 7 } }, { code: "JOB_NOT_FOUND" }]) expect(goneOf(b), JSON.stringify(b)).toBeNull();
    expect(goneOf({ job: { live: false, title: "T" }, similar: "x" })?.similar).toEqual([]);
  });
  it("the server render is the 404 block itself", () => {
    expect(html(<SavedJobGone><p>404 block</p></SavedJobGone>)).toBe("<p>404 block</p>");
  });
});
