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
  /\b(fast[- ]?food|take[- ]?aways?|drive[- ]?thr(u|ough)|qsr|quick[- ]service|chippers?|kebab (shops?|houses?)|food[- ]courts?|forecourts?|kiosks?|deli counters?|hot[- ]food counters?|inside \S+['’]s (supervalu|tesco|dunnes|centra|spar|londis|applegreen|circle k)|inside (supervalu|tesco|dunnes|centra|spar|londis|applegreen|circle k)|mcdonald'?s|burger king|kfc|supermac'?s|eddie rockets?|four star pizza|domino'?s|apache pizza|subway|abrakebabra|papa john'?s)\b/i;

/** The fast-food word found in the employer name, title or advert text (the first 30,000 characters), or null. */
export function fastFoodWord(employer: string, title: string, description: string, about = ""): string | null {
  return FAST_FOOD.exec(`${employer ?? ""}\n${title ?? ""}\n${(about ?? "").slice(0, 2000)}\n${(description ?? "").slice(0, 30_000)}`)?.[0] ?? null;
}

// The advertiser's name and its own words about its business (JobsIreland's company description): a recruitment, consultancy, immigration or HR firm
// posting for a client restaurant is not the employer (8 Dec dry run: 20 of 206 live chef jobs came from five such firms).
// Narrow on purpose: the name test (isAgencyName) is loose ("people", "jobs"), too loose for free text such as "we hire friendly people".
const AGENCY_ABOUT = /\b(recruitment|recruiting agency|staffing|employment (placement )?agenc(y|ies)|placement agenc(y|ies)|personnel|consult(ancy|ancies|ants?|ing)|advisory|immigration|talent solutions|hr services|human resources|recruiting\s+(\w+\s+)?(professionals|candidates)|farm relief|(providing|supplying|supply of)\s+(farm\s+)?labour|labour (supply|providers?|hire))\b/i;
/** The word that shows the advertiser is a go-between (from its name and its description), or null. */
export const agencyWord = (text: string): string | null => AGENCY_ABOUT.exec((text ?? "").slice(0, 2300))?.[0] ?? null;
// CH2 hand check (8 Dec): a go-between under a plain name says so in the advert text ("subcontractor of" a poultry group, placing 5 farm assistants).
// Only phrases an employer hiring for itself does not use: to a home care firm "the client" is its service user ("care duties carried out on behalf of the client"),
// so only an agency's opener "Our client, X Limited" counts.
const PLACEMENT = /\b(sub-?contractor of|recruiting on behalf of|agency assignments?)\b|\bour client,/i;
/** The phrase in the advert text that shows the job is placed with a third party, or null. */
export const placementWord = (description: string): string | null => PLACEMENT.exec((description ?? "").slice(0, 30_000))?.[0] ?? null;
