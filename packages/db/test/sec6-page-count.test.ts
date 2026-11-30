// F1 (30 Nov 2026), SEC-6: a signed-in candidate page render counts once in the per-login read limit (read:candidate:<id>:60000, 300 a minute),
// however many reads it makes (apps/candidate/lib/data.ts countOnce and candidate-route.ts sharedReadCount); an API GET still counts once per call.
// Real pages through the real data layer, real routes and the real login on the test database as app_candidate. Only Next's request context is
// stood in (next/headers gives the headers a test sets, a new object per render as Next gives one per request; server-only is empty). No network.
// Checks: 4 (integration), 5 (performance: statements of one render, counted from the call), 6 (security: forged headers, other logins, over the limit).
import pg from "pg";
import { renderToStaticMarkup as html } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { answers, seedSignupTerms } from "./better-auth-helper";
import { createTestDb, urlFor, type TestDb } from "./db";

const { state } = vi.hoisted(() => ({ state: { headers: new Headers() } }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => state.headers }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {}, after: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace() {}, refresh() {}, push() {} }), usePathname: () => "/account", redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); }, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });

// Measured 30 Nov 2026: the home page (7 own reads, each with its session lookup here, where React cache is a pass-through) 24 statements with the
// one count; on main (one count per candidateRead read, 6 of the 7; the case list has its own plumbing) it was 29. The budget is the measured figure, so a second count fails it.
const BUDGET = { homeStatements: 24 };
const secret = "trial-only-secret-trial-only-secret-32", BASE = "http://localhost:3000";
type Handler = (r: Request) => Promise<Response>;
type El = Parameters<typeof html>[0];
let db: TestDb, su: pg.Pool, AUTH: Handler, SAVED_POST: Handler, SAVED_GET: Handler;
let Layout: (p: { children: unknown }) => Promise<El>, Home: (p: object) => Promise<El>, Saved: (p: object) => Promise<El>;
let JobP: (p: { params: Promise<{ job: string }> }) => Promise<El>;

beforeAll(async () => {
  db = await createTestDb();
  su = db.pool("postgres");
  await seedSignupTerms(su);
  Object.assign(process.env, { DATABASE_URL: urlFor(db.name, "app_candidate"), DATABASE_SSL: "disable", CANDIDATE_AUTH_URL: BASE, CANDIDATE_AUTH_SECRET: secret, PORTAL_AUTH_URL: "http://localhost:3001" });
  const m = async (p: string) => import(p);
  AUTH = (await m("../../../apps/candidate/app/api/auth/candidate/[...all]/route")).POST;
  ({ POST: SAVED_POST, GET: SAVED_GET } = await m("../../../apps/candidate/app/api/candidate/saved/route"));
  Layout = (await m("../../../apps/candidate/app/account/layout")).default;
  Home = (await m("../../../apps/candidate/app/account/page")).default;
  Saved = (await m("../../../apps/candidate/app/account/saved/page")).default;
  JobP = (await m("../../../apps/candidate/app/jobs/[job]/page")).default;
});
afterAll(async () => {
  const { getPool } = await import("../src");
  await getPool().end();
  await db.drop();
});

let n = 0;
const ip = () => `10.9.${++n & 255}.30`;
const jsonH = { "content-type": "application/json", origin: BASE };
async function member(tag: string) {
  const email = `fake.f1.${tag}${++n}${Date.now().toString(36)}@example.test`, password = "Fake-password-12345";
  expect((await AUTH(new Request(`${BASE}/api/auth/candidate/sign-up/email`, { method: "POST", headers: { ...jsonH, "x-vercel-forwarded-for": ip() }, body: JSON.stringify({ email, password, name: "Fake F1", ...answers }) }))).status).toBe(200);
  await su.query("update candidate_user set email_verified = true where email = $1", [email]);
  const r = await AUTH(new Request(`${BASE}/api/auth/candidate/sign-in/email`, { method: "POST", headers: { ...jsonH, "x-vercel-forwarded-for": ip() }, body: JSON.stringify({ email, password }) }));
  expect(r.status).toBe(200);
  return { cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), id: (await su.query("select id from candidate_user where email = $1", [email])).rows[0].id as string };
}
/** One render, as one Next request: a new headers object, as Next gives each request its own. */
const render = async (cookie: string, page: () => Promise<El>, extra: Record<string, string> = {}) => {
  state.headers = new Headers({ cookie, "x-vercel-forwarded-for": ip(), ...extra });
  return html(await page());
};
const key = (id: string) => `read:candidate:${id}:60000`;
const reads = async (id: string) => Number((await su.query("select count from candidate_rate_limit where key = $1", [key(id)])).rows[0]?.count ?? 0);
const apiGet = (cookie: string, extra: Record<string, string> = {}) => SAVED_GET(new Request(`${BASE}/api/candidate/saved`, { headers: { cookie, "x-vercel-forwarded-for": ip(), ...extra } }));
async function counted<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const q = pg.Client.prototype.query;
  let c = 0;
  pg.Client.prototype.query = function (this: pg.Client, ...a: unknown[]) { c++; return (q as (...x: unknown[]) => unknown).apply(this, a); } as typeof q;
  try { return [await fn(), c]; } finally { pg.Client.prototype.query = q; }
}

let A: Awaited<ReturnType<typeof member>>, B: Awaited<ReturnType<typeof member>>, jobSeg: string, jobId: string;
describe("SEC-6: one read count per signed-in page render", () => {
  beforeAll(async () => {
    [A, B] = [await member("a"), await member("b")];
    const org = (await su.query("insert into organisation(slug, display_name, kind, status) values ('fake-f1-org', 'Fake F1 Org', 'employer', 'verified') returning id")).rows[0].id;
    const src = (await su.query("insert into job_source(kind, board) values ('portal', 'fake-f1') returning id")).rows[0].id;
    const job = jobId = (await su.query(
      `insert into job(organisation_id, source, job_source_id, title, employer_name, county, sector, occupation_code, permit_type, badge, quota_full, status, closes_at, own_page_url, search_vector, salary_low, salary_high)
       values ($1, 'admin_manual', $2, 'Fake F1 Nurse', 'Fake F1 Employer', 'Cork', 'health', '2231', 'critical_skills', 'critical_skills_eligible', false, 'live', now() + interval '20 days', 'https://example.test/a', to_tsvector('english','nurse'), 41000, 45000)
       returning id::text`, [org, src])).rows[0].id as string;
    expect((await SAVED_POST(new Request(`${BASE}/api/candidate/saved`, { method: "POST", headers: { ...jsonH, cookie: A.cookie, "x-vercel-forwarded-for": ip() }, body: JSON.stringify({ jobId: job }) }))).status).toBe(200);
    const { jobPath } = await import("../../../apps/candidate/lib/paths");
    jobSeg = jobPath({ id: job, title: "Fake F1 Nurse", county: "Cork" }).slice("/jobs/".length);
  });

  // CP1 (30 Nov 2026): the job page is cached (revalidate 300) and reads nothing of the candidate, so a render adds 0; its own parts come from the
  // candidate APIs in the browser, which count once per call.
  it("one render adds exactly 1, however many reads it makes: the layout (5 own reads), the account home (7); the cached job page adds 0", async () => {
    for (const [name, page] of [["layout", () => Layout({ children: "BODY" })], ["home", () => Home({ searchParams: Promise.resolve({}) })]] as const) {
      const before = await reads(A.id);
      const out = await render(A.cookie, page);
      expect(out, name).not.toContain("Too many requests");
      expect(await reads(A.id), name).toBe(before + 1);
    }
    const b = await reads(A.id);
    await render(A.cookie, () => JobP({ params: Promise.resolve({ job: jobSeg }) }));
    expect(await reads(A.id), "job").toBe(b);
    expect(await reads(B.id)).toBe(0); // another login's row is never touched
  });

  it("a second render in the same minute counts again (per request, not per instance)", async () => {
    const before = await reads(A.id);
    await render(A.cookie, () => Home({ searchParams: Promise.resolve({}) }));
    await render(A.cookie, () => Home({ searchParams: Promise.resolve({}) }));
    expect(await reads(A.id)).toBe(before + 2);
  });

  it("an API GET still counts once per call, whatever its headers say (the page marker cannot be sent from outside)", async () => {
    const before = await reads(A.id);
    for (const extra of [{}, { "x-page-render": "1", rsc: "1", "next-router-state-tree": "%5B%5D" }] as Record<string, string>[]) expect((await apiGet(A.cookie, extra)).status).toBe(200);
    expect(await reads(A.id)).toBe(before + 2);
  });

  it("performance: the home page (7 own reads) writes one count, not 7", async () => {
    await render(A.cookie, () => Home({ searchParams: Promise.resolve({}) })); // warm
    const [, statements] = await counted(() => render(A.cookie, () => Home({ searchParams: Promise.resolve({}) })));
    console.log(`F1 home page: ${statements} statements`);
    expect(statements).toBeLessThanOrEqual(BUDGET.homeStatements);
  });

  it("over the limit: the candidateRead reads of a page answer the limit (no data), the job page says so, and an API GET answers 429", async () => {
    const C = await member("c");
    expect((await SAVED_POST(new Request(`${BASE}/api/candidate/saved`, { method: "POST", headers: { ...jsonH, cookie: C.cookie, "x-vercel-forwarded-for": ip() }, body: JSON.stringify({ jobId }) }))).status).toBe(200);
    const shown = async () => [...(await render(C.cookie, () => Layout({ children: "BODY" }))).matchAll(/data-count[^>]*>(\d+)</g)].map((m) => m[1]);
    expect(await shown()).not.toEqual([]); // control: under the limit the layout shows its counts
    await su.query("update candidate_rate_limit set count = 300, last_request = $2 where key = $1", [key(C.id), Date.now() + 60_000]);
    expect(await shown()).toEqual([]); // over it, none
    const saved = await render(C.cookie, () => Saved({ searchParams: Promise.resolve({}) }));
    expect(saved).toContain("We could not load your saved jobs");
    expect(saved).not.toContain("Fake F1 Nurse");
    expect(await render(C.cookie, () => JobP({ params: Promise.resolve({ job: jobSeg }) }))).not.toContain("Too many requests"); // CP1: cached, no limit
    const api = await apiGet(C.cookie);
    expect(api.status).toBe(429);
    expect(await api.json()).toEqual({ code: "TOO_MANY_REQUESTS" });
    expect(await reads(C.id)).toBe(303); // one per counted render (layout, saved) and one for the API call; the cached job page counts none
    expect((await apiGet(A.cookie)).status).toBe(200); // another login is not affected
  });
});
