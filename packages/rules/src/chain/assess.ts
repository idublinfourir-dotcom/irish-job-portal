// The decision chain: one advert in, one assessment out. Python: prototype/classify.py:194-231 (`run`) and
// prototype/step0/run_day.py:86-127 (`assess`), sector at run_day.py:56-76. The order the rules run in IS the behaviour.
import { careRole, privateHouseholdWord } from "../care";
import { agencyWord, chefException, fastFoodWord, placementWord } from "../chef";
import { GENERAL_EXCEPTION_CODES, generalException } from "../general-exceptions";
import { isAgencyName, isBigCompany, cleanEmployerName, publicPayTier, type PublicPayCandidates } from "../employers";
import { checkIrishEmployer, locationIsIrelandOnly, postBasedElsewhere } from "../irish";
import {
  checkSalary,
  doctorGradeWithoutTwoYears,
  noSponsorshipPhrase,
  permanentOrSpecifiedPurpose,
  readContract,
  readSalary,
  salaryStage,
  scamWording,
  sponsorshipAvailable,
} from "../readers";
import { cpHead, py } from "../readers/pyre";
import { generalMinimum, type Minimums } from "../snapshot";
import type { Assessment, Bucket, Permit, Sector, Stage } from "../types";
import { CARE_CODES, HOSPITALITY_CODES } from "./sectors";

/** The shape of `RawAdvert` (packages/sources/src/types.ts) that the chain reads. Copied: this package does not depend on `@portal/sources`. */
export type AdvertInput = {
  id?: string;
  source: string;
  board?: string;
  employer?: string | null;
  title?: string | null;
  location?: string | null;
  description?: string | null;
  url?: string;
  employmentType?: string | null;
  salaryBox?: string | null;
  /** The advertiser's description of its business, where the board gives one (JobsIreland). Read by the General route only; not in the content hash. */
  about?: string | null;
};

/** The occupation matcher, same shape as `Matcher` in `@portal/matcher` (copied for the same reason). */
export type ChainMatcher = (
  title: string,
  description: string,
) => Promise<{ occupationCode: string; onCriticalSkillsList: "yes" | "no" | "unknown"; confidence: "none" | "low" | "medium" | "high" }>;

/** What the Python reads from globals (run_day.py:42-50). All but `deteNames` and `matcher` come from the rules snapshot: `chainRules(snapshot)`. */
export type ChainData = {
  /** Cleaned DETE employer names (`cleanEmployerName` already applied), the keys of DETE_NORM (run_day.py:47-49). */
  deteNames: ReadonlySet<string>;
  /** The public pay-deal candidate names (public_employers_candidates.json), see `publicPayTier`. */
  publicPayCandidates: PublicPayCandidates;
  matcher: ChainMatcher;
  /** The minimums in force (#229): the salary check and the contract length read them (the fetch's second opinion reads `nonList`). */
  minimums: Minimums;
  /** The big-company names in force (#229), see `isBigCompany`. */
  bigCompanyNames: readonly string[];
};

// NEW BEHAVIOUR, not in the Python (10 November 2026). Adverts are untrusted text and three ported patterns slow down with
// the square of the input length (salary digits, name brackets, title rule 9). Over any limit the advert is not assessed.
// Counted in code points. Measured on the 1,310 saved adverts: longest title 142, employer 69, location 354, employment type 10,
// salary box 31, description 15,874.
export const INPUT_LIMITS = { title: 300, employer: 200, location: 500, employmentType: 100, salaryBox: 1000, description: 30000 } as const;

/** More than `max` code points? Cheap for huge strings: no copy, and the full count only when the length is in doubt. */
/** The contract minimum in words, as the Python wrote it for 24 months: "2 years"; "1 year", "18 months", "1 month". */
export const monthsText = (n: number) => (n % 12 === 0 ? `${n / 12} year${n === 12 ? "" : "s"}` : `${n} month${n === 1 ? "" : "s"}`);

function overLimit(s: string | null | undefined, max: number): boolean {
  if (!s || s.length <= max) return false; // a code point is at least one UTF-16 unit, so this is never over
  if (s.length > 2 * max) return true; // a code point is at most two units, so this is always over
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    n++;
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    if (n > max) return true;
  }
  return false;
}

// run_day.py:52, copied. Searched on the title.
const TEST_JOB = py(String.raw`do not apply|test req\b|test job|test posting`, "i");
// run_day.py:56. Searched on the employer.
const PHARMA = py(
  String.raw`pfizer|abbott|medtronic|thermo fisher|boston scientific|stryker|lilly|johnson and johnson|msd\b|novartis|sanofi|astrazeneca|amgen|regeneron|bristol|takeda|alkermes|icon\b`,
  "i",
);
// classify.py:101 (private inside the matcher, so one copy here; the parity run proves the sector is the same).
const IT_CONTEXT = py(
  String.raw`\b(software|cloud|aws|azure|gcp|saas|oracle|sap|salesforce|microsoft|dynamics|servicenow|workday|data platform|api|devops|agile|it systems?|erp|crm|python|java|sql)\b`,
  "i",
);
// run_day.py:58-64, in this order, then care and hospitality (#257, not in the Python; the code sets do not overlap, so the order among them is free).
const SECTORS: readonly (readonly [Exclude<Sector, "other" | "pharma and science">, ReadonlySet<string>])[] = [
  ["health", new Set(["2211", "2212", "2213", "2214", "2217", "2218", "2219", "2221", "2222", "2223", "2229", "2231", "2232", "2442", "3213", "3218"])],
  ["IT", new Set(["1136", "2133", "2134", "2135", "2136", "2139", "2425"])],
  ["construction and engineering", new Set(["2121", "2122", "2123", "2124", "2126", "2127", "2129", "2431", "2432", "2433", "2434", "2435", "2436", "1122", "3122", "3531", "2463"])],
  ["finance", new Set(["2421", "2424", "2419"])],
  ["care", new Set(CARE_CODES)],
  ["hospitality", new Set(HOSPITALITY_CODES)],
];
const PHARMA_CODES = new Set(["2111", "2112", "2461", "2462"]);

/** run_day.py:67-76 `sector`. `code` is null when the occupation rule did not run (the Python reads `soc or ""`). */
function sectorOf(employer: string, title: string, description: string, code: string | null): Sector {
  if (PHARMA.test(employer)) return "pharma and science";
  const soc = code ?? "";
  for (const [sector, codes] of SECTORS) if (codes.has(soc)) return sector;
  if (PHARMA_CODES.has(soc)) return "pharma and science";
  if (soc === "212x/213x") return IT_CONTEXT.test(title + " " + cpHead(description, 2000)) ? "IT" : "construction and engineering";
  return "other";
}

/** run_day.py:107-123. D3: "8 range" is `stated_pay` although the stage is a drop. D4: the public tier changes only the bucket. */
function bucketOf(stage: Stage, tier: 0 | 1 | 2): Bucket {
  if (stage === "PASS (salary stated)" || stage === "PASS (General permit chef, salary stated)" || stage === "PASS (General permit care, salary stated)" || stage === "PASS (General permit trade, salary stated)") return "stated_pay";
  if (stage.startsWith("8 range")) return "stated_pay"; // #66: the top of the range clears the minimum
  if (stage.startsWith("8 ") && tier === 1) return "public_hse";
  if (stage.startsWith("8 ") && tier === 2) return "public_s38";
  if (stage === "PASS (big-company rule)") return "big_company";
  if (stage.startsWith("8 no salary")) return "no_salary";
  if (stage.includes("admin queue")) return "queue";
  return "rejected";
}

/**
 * The pass route a fetched job of this bucket goes live with, and the one list of what carries the badge: the fetcher's plan, the staff approval, the second opinion and
 * the gate all read it. The HSE shows on its pay scale (#261, #299); the Section 38 names (public_s38) stay off until the exemption is confirmed in writing (#80).
 */
export const PASS_ROUTE: Partial<Record<Bucket, "stated_pay" | "big_company" | "public_pay">> = { stated_pay: "stated_pay", big_company: "big_company", public_hse: "public_pay" };

/** What the pay step of `assess` reads from the rules in force. */
export type PayRules = Pick<ChainData, "minimums" | "bigCompanyNames" | "publicPayCandidates">;
/** The pay step of `assess` alone: the route this employer and pay carry the badge with under `rules`, or undefined. The fetcher asks it again for its live jobs (#93). */
export function payRoute(employer: string, low: number | null, high: number | null, rules: PayRules) {
  const min = rules.minimums.criticalSkills;
  const stage = salaryStage(checkSalary(low, high, min), isBigCompany(employer, rules.bigCompanyNames), isAgencyName(employer), min);
  return PASS_ROUTE[bucketOf(stage, publicPayTier(employer, rules.publicPayCandidates))];
}

/** The badge a fetched job of each permit goes live with (job.badge, migration 0084). */
export const PERMIT_BADGE = { critical_skills: "critical_skills_eligible", general: "general_permit_eligible" } as const satisfies Record<Permit, string>;

type GeneralMinimums = Pick<Minimums, "general" | "generalLower" | "generalLowerCodes">;
type GeneralRow = {
  pass: Stage;
  role: (title: string) => boolean;
  notAt: (employer: string, title: string, description: string, about?: string) => string | null;
  /** The General minimum of this job; undefined fails closed. */
  min: (title: string, m: GeneralMinimums) => number | undefined;
  /** A test on the advert text, run at intake only (the nightly recheck has no text). */
  shown?: (title: string, description: string) => boolean;
};
/**
 * CH2 trades: one row a code `generalException` answers for (DETE's Ineligible-list exceptions: drivers, farm, meat and seafood, construction trades, CNC).
 * The minimum is per advert, from the title: the lower one for a meat processor operative or horticulture worker, else the standard one; never by code, as
 * 8111 and 9119 also hold standard-rate roles. `general` gates both, so the fetch's 0084 switch turns these rows off too.
 * ponytail: the driver licence (8211 C+E or C1E, 8213 D) is in the advert text, so it is tested at intake only (`shown`); the nightly recheck reads the title,
 * employer, pay, quota and minimum, and a licence line removed from a live advert reaches the job when its advert changes and is read again.
 */
const tradeRow = (code: string): GeneralRow => ({
  pass: "PASS (General permit trade, salary stated)",
  role: (t) => generalException(code, t, null) !== null,
  notAt: () => null,
  min: (t, m) => (m.general == null ? undefined : generalException(code, t, null)?.minimum === "lower" ? (m.generalLower ?? undefined) : m.general),
  shown: (t, d) => generalException(code, t, d) !== null,
});
/**
 * The General permit routes of fetched jobs, one row a code (CH1 chefs, CH2 care workers and trades): the pass stage, the title test of the roles DETE names, the
 * test of where the job may not be (a word found means refused), read from the employer name, title, advert text and the advertiser's description (`about`), and the minimum.
 */
export const GENERAL_ROUTES: Readonly<Record<string, GeneralRow>> = {
  "5434": { pass: "PASS (General permit chef, salary stated)", role: (t) => chefException(t) !== null, notAt: fastFoodWord, min: (_, m) => generalMinimum("5434", m) },
  "6145": { pass: "PASS (General permit care, salary stated)", role: careRole, notAt: privateHouseholdWord, min: (_, m) => generalMinimum("6145", m) },
  ...Object.fromEntries(GENERAL_EXCEPTION_CODES.map((c) => [c, tradeRow(c)])),
};
/** The General minimum of a job with a General route (per code, or per title for a trade); undefined without a route or with the figure missing. */
export const generalMinimumOfJob = (code: string | null, title: string, m: GeneralMinimums): number | undefined =>
  code === null || !Object.hasOwn(GENERAL_ROUTES, code) ? undefined : GENERAL_ROUTES[code]!.min(title, m);

/**
 * CH1, CH2: may this job take a General permit route? A code with a row in GENERAL_ROUTES, a role it names in the title, the job's General minimum in force
 * (the row's `min`: fail closed without it) and its General quota open, and no agency name. Where the job is (fast food, a private household) and a trade's
 * licence need the advert text, so `assess` tests them on top. The fetcher asks it again for its live General jobs (#93), with the pay: `generalRoute`.
 */
export function generalJob(code: string | null, title: string, employer: string, m: Pick<Minimums, "general" | "generalLower" | "generalLowerCodes" | "generalQuotaFullCodes">): boolean {
  const r = code === null || !Object.hasOwn(GENERAL_ROUTES, code) ? undefined : GENERAL_ROUTES[code];
  return !!r && !m.generalQuotaFullCodes?.includes(code!) && !isAgencyName(employer) && r.role(title) && r.min(title, m) != null;
}
/** CH1's name for `generalJob`, kept for its tests. */
export const generalChef = generalJob;
/** The General stage for this pay: a pass only on stated pay at or over the minimum. No range rule and no big-company rule on this route. */
function generalPayStage(low: number | null, high: number | null, min: number, pass: Stage): Stage {
  const check = checkSalary(low, high, min), eur = min.toLocaleString("en-IE");
  if (check === "pass") return pass;
  if (check === "below") return `8 General permit: salary below €${eur}`;
  return check === "range crosses" ? `8 General permit: range crosses €${eur}` : "8 General permit: no salary stated";
}
/**
 * The route a live General job keeps under the rules in force (#93), from its stored code, title, employer and pay: "stated_pay" or undefined.
 * ponytail: the job's text is not stored with it here, so only the employer name and title part of `notAt` runs; text changes reach a job when its advert changes.
 */
export function generalRoute(code: string | null, title: string, employer: string, low: number | null, high: number | null, m: Minimums) {
  if (!generalJob(code, title, employer, m) || GENERAL_ROUTES[code!]!.notAt(employer, title, "") !== null) return undefined;
  return checkSalary(low, high, GENERAL_ROUTES[code!]!.min(title, m)!) === "pass" ? ("stated_pay" as const) : undefined;
}

/** What the list check reads from the rules in force (#305). */
export type ListRules = { minimums: Pick<Minimums, "nonList" | "nonListRoute">; occupationLists: readonly { code: string; list: string }[] };
/**
 * #305: may a fetched job with this occupation code and lowest stated pay carry the badge under the lists in force? Yes when the code is on the Critical Skills list,
 * or the pay is at least the any-role minimum (while that route is open) and the code is not Ineligible (2229 is on both: listed wins, as in eligibility.ts). The
 * fetcher asks it for new adverts and for its live jobs, because the title rules say "on the list" in their own text.
 * ponytail: a code that is not four digits (the mixed "212x/213x", none) is not checked; a title taken off inside a code, or moved to another code, is not seen.
 */
export function listCheck(rules: ListRules): (code: string | null, low: number | null) => boolean {
  const listed = new Set<string>(), ineligible = new Set<string>();
  for (const e of rules.occupationLists) (e.list === "critical-skills" ? listed : ineligible).add(e.code);
  const { nonList, nonListRoute } = rules.minimums;
  return (code, low) => code === null || !/^\d{4}$/.test(code) || listed.has(code) || (nonListRoute && low !== null && low >= nonList && !ineligible.has(code));
}

// An advert no rule ran on: every field empty, as the Python leaves a key out.
const blank = (): Assessment => ({
  stage: "0 advert too long (admin queue)",
  bucket: "queue",
  reason: null,
  agency: false,
  scamFlag: false,
  sponsorYes: false,
  occupationCode: null,
  occupationConfidence: null,
  contract: null,
  contractReason: null,
  salaryLow: null,
  salaryHigh: null,
  salaryCheck: null,
  bigCompany: null,
  irishVerdict: null,
  irishReason: null,
  publicPayTier: 0,
  sector: "other",
  readsAdvert: false,
  permit: "critical_skills",
});

/**
 * What a staff member adds when they approve a queued advert (admin queue, #166). Not in the Python; both default to off, so the fetcher's
 * chain is unchanged.
 */
export type StaffInput = {
  /** Staff read the contract as long enough: the "contract unclear" stage and the two #95 contract stages do not stop the chain. A short contract still does. */
  contractConfirmed?: boolean;
  /** The pay staff read on the advert, used in place of what the salary reader finds in the text. */
  salary?: { low: number; high: number };
};

/**
 * Run every rule on one advert, in the Python's order, and return the full assessment.
 * Async only because the matcher is (a later matcher may call an AI model).
 */
export async function assess(advert: AdvertInput, data: ChainData, staff: StaffInput = {}): Promise<Assessment> {
  const out = blank();
  if (
    overLimit(advert.title, INPUT_LIMITS.title) ||
    overLimit(advert.employer, INPUT_LIMITS.employer) ||
    overLimit(advert.location, INPUT_LIMITS.location) ||
    overLimit(advert.employmentType, INPUT_LIMITS.employmentType) ||
    overLimit(advert.salaryBox, INPUT_LIMITS.salaryBox) ||
    overLimit(advert.description, INPUT_LIMITS.description)
  ) {
    return out;
  }

  // run_day.py:88 empty fields made safe
  const employer = advert.employer || "";
  const title = advert.title || "";
  const location = advert.location || "";
  const description = advert.description || "";

  // classify.py:203-208 (run). The scam flag is computed and changes nothing (run_day.py:124-125 does not store it).
  out.agency = isAgencyName(employer);
  out.sponsorYes = sponsorshipAvailable(description);
  out.scamFlag = scamWording(description);
  let stage: Stage | null = null;

  // classify.py:209-210. D1: the location test runs before the "no sponsorship" test.
  // NEW BEHAVIOUR (#149): the location must be Irish and must not also name a place outside Ireland, and the text must not say the post can be based elsewhere.
  if (!locationIsIrelandOnly(location) || postBasedElsewhere(description)) stage = "3 not in Ireland";
  else {
    const phrase = noSponsorshipPhrase(title, description);
    if (phrase !== null) {
      stage = "4 says no sponsorship";
      out.reason = phrase;
    }
  }

  // classify.py:211-216. The "not on the list" test comes before the "low confidence" test.
  // CH1, CH2: a role with a General route (GENERAL_ROUTES) goes on to it (no contract rule, its own pay rule) instead of stopping at "6".
  let general = false;
  if (!stage) {
    const m = await data.matcher(title, description);
    out.occupationCode = m.occupationCode;
    out.occupationConfidence = m.confidence;
    // e549b7b, c383f5f: the advertiser's own description (`about`) is read too, and a firm that names or describes itself as an agency is not the employer
    // CH2: and an advert whose text places the worker with a third party (`placementWord`)
    const about = advert.about ?? "";
    const row = GENERAL_ROUTES[m.occupationCode!];
    general = m.onCriticalSkillsList === "no" && generalJob(m.occupationCode, title, employer, data.minimums) && row!.notAt(employer, title, description, about) === null && agencyWord(`${employer}\n${about}`) === null && placementWord(description) === null && (row!.shown?.(title, description) ?? true);
    if (m.confidence === "none") stage = "5 occupation not recognised";
    else if (m.onCriticalSkillsList === "no" && !general) stage = "6 not on Critical Skills list";
    else if (m.confidence === "low") stage = "5 unsure occupation (admin queue)";
  }

  // CH1, CH2: the General route. No contract rule (the 2-year contract is Critical Skills only); stated pay against the code's General minimum.
  if (!stage && general) {
    const { low, high } = staff.salary ?? readSalary(description, advert.salaryBox ?? "");
    const min = GENERAL_ROUTES[out.occupationCode!]!.min(title, data.minimums)!;
    out.salaryLow = low;
    out.salaryHigh = high;
    out.salaryCheck = checkSalary(low, high, min);
    stage = generalPayStage(low, high, min, GENERAL_ROUTES[out.occupationCode!]!.pass);
    out.permit = "general";
  }

  // classify.py:217-221
  if (!stage) {
    const c = readContract(title, advert.employmentType, description, data.minimums.minContractMonths);
    out.contract = c.result;
    out.contractReason = c.reason;
    if (c.result === "short") stage = `7 contract under ${monthsText(data.minimums.minContractMonths)}`;
    else if (c.result === "unclear" && !staff.contractConfirmed) stage = "7 contract unclear (admin queue)";
  }

  // classify.py:222-229
  if (!stage) {
    const { low, high } = staff.salary ?? readSalary(description, advert.salaryBox ?? "");
    out.salaryLow = low;
    out.salaryHigh = high;
    out.salaryCheck = checkSalary(low, high, data.minimums.criticalSkills);
    out.bigCompany = isBigCompany(employer, data.bigCompanyNames);
    stage = salaryStage(out.salaryCheck, out.bigCompany, out.agency, data.minimums.criticalSkills);
  }

  // run_day.py:92. D2: every non-LinkedIn advert counts as known.
  const tier = publicPayTier(employer, data.publicPayCandidates);
  const known = advert.source !== "linkedin" || data.deteNames.has(cleanEmployerName(employer)) || isBigCompany(employer, data.bigCompanyNames) || tier > 0;

  // run_day.py:93-99. The Irish check is skipped when the stage already starts with "3 " or "4 ".
  if (TEST_JOB.test(title)) stage = "0 test posting";
  else if (!stage.startsWith("3 ") && !stage.startsWith("4 ")) {
    const irish = checkIrishEmployer({ employer, title, description, location }, known);
    out.irishVerdict = irish.verdict;
    out.irishReason = irish.reason;
    if (irish.verdict === "not irish") stage = `3 not an Irish job: ${cpHead(irish.reason, 60)}`;
    // "unsure" queues only when the stage is a pass or starts with "8 "
    else if (irish.verdict === "unsure" && (stage.startsWith("PASS") || stage.startsWith("8 "))) stage = "3 unsure Irish employer (admin queue)";
  }

  // run_day.py:101-105, the two #95 rules, only on a pass or an "8 " stage. Contract rules of Critical Skills, so not on the General route.
  if ((stage.startsWith("PASS") || stage.startsWith("8 ")) && !staff.contractConfirmed && !general) {
    if (doctorGradeWithoutTwoYears(title, description)) stage = "7 doctor grade, contract unconfirmed (admin queue, #95)";
    else if (permanentOrSpecifiedPurpose(description)) stage = "7 permanent or specified purpose (admin queue, #95)";
  }

  out.stage = stage;
  out.publicPayTier = tier;
  // CH1: a General pay stage is a refusal (no range, public pay or big-company bucket on that route)
  out.bucket = general && stage.startsWith("8 ") ? "rejected" : bucketOf(stage, tier);
  // run_day.py:126. Quirk: "3 unsure Irish employer" does read the advert (it does not start with "3 not").
  out.readsAdvert = !/^(0 |3 not|4 )/.test(stage) && out.bucket !== "no_salary";
  out.sector = sectorOf(employer, title, description, out.occupationCode);
  return out;
}
