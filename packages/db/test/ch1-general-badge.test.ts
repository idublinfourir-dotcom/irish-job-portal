// Integration: migration 0084 (CH1, 8 Dec 2026) on the real test database. The General chef badge is allowed only on a General job, a live fetched job carries
// one of the two fetched badges, only the fetcher (and staff) may set it, and the re-read statement clears the hash of the open refused chef adverts and nothing else.
// Fake rows only, no network.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, type Role, type TestDb } from "./db";
import { fixtures } from "./fixtures";

vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });
// the re-read statement alone: the checks and functions above it are already in the test database
const BODY = /^update fetched_advert[\s\S]*?;$/m.exec(readFileSync(new URL("../migrations/0084_general_chef_badge.sql", import.meta.url), "utf8"))![0];
const PERF_MS = 3_000; // 3,000 refused adverts, about ten times the refused chef adverts JobsIreland lists; the time is printed
const PERF_BUFFERS = 40_000; // pages the statement may touch on 3,000 adverts, 2,000 of them rewritten (measured 26,196 on 8 Dec 2026: printed below)
const STAGE = "6 not on Critical Skills list";

let db: TestDb, org: number, src: string;
let su: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>, id: (p: string) => string;
type Seed = { result?: string; stage?: string; gone?: boolean; hash?: string | null };
async function seed(title: string, o: Seed = {}) {
  return (await su("insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, matcher_model, content_hash, gone_at) values ($1, $2, $3, 'Fake Hotel', $4, $5, 'rules', $6, $7) returning id",
    [src, id("ext"), title, o.result ?? "rejected", o.stage ?? STAGE, o.hash === undefined ? "a".repeat(64) : o.hash, o.gone ? new Date() : null])).rows[0].id as string;
}
const hashed = async (advert: string) => (await su("select content_hash is not null as h from fetched_advert where id = $1", [advert])).rows[0].h as boolean;
/** A fetched job row as `role` writes it. */
const fetched = (role: Role, o: { permit?: string; badge?: string | null; status?: string } = {}) =>
  db.pool(role).query(
    `insert into job(organisation_id, source, job_source_id, title, employer_name, sector, occupation_code, permit_type, status, badge, pass_route, search_vector, closes_at, own_page_url)
     values ($1, 'fetched', $2, 'Head Chef', 'Fake Hotel', 'hospitality', '5434', $3, $4, $5, 'stated_pay', to_tsvector('english', 'Head Chef'), 'infinity', 'https://jobs.example.test/c') returning id`,
    [org, src, o.permit ?? "general", o.status ?? "live", o.badge === undefined ? "general_permit_eligible" : o.badge]);

beforeAll(async () => {
  db = await createTestDb();
  const f = fixtures(db) as unknown as { id: typeof id; su: typeof su; F: { org(): Promise<number> } };
  ({ id, su } = f);
  org = await f.F.org();
  src = (await su("insert into job_source(kind, board) values ('jobsireland', 'ch1') returning id")).rows[0].id;
});
afterAll(() => db.drop());

describe("0084: the job checks and the guard", () => {
  it("the fetcher writes a live General chef job with the General badge", async () => {
    const j = (await fetched("app_fetcher")).rows[0].id;
    expect((await su("select badge, permit_type, quota_full from job where id = $1", [j])).rows[0]).toEqual({ badge: "general_permit_eligible", permit_type: "general", quota_full: false });
  });
  it.each<[string, Parameters<typeof fetched>[1], RegExp]>([
    ["the General badge on a Critical Skills job", { permit: "critical_skills" }, /job_general_badge_permit/],
    ["a live fetched General job with no badge", { badge: null }, /job_check[34]/],
    ["a closed fetched General job with no badge (a fetched job is Critical Skills unless it has the General badge)", { badge: null, status: "closed" }, /job_check3/],
    ["the Critical Skills badge on a General job", { badge: "critical_skills_eligible" }, /job_check[35]/],
    ["a badge the fetcher may not set", { badge: "sponsor_confirmed" }, /job guard: the fetcher sets only critical_skills_eligible or general_permit_eligible|job_check3/],
    ["a badge that does not exist", { badge: "general" }, /job guard|job_badge_check/],
  ])("refuses %s", async (_n, o, why) => {
    await expect(fetched("app_fetcher", o)).rejects.toThrow(why);
  });
  // the portal's refusal of the badge is a clash rule (clash.test.ts, "app_portal never sets general_permit_eligible")
  it.each<Role>(["app_candidate", "app_backup", "anon", "authenticated"])("%s cannot write a job at all", async (role) => {
    await expect(fetched(role)).rejects.toThrow(/permission denied/);
  });
});

describe("0084: which adverts lose their hash", () => {
  it.each<[string, string, boolean]>([
    ["a head chef", "Head Chef", true],
    ["chefs in capitals", "CHEFS WANTED - Sous Chef / Chef de Partie", true],
    ["a commis chef", "Commis Chef, Galway", true],
    ["a plain chef (read again, refused again)", "Chef", true],
    ["a kitchen porter", "Kitchen Porter", false],
    ["a word that only starts with chef", "Chefchaouen Tour Guide", false],
    ["an engineer", "Software Engineer", false],
  ])("%s: %s", async (_n, title, cleared) => {
    const a = await seed(title);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(!cleared);
  });
  it.each<[string, Seed]>([
    ["another stage", { stage: "8 salary below €40,904" }],
    ["a passed advert", { result: "passed", stage: "PASS (salary stated)" }],
    ["a gone advert", { gone: true }],
  ])("a chef advert with %s is not touched", async (_n, o) => {
    const a = await seed("Head Chef", o);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(true);
  });
  it("a second run touches nothing", async () => {
    const a = await seed("Sous Chef");
    expect((await db.query("postgres", BODY)).rowCount).toBeGreaterThanOrEqual(1);
    expect(await hashed(a)).toBe(false);
    expect((await db.query("postgres", BODY)).rowCount).toBe(0);
  });
  it.each<Role>(["app_candidate", "app_portal", "app_backup", "anon", "authenticated"])("%s cannot run it", async (role) => {
    const a = await seed("Head Chef");
    await expect(db.pool(role).query(BODY)).rejects.toThrow(/permission denied/);
    expect(await hashed(a)).toBe(true);
  });
  it("a hostile title only meets a fixed pattern", async () => {
    const a = await seed(`Head Chef'; drop table job; -- ${"(".repeat(300)}`);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(false);
    expect((await su("select count(*)::int n from job")).rows[0].n).toBeGreaterThan(0);
  });
});

it("performance: 3,000 refused adverts, one statement", async () => {
  await su(`insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, matcher_model, content_hash) select $1, 'perf-' || g,
      case g % 3 when 0 then 'Head Chef' when 1 then 'Kitchen Porter' else 'Commis Chef' end, 'E', 'rejected', $2, 'rules', repeat('b', 64) from generate_series(1, 3000) g`, [src, STAGE]);
  await su("analyze fetched_advert");
  await su("begin");
  const plan = (await su(`explain (analyze, buffers) ${BODY.replace(/;\s*$/, "")}`)).rows.map((r) => r["QUERY PLAN"] as string);
  await su("rollback");
  console.log(`0084 on 3,000 refused adverts:\n${plan.join("\n")}`);
  const buffers = plan.join("\n").match(/Buffers: shared hit=(\d+)(?: read=(\d+))?/);
  expect(Number(buffers![1]) + Number(buffers![2] ?? 0)).toBeLessThan(PERF_BUFFERS);
  const t = performance.now();
  const r = await db.query("postgres", BODY);
  const ms = performance.now() - t;
  console.log(`0084 on 3,000 refused adverts: ${r.rowCount} cleared, ${Math.round(ms)} ms`);
  expect(r.rowCount).toBeGreaterThanOrEqual(2000);
  expect(ms).toBeLessThan(PERF_MS);
});
