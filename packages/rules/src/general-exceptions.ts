// CH2 (8 December 2026): the trades DETE's Ineligible Occupations List excepts, so a job in them can get a General Employment Permit
// (packages/fetcher/data/occupation-lists.json, entries "with the exception of"). The entry text, word for word:
//   8211 "Large goods vehicle drivers (with the exception of heavy goods vehicle drivers who have- a category CE or C1E driving licence, or an equivalent
//        category to a category CE or C1E driving licence identified through a mutual recognition agreement ...)"
//   8213 "Bus and coach drivers (with the exception of bus and coach drivers who have- A category D, DE, D1 or D1E driving licence, or an equivalent ...)"
//   9111 "Farm workers (with the exception of dairy farm assistants) (with the exception of pig farm assistants)"
//   8111 "Food, drink and tobacco process operatives (with the exception of Computer Numerical Control Operative Meat processor operative Seafood Operative)"
//   8112 to 8129 (not 8113 or 8128, which are not on the list): "(with the exception of Computer Numerical Control Operative)"
//   5319 "Other construction and building trades (with the exception of Plastic Lining Technicians Steel Fixers Fencing Operators / Erectors Curtain Wallers)"
//   5433 "Fishmongers and poultry dressers (with the exception of fish filleter)"
//   9119 "Other fishing and other general agriculture occupations (with the exception of horticulture worker)"
//   8229 "Other mobile machine drivers and operatives (with the exception of Concrete Pump Operator)"
// The two driver exceptions turn on a licence, which the advert must state: the code alone does not show it. The rest are by title. A code that
// does not match its title gives null (a wrongly coded job gets no badge). Lower minimum pay (EUR 32,691, S.I. 643/2025 Schedule 8 Part 3,
// "Horticulture worker or meat processor operative"): only those two titles. A meat deboner is not named there, so it stays at the standard pay.
// The chef exception is in chef.ts. Paramedics (6142) are not here: the matcher codes them 3213, a Critical Skills code.
// ponytail: a keyword test on the licence, a "desirable" or "not required" next to it is read as not shown. Upgrade path: staff review of driver jobs.

export type GeneralException = { label: string; minimum: "standard" | "lower"; conditions: string[] };

const TITLE_MAX = 300;
const TEXT_MAX = 30_000;

// Licence words. Bare "CE" only with a licence word beside it ("CE marking" and "CE certified" are not licences); "Class 1" is not DETE's wording.
const LICENCE_CE = /\bc1?\s*\+\s*e\b|\be\s*\+\s*c1?\b|\bc1e\b|\b(cat(egory)?|class|code|licen[cs]e)\.?[\s:]*ce\b|\bce\s+(cat(egory)?|class|licen[cs]e|licen[cs]ed|driving|driver)\b|\(\s*ce\s*\)/g;
const LICENCE_D = /\bd1?\s*\+\s*e\b|\bd1e\b|\b(cat(egory)?|class|code|licen[cs]e)\.?[\s:]*d(1|e)?\b|\bd(1|e)?\s+(cat(egory)?|class|licen[cs]e|licen[cs]ed|driving)\b|\(\s*(d1|de)\s*\)/g;
const HEDGE = /\b(desirable|advantage|advantageous|preferred|preference|not (required|essential|necessary|needed)|beneficial|an asset|willing to (obtain|get|train)|working towards)\b/;

/** True when the text names the licence and does not call it optional right beside it. */
function licenceShown(licence: RegExp, text: string): boolean {
  for (const m of text.matchAll(licence)) {
    const near = text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 30);
    if (!HEDGE.test(near)) return true;
  }
  return false;
}

const HGV_TITLE = /\b(hgv|lgv|heavy goods|truck|artic|articulated|lorry|rigid)\W+dri[vb]ers?\b|\bdri[vb]ers?\W+(hgv|lgv|c ?\+ ?e|artic)\b/;
const BUS_TITLE = /\b(bus|minibus|coach)\W+dri[vb]ers?\b/;
const NOT_WORKER = /\b(trainer|instructor|assessor|mechanics?|fitter|technician|engineer|manager|supervisor|dispatcher|coordinator|controller)\b/;
const FARM = /\b(dairy|pig)\s+(farm\s+)?assis\w*/;
const MEAT = /\bmeat\s+process(ing|or)\s+operat(ive|or)s?\b/;
const MEAT_BONER = /\b(de ?)?boners?\b/;
const SEAFOOD = /\bseafood\s+(process(ing|or)\s+)?operat(ive|or)s?\b/;
const CNC = /^(?=.*\b(cnc|computer numerical control(led)?)\b)(?=.*\boperat(or|ive)s?\b)(?!.*\b(machinists?|setters?|programmers?|toolmakers?)\b)/;
const CNC_CODES = new Set(["8111", "8112", "8114", "8115", "8116", "8117", "8118", "8119", "8121", "8122", "8123", "8124", "8125", "8126", "8127", "8129"]);
const NAMED: [string, RegExp, string, "standard" | "lower"][] = [
  ["5319", /\bplastic\s+lining\s+technicians?\b/, "plastic lining technician", "standard"],
  ["5319", /\bsteel ?fixers?\b/, "steel fixer", "standard"],
  ["5319", /\bfenc(ing|e)\s+(operat(or|ive)s?|erectors?)\b/, "fencing operator or erector", "standard"],
  ["5319", /\bcurtain[- ]?wallers?\b/, "curtain waller", "standard"],
  ["5433", /\b(fish\s+)?filleters?\b/, "fish filleter", "standard"],
  ["9119", /\bhorticultur(e|al)\s+(workers?|operatives?)\b/, "horticulture worker", "lower"],
  ["8229", /\bconcrete\s+pump\s+operat(or|ive)s?\b/, "concrete pump operator", "standard"],
];

/** The codes `generalException` can answer for (the route table has one row each). */
export const GENERAL_EXCEPTION_CODES: readonly string[] = [...new Set(["8211", "8213", "9111", ...CNC_CODES, ...NAMED.map(([c]) => c)])];

/**
 * The DETE exception a job falls under, with the worker-side conditions, or null when the advert does not show one. `code` is the matcher's four-digit code.
 * `description` null: the advert text is not known (the nightly recheck), so the title alone is read and the driver licence is not tested.
 */
export function generalException(code: string, title: string, description: string | null): GeneralException | null {
  const t = (title ?? "").slice(0, TITLE_MAX).toLowerCase(), textKnown = description !== null;
  const text = `${t}\n${(description ?? "").slice(0, TEXT_MAX).toLowerCase()}`;
  const ok = (label: string, minimum: "standard" | "lower" = "standard", conditions: string[] = []) => ({ label, minimum, conditions });
  if (code === "8211") {
    if (NOT_WORKER.test(t) || !HGV_TITLE.test(t) || (textKnown && !licenceShown(LICENCE_CE, text))) return null;
    return ok("heavy goods vehicle driver with a CE or C1E licence", "standard", ["You need a category C+E or C1E driving licence."]);
  }
  if (code === "8213") {
    if (NOT_WORKER.test(t) || !BUS_TITLE.test(t) || (textKnown && !licenceShown(LICENCE_D, text))) return null;
    return ok("bus or coach driver with a D, DE, D1 or D1E licence", "standard", ["You need a category D, DE, D1 or D1E driving licence."]);
  }
  if (code === "9111") return FARM.test(t) && !NOT_WORKER.test(t) ? ok("dairy or pig farm assistant") : null;
  if (CNC_CODES.has(code) && CNC.test(t) && !NOT_WORKER.test(t)) return ok("computer numerical control operative");
  if (code === "8111") {
    if (MEAT.test(t)) return ok("meat processor operative", "lower");
    if (MEAT_BONER.test(t)) return ok("meat boner or deboner");
    if (SEAFOOD.test(t)) return ok("seafood operative");
    return null;
  }
  const hit = NAMED.find(([c, rx]) => c === code && rx.test(t));
  return hit ? ok(hit[2], hit[3]) : null;
}
