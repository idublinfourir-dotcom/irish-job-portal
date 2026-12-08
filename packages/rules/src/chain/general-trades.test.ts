// CH2: the General permit route for the trades DETE excepts from its Ineligible list (assess.ts GENERAL_ROUTES trade rows, general-exceptions.ts).
// Made-up adverts; the matcher is a fake that answers the code given. No network, no database.
import { describe, expect, it } from "vitest";
import { HSE_ENTRY } from "../employers";
import { GENERAL_EXCEPTION_CODES, generalException } from "../general-exceptions";
import { CHAIN_RULES_V1, type Minimums } from "../snapshot";
import { assess, GENERAL_ROUTES, generalJob, generalMinimumOfJob, generalRoute, type AdvertInput, type ChainData } from "./assess";

// generalLowerCodes holds 6145 only: the trades' lower rate comes from the title, never the code
const GENERAL: Minimums = { ...CHAIN_RULES_V1.minimums, general: 36605, generalLower: 32691, generalLowerCodes: ["6145"], generalQuotaFullCodes: [] };
const data = (code: string, m: Partial<Minimums> = {}): ChainData => ({
  deteNames: new Set(), publicPayCandidates: new Map([[HSE_ENTRY, 1]]), bigCompanyNames: CHAIN_RULES_V1.bigCompanyNames, minimums: { ...GENERAL, ...m },
  matcher: async () => ({ occupationCode: code, onCriticalSkillsList: "no", confidence: "high" }),
});
const advert = (o: Partial<AdvertInput> = {}): AdvertInput => ({
  source: "jobsireland", employer: "Fake Haulage Ltd", title: "HGV Driver", location: "Cork, Ireland",
  description: "Full C+E licence required. Salary €40,000 a year, 39 hours a week.", employmentType: "", salaryBox: "", ...o,
});
const run = (code: string, o: Partial<AdvertInput> = {}, m: Partial<Minimums> = {}) => assess(advert(o), data(code, m));
const PASS = { stage: "PASS (General permit trade, salary stated)", bucket: "stated_pay", permit: "general" } as const;
const REFUSED_6 = { stage: "6 not on Critical Skills list", bucket: "rejected", permit: "critical_skills" } as const;
const pay = (n: number) => `Salary €${n.toLocaleString("en-IE")} a year.`;

describe("the trade rows", () => {
  it("one row for each code generalException answers for, chef and care rows kept", () => {
    expect(GENERAL_EXCEPTION_CODES.length).toBe(23);
    for (const c of [...GENERAL_EXCEPTION_CODES, "5434", "6145"]) expect(Object.hasOwn(GENERAL_ROUTES, c), c).toBe(true);
    expect(GENERAL_ROUTES["8211"]!.pass).toBe("PASS (General permit trade, salary stated)");
  });
  it("the title test leaves the licence to intake (description null)", () => {
    expect(generalException("8211", "HGV Driver", null)?.conditions).toEqual(["You need a category C+E or C1E driving licence."]);
    expect(generalException("8211", "HGV Driver", "")).toBeNull();
    expect(generalException("8211", "HGV Mechanic", null)).toBeNull();
  });
});

describe("the General trade route (CH2)", () => {
  it("passes each trade at the standard minimum, General permit, no contract rule", async () => {
    for (const [code, title, extra] of [
      ["8211", "HGV Driver", "Full C+E licence required."], ["8213", "Bus Driver", "Category D licence."], ["9111", "Dairy Farm Assistant", ""], ["9111", "Pig Farm Assistant", ""],
      ["8111", "Seafood Operative", ""], ["8111", "Meat Boner", ""], ["5319", "Steel Fixer", ""], ["5319", "Curtain Waller", ""], ["5433", "Fish Filleter", ""],
      ["8229", "Concrete Pump Operator", ""], ["8125", "CNC Operator", ""], ["8119", "CNC Operative", ""],
    ] as const) expect(await run(code, { title, description: `${extra} ${pay(36605)} 6 month contract.` }), `${code} ${title}`).toMatchObject({ ...PASS, salaryLow: 36605, contract: null });
  });
  it("the minimum is per advert: meat processor operative and horticulture worker at the lower one, a deboner or seafood operative in 8111 at the standard one", async () => {
    for (const [code, title] of [["8111", "Meat Processor Operative"], ["9119", "Horticulture Worker"]] as const) {
      expect(await run(code, { title, description: pay(32691) }), title).toMatchObject(PASS);
      expect(await run(code, { title, description: pay(32690) }), title).toMatchObject({ stage: "8 General permit: salary below €32,691", bucket: "rejected", permit: "general" });
    }
    for (const title of ["Meat Deboner", "Seafood Operative"])
      expect(await run("8111", { title, description: pay(32691) }), title).toMatchObject({ stage: "8 General permit: salary below €36,605", bucket: "rejected" });
    expect(generalMinimumOfJob("8111", "Meat Processor Operative", GENERAL)).toBe(32691);
    expect(generalMinimumOfJob("8111", "Boner", GENERAL)).toBe(36605);
    expect(generalMinimumOfJob("8111", "Packer", GENERAL)).toBe(36605); // no exception: generalJob refuses it first
    expect(generalMinimumOfJob("5434", "Chef de Partie", GENERAL)).toBe(36605);
    expect(generalMinimumOfJob("6145", "Healthcare Assistant", GENERAL)).toBe(32691);
    expect(generalMinimumOfJob("1225", "Anything", GENERAL)).toBeUndefined();
  });
  it("fails closed: no lower figure refuses the lower-rate trades only; no General figures refuse every trade", async () => {
    expect(await run("8111", { title: "Meat Processor Operative", description: pay(40000) }, { generalLower: undefined })).toMatchObject(REFUSED_6);
    expect(await run("9119", { title: "Horticulture Worker", description: pay(40000) }, { generalLower: null as unknown as number })).toMatchObject(REFUSED_6);
    expect(await run("8111", { title: "Seafood Operative", description: pay(40000) }, { generalLower: undefined })).toMatchObject(PASS);
    expect(await run("8211", {}, { general: undefined })).toMatchObject(REFUSED_6);
    expect(await run("8111", { title: "Meat Processor Operative", description: pay(40000) }, { general: undefined })).toMatchObject(REFUSED_6); // the 0084 switch
  });
  it("a driver needs the licence in the text; a title without the exception, an agency, a full quota or a wrong code stay refused", async () => {
    expect(await run("8211", { description: pay(40000) })).toMatchObject(REFUSED_6);
    expect(await run("8211", { description: `C+E licence desirable. ${pay(40000)}` })).toMatchObject(REFUSED_6);
    expect(await run("8213", { title: "Bus Driver", description: `Category B licence. ${pay(40000)}` })).toMatchObject(REFUSED_6);
    expect(await run("8211", { title: "HGV Driver Trainer" })).toMatchObject(REFUSED_6);
    expect(await run("8111", { title: "Food Packer", description: pay(40000) })).toMatchObject(REFUSED_6);
    expect(await run("8211", { employer: "Driver Recruitment Ltd" })).toMatchObject({ ...REFUSED_6, agency: true });
    expect(await run("8211", { about: "We are a recruitment agency placing drivers with clients." })).toMatchObject(REFUSED_6);
    expect(await run("8211", {}, { generalQuotaFullCodes: ["8211"] })).toMatchObject(REFUSED_6);
    expect(await run("8211", {}, { generalQuotaFullCodes: ["5434", "6145"] })).toMatchObject(PASS);
    expect(await run("8213", { title: "HGV Driver" })).toMatchObject(REFUSED_6);
  });
  it("refuses no pay and a range that crosses the minimum; a low-confidence code goes to the queue", async () => {
    expect(await run("8211", { description: "C+E licence. Pay on request." })).toMatchObject({ stage: "8 General permit: no salary stated", bucket: "rejected" });
    expect(await run("5433", { title: "Fish Filleter", description: "Salary €30,000 to €40,000 a year." })).toMatchObject({ stage: "8 General permit: range crosses €36,605", bucket: "rejected" });
    const a = await assess(advert(), { ...data("8211"), matcher: async () => ({ occupationCode: "8211", onCriticalSkillsList: "no", confidence: "low" }) });
    expect(a).toMatchObject({ stage: "5 unsure occupation (admin queue)", bucket: "queue" });
  });
  it("keeps hostile titles, employers and text as data, fast", async () => {
    const t0 = performance.now();
    const a = await run("8211", { title: `HGV Driver ${"lorry ".repeat(100)}`.slice(0, 300), description: `${"c+e desirable ".repeat(2000)} ${pay(40000)}` });
    expect(a).toMatchObject({ permit: "critical_skills", bucket: "rejected" }); // every licence mention sits next to "desirable" (the odd text also fails the Irish check)
    for (const t of ["<script>alert(1)</script> HGV Driver", "HGV Driver'; drop table job; --"]) expect(await run("8211", { title: t }), t).toMatchObject(PASS);
    expect(await run("8211", { title: "x".repeat(301) })).toMatchObject({ stage: "0 advert too long (admin queue)" });
    expect(await run("__proto__", { title: "HGV Driver" })).toMatchObject(REFUSED_6);
    expect(await run("constructor", { title: "HGV Driver" })).toMatchObject(REFUSED_6);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("generalRoute for a live trade job (#93): the title, employer, pay, quota and minimum; not the licence", () => {
  const route = (code: string, title: string, low: number | null, m: Partial<Minimums> = {}, employer = "Fake Haulage Ltd") => generalRoute(code, title, employer, low, null, { ...GENERAL, ...m });
  it("keeps a driver without reading the text, and drops everything the title, pay or rules no longer allow", () => {
    expect(route("8211", "HGV Driver", 40000)).toBe("stated_pay");
    expect(route("8111", "Meat Processor Operative", 32691)).toBe("stated_pay");
    expect(route("8111", "Meat Processor Operative", 32691, { generalLower: 33000 })).toBeUndefined();
    expect(route("8111", "Meat Processor Operative", 40000, { generalLower: undefined })).toBeUndefined();
    expect(route("8111", "Meat Deboner", 32691)).toBeUndefined();
    expect(route("8211", "HGV Driver", 36604)).toBeUndefined();
    expect(route("8211", "HGV Driver", null)).toBeUndefined();
    expect(route("8211", "HGV Driver", 40000, { generalQuotaFullCodes: ["8211"] })).toBeUndefined();
    expect(route("8211", "HGV Driver", 40000, { general: undefined })).toBeUndefined();
    expect(route("8211", "HGV Driver", 40000, {}, "Hays Recruitment")).toBeUndefined();
    expect(route("8211", "HGV Mechanic", 40000)).toBeUndefined();
    expect(generalJob("8211", "HGV Driver", "Fake Haulage Ltd", GENERAL)).toBe(true);
  });
});

describe("go-betweens on the trade route (CH2 hand check, 8 Dec)", () => {
  it("refuses a farm relief service, a recruiter's description and a subcontractor placing workers", async () => {
    expect(await run("9111", { title: "Dairy Farm Assistants", employer: "Kilkenny Carlow Farm Relief Services", about: "Providing farm labour", description: pay(36605) })).toMatchObject(REFUSED_6);
    expect(await run("9111", { title: "Dairy Farm Assistant", employer: "IVAN BOMFIM ARGOLO", about: "Chicken House Cleaning", description: `5 x Dairy Farm Assistant required to work with Ivan Bomfim Argolo, subcontractor of Western Brand Group Unlimited Company. ${pay(42000)}` })).toMatchObject(REFUSED_6);
    expect(await run("8211", { description: `Our client, Pudaxa Limited, based in Donabate. Full C+E licence required. ${pay(36605)}` })).toMatchObject(REFUSED_6);
    expect(await run("9111", { title: "Dairy Farm Assistant", employer: "Rook Farm Dairy", about: "Dairy and Farming", description: `Rook Farm Dairy is recruiting two Dairy Farm Assistants. ${pay(36605)}` })).toMatchObject(PASS);
  });
});
