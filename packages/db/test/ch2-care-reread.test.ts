// Integration: migration 0085 (CH2, 8 Dec 2026) on the real test database. Its re-read statement clears the hash of the open refused care worker adverts and nothing
// else; 0084's job checks already take a live fetched General care job (6145) with the General badge. Needs 0085 applied in the template (the migration folder). Fake rows only, no network.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, type Role, type TestDb } from "./db";
import { fixtures } from "./fixtures";

vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });
const BODY = /^update fetched_advert[\s\S]*?;$/m.exec(readFileSync(new URL("../migrations/0085_general_care_reread.sql", import.meta.url), "utf8"))![0];
const PERF_MS = 3_000; // 3,000 refused adverts, about ten times the care adverts JobsIreland lists; the time is printed
const PERF_BUFFERS = 40_000; // pages the statement may touch on 3,000 adverts, 2,000 of them rewritten (0084's budget on the same shape; the count is printed)
const STAGE = "6 not on Critical Skills list";

let db: TestDb, org: number, src: string;
let su: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>, id: (p: string) => string;
type Seed = { result?: string; stage?: string; gone?: boolean };
async function seed(title: string, o: Seed = {}) {
  return (await su("insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, matcher_model, content_hash, gone_at) values ($1, $2, $3, 'Fake Care Ltd', $4, $5, 'rules', $6, $7) returning id",
    [src, id("ext"), title, o.result ?? "rejected", o.stage ?? STAGE, "a".repeat(64), o.gone ? new Date() : null])).rows[0].id as string;
}
const hashed = async (advert: string) => (await su("select content_hash is not null as h from fetched_advert where id = $1", [advert])).rows[0].h as boolean;

beforeAll(async () => {
  db = await createTestDb();
  const f = fixtures(db) as unknown as { id: typeof id; su: typeof su; F: { org(): Promise<number> } };
  ({ id, su } = f);
  org = await f.F.org();
  src = (await su("insert into job_source(kind, board) values ('jobsireland', 'ch2') returning id")).rows[0].id;
});
afterAll(() => db.drop());

describe("0084's checks take a General care job", () => {
  const care = (role: Role, permit = "general", badge = "general_permit_eligible") =>
    db.pool(role).query(
      `insert into job(organisation_id, source, job_source_id, title, employer_name, sector, occupation_code, permit_type, status, badge, pass_route, search_vector, closes_at, own_page_url)
       values ($1, 'fetched', $2, 'Healthcare Assistant', 'Fake Care Ltd', 'care', '6145', $3, 'live', $4, 'stated_pay', to_tsvector('english', 'Healthcare Assistant'), 'infinity', 'https://jobs.example.test/hca') returning id`,
      [org, src, permit, badge]);
  it("the fetcher writes it live with the General badge; the badge on a Critical Skills job is refused", async () => {
    const j = (await care("app_fetcher")).rows[0].id;
    expect((await su("select badge, permit_type, quota_full from job where id = $1", [j])).rows[0]).toEqual({ badge: "general_permit_eligible", permit_type: "general", quota_full: false });
    await expect(care("app_fetcher", "critical_skills")).rejects.toThrow(/job_general_badge_permit/);
  });
  it.each<Role>(["app_candidate", "app_backup", "anon", "authenticated"])("%s cannot write it", async (role) => {
    await expect(care(role)).rejects.toThrow(/permission denied/);
  });
});

describe("0085: which adverts lose their hash", () => {
  it.each<[string, string, boolean]>([
    ["a healthcare assistant", "Healthcare Assistant", true],
    ["a health care assistant in capitals", "HEALTH CARE ASSISTANT - Cork", true],
    ["a home carer", "Healthcare Assistant (Home Carer)", true],
    ["a home support worker", "Home Support Worker - Louth", true],
    ["a care worker", "Residential Care Worker", true],
    ["a carer", "Community Carer", true],
    ["a senior care worker (read again, refused again)", "Senior Care Worker", true],
    ["a support worker (not a care title)", "Night Support Worker", false],
    ["a staff nurse", "Staff Nurse", false],
    ["a career word", "Careers Adviser", false],
    ["an engineer", "Software Engineer", false],
  ])("%s: %s", async (_n, title, cleared) => {
    const a = await seed(title);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(!cleared);
  });
  it.each<[string, Seed]>([
    ["another stage", { stage: "8 General permit: salary below €32,691" }],
    ["a passed advert", { result: "passed", stage: "PASS (General permit care, salary stated)" }],
    ["a gone advert", { gone: true }],
  ])("a care advert with %s is not touched", async (_n, o) => {
    const a = await seed("Healthcare Assistant", o);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(true);
  });
  it("a second run touches nothing", async () => {
    const a = await seed("Home Carer");
    expect((await db.query("postgres", BODY)).rowCount).toBeGreaterThanOrEqual(1);
    expect(await hashed(a)).toBe(false);
    expect((await db.query("postgres", BODY)).rowCount).toBe(0);
  });
  it.each<Role>(["app_candidate", "app_portal", "app_backup", "anon", "authenticated"])("%s cannot run it", async (role) => {
    const a = await seed("Healthcare Assistant");
    await expect(db.pool(role).query(BODY)).rejects.toThrow(/permission denied/);
    expect(await hashed(a)).toBe(true);
  });
  it("a hostile title only meets a fixed pattern", async () => {
    const a = await seed(`Healthcare Assistant'; drop table job; -- ${"(".repeat(300)}`);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(false);
    expect((await su("select count(*)::int n from job")).rows[0].n).toBeGreaterThan(0);
  });
});

it("performance: 3,000 refused adverts, one statement", async () => {
  await su(`insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, matcher_model, content_hash) select $1, 'perf-' || g,
      case g % 3 when 0 then 'Healthcare Assistant' when 1 then 'Kitchen Porter' else 'Home Carer' end, 'E', 'rejected', $2, 'rules', repeat('b', 64) from generate_series(1, 3000) g`, [src, STAGE]);
  await su("analyze fetched_advert");
  await su("begin");
  const plan = (await su(`explain (analyze, buffers) ${BODY.replace(/;\s*$/, "")}`)).rows.map((r) => r["QUERY PLAN"] as string);
  await su("rollback");
  console.log(`0085 on 3,000 refused adverts:\n${plan.join("\n")}`);
  const buffers = plan.join("\n").match(/Buffers: shared hit=(\d+)(?: read=(\d+))?/);
  expect(Number(buffers![1]) + Number(buffers![2] ?? 0)).toBeLessThan(PERF_BUFFERS);
  const t = performance.now();
  const r = await db.query("postgres", BODY);
  const ms = performance.now() - t;
  console.log(`0085 on 3,000 refused adverts: ${r.rowCount} cleared, ${Math.round(ms)} ms`);
  expect(r.rowCount).toBeGreaterThanOrEqual(2000);
  expect(ms).toBeLessThan(PERF_MS);
});
