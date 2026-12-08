// CH1: the General permit route for chef roles DETE excepts (assess.ts `generalChef`, `generalRoute`). Made-up adverts; the matcher is a fake that answers 5434.
import { describe, expect, it } from "vitest";
import { HSE_ENTRY } from "../employers";
import { CHAIN_RULES_V1, type Minimums } from "../snapshot";
import { assess, generalChef, generalRoute, PERMIT_BADGE, type AdvertInput, type ChainData } from "./assess";

const GENERAL: Minimums = { ...CHAIN_RULES_V1.minimums, general: 36605, generalLower: 32691, generalLowerCodes: ["6145"], generalQuotaFullCodes: [] };
const CHEF = async () => ({ occupationCode: "5434", onCriticalSkillsList: "no" as const, confidence: "high" as const });
const data = (m: Partial<Minimums> = {}): ChainData => ({
  deteNames: new Set(), publicPayCandidates: new Map([[HSE_ENTRY, 1]]), bigCompanyNames: CHAIN_RULES_V1.bigCompanyNames, minimums: { ...GENERAL, ...m }, matcher: CHEF,
});
const advert = (o: Partial<AdvertInput> = {}): AdvertInput => ({
  source: "jobsireland", employer: "The Harbour Hotel", title: "Head Chef", location: "Galway, Ireland",
  description: "A busy hotel kitchen. Salary €36,605 a year. Permanent full time role.", employmentType: "", salaryBox: "", ...o,
});
const run = (o: Partial<AdvertInput> = {}, m: Partial<Minimums> = {}) => assess(advert(o), data(m));
const PASS = { stage: "PASS (General permit chef, salary stated)", bucket: "stated_pay", permit: "general" } as const;
const REFUSED_6 = { stage: "6 not on Critical Skills list", bucket: "rejected", permit: "critical_skills" } as const;

describe("the General chef route (CH1)", () => {
  it("refuses on the advertiser's own description: a takeaway, or a recruitment firm posting for a client (8 Dec hand check)", async () => {
    expect(await run({ about: "Chinese takeaway shop" })).toMatchObject(REFUSED_6);
    expect(await run({ about: "Consultory and Recruitment" })).toMatchObject(REFUSED_6);
    expect(await run({ about: "Hotel" })).toMatchObject(PASS);
  });
  it("passes each of the five roles at the General minimum, with the General permit", async () => {
    for (const title of ["Head Chef", "Executive Chef", "Sous Chef", "Chef de Cuisine", "Chef de Partie", "Commis Chef"])
      expect(await run({ title }), title).toMatchObject({ ...PASS, salaryLow: 36605, salaryCheck: "pass", contract: null });
  });
  it("refuses pay below the General minimum, pay not stated and a range that crosses it (no range or big-company rule here)", async () => {
    expect(await run({ description: "Salary €36,604 a year." })).toMatchObject({ stage: "8 General permit: salary below €36,605", bucket: "rejected", permit: "general" });
    expect(await run({ description: "Great kitchen, no pay given." })).toMatchObject({ stage: "8 General permit: no salary stated", bucket: "rejected" });
    expect(await run({ description: "Salary €30,000 to €40,000 a year." })).toMatchObject({ stage: "8 General permit: range crosses €36,605", bucket: "rejected" });
    // an HSE kitchen below the minimum is still refused, never the public pay bucket
    expect(await run({ employer: "Health Service Executive", description: "Salary €30,000 a year." })).toMatchObject({ bucket: "rejected" });
  });
  it("keeps today's stage for a chef the exception does not name", async () => {
    for (const title of ["Junior Sous Chef", "Chef", "Pastry Chef", "Breakfast Chef", "Commis Waiter"]) expect(await run({ title }), title).toMatchObject(REFUSED_6);
  });
  it("keeps today's stage for fast food, an agency, a full quota and no General minimum in force", async () => {
    expect(await run({ employer: "Supermac's" })).toMatchObject(REFUSED_6);
    expect(await run({ description: "Head chef for our drive thru. Salary €40,000." })).toMatchObject(REFUSED_6);
    expect(await run({ employer: "Kitchen Recruitment Ltd" })).toMatchObject({ ...REFUSED_6, agency: true });
    expect(await run({}, { generalQuotaFullCodes: ["5434"] })).toMatchObject(REFUSED_6);
    expect(await run({}, { general: undefined })).toMatchObject(REFUSED_6);
    expect(await run({}, { general: null as unknown as number })).toMatchObject(REFUSED_6);
  });
  it("passes a 12-month contract (the 2-year rule is Critical Skills only), and the #95 contract wording does not queue it", async () => {
    expect(await run({ description: "12 month fixed term contract. Salary €40,000 a year." })).toMatchObject({ ...PASS, contract: null });
  });
  it("still runs the Irish employer check and the test posting rule", async () => {
    expect(await run({ title: "Head Chef test job do not apply" })).toMatchObject({ stage: "0 test posting", bucket: "rejected" });
    expect(await run({ location: "London, UK" })).toMatchObject({ stage: "3 not in Ireland", bucket: "rejected" });
  });
  it("leaves a low-confidence chef to the admin queue stage, as any low-confidence match", async () => {
    const a = await assess(advert(), { ...data(), matcher: async () => ({ occupationCode: "5434", onCriticalSkillsList: "no", confidence: "low" }) });
    expect(a).toMatchObject({ stage: "5 unsure occupation (admin queue)", bucket: "queue" });
  });
  it("does not change a Critical Skills pass, which carries its own permit and badge", async () => {
    const a = await assess(advert({ title: "Platform Engineer", description: "Salary €60,000 a year." }), { ...data(), matcher: async () => ({ occupationCode: "2134", onCriticalSkillsList: "yes", confidence: "high" }) });
    expect(a).toMatchObject({ stage: "PASS (salary stated)", bucket: "stated_pay", permit: "critical_skills" });
    expect(PERMIT_BADGE[a.permit]).toBe("critical_skills_eligible");
    expect(PERMIT_BADGE.general).toBe("general_permit_eligible");
  });
  it("keeps hostile titles and employers as data, fast", async () => {
    const t0 = performance.now();
    const a = await run({ title: `Head Chef ${"chef ".repeat(5000)}`.slice(0, 300), employer: `${"(".repeat(150)}Hotel`, description: "x ".repeat(14_000) });
    expect(a.bucket).not.toBe("stated_pay"); // no pay stated (the odd employer name also leaves the Irish check unsure)
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("generalRoute: the recheck of a live General job (#93)", () => {
  it("keeps stated pay at or over the minimum and drops everything else", () => {
    expect(generalRoute("5434", "Head Chef", "The Harbour Hotel", 36605, null, GENERAL)).toBe("stated_pay");
    expect(generalRoute("5434", "Head Chef", "The Harbour Hotel", 36604, 40000, GENERAL)).toBeUndefined();
    expect(generalRoute("5434", "Head Chef", "The Harbour Hotel", null, null, GENERAL)).toBeUndefined();
    expect(generalRoute("5434", "Head Chef", "The Harbour Hotel", 40000, null, { ...GENERAL, general: 41000 })).toBeUndefined();
    expect(generalRoute("5434", "Head Chef", "The Harbour Hotel", 40000, null, { ...GENERAL, generalQuotaFullCodes: ["5434"] })).toBeUndefined();
    expect(generalRoute("5434", "Head Chef", "The Harbour Hotel", 40000, null, { ...GENERAL, general: undefined })).toBeUndefined();
    expect(generalRoute("5434", "Chef", "The Harbour Hotel", 40000, null, GENERAL)).toBeUndefined();
    expect(generalRoute("2134", "Head Chef", "The Harbour Hotel", 40000, null, GENERAL)).toBeUndefined();
    expect(generalChef("5434", "Sous Chef", "Hays Recruitment", GENERAL)).toBe(false);
  });
});
