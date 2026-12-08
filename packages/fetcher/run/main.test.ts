// The fetch stops on bad rules (#229): the rules in force are read from the database and checked before any board or model request, and nothing is saved.
import { afterEach, describe, expect, it, vi } from "vitest";
import { BIG_COMPANY_NAMES_V1, HSE_ENTRY, MINIMUMS_V1, rulesV1 } from "@portal/rules";
import { CLOSE_STALE, GENERAL_BADGE_READY, RECHECK } from "../src";
import { main } from "./main";

const DATA = new URL("../data/", import.meta.url).pathname;
afterEach(() => vi.unstubAllEnvs());

type Rows = { kind: string; data: unknown }[];
const LIVE = /from job where source = 'fetched' and status = 'live'/; // the recheck's read
// The rows the rules query returns for version 1 (what the owner's seed writes).
const v1 = await rulesV1();
const today = (): Rows => [
  { kind: "minimums", data: MINIMUMS_V1 },
  { kind: "critical_skills_list", data: v1.occupationLists.filter((o) => o.list === "critical-skills") },
  { kind: "ineligible_list", data: v1.occupationLists.filter((o) => o.list === "ineligible") },
  { kind: "public_pay_employers", data: v1.publicPayEmployers },
  { kind: "big_company_names", data: BIG_COMPANY_NAMES_V1.map((name) => ({ name, test: "brand", link: null, readOn: null, reviewOn: null })) },
];

/** Every input set and a fake database that answers only the rules query, so only the rules can stop the run before the boards. */
function setUp(rows: Rows, live: unknown[] = [], generalReady = true) {
  vi.stubEnv("PORTAL_PRIVATE_DATA", DATA);
  vi.stubEnv("FETCHER_BOARDS_FILE", `${DATA}boards.json`);
  vi.stubEnv("FETCHER_DATABASE_URL", "postgres://fake@127.0.0.1:1/none");
  vi.stubEnv("FETCHER_MODEL_ID", "fake"); vi.stubEnv("FETCHER_MODEL_URL", "https://model.example.test"); vi.stubEnv("FETCHER_MODEL_KEY", "k");
  vi.stubEnv("FETCHER_MAX_MODEL_REQUESTS", "1");
  const sql: string[] = [];
  const db = {
    query: vi.fn(async (text: string) => {
      sql.push(text);
      if (/rules_version/.test(text)) return { rows };
      if (text === GENERAL_BADGE_READY) return { rows: [{ ok: generalReady }] };
      if (text === CLOSE_STALE) return { rows: [{ n: 0 }] };
      if (LIVE.test(text)) return { rows: live };
      if (text === RECHECK) return { rows: [{ closed: 1, moved: 0 }] };
      throw new Error("no other query expected");
    }),
    end: vi.fn(async () => {}),
  };
  const deps = { fetch: vi.fn(async () => { throw new Error("no request expected"); }), pool: vi.fn(() => db), sleep: async () => {} };
  return { deps, db, sql };
}

describe("the fetch refuses to start on bad rules", () => {
  const without = (kind: string) => today().filter((r) => r.kind !== kind);
  const emptied = (kind: string) => today().map((r) => (r.kind === kind ? { kind, data: Array.isArray(r.data) ? [] : {} } : r));
  it.each([
    ["no Critical Skills list", without("critical_skills_list"), /no critical_skills_list version/],
    ["no minimums", without("minimums"), /no minimums version/],
    ["an empty Ineligible list", emptied("ineligible_list"), /ineligible_list/],
    ["no public pay employers", emptied("public_pay_employers"), /public_pay_employers/],
    ["no big-company names", emptied("big_company_names"), /big_company_names/],
    ["nothing seeded", [], /version is in force/],
  ])("%s: no board and no model is touched, only the rules query ran", async (_n, rows, why) => {
    const { deps, db, sql } = setUp(rows);
    await expect(main(deps as never)).rejects.toThrow(why);
    await expect(main(deps as never)).rejects.toThrow(/the fetch did not start, nothing was saved/);
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(sql.every((q) => /rules_version/.test(q))).toBe(true);
    expect(db.end).toHaveBeenCalled();
  });
  it("good rules get past the check: the run goes on to the boards (each refused by the fake database before any request)", async () => {
    const { deps, sql } = setUp(today());
    const reports = await main(deps as never);
    expect(reports.length).toBeGreaterThan(0);
    expect(sql.filter((q) => !/rules_version/.test(q)).length).toBeGreaterThan(0);
    expect(sql).toContain(GENERAL_BADGE_READY); // CH1: asked once, before the recheck
    expect(deps.fetch).not.toHaveBeenCalled();
    // W1c: after every board, the stale-board close runs once, as the last statement
    expect(sql.filter((q) => q === CLOSE_STALE)).toHaveLength(1);
    expect(sql.at(-1)).toBe(CLOSE_STALE);
    expect(sql).not.toContain(RECHECK); // no live job fails the rules in force
  });
  it.each([
    ["the rules of version 1", today(), []],
    ["a raised minimum (#93)", today().map((r) => (r.kind === "minimums" ? { ...r, data: { ...MINIMUMS_V1, criticalSkills: 43_000 } } : r)), ["1"]],
    ["the HSE switch off (#261)", today().map((r) => (r.kind === "public_pay_employers" ? { ...r, data: Object.fromEntries(Object.entries(r.data as object).filter(([k]) => k !== HSE_ENTRY)) } : r)), ["2"]],
    ["a big-company name off the list", today().map((r) => (r.kind === "big_company_names" ? { ...r, data: (r.data as { name: string }[]).filter((x) => x.name !== "google") } : r)), ["3"]],
  ])("%s: the live jobs that no longer pass close first, before any board", async (_n, rows, closes) => {
    const job = (id: string, employer_name: string, pay: number | null, pass_route: string) => ({ id, employer_name, salary_low: pay, salary_high: pay, pass_route });
    const { deps, db, sql } = setUp(rows, [job("1", "Acme Ltd", 41_500, "stated_pay"), job("2", "HSE Mid West", null, "public_pay"), job("3", "Google", null, "big_company"), job("4", "Stripe", null, "big_company")]);
    await main(deps as never);
    const order = sql.filter((q) => !/rules_version/.test(q) && q !== GENERAL_BADGE_READY);
    expect(order[0]).toMatch(LIVE);
    const call = db.query.mock.calls.filter(([q]) => q === RECHECK) as unknown as [string, unknown[]][];
    expect(call.map(([, p]) => p)).toEqual(closes.length ? [[closes, closes.map(() => null)]] : []);
    if (closes.length) expect(order[1]).toBe(RECHECK);
  });
});

// CH1: the General chef route runs only once the database takes the General badge (migration 0084); before that the General minimum is left out of the rules.
describe("the General chef route waits for migration 0084", () => {
  const general = today().map((r) => (r.kind === "minimums" ? { ...r, data: { ...MINIMUMS_V1, general: 36605, generalLower: 32691, generalLowerCodes: ["6145"], generalQuotaFullCodes: [] } } : r));
  const chef = { id: "9", title: "Head Chef", employer_name: "The Harbour Hotel", occupation_code: "5434", salary_low: 38_000, salary_high: null, pass_route: "stated_pay", permit_type: "general" };
  it.each([[true, []], [false, [["9"], [null]]]])("database ready %s: a live General chef job is rechecked on the General route", async (ready, closes) => {
    const { deps, db } = setUp(general, [chef], ready);
    await main(deps as never);
    const call = db.query.mock.calls.filter(([q]) => q === RECHECK) as unknown as [string, unknown[]][];
    expect(call.map(([, p]) => p)).toEqual(closes.length ? [closes] : []);
  });
  // CH2: the care route reads the lower minimum, but the switch blanks `general` only: generalMinimum fails closed on it, so care is off too
  const care = { ...chef, id: "10", title: "Healthcare Assistant", employer_name: "Fake Nursing Home Ltd", occupation_code: "6145", salary_low: 32_691 };
  it.each([[true, []], [false, [["10"], [null]]]])("database ready %s: a live General care job is rechecked on the General route", async (ready, closes) => {
    const { deps, db } = setUp(general, [care], ready);
    await main(deps as never);
    const call = db.query.mock.calls.filter(([q]) => q === RECHECK) as unknown as [string, unknown[]][];
    expect(call.map(([, p]) => p)).toEqual(closes.length ? [closes] : []);
  });
  // CH2 trades: a meat processor operative reads the lower minimum by its title; the trade rows gate on `general` too, so the switch turns them off
  const meat = { ...chef, id: "11", title: "Meat Processor Operative", employer_name: "Fake Meats Ltd", occupation_code: "8111", salary_low: 32_691 };
  it.each([[true, []], [false, [["11"], [null]]]])("database ready %s: a live General trade job at the lower minimum is rechecked on the General route", async (ready, closes) => {
    const { deps, db } = setUp(general, [meat], ready);
    await main(deps as never);
    const call = db.query.mock.calls.filter(([q]) => q === RECHECK) as unknown as [string, unknown[]][];
    expect(call.map(([, p]) => p)).toEqual(closes.length ? [closes] : []);
  });
});

// W1b: the kinds of one run. The fake database refuses every board, so each task's report shows which boards the run tried.
describe("the run's kinds (FETCHER_ONLY_KINDS / FETCHER_SKIP_KINDS)", () => {
  it("only workday: every board the run tries is a Workday board, and no request is made", async () => {
    const { deps } = setUp(today());
    vi.stubEnv("FETCHER_ONLY_KINDS", "workday");
    const reports = await main(deps as never);
    expect(reports.length).toBeGreaterThan(0);
    expect(new Set(reports.map((r) => r.kind))).toEqual(new Set(["workday"]));
    expect(deps.fetch).not.toHaveBeenCalled();
  });
  it("skip workday: the run tries every other kind and no Workday board", async () => {
    const { deps } = setUp(today());
    vi.stubEnv("FETCHER_SKIP_KINDS", "workday");
    const kinds = new Set((await main(deps as never)).map((r) => r.kind));
    expect(kinds.has("workday")).toBe(false);
    expect(kinds.size).toBeGreaterThan(1);
  });
  it.each([
    ["an unknown kind", { FETCHER_ONLY_KINDS: "workdy" }, /unknown board kind/],
    ["both set", { FETCHER_ONLY_KINDS: "workday", FETCHER_SKIP_KINDS: "workday" }, /not both/],
  ])("%s: refuses to start, before the database or any board", async (_n, env, why) => {
    const { deps } = setUp(today());
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    await expect(main(deps as never)).rejects.toThrow(why);
    expect(deps.pool).not.toHaveBeenCalled();
    expect(deps.fetch).not.toHaveBeenCalled();
  });
});
