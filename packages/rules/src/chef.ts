// CH1 (8 December 2026): chefs (SOC 5434) are on DETE's Ineligible list except "Executive Chef, Head Chef, Sous Chef with minimum of 5 years' experience,
// Chef de Partie, Commis Chef with minimum of 2 years' experience who will be employed in establishments other than fast food outlets"
// (packages/fetcher/data/occupation-lists.json, id in-5434). Those go on the General Employment Permit. The years are the worker's own experience,
// so a job does not have to state them: the job page shows them as a condition. Only the five named roles count (a junior sous chef, a pastry chef
// or a plain "Chef" is not named, so it stays refused). Dry run on 300 JobsIreland chef adverts: step16/build/ch1/ in the planning folder.

export type ChefRole = { role: "executive, head or sous chef" | "chef de partie" | "commis chef"; years: 5 | 2 };

const HEAD = /\b(executive|head|sous)\s+chef\b|\bchef\s+de\s+cuisine\b/i;
const JUNIOR = /\bjunior\s+sous\b/i;
const PARTIE = /\bchef\s+de\s+partie\b|\bcdp\b/i;
const COMMIS = /\bcommis\s+chef\b|\bchef\s+commis\b/i; // "Commis Waiter" is front of house

/** The DETE exception role a chef job title names, with the years of experience it needs, or null when the title names none of the five. */
export function chefException(title: string): ChefRole | null {
  const t = (title ?? "").slice(0, 300);
  if (HEAD.test(t) && !JUNIOR.test(t)) return { role: "executive, head or sous chef", years: 5 };
  if (PARTIE.test(t)) return { role: "chef de partie", years: 2 };
  if (COMMIS.test(t)) return { role: "commis chef", years: 2 };
  return null;
}

// Fast food outlets are outside the exception. A keyword test, strict on purpose: "takeaway" also catches a restaurant with a takeaway counter, which
// stays refused (a wrong badge costs more than a missed job). Bare "pizza" and "burger" are not here: the dry run found them on ordinary restaurants.
// ponytail: a keyword list; an outlet that never says what it is passes. Upgrade path: the AI second opinion, or staff review of hospitality jobs.
const FAST_FOOD =
  /\b(fast[- ]?food|take-?aways?|drive[- ]?thr(u|ough)|qsr|quick[- ]service|chippers?|kebabs?|mcdonald'?s|burger king|kfc|supermac'?s|eddie rockets?|four star pizza|domino'?s|apache pizza|subway|abrakebabra|papa john'?s)\b/i;

/** The fast-food word found in the employer name, title or advert text (the first 30,000 characters), or null. */
export function fastFoodWord(employer: string, title: string, description: string): string | null {
  return FAST_FOOD.exec(`${employer ?? ""}\n${title ?? ""}\n${(description ?? "").slice(0, 30_000)}`)?.[0] ?? null;
}
