// New rules (A, B, C of brief R1) through the real chain: the real rules matcher and the real `assess`. Made-up adverts only.
import { assess, CHAIN_RULES_V1, generalException, type AdvertInput } from "@portal/rules";
import { describe, expect, it } from "vitest";
import { rulesMatcher } from "./index";

const data = { deteNames: new Set<string>(), publicPayCandidates: new Map<string, 1 | 2>(), ...CHAIN_RULES_V1, matcher: rulesMatcher };
const advert = (o: Partial<AdvertInput> = {}): AdvertInput => ({
  source: "greenhouse",
  employer: "Example Ltd",
  title: "Software Engineer",
  location: "Dublin, Ireland",
  description: "Build services for our customers. Permanent role.",
  employmentType: "full-time",
  salaryBox: "€70,000",
  ...o,
});
const run = (o: Partial<AdvertInput> = {}) => assess(advert(o), data);

describe("the control advert passes", () => {
  it("stated pay, permanent, no refusal wording", async () => {
    expect(await run()).toMatchObject({ stage: "PASS (salary stated)", bucket: "stated_pay" });
  });
});

describe("A: a required EU member state nationality is sponsorship refused", () => {
  it.each([
    "This role requires you to be a national of an EU member state",
    "This role requires you to be a national of an EU Member state.",
    "Candidate must be a national of an EU member state and residing in the EU",
  ])("%j stops at stage 4", async (line) => {
    const a = await run({ description: `Build services for our customers.\n- ${line}\n- Python` });
    expect(a).toMatchObject({ stage: "4 says no sponsorship", bucket: "rejected" });
    expect(a.reason).toMatch(/national of an EU/i);
  });
});

describe("B: maternity cover is a contract under two years", () => {
  it("stops at stage 7", async () => {
    const a = await run({ description: "This role provides maternity cover for a Software Engineer in our team." });
    expect(a).toMatchObject({ stage: "7 contract under 2 years", bucket: "rejected", contract: "short" });
  });
});

describe("C: yearly pay written with a slash is read", () => {
  it("a salary box of two /yr amounts passes on stated pay", async () => {
    const a = await run({ salaryBox: "€80,000.00/yr - €90,000.00/yr" });
    expect(a).toMatchObject({ stage: "PASS (salary stated)", salaryLow: 80000, salaryHigh: 90000 });
  });
  it("a yearly figure below the minimum is rejected on pay, not skipped", async () => {
    expect(await run({ salaryBox: "€30,000/year" })).toMatchObject({ stage: "8 salary below €40,904" });
  });
  it("a revenue figure is still not pay", async () => {
    const a = await run({ salaryBox: "", description: "Our turnover is €2bn/year. Permanent role." });
    expect(a).toMatchObject({ salaryCheck: "not stated", stage: "8 no salary, not a big company" });
  });
});

// CH2 (8 December 2026): every title a trade rule codes is one the exception test in @portal/rules names, and the reverse, so the route table
// built on both cannot disagree about a job. Made-up titles; licence words stand in for the advert text.
describe("CH2: the trade title rules and generalException agree", () => {
  const LICENCE = "C+E licence. Category D licence.";
  it.each([
    "HGV Driver", "Artic Truck Driver", "Heavy Goods Vehicle (HGV) Drivers", "Lorry Driver", "Bus Driver - Nenagh", "Bus & Coach Drivers", "Dairy Farm Assistant", "Pig Farm Assistants", "Meat Processing Operative",
    "Meat Deboner", "Seafood Operative", "Steel Fixer", "Curtain Waller", "Fencing Erector", "Plastic Lining Technician", "Fish Filleter", "Horticulture Worker", "Concrete Pump Operator", "CNC Operator", "Computer Numerical Control Operatives",
  ])("%s", async (title) => {
    const { occupationCode, onCriticalSkillsList } = await rulesMatcher(title, "");
    expect(onCriticalSkillsList).toBe("no");
    expect(generalException(occupationCode, title, LICENCE), `${title} coded ${occupationCode}`).not.toBeNull();
  });
  it.each(["HGV Mechanic", "Delivery Driver", "Concrete Pump Operative", "Fencing Operative", "CNC Machinist", "Butcher"])("%s is not an exception", async (title) => {
    const { occupationCode } = await rulesMatcher(title, "");
    expect(generalException(occupationCode, title, LICENCE)).toBeNull();
  });
});
