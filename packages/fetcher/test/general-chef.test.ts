// Integration (CH1): a fake JobsIreland board through the real rules chain, planAdvert and store on the real test database as app_fetcher. A chef role DETE
// excepts goes live on the General permit with its own badge, without the model; the nightly recheck (#93) keeps it while its pay clears the General minimum
// and closes it when it does not. The matcher and the model are fakes; adverts are made up. No network.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CHAIN_RULES_V1, HSE_ENTRY, type ListRules, type Minimums, type PayRules } from "@portal/rules";
import { createTestDb, type TestDb } from "../../db/test/db";
import { generalBadgeReady, isDue, recheckLive, runBoards, type BoardTask, type Deps } from "../src";
import { advert, deps, fakeModel, LISTS_V1, NOW, task } from "./helpers";
import type { Fetch } from "@portal/sources";
import { fake, reply } from "../../sources/src/ats/testkit";
import { api, card, DETAIL, hex } from "../../sources/src/jobsireland/testkit";
import { atsTasks } from "../src";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

let db: TestDb;
const su = (sql: string, p?: unknown[]) => db.query("postgres", sql, p).then((r) => r.rows);
const fetcher = () => db.pool("app_fetcher");
const GENERAL: Minimums = { ...CHAIN_RULES_V1.minimums, general: 36605, generalLower: 32691, generalLowerCodes: ["6145"], generalQuotaFullCodes: [] };
type Rules = PayRules & ListRules;
const rules = (m: Partial<Minimums> = {}): Rules => ({ ...CHAIN_RULES_V1, minimums: { ...GENERAL, ...m }, publicPayCandidates: new Map<string, 1 | 2>([[HSE_ENTRY, 1]]), occupationLists: LISTS_V1 });
// The rules matcher: any title with "chef" is 5434 (Ineligible), anything else 2134 (Critical Skills)
const matcher: Deps["matcher"] = async (title) => ({
  match: /chef/i.test(title) ? { occupationCode: "5434", onCriticalSkillsList: "no", confidence: "high" } : { occupationCode: "2134", onCriticalSkillsList: "yes", confidence: "high" },
  quote: null, modelId: "rules", failure: null,
});
const run = (boards: BoardTask[], r: Rules, model = fakeModel()) => {
  const d = deps(fetcher(), boards, { checkBatch: model.checkBatch, matcher });
  return runBoards({ ...d, chain: { ...d.chain, ...r } });
};
let n = 0;
/** A JobsIreland advert whose board's reread day is another one, so only a lost hash hands it back. */
const ji = (name: string, title: string, description: string, employer = "The Harbour Hotel") => {
  for (let i = 0; ; i++) {
    const a = advert(`ch1-${name}-${i}`, { id: `jobsireland:${name}-${i}`, source: "jobsireland", board: "jobsireland", employer, title, location: "Galway, Ireland", description });
    if (!isDue(a.id, 7, NOW)) return a;
  }
};
const look = async (id: string) =>
  (await su(`select f.result, f.stage, f.content_hash is not null as hash, j.status, j.close_reason, j.badge, j.permit_type, j.pass_route, j.quota_full
      from fetched_advert f left join job j on j.fetched_advert_id = f.id where f.external_id = $1`, [id]))[0];

beforeAll(async () => { db = await createTestDb(); });
afterAll(() => db.drop());

describe("the General chef route on a fetch run (CH1)", () => {
  it("writes a live General chef job with its badge, permit and route, keeps it on the recheck, and closes it when its pay falls under the General minimum", async () => {
    expect(await generalBadgeReady(fetcher())).toBe(true); // migration 0084 is in the test database
    const board = `jobsireland-${++n}`;
    const head = ji("head", "Head Chef", "Hotel kitchen. Salary €38,000 a year. Twelve month contract.");
    const pastry = ji("pastry", "Pastry Chef", "Hotel kitchen. Salary €38,000 a year.");
    const fast = ji("fast", "Head Chef", "Our drive thru restaurant. Salary €38,000 a year.");
    const agency = ji("agency", "Sous Chef", "Hotel kitchen. Salary €38,000 a year.", "Kitchen Recruitment Ltd");
    const low = ji("low", "Commis Chef", "Hotel kitchen. Salary €30,000 a year.");
    const cs = ji("cs", "Platform Engineer", "Join our team. The salary is €60,000 a year. Permanent full time.");
    const model = fakeModel();
    const [r] = await run([{ ...task("jobsireland", board, [head, pastry, fast, agency, low, cs]), rereadDays: 7 }], rules(), model);
    expect(r).toMatchObject({ ok: true, passed: 2, rejected: 4, unsaved: [] });
    expect(model.sizes).toEqual([1]); // only the Critical Skills badge went to the model
    expect(await look(head.id)).toMatchObject({ result: "passed", stage: "PASS (General permit chef, salary stated)", status: "live", badge: "general_permit_eligible", permit_type: "general", pass_route: "stated_pay", quota_full: false });
    expect(await look(cs.id)).toMatchObject({ status: "live", badge: "critical_skills_eligible", permit_type: "critical_skills" });
    for (const a of [pastry, fast, agency]) expect(await look(a.id), a.title).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", status: null });
    expect(await look(low.id)).toMatchObject({ result: "rejected", stage: "8 General permit: salary below €36,605", status: null });

    // the nightly recheck: the same rules keep it; a General minimum over its pay, or a full quota, closes it
    expect(await recheckLive(fetcher(), rules())).toEqual({ closed: 0, moved: 0 });
    expect(await look(head.id)).toMatchObject({ status: "live", badge: "general_permit_eligible" });
    expect(await recheckLive(fetcher(), rules({ general: 39_000 }))).toEqual({ closed: 1, moved: 0 });
    expect(await look(head.id)).toMatchObject({ status: "closed", close_reason: "recheck_failed", hash: false });
    expect(await look(cs.id)).toMatchObject({ status: "live" }); // the Critical Skills job is untouched

    // the next fetch reads it again and writes why
    const [again] = await run([{ ...task("jobsireland", board, [head, pastry, fast, agency, low, cs]), rereadDays: 7 }], rules({ general: 39_000 }));
    expect(again).toMatchObject({ ok: true, unsaved: [] });
    expect(await look(head.id)).toMatchObject({ status: "closed", result: "rejected", stage: "8 General permit: salary below €39,000", hash: true });

    // and back under the old minimum it reopens on its own advert (the hash is cleared as 0084 does)
    await su("update fetched_advert set content_hash = null where external_id = $1", [head.id]);
    await run([{ ...task("jobsireland", board, [head, pastry, fast, agency, low, cs]), rereadDays: 7 }], rules());
    expect(await look(head.id)).toMatchObject({ status: "live", badge: "general_permit_eligible", permit_type: "general" });
  });

  it("closes a live General chef job when the quota fills or the General minimum leaves the rules", async () => {
    await su("update job set status = 'closed', close_reason = 'closed', search_vector = null where source = 'fetched' and status = 'live'"); // the first test's jobs
    const board = `jobsireland-${++n}`, a = ji("quota", "Chef de Partie", "Hotel kitchen. Salary €40,000 a year."), b = ji("nomin", "Sous Chef", "Hotel kitchen. Salary €40,000 a year.");
    await run([task("jobsireland", board, [a])], rules());
    expect(await look(a.id)).toMatchObject({ status: "live", badge: "general_permit_eligible" });
    expect(await recheckLive(fetcher(), rules({ generalQuotaFullCodes: ["5434"] }))).toMatchObject({ closed: 1 });
    expect(await look(a.id)).toMatchObject({ status: "closed", close_reason: "recheck_failed" });
    await run([task("jobsireland", `${board}b`, [b])], rules());
    expect(await recheckLive(fetcher(), rules({ general: undefined }))).toMatchObject({ closed: 1 });
    expect(await look(b.id)).toMatchObject({ status: "closed" });
  });

  it("with the General minimum left out (the database not ready), a chef advert is refused as today and no insert is tried", async () => {
    const a = ji("off", "Head Chef", "Hotel kitchen. Salary €40,000 a year.");
    const [r] = await run([task("jobsireland", `jobsireland-${++n}`, [a])], rules({ general: undefined }));
    expect(r).toMatchObject({ ok: true, rejected: 1, unsaved: [] });
    expect(await look(a.id)).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", status: null });
  });
});

// Last in the file: its live hotel job must not change the recheck counts above.
describe("the company description on a real JobsIreland run (CH1)", () => {
  it("reads the company description through the real JobsIreland adapter: a takeaway and a recruitment firm are refused, a hotel goes live (8 Dec hand check)", async () => {
    const about = ["Chinese takeaway shop", "Consultory and Recruitment", "Hotel"];
    const detail = (id: string) => reply({ ...DETAIL, id, positionTitle: "Head Chef", companyName: `Kitchen ${id.slice(-2)} Limited`, companyDescription: about[parseInt(id, 16) - 901],
      employmentType: { id: "ETY1", name: "Full-time" }, displaySalary: true, actualWages: 38000, jobDescription: "A busy kitchen in Galway. Permanent full-time role." });
    const { fetch } = fake(api([card(901), card(902), card(903)], { detail }));
    const tasks = atsTasks({ jobsireland: [["jobsireland", 5]] }, fetch as Fetch, () => {}, async () => {});
    const [r] = await run(tasks, rules());
    expect(r).toMatchObject({ ok: true, passed: 1, rejected: 2, unsaved: [] });
    const row = async (i: number) => (await su(`select f.result, f.stage, j.badge from fetched_advert f left join job j on j.fetched_advert_id = f.id where f.external_id = $1`, [`jobsireland:jobsireland:${hex(i)}`]))[0];
    expect(await row(901)).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", badge: null });
    expect(await row(902)).toMatchObject({ result: "rejected", stage: "6 not on Critical Skills list", badge: null });
    expect(await row(903)).toMatchObject({ result: "passed", badge: "general_permit_eligible" });
  });
});
