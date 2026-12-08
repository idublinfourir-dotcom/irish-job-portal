// CH1 B2 candidate side: a live General chef job (badge general_permit_eligible, permit_type general) on the real test database as app_candidate, through the real
// page functions and the real data layer: its job page, the search list and the occupation page of chefs (5434). Only Next's request context is stood in. No network. Fake data only.
// Needs migration 0084 (the General badge in job_badge_check), on main since PR #128. CH2: a care job and an HGV driver job on the same badge.
import pg from "pg";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedSignupTerms } from "./better-auth-helper";
import { createTestDb, urlFor, type TestDb } from "./db";

const { state } = vi.hoisted(() => ({ state: { headers: new Headers() } }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => state.headers }));
vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });

type Element = Parameters<typeof renderToStaticMarkup>[0];
type Sp = Record<string, string | string[] | undefined>;
type PageFn = (p: { params?: Promise<Record<string, string>>; searchParams?: Promise<Sp> }) => Promise<Element>;
let db: TestDb, su: pg.Pool;
let JobP: PageFn, Search: PageFn, Occ: PageFn;
let seg: string, careSeg: string, tradeSeg: string;

const render = async (page: PageFn, p: { params?: Record<string, string>; searchParams?: Sp }) => {
  state.headers = new Headers({ "x-vercel-forwarded-for": "203.0.113.77" });
  return renderToStaticMarkup(await page({ ...(p.params && { params: Promise.resolve(p.params) }), ...(p.searchParams && { searchParams: Promise.resolve(p.searchParams) }) }));
};

beforeAll(async () => {
  db = await createTestDb();
  su = db.pool("postgres");
  await seedSignupTerms(su);
  Object.assign(process.env, { DATABASE_URL: urlFor(db.name, "app_candidate"), DATABASE_SSL: "disable", CANDIDATE_AUTH_URL: "http://localhost:3000", CANDIDATE_AUTH_SECRET: "trial-only-secret-trial-only-secret-32" });
  const pages: string[] = ["../../../apps/candidate/app/jobs/[job]/page", "../../../apps/candidate/app/jobs/page", "../../../apps/candidate/app/occupations/[slug]/page"];
  JobP = (await import(pages[0]!)).default as PageFn;
  Search = (await import(pages[1]!)).default as PageFn;
  Occ = (await import(pages[2]!)).default as PageFn;
  const paths = await import("../../../apps/candidate/lib/paths");
  const org = (await su.query("insert into organisation(slug, display_name, kind, status) values ('ch1-org', 'Ch1 Hotel', 'employer', 'verified') returning id")).rows[0];
  const src = (await su.query("insert into job_source(kind, board) values ('portal', 'ch1-board') returning id")).rows[0].id;
  const add = async (title: string, badge: string, permit: string, code = "5434") => (await su.query(
    `insert into job(organisation_id, source, job_source_id, title, employer_name, county, sector, occupation_code, permit_type, badge, salary_low, salary_high, quota_full, status, closes_at, own_page_url, search_vector)
     values ($1, 'admin_manual', $2, $3, 'Ch1 Hotel', 'Cork', 'hospitality', $6, $4, $5, 40000, 40000, false, 'live', now() + interval '20 days', 'https://example.test/apply', to_tsvector('english','chef')) returning id::text`,
    [org.id, src, title, permit, badge, code])).rows[0].id as string;
  const id = await add("Head Chef", "general_permit_eligible", "general");
  seg = paths.jobPath({ id, title: "Head Chef", county: "Cork" }).slice("/jobs/".length);
  await add("Sous Chef <script>alert(1)</script>", "general_permit_eligible", "general");
  // CH2: a care worker (6145) and an HGV driver (8211) on the same General badge
  careSeg = paths.jobPath({ id: await add("Health Care Assistant", "general_permit_eligible", "general", "6145"), title: "Health Care Assistant", county: "Cork" }).slice("/jobs/".length);
  tradeSeg = paths.jobPath({ id: await add("HGV Driver", "general_permit_eligible", "general", "8211"), title: "HGV Driver", county: "Cork" }).slice("/jobs/".length);
});
afterAll(async () => {
  const { getPool } = await import("../src");
  await getPool().end();
  await db.drop();
});

describe("a General chef job on the candidate site", () => {
  it("the job page says General permit eligible, with the chef conditions and no Critical Skills line", async () => {
    const h = await render(JobP, { params: { job: seg } });
    for (const t of ["General permit eligible", "at least 5 years&#x27; experience as an executive, head or sous chef", "Not for fast food outlets", "labour market test"]) expect(h).toContain(t);
    for (const t of ["Critical Skills eligible", "Critical Skills permit needs", "Recent graduates"]) expect(h).not.toContain(t);
  });
  it("the default search lists it with the General badge", async () => {
    const h = await render(Search, { searchParams: {} });
    expect(h).toContain("General permit eligible");
    expect(h).not.toContain("<script>alert(1)</script>"); // the hostile title is escaped
    expect(h).toContain("&lt;script&gt;");
  });
  it("the occupation page of chefs states the exception, so it does not contradict the job", async () => {
    const { occupationSlug } = await import("../../../apps/candidate/lib/occupations");
    const h = await render(Occ, { params: { slug: occupationSlug("5434")! } });
    expect(h).toContain("On the Ineligible list, with an exception");
    expect(h).toContain("General permit eligible");
  });
});

describe("General care and trade jobs on the candidate site (CH2)", () => {
  it("a care job page gives the care conditions and no chef or Critical Skills line", async () => {
    const h = await render(JobP, { params: { job: careSeg } });
    for (const t of ["General permit eligible", "QQI Level 5", "Not for work in a private household.", "labour market test"]) expect(h).toContain(t);
    for (const t of ["Critical Skills eligible", "Critical Skills permit needs", "Not for fast food outlets", "driving licence"]) expect(h).not.toContain(t);
  });
  it("an HGV driver job page gives the licence DETE requires and no care or chef line", async () => {
    const h = await render(JobP, { params: { job: tradeSeg } });
    for (const t of ["General permit eligible", "You need a category C+E or C1E driving licence.", "labour market test"]) expect(h).toContain(t);
    for (const t of ["Critical Skills eligible", "Critical Skills permit needs", "private household", "Not for fast food outlets"]) expect(h).not.toContain(t);
  });
});
