// Integration: migration 0083 (JI2, 8 Dec 2026) on seeded rows of the real test database. It clears the advert hash of live fetched jobs whose title the two matcher
// narrowings can change (an architect, a professor or lecturer in nursing), and nothing else. Fake adverts only, no network.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, type Role, type TestDb } from "./db";
import { fixtures } from "./fixtures";

vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });
const BODY = readFileSync(new URL("../migrations/0083_ji2_reread.sql", import.meta.url), "utf8").replace(/^(set|reset) role.*$/gm, ""); // the test pools log in as postgres
const PERF_MS = 3_000; // 3,000 live jobs, about ten times live; the time is printed
const PERF_BUFFERS = 60_000; // pages the one statement may touch on 3,000 jobs and adverts (measured: printed below)

let db: TestDb, org: number, src: string;
let su: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>, id: (p: string) => string;
type Seed = { source?: string; status?: string; hash?: string | null };
/** A job with its advert row and a hash, by the advert's title. */
async function seed(title: string, o: Seed = {}) {
  const hash = o.hash === undefined ? "a".repeat(64) : o.hash;
  const advert = (await su("insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, matcher_model, content_hash) values ($1, $2, $3, 'Fake Co', 'passed', 'PASS (salary stated)', 'rules', $4) returning id", [src, id("ext"), title, hash])).rows[0].id as string;
  await su(
    `insert into job(organisation_id, source, job_source_id, fetched_advert_id, title, employer_name, sector, permit_type, status, badge, salary_low, hidden_reason, search_vector, closes_at, own_page_url)
     values ($1, $2, $3, $4, $5, 'Fake Co', 'IT', 'critical_skills', $6, case when $6 = 'live' then 'critical_skills_eligible' end, 50000, case when $6 = 'hidden' then 'admin' end, to_tsvector('english', $5), 'infinity', 'https://jobs.example.test/a')`,
    [org, o.source ?? "fetched", src, advert, title, o.status ?? "live"]);
  return advert;
}
const hashed = async (advert: string) => (await su("select content_hash is not null as h from fetched_advert where id = $1", [advert])).rows[0].h as boolean;

beforeAll(async () => {
  db = await createTestDb();
  const f = fixtures(db) as unknown as { id: typeof id; su: typeof su; F: { org(): Promise<number> } };
  ({ id, su } = f);
  org = await f.F.org();
  src = (await su("insert into job_source(kind, board) values ('fake', 'ji2') returning id")).rows[0].id;
});
afterAll(() => db.drop());

describe("0083: which adverts lose their hash", () => {
  it.each<[string, string, boolean]>([
    ["an architect", "Executive Architect", true],
    ["an architect in capitals, with a suffix", "SENIOR ARCHITECT (Buildings), Dublin", true],
    ["a software architect (re-read once, the answer stays 2135)", "Cloud Architect", true],
    ["a professor in nursing", "Professor in Cancer Nursing, Permanent, 1FTE", true],
    ["a lecturer in nursing", "Lecturer in Adult Nursing", true],
    ["a lectureship in nursing", "Lectureship in Nursing", true],
    ["a registered nurse", "Registered Nurse", false],
    ["a nurse tutor", "Nurse Tutor", false],
    ["a clinical nurse specialist", "Clinical Nurse Specialist", false],
    ["a professor outside nursing", "Professor of Physics", false],
    ["a lecturer outside nursing", "Lecturer in Law", false],
    ["architecture as a word of its own", "Architecture Technician", false],
    ["an engineer", "Software Engineer", false],
  ])("%s: %s", async (_name, title, cleared) => {
    const advert = await seed(title);
    await db.query("postgres", BODY);
    expect(await hashed(advert)).toBe(!cleared);
  });
  it.each<[string, Seed]>([
    ["a closed job", { status: "closed" }],
    ["a job in review", { status: "in_review" }],
    ["a hidden job", { status: "hidden" }],
    ["an employer's own job", { source: "employer" }],
  ])("%s is not touched", async (_name, o) => {
    const advert = await seed("Executive Architect", o);
    await db.query("postgres", BODY);
    expect(await hashed(advert)).toBe(true);
  });
  it("a second run touches nothing, and an advert with no hash stays as it is", async () => {
    const a = await seed("Executive Architect");
    const b = await seed("Executive Architect", { hash: null });
    expect((await db.query("postgres", BODY)).rowCount).toBeGreaterThanOrEqual(1);
    expect(await hashed(a)).toBe(false);
    expect((await db.query("postgres", BODY)).rowCount).toBe(0);
    expect(await hashed(b)).toBe(false);
  });
});

describe("security", () => {
  // not app_fetcher: it updates fetched_advert (hash and result) on every run, so the statement grants it nothing new
  it.each<Role>(["app_candidate", "app_portal", "app_backup", "anon", "authenticated"])("%s cannot run it", async (role) => {
    const advert = await seed("Executive Architect");
    await expect(db.pool(role).query(BODY)).rejects.toThrow(/permission denied/);
    expect(await hashed(advert)).toBe(true);
  });
  it("a hostile title only ever meets a fixed pattern: nothing from the title reaches the statement", async () => {
    const advert = await seed("Architect'; drop table job; -- \u0000".replace("\u0000", "") + "a".repeat(200));
    await db.query("postgres", BODY);
    expect(await hashed(advert)).toBe(false);
    expect((await su("select count(*)::int n from job")).rows[0].n).toBeGreaterThan(0);
  });
});

it("performance: 3,000 live fetched jobs, one statement", async () => {
  await su(`with a as (insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, matcher_model, content_hash) select $1, 'perf-' || g,
      case g % 3 when 0 then 'Executive Architect' when 1 then 'Registered Nurse' else 'Lecturer in Adult Nursing' end, 'E', 'passed', 'PASS (salary stated)', 'rules', repeat('b', 64) from generate_series(1, 3000) g returning id, title),
    j as (insert into job(organisation_id, source, job_source_id, fetched_advert_id, title, employer_name, sector, permit_type, status, badge, search_vector, closes_at, own_page_url) select $2, 'fetched', $1, a.id, a.title, 'E', 'IT', 'critical_skills', 'live', 'critical_skills_eligible', to_tsvector('english', a.title), 'infinity', 'https://jobs.example.test/p' from a returning id)
    select 1`, [src, org]);
  await su("analyze fetched_advert");
  await su("analyze job");
  const sql = BODY.trim();
  await su("begin");
  const plan = (await su(`explain (analyze, buffers) ${sql.replace(/;\s*$/, "")}`)).rows.map((r) => r["QUERY PLAN"] as string);
  await su("rollback");
  console.log(`0083 on 3,000 live jobs:\n${plan.join("\n")}`);
  const buffers = plan.join("\n").match(/Buffers: shared hit=(\d+)(?: read=(\d+))?/);
  expect(Number(buffers![1]) + Number(buffers![2] ?? 0)).toBeLessThan(PERF_BUFFERS);
  const t = performance.now();
  const r = await db.query("postgres", BODY);
  const ms = performance.now() - t;
  console.log(`0083 on 3,000 live jobs: ${r.rowCount} adverts cleared, ${Math.round(ms)} ms`);
  expect(r.rowCount).toBeGreaterThanOrEqual(2000);
  expect(ms).toBeLessThan(PERF_MS);
});
