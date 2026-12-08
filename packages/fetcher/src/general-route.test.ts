// CH1: the rules matcher the fetch runs with (run/main.ts) sends each chef role DETE excepts down the General route of the real chain. No network.
import { describe, expect, it } from "vitest";
import { rulesMatcher } from "@portal/matcher";
import { assess, CHAIN_RULES_V1 } from "@portal/rules";

const data = { deteNames: new Set<string>(), publicPayCandidates: new Map(), bigCompanyNames: CHAIN_RULES_V1.bigCompanyNames, matcher: rulesMatcher,
  minimums: { ...CHAIN_RULES_V1.minimums, general: 36605, generalLower: 32691, generalLowerCodes: ["6145"], generalQuotaFullCodes: [] } };
const ad = (title: string) => ({ source: "jobsireland", employer: "The Harbour Hotel", title, location: "Galway, Ireland", description: "A busy hotel kitchen in Galway. Salary €38,000 a year." });

describe("the real rules matcher on the General chef route (CH1)", () => {
  it.each(["Head Chef", "Executive Chef", "Sous Chef", "Chef de Cuisine", "Chef de Partie", "Commis Chef"])("%s passes on the General permit", async (title) => {
    expect(await assess(ad(title), data)).toMatchObject({ occupationCode: "5434", occupationConfidence: "high", stage: "PASS (General permit chef, salary stated)", bucket: "stated_pay", permit: "general" });
  });
  it.each(["Junior Sous Chef", "Chef", "Pastry Chef"])("%s stays refused at stage 6", async (title) => {
    expect(await assess(ad(title), data)).toMatchObject({ stage: "6 not on Critical Skills list", bucket: "rejected" });
  });
});
