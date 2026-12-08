// Unit (CH1): a General chef job reads "General permit eligible" on every card and on the job page, with the chef conditions and no Critical Skills lines;
// the Critical Skills job is unchanged; the occupation page states the DETE exception for 5434. Fixtures only, no network.
import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { OccupationView, type OccupationData } from "../occupations/occupation-view";
import { OccupationTile } from "../occupations/tile";
import { ResultCard, TileCard } from "./card";
import { JobView, generalChefNotes } from "./job-view";
import { NOW, card, job } from "./test-fixtures";

vi.mock("server-only", () => ({}));

const chef = (title: string, o = {}) => job({ title, occupationCode: "5434", permitType: "general", badge: "general_permit_eligible", salaryLow: 40000, salaryHigh: 40000, salaryLine: "€40,000", ...o });
const page = (j = chef("Head Chef")) => html(<JobView job={j} now={NOW} path="/jobs/head-chef-1042" similar={[]} />);

describe("the General permit badge", () => {
  const c = card({ badge: "general_permit_eligible" });
  it("shows on every card and tile, never as Critical Skills", () => {
    for (const h of [html(<TileCard job={c} />), html(<ResultCard job={c} now={NOW} signedIn={false} saved={false} path="/jobs" />),
      html(<OccupationTile job={c} now={NOW} signedIn={false} saved={false} path="/occupations/x" />)]) {
      expect(h).toContain("General permit eligible");
      expect(h).toContain('data-badge="general"');
      expect(h).not.toContain("Critical Skills eligible");
    }
  });
  it("leaves a Critical Skills card as it was", () => {
    const h = html(<TileCard job={card()} />);
    expect(h).toContain("Critical Skills eligible");
    expect(h).not.toContain("General permit eligible");
  });
});

describe("a General chef job page", () => {
  it("says what a head chef needs: 5 years, no fast food, the General minimum, the employer's own test", () => {
    const h = page();
    for (const t of ["General permit eligible", "This is a General Employment Permit job.", "You need at least 5 years&#x27; experience as an executive, head or sous chef.",
      "Not for fast food outlets.", "The General permit minimum is €36,605 a year.", "must also meet the General permit&#x27;s own conditions, including the labour market test"]) expect(h).toContain(t);
  });
  it("a chef de partie and a commis chef need 2 years", () => {
    expect(page(chef("Chef de Partie"))).toContain("at least 2 years&#x27; experience as a chef de partie.");
    expect(page(chef("Commis Chef"))).toContain("at least 2 years&#x27; experience as a commis chef.");
  });
  it("shows no Critical Skills line, no graduate rate, no degree box", () => {
    const h = page(chef("Head Chef", { salaryLow: 30000, salaryHigh: 45000, salaryLine: "€30,000 to €45,000", salaryRangeCrosses: true }));
    for (const t of ["Critical Skills eligible", "Critical Skills permit needs", "Recent graduates", "€36,848", "€40,904", "relevant degree"]) expect(h).not.toContain(t);
  });
  it("renders a hostile title escaped", () => {
    const h = page(chef("Head Chef <script>alert(1)</script>"));
    expect(h).not.toContain("<script>alert");
    expect(h).toContain("&lt;script&gt;");
  });
  it("adds the notes only to a General badge job on a title that names one of the five roles", () => {
    expect(generalChefNotes(chef("Pastry Chef"))).toEqual([]);
    expect(generalChefNotes(chef("Head Chef", { badge: "sponsor_confirmed" }))).toEqual([]);
    expect(generalChefNotes(chef("Head Chef", { permitType: "critical_skills" }))).toEqual([]);
  });
  it("a Critical Skills job keeps its lines", () => {
    const h = html(<JobView job={job()} now={NOW} path="/jobs/x" similar={[]} />);
    expect(h).toContain("Critical Skills permit needs a job offer of at least 2 years.");
    expect(h).not.toContain("General Employment Permit job");
  });
});

describe("the occupation page of chefs", () => {
  const occ = (code: string): OccupationData => ({
    code, entries: [{ list: "ineligible", title: "Chefs" }], listStatus: "ineligible", minimums: null,
    jobs: { jobs: [card({ badge: "general_permit_eligible" })], count: { n: 1, more: false }, signInForMore: false }, quota: "none", text: null, rulesCheckedOn: "2026-11-12", registration: null,
  });
  const view = (code: string) => html(<OccupationView occupation={occ(code)} name="Chefs" now={NOW} path="/occupations/chefs" signedIn={false} />);
  it("5434 states the exception beside the Ineligible list status; another ineligible code does not", () => {
    const h = view("5434");
    expect(h).toContain("On the Ineligible list, with an exception");
    expect(h).toContain("General Employment Permit at an establishment that is not a fast food outlet");
    expect(view("1225")).not.toContain("exception");
  });
});
