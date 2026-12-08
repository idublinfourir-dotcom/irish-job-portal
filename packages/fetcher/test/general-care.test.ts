// Integration (CH2): a fake JobsIreland board through the real rules chain, the REAL rules matcher (no model), planAdvert and store on the real test database as
// app_fetcher. A care worker advert (6145, on neither list) goes live on the General permit at the lower minimum, without the model; the nightly recheck (#93)
// keeps it and closes it when its pay, quota or employer name no longer pass. The second-opinion model is a fake; adverts are made up. No network.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rulesMatcher } from "@portal/matcher";
import { CHAIN_RULES_V1, HSE_ENTRY, type ListRules, type Minimums, type PayRules } from "@portal/rules";
import { createTestDb, type TestDb } from "../../db/test/db";
import { isDue, recheckLive, runBoards, type BoardTask, type Deps } from "../src";
import { advert, counting, deps, fakeModel, LISTS_V1, NOW, task } from "./helpers";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
const PERF_MS = 5_000; // 2,000 live General care jobs on the recheck, recheck.test.ts's budget for the same count; the time is printed

let db: TestDb;
const su = (sql: string, p?: unknown[]) => db.query("postgres", sql, p).then((r) => r.rows);
const fetcher = () => db.pool("app_fetcher");
const GENERAL: Minimums = { ...CHAIN_RULES_V1.minimums, general: 36605, generalLower: 32691, generalLowerCodes: ["6145"], generalQuotaFullCodes: [] };
type Rules = PayRules & ListRules;
const rules = (m: Partial<Minimums> = {}): Rules => ({ ...CHAIN_RULES_V1, minimums: { ...GENERAL, ...m }, publicPayCandidates: new Map<string, 1 | 2>([[HSE_ENTRY, 1]]), occupationLists: LISTS_V1 });
// run/main.ts's matcher: the rules matcher, no model
const matcher: Deps["matcher"] = async (title, description) => ({ match: await rulesMatcher(title, description), quote: null, modelId: "rules", failure: null });
const run = (boards: BoardTask[], r: Rules, model = fakeModel()) => {
  const d = deps(fetcher(), boards, { checkBatch: model.checkBatch, matcher });
  return runBoards({ ...d, chain: { ...d.chain, ...r } });
};
let n = 0;
/** A JobsIreland advert whose board's reread day is another one, so only a lost hash hands it back. */
const ji = (name: string, title: string, description: string, employer = "Fake Nursing Home Ltd") => {
  for (let i = 0; ; i++) {
    const a = advert(`ch2-${name}-${i}`, { id: `jobsireland:${name}-${i}`, source: "jobsireland", board: "jobsireland", employer, title, location: "Cork, Ireland", description });
    if (!isDue(a.id, 7, NOW)) return a;
  }
};
const look = async (id: string) =>
  (await su(`select f.result, f.stage, f.content_hash is not null as hash, j.status, j.close_reason, j.badge, j.permit_type, j.pass_route, j.sector, j.occupation_code
      from fetched_advert f left join job j on j.fetched_advert_id = f.id where f.external_id = $1`, [id]))[0];

beforeAll(async () => { db = await createTestDb(); });
afterAll(() => db.drop());

describe("the General care route on a fetch run (CH2)", () => {
  it("the rules matcher codes a healthcare assistant 6145 (not on the list), and the run writes it live with the General badge; others stay refused", async () => {
    expect((await rulesMatcher("Healthcare Assistant", "Caring for residents.")).occupationCode).toBe("6145");
    expect((await rulesMatcher("Healthcare Assistant", "Caring for residents.")).onCriticalSkillsList).toBe("no");
    const board = `jobsireland-${++n}`;
    const hca = ji("hca", "Healthcare Assistant", "Caring for our residents. Salary €32,691 a year, 39 hours a week. Twelve month contract.");
    const home = ji("home", "Home Care Assistant", "To care for her mother at home. Salary €33,000 a year.", "Pat Example");
    const agency = ji("agency", "Healthcare Assistant", "Nursing home. Salary €33,000 a year.", "Care Recruitment Ltd");
    const social = ji("social", "Social Care Worker", "Residential centre. Salary €35,000 a year.");
    const low = ji("low", "Healthcare Assistant", "Nursing home. Salary €30,000 a year.");
    const cs = ji("cs", "Platform Engineer", "Join our team. The salary is €60,000 a year. Permanent full time.", "Acme Widgets");
    const model = fakeModel();
    const [r] = await run([{ ...task("jobsireland", board, [hca, home, agency, social, low, cs]), rereadDays: 7 }], rules(), model);
    expect(r).toMatchObject({ ok: true, passed: 2, unsaved: [] });
    expect(model.sizes).toEqual([1]); // only the Critical Skills badge went to the model
    expect(await look(hca.id)).toMatchObject({
      result: "passed", stage: "PASS (General permit care, salary stated)", status: "live", badge: "general_permit_eligible", permit_type: "general", pass_route: "stated_pay", sector: "care", occupation_code: "6145",
    });
    for (const a of [home, agency]) expect(await look(a.id), a.title).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", status: null });
    expect((await look(social.id)).status).toBeNull();
    expect(await look(low.id)).toMatchObject({ result: "rejected", stage: "8 General permit: salary below €32,691", status: null });

    // the nightly recheck: the same rules keep it (a live care job survives); a lower minimum over its pay closes it
    expect(await recheckLive(fetcher(), rules())).toEqual({ closed: 0, moved: 0 });
    expect(await look(hca.id)).toMatchObject({ status: "live", badge: "general_permit_eligible" });
    expect(await recheckLive(fetcher(), rules({ generalLower: 33_000 }))).toEqual({ closed: 1, moved: 0 });
    expect(await look(hca.id)).toMatchObject({ status: "closed", close_reason: "recheck_failed", hash: false });
    expect(await look(cs.id)).toMatchObject({ status: "live" });

    // read again under the old minimum (the hash is cleared as 0085 does) it reopens
    await run([{ ...task("jobsireland", board, [hca, home, agency, social, low, cs]), rereadDays: 7 }], rules());
    expect(await look(hca.id)).toMatchObject({ status: "live", badge: "general_permit_eligible", permit_type: "general" });
  });

  it("closes a live care job when its quota fills or the General figures leave the rules, and refuses it with the General minimum left out", async () => {
    await su("update job set status = 'closed', close_reason = 'closed', search_vector = null where source = 'fetched' and status = 'live'");
    const board = `jobsireland-${++n}`, a = ji("quota", "Home Support Worker", "Home care company. Salary €33,000 a year."), b = ji("nomin", "Home Carer", "Home care company. Salary €33,000 a year.");
    await run([task("jobsireland", board, [a])], rules());
    expect(await look(a.id)).toMatchObject({ status: "live", badge: "general_permit_eligible" });
    expect(await recheckLive(fetcher(), rules({ generalQuotaFullCodes: ["5434"] }))).toEqual({ closed: 0, moved: 0 }); // the chef quota is not the care quota
    expect(await recheckLive(fetcher(), rules({ generalQuotaFullCodes: ["6145"] }))).toMatchObject({ closed: 1 });
    await run([task("jobsireland", `${board}b`, [b])], rules());
    expect(await recheckLive(fetcher(), rules({ general: undefined }))).toMatchObject({ closed: 1 });
    expect(await look(b.id)).toMatchObject({ status: "closed" });
    const c = ji("off", "Healthcare Assistant", "Nursing home. Salary €33,000 a year.");
    const [r] = await run([task("jobsireland", `${board}c`, [c])], rules({ general: undefined }));
    expect(r).toMatchObject({ ok: true, rejected: 1, unsaved: [] });
    expect(await look(c.id)).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", status: null });
  });

  it("performance: 2,001 live care jobs: one read when nothing changed, one more statement when all of them close", async () => {
    await su("update job set status = 'closed', close_reason = 'closed', search_vector = null where source = 'fetched' and status = 'live'");
    const board = `jobsireland-${++n}`, a = ji("perf", "Healthcare Assistant", "Nursing home. Salary €33,000 a year.");
    await run([task("jobsireland", board, [a])], rules());
    const job = (await su("select j.id, j.organisation_id, j.job_source_id from job j join fetched_advert f on f.id = j.fetched_advert_id where f.external_id = $1", [a.id]))[0];
    await su(`with f as (insert into fetched_advert(job_source_id, external_id, title, employer_name, result, stage, content_hash) select $1, 'perf-' || g, 'Healthcare Assistant', 'Fake Nursing Home Ltd', 'passed', 'PASS (General permit care, salary stated)', repeat('b', 64) from generate_series(1, 2000) g returning id),
      j as (insert into job(organisation_id, source, job_source_id, fetched_advert_id, title, employer_name, sector, occupation_code, permit_type, pass_route, salary_low, salary_high, badge, status, search_vector, closes_at, own_page_url)
        select $2, 'fetched', $1, f.id, 'Healthcare Assistant', 'Fake Nursing Home Ltd', 'care', '6145', 'general', 'stated_pay', 33000, 33000, 'general_permit_eligible', 'live', to_tsvector('english', 'H'), 'infinity', 'https://jobs.example.test/p' from f returning id)
      insert into job_text(job_id, advert_text) select id, repeat('Fake words. ', 400) from j`, [job.job_source_id, job.organisation_id]);
    const timed = async (r: Rules) => {
      const c = counting(fetcher()), t = performance.now();
      return { got: await recheckLive(c.db, r), ms: performance.now() - t, statements: c.sql.length };
    };
    const same = await timed(rules()), all = await timed(rules({ generalLower: 34_000 }));
    console.log(`recheckLive on 2,001 live care jobs: ${Math.round(same.ms)} ms unchanged, ${Math.round(all.ms)} ms all closed`);
    expect([same.got, same.statements]).toEqual([{ closed: 0, moved: 0 }, 1]);
    expect([all.got, all.statements]).toEqual([{ closed: 2001, moved: 0 }, 2]);
    expect(Math.max(same.ms, all.ms)).toBeLessThan(PERF_MS);
  });
});
