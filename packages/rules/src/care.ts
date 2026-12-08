// CH2 (8 December 2026): care workers (SOC 6145, on neither DETE list) can get a General Employment Permit at the lower minimum, S.I. 643/2025 Schedule 8 Part 3:
// "Health care assistant, care worker or home carer | €32,691 | €16.12". The GEP page names "Health Care Assistant (HCA) & Home Support Worker (SOC 6145)".
// "Work in the private home" and "Domestic worker" are Ineligible for every occupation (S.I. 213/2026 Schedule 4). Sources and quotes:
// step16/build/ch2/dete-care-check.md in the planning folder.

// Only the roles DETE names. The matcher also codes a plain "support worker" and a "social care worker" 6145, but DETE lists both as exceptions inside 3239,
// and a senior care worker is 6146 (Ineligible): those titles stay refused, as do children's residential and special care roles (social care work). ponytail: a title test; a 6145 role DETE names under another word stays refused.
const ROLE = /\b(health\s*care\s+assistants?|care\s+assistants?|care\s+workers?|carers?|home\s+(care|support)\b)/i;
const NOT_ROLE = /\b(senior|supervisor[ys]?|supervisory|social|managers?|team\s+lead(er)?s?|co-?ordinators?|nurses?|directors?|child(ren)?|special\s+care)\b/i;

/** Does this job title name a care role DETE puts at the lower General minimum? */
export function careRole(title: string): boolean {
  const t = (title ?? "").slice(0, 300);
  return ROLE.test(t) && !NOT_ROLE.test(t);
}

// A private household or domestic employer is Ineligible. A keyword test, strict on purpose: a wrong badge costs more than a missed job. A dry run on the 235
// JobsIreland care adverts of 8 Dec 2026 found "live in" ("residents live in") and "domestic" ("domestic violence", "domestic duties") on care companies, so
// only these phrases count, and "live in" only in the title. No employer name fails too: the advert does not say who employs the worker.
// ponytail: a household that never says so passes (a person's name as the employer is not recognised). Upgrade path: staff review of care jobs, or the AI second opinion.
const HOUSEHOLD =
  /\b(private\s+(house|household|home|residence|family)s?|domestic\s+(worker|employ(er|ment))s?|au\s*pairs?|nann(y|ies)|(my|our|her|his|their)\s+(elderly\s+)?(mother|father|mum|mom|dad|husband|wife|son|daughter|parents?|grand(mother|father|parents?)|aunt|uncle|brother|sister))\b/i;
const LIVE_IN = /\blive[- ]?in\b/i;

/** Why this care job may be for a private household (the phrase found in the employer name, title, advertiser's description or advert text), or null. */
export function privateHouseholdWord(employer: string, title: string, description: string, about = ""): string | null {
  if (!(employer ?? "").trim()) return "no employer name";
  return (HOUSEHOLD.exec(`${employer}\n${title ?? ""}\n${(about ?? "").slice(0, 2000)}\n${(description ?? "").slice(0, 30_000)}`) ?? LIVE_IN.exec((title ?? "").slice(0, 300)))?.[0] ?? null;
}
