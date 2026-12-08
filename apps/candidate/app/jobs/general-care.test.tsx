// Unit (CH2): a General care job (6145) reads "General permit eligible" with the care lines (the permit, the lower minimum on its week, QQI Level 5 by the
// renewal, no private household, the employer's test) and no Critical Skills or chef lines. Fixtures only, no network.
import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { JobView, generalNotes } from "./job-view";
import { MINIMUMS, NOW, job } from "./test-fixtures";

vi.mock("server-only", () => ({}));

const M = { ...MINIMUMS, generalLower: 32691 };
const care = (title = "Healthcare Assistant", o = {}) =>
  job({ title, occupationCode: "6145", sector: "care", permitType: "general", badge: "general_permit_eligible", salaryLow: 32691, salaryHigh: 32691, salaryLine: "€32,691", minimums: M, ...o });
const page = (j = care()) => html(<JobView job={j} now={NOW} path="/jobs/healthcare-assistant-1042" similar={[]} />);

describe("a General care job page", () => {
  it("says the permit, the lower minimum on a 39-hour week, QQI Level 5 by the renewal, no private household and the employer's own test", () => {
    const h = page();
    for (const t of ["General permit eligible", "This is a General Employment Permit job.", "The General permit minimum for care work is €32,691 a year, on a 39-hour week.",
      "To renew the permit after 2 years working in Ireland, DETE expects a relevant QQI Level 5 qualification.", "Not for work in a private household.",
      "must also meet the General permit&#x27;s own conditions, including the labour market test"]) expect(h).toContain(t);
  });
  it("shows no Critical Skills line, no chef line and no 68,911 or 36,605 figure", () => {
    const h = page();
    for (const t of ["Critical Skills eligible", "Critical Skills permit needs", "€68,911", "€36,605", "€40,904", "fast food", "years&#x27; experience"]) expect(h).not.toContain(t);
  });
  it("the notes need the General badge, the General permit and a care role DETE names", () => {
    expect(generalNotes(care("Social Care Worker"))).toEqual([]);
    expect(generalNotes(care("Healthcare Assistant", { badge: "critical_skills_eligible" }))).toEqual([]);
    expect(generalNotes(care("Healthcare Assistant", { permitType: "critical_skills" }))).toEqual([]);
    expect(generalNotes(care("Healthcare Assistant", { minimums: { ...M, general: null, generalLower: null } })).map(([, t]) => t).join(" ")).not.toContain("€");
  });
  it("renders a hostile title escaped", () => {
    const h = page(care("Healthcare Assistant <img src=x onerror=alert(1)>"));
    expect(h).not.toContain("<img src=x");
    expect(h).toContain("&lt;img src=x");
  });
});
