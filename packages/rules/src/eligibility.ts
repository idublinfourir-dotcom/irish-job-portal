// The eligibility checker (#94, #223): a pure function from a person's or an offer's facts to "qualifies or not, which minimum, why".
// Built on the same numbers as the badges: the rules snapshot (#229), its minimums and its Critical Skills / Ineligible lists. The caller passes it.
import { GENERAL_EXCEPTION_CODES } from "./general-exceptions";
import { isSoc2010 } from "./soc";
import { generalMinimum, type Minimums } from "./snapshot";
import { minimumForHours, standingLine } from "./thresholds";

export type OccupationLists = readonly { code: string; list: string }[];
export type EligibilityInput = {
  occupationCode: string;
  /** Gross pay for a year, in euro. */
  annualPay: number;
  relevantDegree: boolean;
  /** "YYYY-MM": the month the degree was awarded. Only read with a relevant degree. */
  degreeAwardMonth?: string | null;
  /** null: permanent, or no end date. */
  contractMonths: number | null;
  /** Default 39, DETE's standard week. */
  weeklyHours?: number;
};
export type EligibilityReason =
  | "unknown_code" | "ineligible" | "contract_too_short" | "listed_degree" | "recent_graduate" | "non_list_route"
  | "below_minimum" | "degree_needed" | "non_list_route_blocked";
export type EligibilityResult = { qualifies: boolean; reason: EligibilityReason; minimum: number | null; why: string; standingLine: string; rulesCheckedOn: string };

/** A bad input (not a bad case): the route answers 400. */
export class BadEligibilityInput extends Error {}

const eur = (n: number) => `€${n.toLocaleString("en-IE", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2 })}`;
/** Chefs: DETE's Ineligible entry for 5434 has an exception (CH1, chef.ts), so "Ineligible" alone would contradict a General chef job. */
export const CHEF_CODE = "5434";
export const chefExceptionLine = (general?: number | null) =>
  `Chefs have an exception: an executive, head or sous chef with 5 years' experience, or a chef de partie or commis chef with 2 years' experience, can get a General Employment Permit at an establishment that is not a fast food outlet${general ? ` (minimum ${eur(general)} a year)` : ""}.`;
/** Care workers (6145, on neither list) have the General permit at its lower minimum (CH2, care.ts), so "pay of €68,911 or more is needed" alone would contradict a General care job. */
export const CARE_CODE = "6145";
export const careLine = (m: Pick<Minimums, "general" | "generalLower" | "generalLowerCodes" | "standardWeekHours">) => {
  const min = generalMinimum(CARE_CODE, m);
  return `Care workers have another route: a health care assistant, care worker or home carer can get a General Employment Permit${min ? ` with pay of ${eur(min)} a year or more (on a ${m.standardWeekHours}-hour week)` : ""}, when the employer is not a private household.`;
};
/**
 * CH2: the trades DETE excepts from its Ineligible list have a General route (general-exceptions.ts), so "Ineligible" alone would contradict a General trade job.
 * DETE's own exception words (packages/fetcher/data/occupation-lists.json), joined into one sentence, the drivers' licence cut after "equivalent category";
 * every CNC code but 8111 reads the default.
 */
const TRADE_WORDS: Record<string, string> = {
  "8211": "heavy goods vehicle drivers who have a category CE or C1E driving licence, or an equivalent category",
  "8213": "bus and coach drivers who have a category D, DE, D1 or D1E driving licence, or an equivalent category",
  "9111": "dairy farm assistants and pig farm assistants",
  "8111": "Computer Numerical Control Operative, Meat processor operative and Seafood Operative",
  "5319": "Plastic Lining Technicians, Steel Fixers, Fencing Operators / Erectors and Curtain Wallers",
  "5433": "fish filleter",
  "9119": "horticulture worker",
  "8229": "Concrete Pump Operator",
};
export const tradeExceptionLine = (code: string, m: Pick<Minimums, "general" | "generalLower">): string | null => {
  if (!GENERAL_EXCEPTION_CODES.includes(code)) return null;
  const g = m.general == null ? null : eur(m.general), l = m.general == null || m.generalLower == null ? null : eur(m.generalLower);
  const min = code === "9119" ? (l ? ` (minimum ${l} a year)` : "") : g ? ` (minimum ${g} a year${code === "8111" && l ? `, ${l} for a meat processor operative` : ""})` : "";
  return `DETE's entry makes an exception for ${TRADE_WORDS[code] ?? "Computer Numerical Control Operative"}: a job in that exception can get a General Employment Permit${min}.`;
};
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Whole months from the award month to `now`. Negative: the award month is still ahead. */
export function monthsSince(awardMonth: string, now: Date): number {
  const m = MONTH.exec(awardMonth);
  if (!m) throw new BadEligibilityInput("degree award month must be YYYY-MM");
  return (now.getUTCFullYear() - Number(m[1])) * 12 + (now.getUTCMonth() + 1 - Number(m[2]));
}

export function checkEligibility(
  input: EligibilityInput,
  rules: { minimums: Minimums; occupationLists: OccupationLists },
  opts: { now?: Date; nonListRoute?: boolean } = {},
): EligibilityResult {
  const m = rules.minimums, lists = rules.occupationLists;
  const { occupationCode: code, annualPay: pay, relevantDegree, degreeAwardMonth, contractMonths, weeklyHours = m.standardWeekHours } = input;
  const now = opts.now ?? new Date();
  const nonListRoute = opts.nonListRoute ?? m.nonListRoute;
  const forHours = (annual: number) => minimumForHours(annual, weeklyHours, m.standardWeekHours);
  if (typeof code !== "string" || typeof relevantDegree !== "boolean") throw new BadEligibilityInput("bad input");
  if (!Number.isFinite(pay) || pay < 0) throw new BadEligibilityInput("annual pay must be a number of euro, 0 or more");
  if (!Number.isFinite(weeklyHours) || weeklyHours < 1 || weeklyHours > 60) throw new BadEligibilityInput("weekly hours must be 1 to 60");
  if (contractMonths !== null && (!Number.isFinite(contractMonths) || contractMonths < 0)) throw new BadEligibilityInput("contract months must be 0 or more, or null");
  const months = relevantDegree && degreeAwardMonth ? monthsSince(degreeAwardMonth, now) : null;

  const done = (qualifies: boolean, reason: EligibilityReason, minimum: number | null, why: string): EligibilityResult =>
    ({ qualifies, reason, minimum, why, standingLine: standingLine(m.checkedOn), rulesCheckedOn: m.checkedOn });

  if (!isSoc2010(code)) return done(false, "unknown_code", null, "That is not an official SOC 2010 occupation code.");
  // ponytail: 2229 is on both lists (orthoptists listed, other therapists ineligible); like listAnswer in admin-queue, the Critical Skills entry wins.
  const onList = lists.some((e) => e.code === code && e.list === "critical-skills");
  if (!onList && lists.some((e) => e.code === code && e.list === "ineligible"))
    return done(false, "ineligible", null, `This occupation is on the Ineligible list, so it cannot get a Critical Skills permit.${code === CHEF_CODE ? ` ${chefExceptionLine(m.general)}` : tradeExceptionLine(code, m) ? ` ${tradeExceptionLine(code, m)}` : ""}`);
  if (contractMonths !== null && contractMonths < m.minContractMonths)
    return done(false, "contract_too_short", null, `A Critical Skills permit needs a contract of at least ${m.minContractMonths} months. A shorter one goes to a General permit.`);

  const nonList = forHours(m.nonList);
  if (onList && relevantDegree) {
    const graduate = months !== null && months >= 0 && months <= m.graduateMonths;
    const base = graduate ? m.graduate : m.criticalSkills;
    const minimum = forHours(base);
    if (pay >= minimum)
      return done(true, graduate ? "recent_graduate" : "listed_degree", minimum,
        graduate ? `Recent graduate (degree within ${m.graduateMonths} months): the minimum is ${eur(minimum)}.` : `On the Critical Skills list with a relevant degree: the minimum is ${eur(minimum)}.`);
    // every listed minimum is below the non-list one, so pay under it cannot reach the higher route either
    return done(false, "below_minimum", minimum, `Pay is below the ${eur(minimum)} minimum.`);
  }
  if (nonListRoute) {
    if (pay >= nonList)
      return done(true, "non_list_route", nonList,
        `Pay of ${eur(nonList)} or more qualifies any role not on the Ineligible list. Without a relevant degree DETE asks for the necessary level of experience.`);
    if (onList && !relevantDegree)
      return done(false, "degree_needed", nonList, `The ${eur(forHours(m.criticalSkills))} minimum for a listed role needs a relevant degree. Without one, pay of ${eur(nonList)} or more is needed.`);
    return done(false, "below_minimum", nonList, code === CARE_CODE
      ? `This occupation is not on the Critical Skills list, so a Critical Skills permit needs pay of ${eur(nonList)} or more. ${careLine(m)}`
      : `This occupation is not on the Critical Skills list, so pay of ${eur(nonList)} or more is needed.`);
  }
  return done(false, onList ? "degree_needed" : "non_list_route_blocked", null,
    onList ? "A relevant degree is needed for a listed role." : `This occupation is not on the Critical Skills list, and the higher-pay route is not open.${code === CARE_CODE ? ` ${careLine(m)}` : ""}`);
}
