// Integration (CH2): a fake JobsIreland board through the real rules chain, the REAL rules matcher (no model), planAdvert and store on the real test database as
// app_fetcher. A trade DETE excepts (an HGV driver with the licence, a meat processor operative at the lower minimum) goes live on the General permit without the
// model; the nightly recheck (#93) keeps it without reading the text and closes it when its pay, minimum or quota no longer pass. Adverts are made up. No network.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rulesMatcher } from "@portal/matcher";
import { CHAIN_RULES_V1, HSE_ENTRY, type ListRules, type Minimums, type PayRules } from "@portal/rules";
import { createTestDb, type TestDb } from "../../db/test/db";
import { isDue, recheckLive, runBoards, type BoardTask, type Deps } from "../src";
import { advert, counting, deps, fakeModel, LISTS_V1, NOW, task } from "./helpers";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
const PERF_MS = 5_000; // 2,001 live General trade jobs on the recheck, recheck.test.ts's budget for the same count; the time is printed

let db: TestDb;
const su = (sql: string, p?: unknown[]) => db.query("postgres", sql, p).then((r) => r.rows);
const fetcher = () => db.pool("app_fetcher");
// generalLowerCodes holds 6145 only: a trade's lower rate comes from its title
const GENERAL: Minimums = { ...CHAIN_RULES_V1.minimums, general: 36605, generalLower: 32691, generalLowerCodes: ["6145"], generalQuotaFullCodes: [] };
type Rules = PayRules & ListRules;
const rules = (m: Partial<Minimums> = {}): Rules => ({ ...CHAIN_RULES_V1, minimums: { ...GENERAL, ...m }, publicPayCandidates: new Map<string, 1 | 2>([[HSE_ENTRY, 1]]), occupationLists: LISTS_V1 });
const matcher: Deps["matcher"] = async (title, description) => ({ match: await rulesMatcher(title, description), quote: null, modelId: "rules", failure: null });
const run = (boards: BoardTask[], r: Rules, model = fakeModel()) => {
  const d = deps(fetcher(), boards, { checkBatch: model.checkBatch, matcher });
  return runBoards({ ...d, chain: { ...d.chain, ...r } });
};
let n = 0;
const ji = (name: string, title: string, description: string, employer = "Fake Haulage Ltd") => {
  for (let i = 0; ; i++) {
    const a = advert(`ch2t-${name}-${i}`, { id: `jobsireland:${name}-${i}`, source: "jobsireland", board: "jobsireland", employer, title, location: "Cork, Ireland", description });
    if (!isDue(a.id, 7, NOW)) return a;
  }
};
const look = async (id: string) =>
  (await su(`select f.result, f.stage, f.content_hash is not null as hash, j.status, j.close_reason, j.badge, j.permit_type, j.pass_route, j.occupation_code
      from fetched_advert f left join job j on j.fetched_advert_id = f.id where f.external_id = $1`, [id]))[0];
const closeAll = () => su("update job set status = 'closed', close_reason = 'closed', search_vector = null where source = 'fetched' and status = 'live'");

beforeAll(async () => { db = await createTestDb(); });
afterAll(() => db.drop());

describe("the General trade route on a fetch run (CH2)", () => {
  it("the rules matcher codes the trades, and the run writes them live with the General badge; no licence, an agency or low pay stay refused", async () => {
    expect(await rulesMatcher("HGV Driver", "C+E licence.")).toMatchObject({ occupationCode: "8211", onCriticalSkillsList: "no" });
    const board = `jobsireland-${++n}`;
    const hgv = ji("hgv", "HGV Driver", "Full C+E licence required. Salary €40,000 a year, 39 hours a week. Six month contract.");
    const meat = ji("meat", "Meat Processor Operative", "Our plant in Cork. Salary €32,691 a year.", "Fake Meats Ltd");
    const boner = ji("boner", "Meat Boner", "Our plant in Cork. Salary €32,691 a year.", "Fake Meats Ltd");
    const nolic = ji("nolic", "HGV Driver", "Full clean licence. Salary €40,000 a year.");
    const agency = ji("agency", "HGV Driver", "C+E licence. Salary €40,000 a year.", "Driver Recruitment Ltd");
    const cs = ji("cs", "Platform Engineer", "Join our team. The salary is €60,000 a year. Permanent full time.", "Acme Widgets");
    const model = fakeModel();
    const [r] = await run([{ ...task("jobsireland", board, [hgv, meat, boner, nolic, agency, cs]), rereadDays: 7 }], rules(), model);
    expect(r).toMatchObject({ ok: true, passed: 3, unsaved: [] });
    expect(model.sizes).toEqual([1]); // only the Critical Skills badge went to the model
    const live = { result: "passed", stage: "PASS (General permit trade, salary stated)", status: "live", badge: "general_permit_eligible", permit_type: "general", pass_route: "stated_pay" };
    expect(await look(hgv.id)).toMatchObject({ ...live, occupation_code: "8211" });
    expect(await look(meat.id)).toMatchObject({ ...live, occupation_code: "8111" });
    expect(await look(boner.id)).toMatchObject({ result: "rejected", stage: "8 General permit: salary below €36,605", status: null });
    for (const a of [nolic, agency]) expect(await look(a.id), a.id).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", status: null });

    // the recheck reads no text: the driver stays; a lower minimum over the meat operative's pay closes it alone
    expect(await recheckLive(fetcher(), rules())).toEqual({ closed: 0, moved: 0 });
    expect(await recheckLive(fetcher(), rules({ generalLower: 33_000 }))).toEqual({ closed: 1, moved: 0 });
    expect(await look(meat.id)).toMatchObject({ status: "closed", close_reason: "recheck_failed", hash: false });
    expect(await look(hgv.id)).toMatchObject({ status: "live" });
    expect(await recheckLive(fetcher(), rules({ generalQuotaFullCodes: ["8211"] }))).toMatchObject({ closed: 1 });
    expect(await look(hgv.id)).toMatchObject({ status: "closed" });
    expect(await look(cs.id)).toMatchObject({ status: "live" });
  });

  it("with the lower figure missing the meat operative is refused and a live one closes; with the General figures off (0084 switch) every trade is", async () => {
    await closeAll();
    const board = `jobsireland-${++n}`, a = ji("low1", "Horticulture Worker", "Nursery in Wexford. Salary €33,000 a year.", "Fake Growers Ltd");
    await run([task("jobsireland", board, [a])], rules());
    expect(await look(a.id)).toMatchObject({ status: "live", badge: "general_permit_eligible" });
    expect(await recheckLive(fetcher(), rules({ generalLower: undefined }))).toMatchObject({ closed: 1 });
    const b = ji("low2", "Meat Processor Operative", "Plant. Salary €40,000 a year.", "Fake Meats Ltd"), c = ji("off", "Steel Fixer", "Site work. Salary €40,000 a year.", "Fake Build Ltd");
    await run([task("jobsireland", `${board}b`, [b])], rules({ generalLower: undefined }));
    await run([task("jobsireland", `${board}c`, [c])], rules({ general: undefined }));
    expect(await look(b.id)).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", status: null });
    expect(await look(c.id)).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", status: null });
  });

  it("performance: 2,001 live trade jobs: one read when nothing changed, one more statement when all of them close", async () => {
    await closeAll();
    const board = `jobsireland-${++n}`, a = ji("perf", "Meat Processor Operative", "Plant. Salary €33,000 a year.", "Fake Meats Ltd");
    await run([task("jobsireland", board, [a])], rules());
    const job = (await su("select j.id, j.organisation_id, j.job_source_id from job j join fetched_advert f on f.id = j.fetched_advert_id where f.external_id = $1", [a.id]))[0];
    await su(`with f as (insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, content_hash) select $1, 'perf-' || g, 'Meat Processor Operative', 'Fake Meats Ltd', 'passed', 'PASS (General permit trade, salary stated)', repeat('b', 64) from generate_series(1, 2000) g returning id),
      j as (insert into job(organisation_id, source, job_source_id, fetched_advert_id, title, employer_name, sector, occupation_code, permit_type, pass_route, salary_low, salary_high, badge, status, search_vector, closes_at, own_page_url)
        select $2, 'fetched', $1, f.id, 'Meat Processor Operative', 'Fake Meats Ltd', 'other', '8111', 'general', 'stated_pay', 33000, 33000, 'general_permit_eligible', 'live', to_tsvector('english', 'M'), 'infinity', 'https://jobs.example.test/p' from f returning id)
      insert into job_text(job_id, advert_text) select id, repeat('Fake words. ', 400) from j`, [job.job_source_id, job.organisation_id]);
    const timed = async (r: Rules) => {
      const c = counting(fetcher()), t = performance.now();
      return { got: await recheckLive(c.db, r), ms: performance.now() - t, statements: c.sql.length };
    };
    const same = await timed(rules()), all = await timed(rules({ generalLower: 34_000 }));
    console.log(`recheckLive on 2,001 live trade jobs: ${Math.round(same.ms)} ms unchanged, ${Math.round(all.ms)} ms all closed`);
    expect([same.got, same.statements]).toEqual([{ closed: 0, moved: 0 }, 1]);
    expect([all.got, all.statements]).toEqual([{ closed: 2001, moved: 0 }, 2]);
    expect(Math.max(same.ms, all.ms)).toBeLessThan(PERF_MS);
  });
});
