// The reads of the home page (P6). CP1: the page is cached (revalidate 300), so it reads as a visitor through lib/cached.ts: no headers, no session,
// no read-limit count, and a failed read throws, so a regeneration that fails keeps the last good copy instead of caching a failed section.
import { type ContentPage, type JobCard } from "@portal/db";
import { cachedGuides, cachedLatestJobs, cachedMinimums, cachedOccupations, cachedSectors, cachedUpdates } from "../../lib/cached";

import type { Failed } from "./safe";
export type { Failed };
export type Sec<T> = { ok: true; data: T } | Failed;
export type Minimums = {
  criticalSkills: number; graduate: number; graduateMonths: number; nonList: number | null; general: number | null; minContractMonths: number;
  rulesCheckedOn: string; nextVersionOn: string | null;
};
export type Jobs = { jobs: JobCard[]; signInForMore: boolean; count: { n: number; more: boolean } | null };
export type SectorCount = { sector: string; jobs: number };
export type GuideLink = { slug: string; title: string; checkedOn: string | null };
export type Occupation = { code: string; title: string; slug: string; listStatus: string };
/** The occupations the "Built for people moving to Ireland" cards show (frame N01), in the frame's order, with their photo and sector chip. */
export const FEATURED: { code: string; photo: string; sector: string }[] = [
  { code: "2231", photo: "occ-nurses", sector: "Health" },
  { code: "5434", photo: "occ-chefs", sector: "Hospitality" },
  { code: "2136", photo: "occ-software", sector: "IT" },
  { code: "2211", photo: "occ-doctors", sector: "Health" },
  { code: "2213", photo: "occ-pharmacists", sector: "Pharma" },
  { code: "6145", photo: "occ-carers", sector: "Care" },
  { code: "2121", photo: "occ-engineers", sector: "Construction" },
];
export type HomeData = {
  minimums: Sec<Minimums>; jobs: Sec<Jobs>; sectors: Sec<SectorCount[]>; guides: Sec<GuideLink[]>; updates: Sec<ContentPage[]>;
  /** The FEATURED codes found in the code list, in FEATURED order. */
  occupations: Sec<Occupation[]>;
};

const ok = <T>(data: T): Sec<T> => ({ ok: true, data });

/** The six reads at once. A failure throws (the view's failed states stay for its tests and are no longer reached from the page). */
export async function loadHome(): Promise<HomeData> {
  const [sectors, minimums, guides, updates, jobs, occupations] = (await Promise.all([
    cachedSectors(), cachedMinimums(), cachedGuides(), cachedUpdates(), cachedLatestJobs(), cachedOccupations(),
  ])) as [{ sectors: SectorCount[] }, Minimums, { guides: GuideLink[] }, { updates: ContentPage[] }, Jobs, { occupations: Occupation[] }];
  return {
    minimums: ok(minimums),
    jobs: ok(jobs), // the visitor's read: the newest 6, the sign-in flag and the count
    sectors: ok(sectors.sectors),
    guides: ok(guides.guides.slice(0, 3)),
    updates: ok(updates.updates.slice(0, 3)),
    occupations: ok(featured(occupations.occupations)),
  };
}

/** The FEATURED codes from the whole code list, in FEATURED order; a code the list no longer has is left out. */
export const featured = (all: Occupation[]) => FEATURED.flatMap((f) => all.filter((o) => o.code === f.code));
