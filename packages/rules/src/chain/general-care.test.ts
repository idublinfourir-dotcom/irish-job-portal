// CH2: the General permit route for care workers (6145, assess.ts GENERAL_ROUTES, care.ts). Made-up adverts; the matcher is a fake that answers 6145.
import { describe, expect, it } from "vitest";
import { careRole, privateHouseholdWord } from "../care";
import { HSE_ENTRY } from "../employers";
import { GENERAL_EXCEPTION_CODES } from "../general-exceptions";
import { CHAIN_RULES_V1, type Minimums } from "../snapshot";
import { assess, GENERAL_ROUTES, generalJob, generalRoute, type AdvertInput, type ChainData } from "./assess";

const GENERAL: Minimums = { ...CHAIN_RULES_V1.minimums, general: 36605, generalLower: 32691, generalLowerCodes: ["6145"], generalQuotaFullCodes: [] };
const CARE = async () => ({ occupationCode: "6145", onCriticalSkillsList: "no" as const, confidence: "high" as const });
const data = (m: Partial<Minimums> = {}): ChainData => ({
  deteNames: new Set(), publicPayCandidates: new Map([[HSE_ENTRY, 1]]), bigCompanyNames: CHAIN_RULES_V1.bigCompanyNames, minimums: { ...GENERAL, ...m }, matcher: CARE,
});
const advert = (o: Partial<AdvertInput> = {}): AdvertInput => ({
  source: "jobsireland", employer: "Fake Nursing Home Ltd", title: "Healthcare Assistant", location: "Cork, Ireland",
  description: "Caring for our residents. Salary €32,691 a year, 39 hours a week.", employmentType: "", salaryBox: "", ...o,
});
const run = (o: Partial<AdvertInput> = {}, m: Partial<Minimums> = {}) => assess(advert(o), data(m));
const PASS = { stage: "PASS (General permit care, salary stated)", bucket: "stated_pay", permit: "general", sector: "care" } as const;
const REFUSED_6 = { stage: "6 not on Critical Skills list", bucket: "rejected", permit: "critical_skills" } as const;

describe("the route table", () => {
  // CH2 trades add one row a code generalException answers for (general-trades.test.ts)
  it("has one row a code: chefs and care workers, then the trades", () => expect(Object.keys(GENERAL_ROUTES).filter((c) => !GENERAL_EXCEPTION_CODES.includes(c)).sort()).toEqual(["5434", "6145"]));
});

describe("careRole: the roles DETE names for 6145", () => {
  it("takes health care assistants, care assistants, care workers, carers and home support", () => {
    for (const t of ["Healthcare Assistant", "Health Care Assistant", "HEALTHCARE ASSISTANT", "Care Assistant", "Home Carer", "Home Care Assistant", "Home Support Worker - Louth",
      "Home Care Support Worker", "Residential Care Worker", "Healthcare Assistant (Home Carer)", "Community Carer"]) expect(careRole(t), t).toBe(true);
  });
  it("refuses senior and supervising roles (6146 is Ineligible), social care and plain support workers (3239 in DETE's list), nurses and managers", () => {
    for (const t of ["Senior Healthcare Assistant", "Healthcare Assistant Supervisor", "Social Care Worker", "Social/Residential Care Worker", "Assistant Social Care Worker",
      "Support Worker", "Night Support Worker", "Care and Support Worker", "Nurse / Healthcare Assistant", "Care Manager", "Home Care Co-ordinator", "Team Leader Care Worker", "Residential Child Care Worker", "Special Care Worker", "", "Chef"])
      expect(careRole(t), t).toBe(false);
  });
});

describe("privateHouseholdWord", () => {
  it("finds a household, a relative, a domestic worker, a live-in title and a missing employer", () => {
    expect(privateHouseholdWord("Yvonne Example", "Home Care Assistant", "To care for her mother in her own home.")).toBe("her mother");
    expect(privateHouseholdWord("A Family", "Carer", "Work in a private home in Wicklow.")).toBe("private home");
    expect(privateHouseholdWord("Fake Ltd", "Carer", "This is domestic employment.")).toBe("domestic employment");
    expect(privateHouseholdWord("Fake Ltd", "Home Care Assistant (Live In)", "Daily living.")).toBe("Live In");
    expect(privateHouseholdWord("", "Healthcare Assistant", "Salary €33,000.")).toBe("no employer name");
    expect(privateHouseholdWord("   ", "Healthcare Assistant", "")).toBe("no employer name");
  });
  it("does not stop the care company words the dry run found", () => {
    for (const d of ["the environment residents live in", "families with domestic violence", "Carry out domestic and cleaning duties", "Garville Private Nursing Home",
      "care for clients in their own homes"]) expect(privateHouseholdWord("Fake Care Ltd", "Healthcare Assistant", d), d).toBeNull();
  });
});

describe("the General care route (CH2)", () => {
  it("passes a care role at the lower minimum, General permit, care sector, no contract rule", async () => {
    for (const title of ["Healthcare Assistant", "Home Carer", "Home Support Worker", "Care Assistant"])
      expect(await run({ title }), title).toMatchObject({ ...PASS, salaryLow: 32691, salaryCheck: "pass", contract: null });
    expect(await run({ description: "12 month fixed term contract. Salary €33,000 a year." })).toMatchObject({ ...PASS, contract: null });
  });
  it("refuses pay below the lower minimum, no pay and a range that crosses it", async () => {
    expect(await run({ description: "Salary €32,690 a year." })).toMatchObject({ stage: "8 General permit: salary below €32,691", bucket: "rejected", permit: "general" });
    expect(await run({ description: "Great team, pay on request." })).toMatchObject({ stage: "8 General permit: no salary stated", bucket: "rejected" });
    expect(await run({ description: "Salary €30,000 to €34,000 a year." })).toMatchObject({ stage: "8 General permit: range crosses €32,691", bucket: "rejected" });
    expect(await run({ employer: "Health Service Executive", description: "Salary €30,000 a year." })).toMatchObject({ bucket: "rejected" });
  });
  it("uses the standard General minimum when 6145 is not at the lower rate", async () => {
    expect(await run({}, { generalLowerCodes: [] })).toMatchObject({ stage: "8 General permit: salary below €36,605", bucket: "rejected" });
  });
  it("keeps today's stage with no General figures, no lower rate, a full quota, an agency, a household, no employer or a role DETE does not name", async () => {
    expect(await run({}, { general: undefined })).toMatchObject(REFUSED_6);
    expect(await run({}, { general: null as unknown as number })).toMatchObject(REFUSED_6);
    expect(await run({}, { generalLower: undefined })).toMatchObject(REFUSED_6);
    expect(await run({}, { generalQuotaFullCodes: ["6145"] })).toMatchObject(REFUSED_6);
    expect(await run({ employer: "Care Recruitment Ltd" })).toMatchObject({ ...REFUSED_6, agency: true });
    expect(await run({ description: "Caring for my father at home. Salary €33,000." })).toMatchObject(REFUSED_6);
    expect(await run({ employer: "" })).toMatchObject({ bucket: "rejected" });
    for (const title of ["Senior Healthcare Assistant", "Social Care Worker", "Support Worker"]) expect(await run({ title }), title).toMatchObject(REFUSED_6);
  });
  it("reads the advertiser's description (about): a recruitment firm or a household there is refused; a care company passes", async () => {
    expect(await run({ about: "We are a healthcare recruitment company placing staff with clients." })).toMatchObject(REFUSED_6);
    expect(await run({ about: "We are looking for a carer for our elderly mother." })).toMatchObject(REFUSED_6);
    expect(await run({ about: "A family-run nursing home caring for 60 residents." })).toMatchObject(PASS);
  });
  it("leaves a low-confidence 6145 to the admin queue stage, and the chef quota does not touch care", async () => {
    const a = await assess(advert(), { ...data(), matcher: async () => ({ occupationCode: "6145", onCriticalSkillsList: "no", confidence: "low" }) });
    expect(a).toMatchObject({ stage: "5 unsure occupation (admin queue)", bucket: "queue" });
    expect(await run({}, { generalQuotaFullCodes: ["5434"] })).toMatchObject(PASS);
  });
  it("keeps hostile titles, employers and text as data, fast", async () => {
    const t0 = performance.now();
    const a = await run({ title: `Healthcare Assistant ${"carer ".repeat(5000)}`.slice(0, 300), employer: `${"(".repeat(150)}Care`, description: `${"her ".repeat(20_000)} Salary €33,000.` });
    expect(a.permit === "general" && a.bucket === "stated_pay").toBe(false); // the odd employer name leaves the Irish check unsure
    expect(privateHouseholdWord("x", "<script>alert(1)</script> Carer", "'; drop table job; --")).toBeNull();
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("generalRoute for a live care job (#93)", () => {
  const route = (o: { title?: string; employer?: string; low?: number | null } = {}, m: Partial<Minimums> = {}) =>
    generalRoute("6145", o.title ?? "Healthcare Assistant", o.employer ?? "Fake Nursing Home Ltd", o.low === undefined ? 32691 : o.low, null, { ...GENERAL, ...m });
  it("keeps stated pay at or over the lower minimum, drops everything else", () => {
    expect(route()).toBe("stated_pay");
    expect(route({ low: 32690 })).toBeUndefined();
    expect(route({ low: null })).toBeUndefined();
    expect(route({}, { generalLower: 33000 })).toBeUndefined();
    expect(route({}, { generalQuotaFullCodes: ["6145"] })).toBeUndefined();
    expect(route({}, { general: undefined })).toBeUndefined();
    expect(route({ title: "Senior Care Worker" })).toBeUndefined();
    expect(route({ title: "Home Carer (Live-in)" })).toBeUndefined();
    expect(route({ employer: "" })).toBeUndefined();
    expect(generalJob("6145", "Healthcare Assistant", "Hays Recruitment", GENERAL)).toBe(false);
    expect(generalJob("6146", "Healthcare Assistant", "Fake Nursing Home Ltd", GENERAL)).toBe(false);
  });
});
