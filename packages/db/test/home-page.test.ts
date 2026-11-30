// Step 16 P6: the home page's server code on the test database as app_candidate: its reads (apps/candidate/app/_home/load.ts through lib/data.ts), the
// page function and generateMetadata, with the real candidate login. Only Next's request context is stood in (next/headers, server-only); no network. Fake data only.
// Budget (measured 23 November 2026, printed line): one home load for a visitor is BUDGET.statements statements warm and under BUDGET.medianMs ms.
// CP1 (30 Nov 2026): the home page is cached (revalidate 300) and reads as a visitor through lib/cached.ts: no searchParams (the sector chips link to
// /jobs?sector=), no session, no read count. Its byte-equal proof for every cookie is in step16-w3-pages.test.ts (the cached-page safety block).
import pg from "pg";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { VISITOR_JOBS, VISITOR_READ_RATES } from "../src/public-read";
import { COUNTIES as DB_COUNTIES } from "../src/search";
import { answers, seedSignupTerms } from "./better-auth-helper";
import { createTestDb, urlFor, type TestDb } from "./db";

const { state } = vi.hoisted(() => ({ state: { headers: new Headers() } }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => state.headers }));

const BUDGET = { statements: 7, medianMs: 30 }; // measured 30 Nov 2026 (CP1, cached reads): 5 statements, no rate count or session (it was 17 per request on 23 Nov)
vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });
const secret = "trial-only-secret-trial-only-secret-32";
const BASE = "http://localhost:3000";
let db: TestDb, su: pg.Pool, AUTH: (r: Request) => Promise<Response>, H: typeof import("../../../apps/candidate/app/_home/load"), P: HomePage;
// The page is a .tsx file and this package has no JSX setting, so its path is held in a variable (the type checker does not follow it) and typed by hand.
type HomePage = { revalidate?: number; default: (p?: unknown) => Promise<import("react").ReactElement>; generateMetadata: () => { title: string; description: string; alternates?: { canonical?: unknown }; [k: string]: unknown } }; // never import "next" root types here: they make NODE_ENV required on every ProcessEnv
let C: typeof import("../../../apps/candidate/app/_home/counties");

beforeAll(async () => {
  db = await createTestDb();
  su = db.pool("postgres");
  await seedSignupTerms(su);
  Object.assign(process.env, { DATABASE_URL: urlFor(db.name, "app_candidate"), DATABASE_SSL: "disable", CANDIDATE_AUTH_URL: BASE, CANDIDATE_AUTH_SECRET: secret });
  ({ POST: AUTH } = await import("../../../apps/candidate/app/api/auth/candidate/[...all]/route"));
  H = await import("../../../apps/candidate/app/_home/load");
  const pageFile: string = "../../../apps/candidate/app/page";
  P = (await import(pageFile)) as HomePage;
  C = await import("../../../apps/candidate/app/_home/counties");
  await su.query(`insert into content_page(kind, slug, title, body, status, published_at, source_url, checked_on) values
    ('guide', 'fake-guide', 'Fake guide', 'Guide body', 'published', now(), 'https://enterprise.gov.ie/', '2026-11-01'),
    ('guide', 'draft-guide', 'Draft guide', 'x', 'draft', null, null, null),
    ('update', 'fake-update', 'Fake update', 'Update body', 'published', now(), 'https://enterprise.gov.ie/', '2026-11-02')`);
  const org = (await su.query("insert into organisation(slug, display_name, kind, status) values ('fake-home-org', 'Fake Org', 'employer', 'verified') returning id")).rows[0];
  const src = (await su.query("insert into job_source(kind, board) values ('portal', 'fake-board') returning id")).rows[0].id;
  const insert = async (sector: string, status: string, n: number) => {
    for (let i = 0; i < n; i++) {
      await su.query(
        `insert into job(organisation_id, source, job_source_id, title, employer_name, sector, occupation_code, permit_type, badge, quota_full, status, closes_at, own_page_url, search_vector)
         values ($1, 'admin_manual', $2, $3, 'Fake Employer', $4, '1122', 'critical_skills', 'critical_skills_eligible', false, $5, now() + interval '20 days', 'https://example.test/a', to_tsvector('english','cook'))`,
        [org.id, src, `Fake Cook ${sector} ${i}`, sector, status]);
    }
  };
  await insert("IT", "live", 5);
  await insert("health", "live", 4);
  await insert("care", "draft", 2); // a draft is not counted or shown
});
afterAll(async () => {
  const { getPool } = await import("../src");
  await getPool().end();
  await db.drop();
});

let n = 0;
const freshIp = () => `203.0.113.${(++n % 240) + 10}.${n}`;
const as = <T>(cookie: string | undefined, fn: () => Promise<T>, ip = freshIp()): Promise<T> => {
  state.headers = new Headers({ ...(cookie ? { cookie } : {}), "x-vercel-forwarded-for": ip });
  return fn();
};
async function login() {
  const email = `fake.home${++n}${Date.now().toString(36)}@example.test`, password = "Fake-password-12345";
  const h = { "content-type": "application/json", origin: BASE, "x-vercel-forwarded-for": `198.51.100.${(n % 200) + 10}` };
  expect((await AUTH(new Request(`${BASE}/api/auth/candidate/sign-up/email`, { method: "POST", headers: h, body: JSON.stringify({ email, password, name: "Fake Home", ...answers }) }))).status).toBe(200);
  await su.query("update candidate_user set email_verified=true where email=$1", [email]);
  const r = await AUTH(new Request(`${BASE}/api/auth/candidate/sign-in/email`, { method: "POST", headers: h, body: JSON.stringify({ email, password }) }));
  expect(r.status).toBe(200);
  return r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}
async function counted<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const q = pg.Client.prototype.query;
  let c = 0;
  pg.Client.prototype.query = function (this: pg.Client, ...a: unknown[]) { c++; return (q as (...x: unknown[]) => unknown).apply(this, a); } as typeof q;
  try { return [await fn(), c]; } finally { pg.Client.prototype.query = q; }
}
const page = async () => renderToStaticMarkup(await P.default({ get searchParams(): never { throw new Error("searchParams read by the cached home page"); } }));
const articles = (h: string) => (h.match(/data-job-card/g) ?? []).length; // job cards (not the guide and update cards)

describe("home page reads", () => {
  it("a visitor gets the live jobs capped at 6 with the sign-in flag and count, the sectors with live counts, the minimums, guides and updates", async () => {
    const d = await as(undefined, () => H.loadHome());
    expect(d.jobs.ok && d.jobs.data.jobs.length).toBe(VISITOR_JOBS);
    expect(d.jobs.ok && d.jobs.data.signInForMore).toBe(true);
    expect(d.jobs.ok && d.jobs.data.count?.n).toBe(9);
    expect(d.sectors.ok && d.sectors.data.find((s) => s.sector === "IT")?.jobs).toBe(5);
    expect(d.sectors.ok && d.sectors.data.find((s) => s.sector === "care")?.jobs).toBe(0);
    expect(d.minimums.ok && d.minimums.data.rulesCheckedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(d.guides.ok && d.guides.data.map((g) => g.slug)).toEqual(["fake-guide"]); // the draft is not served
    expect(d.updates.ok && d.updates.data.map((u) => u.slug)).toEqual(["fake-update"]);
  });
  it("CP1: a signed-in candidate gets the visitor's read (the page is one cached copy; the sign-in box is hidden by the hint switch)", async () => {
    const cookie = await login();
    expect(await as(cookie, () => H.loadHome())).toEqual(await as(undefined, () => H.loadHome()));
  });
});

describe("home page, no searchParams (CP1)", () => {
  it("the page reads no searchParams (a read throws here) and is kept 300 s; its sector chips go to the job search", async () => {
    expect(P.revalidate).toBe(300);
    const h = await as(undefined, () => page());
    expect(h).toContain("<h1");
    expect(articles(h)).toBe(6);
    const chips = /<nav aria-label="Jobs by sector".*?<\/nav>/s.exec(h)![0];
    expect(chips).toContain('href="/jobs?sector=IT"');
    expect(chips).toContain('href="/jobs?sector=health"');
    expect(chips).not.toContain("sector=care"); // drafts only: no live job, no chip
    expect(h).not.toMatch(/href="\/\?sector=|role="tab"|aria-selected/);
  });
});

describe("home page output", () => {
  it("renders the page function: one H1, at most 6 job cards, a sign-in box, and no field a visitor must not see", async () => {
    const h = await as(undefined, () => page());
    expect(h.match(/<h1/g)).toHaveLength(1);
    expect(articles(h)).toBe(6); // the newest 6 of the 9 live jobs
    expect(h).toContain("Fake Cook");
    expect(h).not.toContain("Fake Cook care");
    expect(h).not.toMatch(/weeklyHours|searchVector|closeReason|claimsRemoved|own_page_url|example\.test/);
    expect(h).toContain("/guides/fake-guide");
    expect(h).not.toContain("draft-guide");
    const all = await as(undefined, () => page());
    expect(all).toContain("data-sign-in-for-more");
    expect(all).toContain("There are 9 live jobs");
  });
  it("sets its metadata", () => {
    const m = P.generateMetadata();
    expect(m.description!.length).toBeGreaterThanOrEqual(120);
    expect(m.description!.length).toBeLessThanOrEqual(160);
    expect(String(m.title).replace(/ \| .*$/, "").length).toBeLessThanOrEqual(60);
    expect(m.alternates?.canonical).toBe(`${BASE}/`); // a sector tab (?sector=) is this same address
  });
  it("the county list of the search form is the job list's own", () => expect([...C.COUNTIES]).toEqual([...DB_COUNTIES]));
  // F1's proof ("a render counts once", lib/data.ts countOnce) moved to step16-w3-pages.test.ts on /companies/<slug>/jobs, a page that still counts: the
  // cached home page reads as a visitor with no count, so a CDN miss costs no read-limit row and a flood from one address never sees a wait notice.
  it("CP1: counts nothing in the read limit, so one address past the visitor limit still gets the page", async () => {
    const ip = freshIp(), { max } = VISITOR_READ_RATES[0]!;
    const before = await su.query<{ n: number }>("select count(*)::int n from candidate_rate_limit");
    let h = "";
    for (let i = 0; i <= max; i++) h = await as(undefined, () => page(), ip);
    expect(h).not.toContain("Please try again in");
    expect(articles(h)).toBe(6);
    expect((await su.query<{ n: number }>("select count(*)::int n from candidate_rate_limit")).rows[0]!.n).toBe(before.rows[0]!.n);
  }, 30_000); // 61 real renders
});

describe("home page performance", () => {
  it("a visitor's load stays inside the statement and time budget", async () => {
    await as(undefined, () => H.loadHome()); // warm
    const ip = freshIp();
    const [, statements] = await counted(() => as(undefined, () => H.loadHome(), ip));
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      await as(undefined, () => H.loadHome());
      times.push(performance.now() - t);
    }
    const median = times.sort((a, b) => a - b)[2]!;
    console.log(`home page load: ${statements} statements, median ${median.toFixed(1)} ms`);
    expect(statements).toBeLessThanOrEqual(BUDGET.statements);
    expect(median).toBeLessThan(BUDGET.medianMs);
  });
});
