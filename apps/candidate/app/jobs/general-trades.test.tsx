// Unit (CH2): a General trade job (a DETE exception on its Ineligible list) reads "General permit eligible" with the trade lines (the permit, the exception,
// the licence it needs, the minimum from the title, the employer's test) and no Critical Skills, chef or care lines. Fixtures only, no network.
import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { OccupationView, type OccupationData } from "../occupations/occupation-view";
import { generalMinimumOf } from "./degree";
import { JobView, generalNotes, resultOf } from "./job-view";
import { MINIMUMS, NOW, card, job } from "./test-fixtures";

vi.mock("server-only", () => ({}));

const M = { ...MINIMUMS, generalLower: 32691 };
const trade = (title = "HGV Driver", code = "8211", o = {}) =>
  job({ source: "fetched", title, occupationCode: code, sector: null, permitType: "general", badge: "general_permit_eligible", salaryLow: 40000, salaryHigh: 40000, salaryLine: "€40,000", minimums: M, ...o });
const page = (j = trade()) => html(<JobView job={j} now={NOW} path="/jobs/hgv-driver-1042" similar={[]} />);

describe("a General trade job page", () => {
  it("an HGV driver: the permit, the exception, the licence, the standard minimum and the employer's own test", () => {
    const h = page();
    for (const t of ["General permit eligible", "This is a General Employment Permit job.", "makes an exception for this job: heavy goods vehicle driver with a CE or C1E licence.",
      "You need a category C+E or C1E driving licence.", "The General permit minimum for this job is €36,605 a year, on a 39-hour week.",
      "must also meet the General permit&#x27;s own conditions, including the labour market test"]) expect(h).toContain(t);
    for (const t of ["Critical Skills eligible", "Critical Skills permit needs", "€68,911", "€40,904", "fast food", "private household", "QQI"]) expect(h).not.toContain(t);
  });
  it("the minimum is the title's: lower for a meat processor operative, standard for a deboner in the same code", () => {
    const meat = generalNotes(trade("Meat Processor Operative", "8111")).map(([, t]) => t).join(" ");
    expect(meat).toContain("€32,691");
    expect(meat).not.toContain("licence");
    expect(generalNotes(trade("Meat Deboner", "8111")).map(([, t]) => t).join(" ")).toContain("€36,605");
    expect(resultOf(trade("Meat Processor Operative", "8111", { salaryLow: 33000, salaryHigh: 33000 }), "none")).toEqual({ kind: "minimum", minimum: 32691, standing: "clears", basis: null });
    expect(resultOf(trade("Seafood Operative", "8111", { salaryLow: 33000, salaryHigh: 33000 }), "none")).toMatchObject({ minimum: 36605, standing: "below" });
  });
  it("only a fetched General job reads the title; chef, care and employer General jobs keep their code's minimum", () => {
    expect(generalMinimumOf(M, "8111", "lower")).toBe(32691);
    expect(generalMinimumOf(M, "8111", "standard")).toBe(36605);
    expect(generalMinimumOf(M, "8111")).toBe(36605);
    expect(generalMinimumOf(M, "6145")).toBe(32691);
    expect(generalMinimumOf(M, "5434")).toBe(36605);
    expect(generalMinimumOf({ ...M, general: null }, "9119", "lower")).toBeNull();
    expect(resultOf(trade("Head Chef", "5434", { salaryLow: 33000, salaryHigh: 33000 }), "none")).toMatchObject({ minimum: 36605 });
    expect(resultOf(trade("Healthcare Assistant", "6145", { salaryLow: 33000, salaryHigh: 33000 }), "none")).toMatchObject({ minimum: 32691 });
    expect(resultOf(trade("Meat Processor Operative", "8111", { badge: "sponsor_confirmed", salaryLow: 33000, salaryHigh: 33000 }), "none")).toMatchObject({ minimum: 36605 });
  });
  it("the notes need the General badge, the General permit and a title in the exception", () => {
    expect(generalNotes(trade("HGV Mechanic"))).toEqual([]);
    expect(generalNotes(trade("HGV Driver", "8211", { badge: "critical_skills_eligible" }))).toEqual([]);
    expect(generalNotes(trade("HGV Driver", "8211", { permitType: "critical_skills" }))).toEqual([]);
    expect(generalNotes(trade("HGV Driver", "8211", { minimums: { ...M, general: null, generalLower: null } })).map(([, t]) => t).join(" ")).not.toContain("€");
  });
  it("renders a hostile title escaped", () => {
    const h = page(trade("HGV Driver <img src=x onerror=alert(1)>"));
    expect(h).not.toContain("<img src=x");
    expect(h).toContain("&lt;img src=x");
  });
});

describe("the occupation page of a trade (CH2)", () => {
  const occ = (code: string): OccupationData => ({
    code, entries: [{ list: "ineligible", title: "Large goods vehicle drivers" }], listStatus: "ineligible", minimums: null,
    jobs: { jobs: [card({ badge: "general_permit_eligible" })], count: { n: 1, more: false }, signInForMore: false }, quota: "none", text: null, rulesCheckedOn: "2026-11-12", registration: null,
  });
  const view = (code: string) => html(<OccupationView occupation={occ(code)} name="Drivers" now={NOW} path="/occupations/drivers" signedIn={false} />);
  it("8211 states DETE's exception and the General permit beside the Ineligible status; an Ineligible code with no route does not", () => {
    const h = view("8211");
    for (const t of ["On the Ineligible list, with an exception", "category CE or C1E driving licence", "General Employment Permit"]) expect(h).toContain(t);
    expect(view("8131")).not.toContain("exception");
  });
});
