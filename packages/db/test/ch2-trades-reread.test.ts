// Integration: migration 0086 (CH2, 8 Dec 2026) on the real test database. Its re-read statement clears the hash of the open refused trade adverts (stage 5 or 6)
// and nothing else; 0084's job checks already take a live fetched General trade job with the General badge. Needs 0086 applied in the template. Fake rows only, no network.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, type Role, type TestDb } from "./db";
import { fixtures } from "./fixtures";

vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });
const BODY = /^update fetched_advert[\s\S]*?;$/m.exec(readFileSync(new URL("../migrations/0086_general_trades_reread.sql", import.meta.url), "utf8"))![0];
const PERF_MS = 3_000; // 3,000 refused adverts, more than ten times the trade adverts JobsIreland lists; the time is printed
const PERF_BUFFERS = 40_000; // pages the statement may touch on 3,000 adverts, 2,000 of them rewritten (0084's and 0085's budget on the same shape; the count is printed)
const STAGE = "5 occupation not recognised";

let db: TestDb, org: number, src: string;
let su: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>, id: (p: string) => string;
type Seed = { result?: string; stage?: string; gone?: boolean };
async function seed(title: string, o: Seed = {}) {
  return (await su("insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, matcher_model, content_hash, gone_at) values ($1, $2, $3, 'Fake Trades Ltd', $4, $5, 'rules', $6, $7) returning id",
    [src, id("ext"), title, o.result ?? "rejected", o.stage ?? STAGE, "a".repeat(64), o.gone ? new Date() : null])).rows[0].id as string;
}
const hashed = async (advert: string) => (await su("select content_hash is not null as h from fetched_advert where id = $1", [advert])).rows[0].h as boolean;

beforeAll(async () => {
  db = await createTestDb();
  const f = fixtures(db) as unknown as { id: typeof id; su: typeof su; F: { org(): Promise<number> } };
  ({ id, su } = f);
  org = await f.F.org();
  src = (await su("insert into job_source(kind, board) values ('jobsireland', 'ch2-trades') returning id")).rows[0].id;
});
afterAll(() => db.drop());

describe("0084's checks take a General trade job", () => {
  const trade = (role: Role, permit = "general", badge = "general_permit_eligible") =>
    db.pool(role).query(
      `insert into job(organisation_id, source, job_source_id, title, employer_name, sector, occupation_code, permit_type, status, badge, pass_route, search_vector, closes_at, own_page_url)
       values ($1, 'fetched', $2, 'HGV Driver', 'Fake Trades Ltd', 'other', '8211', $3, 'live', $4, 'stated_pay', to_tsvector('english', 'HGV Driver'), 'infinity', 'https://jobs.example.test/hgv') returning id`,
      [org, src, permit, badge]);
  it("the fetcher writes it live with the General badge; the badge on a Critical Skills job is refused", async () => {
    const j = (await trade("app_fetcher")).rows[0].id;
    expect((await su("select badge, permit_type from job where id = $1", [j])).rows[0]).toEqual({ badge: "general_permit_eligible", permit_type: "general" });
    await expect(trade("app_fetcher", "critical_skills")).rejects.toThrow(/job_general_badge_permit/);
  });
  it.each<Role>(["app_candidate", "app_backup", "anon", "authenticated"])("%s cannot write it", async (role) => {
    await expect(trade(role)).rejects.toThrow(/permission denied/);
  });
});

describe("0086: which adverts lose their hash", () => {
  it.each<[string, boolean]>([
    ["HGV Driver", true], ["Class 1 Truck Driver", true], ["Driver HGV C+E", true], ["Articulated Lorry Driver - Cork", true], ["BUS DRIVER", true], ["Coach Driver (D licence)", true],
    ["Dairy Farm Assistant", true], ["Pig Farm Assistant", true], ["Meat Processor Operative", true], ["Meat Processing Operative", true], ["Deboner", true], ["Boner", true],
    ["Seafood Processing Operative", true], ["Steel Fixer", true], ["Steelfixer", true], ["Curtain Waller", true], ["Fencing Erector", true], ["Plastic Lining Technician", true],
    ["Fish Filleter", true], ["Horticulture Worker", true], ["Horticultural Operative", true], ["Concrete Pump Operator", true], ["CNC Operator", true], ["Machine Operator (CNC)", true],
    ["HGV Mechanic", false], ["HGV Driver Trainer", true],
    ["Van Driver", false], ["Delivery Driver", false], ["Bus Mechanic", false], ["Farm Assistant", false], ["Meat Packer", false], ["CNC Machinist", false], ["Steel Erector", false],
    ["Software Engineer", false], ["Bonera Restaurant Manager", false],
  ])("%s: %s", async (title, cleared) => {
    const a = await seed(title);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(!cleared);
  });
  it("stage 6 adverts are cleared too", async () => {
    const a = await seed("HGV Driver", { stage: "6 not on Critical Skills list" });
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(false);
  });
  it.each<[string, Seed]>([
    ["another stage", { stage: "8 General permit: salary below €36,605" }],
    ["the admin queue stage", { stage: "5 unsure occupation (admin queue)" }],
    ["a passed advert", { result: "passed", stage: "PASS (General permit trade, salary stated)" }],
    ["a gone advert", { gone: true }],
  ])("a trade advert with %s is not touched", async (_n, o) => {
    const a = await seed("HGV Driver", o);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(true);
  });
  it("a second run touches nothing", async () => {
    const a = await seed("Steel Fixer");
    expect((await db.query("postgres", BODY)).rowCount).toBeGreaterThanOrEqual(1);
    expect(await hashed(a)).toBe(false);
    expect((await db.query("postgres", BODY)).rowCount).toBe(0);
  });
  it.each<Role>(["app_candidate", "app_portal", "app_backup", "anon", "authenticated"])("%s cannot run it", async (role) => {
    const a = await seed("HGV Driver");
    await expect(db.pool(role).query(BODY)).rejects.toThrow(/permission denied/);
    expect(await hashed(a)).toBe(true);
  });
  it("a hostile title only meets a fixed pattern", async () => {
    const a = await seed(`HGV Driver'; drop table job; -- ${"(".repeat(300)}`);
    const b = await seed(`${"cnc ".repeat(70)}${"x".repeat(20)}`);
    await db.query("postgres", BODY);
    expect(await hashed(a)).toBe(false);
    expect(await hashed(b)).toBe(true);
    expect((await su("select count(*)::int n from job")).rows[0].n).toBeGreaterThan(0);
  });
});

it("performance: 3,000 refused adverts, one statement", async () => {
  await su(`insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, matcher_model, content_hash) select $1, 'perf-' || g,
      case g % 3 when 0 then 'HGV Driver' when 1 then 'Kitchen Porter' else 'CNC Operator' end, 'E', 'rejected', $2, 'rules', repeat('b', 64) from generate_series(1, 3000) g`, [src, STAGE]);
  await su("analyze fetched_advert");
  await su("begin");
  const plan = (await su(`explain (analyze, buffers) ${BODY.replace(/;\s*$/, "")}`)).rows.map((r) => r["QUERY PLAN"] as string);
  await su("rollback");
  console.log(`0086 on 3,000 refused adverts:\n${plan.join("\n")}`);
  const buffers = plan.join("\n").match(/Buffers: shared hit=(\d+)(?: read=(\d+))?/);
  expect(Number(buffers![1]) + Number(buffers![2] ?? 0)).toBeLessThan(PERF_BUFFERS);
  const t = performance.now();
  const r = await db.query("postgres", BODY);
  const ms = performance.now() - t;
  console.log(`0086 on 3,000 refused adverts: ${r.rowCount} cleared, ${Math.round(ms)} ms`);
  expect(r.rowCount).toBeGreaterThanOrEqual(2000);
  expect(ms).toBeLessThan(PERF_MS);
});
