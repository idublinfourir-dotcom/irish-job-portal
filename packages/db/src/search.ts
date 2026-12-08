// The Search module (design 23, section 3): the two reads the candidate pages call, run as app_candidate. The job list and one job.
// Every statement is a constant with parameters, every column is named (never `select job.*`: it would fetch search_vector and columns the
// candidate role cannot read), and the list pages on the sort key plus id, never OFFSET. No advert text is read for a list.
import { createHash } from "node:crypto";
import type pg from "pg";
import {
  checkSalary, CONDITIONS, payScaleOf, registrationFor, RULES_CHECKED_ON as RULES_DATE, SOC2010_CODES, standingLine, type Minimums, type Registration, type RulesSnapshot, type Sector,
} from "@portal/rules";
import { occupation } from "@portal/matcher/rules";
import { getRules } from "./rules-data";
import { PERMITS, sponsoredOf, summarisePermits, type Permits } from "./dete";

type Db = Pick<pg.Pool, "query">;

export const SORTS = ["sponsor", "newest", "salary"] as const;
export type Sort = (typeof SORTS)[number];
export const PAGE_SIZE = 20;
export const COUNT_CAP = 200; // #125: the count stops here ("200+")
// The date on the standing line "Rules last checked on [date]" (#94), version 1. A job page reads the date in force from getRules(db) (#229).
export const RULES_CHECKED_ON = RULES_DATE;

/** A bad cursor, sort, filter or id from a URL. A page answers 400 or shows the first page. */
export class BadSearchInput extends Error {}

// ===== filters (S1, S2, #247): the alert filters with the alert run's meaning (0024), plus keyword, posted within and pay stated =====
// The eight sectors the rules give a job (types.ts, Sector; care and hospitality since #257); a job is stored with one of them.
export const ALERT_SECTORS: readonly Sector[] = ["health", "IT", "construction and engineering", "finance", "care", "hospitality", "pharma and science", "other"];
// The 26 counties of the Republic (the same list as apps/portal/lib/jobs.ts and packages/fetcher/src/county.ts).
export const COUNTIES = [
  "Carlow", "Cavan", "Clare", "Cork", "Donegal", "Dublin", "Galway", "Kerry", "Kildare", "Kilkenny", "Laois", "Leitrim", "Limerick",
  "Longford", "Louth", "Mayo", "Meath", "Monaghan", "Offaly", "Roscommon", "Sligo", "Tipperary", "Waterford", "Westmeath", "Wexford", "Wicklow",
] as const;
export const MAX_SALARY = 1_000_000; // whole euros a year, the posting check's ceiling
export const MAX_Q = 200; // characters of keyword text
export const POSTED_WITHIN = [1, 3, 7, 30] as const;
export const BADGES = ["sponsor_confirmed", "critical_skills_eligible", "general_permit_eligible"] as const; // the values job.badge holds (job_badge_check, 0084); each filters a search and an alert (B9)

export type JobFilters = { occupationCode: string | null; sector: string | null; county: string | null; salaryMin: number | null; badge: string | null };
/** The filters an alert and a search share, one check for both. Absent or null means "any"; null back means refuse. */
export function checkJobFilters(b: Record<string, unknown>, occupations: ReadonlySet<string>): JobFilters | null {
  const { occupationCode: occ, sector, county, salaryMin, badge } = b;
  const any = (v: unknown) => v === undefined || v === null;
  if (!any(occ) && !(typeof occ === "string" && occupations.has(occ))) return null;
  if (!any(sector) && !(typeof sector === "string" && (ALERT_SECTORS as readonly string[]).includes(sector))) return null;
  if (!any(county) && !(typeof county === "string" && (COUNTIES as readonly string[]).includes(county))) return null;
  if (!any(salaryMin) && !(Number.isInteger(salaryMin) && (salaryMin as number) >= 0 && (salaryMin as number) <= MAX_SALARY)) return null;
  if (!any(badge) && !(BADGES as readonly unknown[]).includes(badge)) return null;
  return { occupationCode: (occ as string) ?? null, sector: (sector as string) ?? null, county: (county as string) ?? null, salaryMin: (salaryMin as number) ?? null, badge: (badge as string) ?? null };
}

/** A search: the alert filters plus three of its own. Absent means "any". */
export type SearchFilters = Partial<{ [K in keyof JobFilters]: NonNullable<JobFilters[K]> }> & { q?: string; postedWithin?: (typeof POSTED_WITHIN)[number]; salaryStated?: true };
const FILTER_KEYS = ["q", "occupationCode", "sector", "county", "salaryMin", "badge", "postedWithin", "salaryStated"] as const;

/** Checks a filter object (from parseSearch or a page) and returns it with only the filters set. Throws BadSearchInput. */
export function checkSearch(f: unknown): SearchFilters {
  const bad = (why: string) => new BadSearchInput(`bad filter: ${why}`);
  if (f === undefined) return {};
  if (typeof f !== "object" || f === null || Array.isArray(f)) throw bad("not an object");
  const o = f as Record<string, unknown>;
  if (!Object.keys(o).every((k) => (FILTER_KEYS as readonly string[]).includes(k))) throw bad("unknown key");
  const shared = checkJobFilters(o, SOC2010_CODES);
  if (!shared) throw bad("alert filter");
  const out: SearchFilters = {};
  for (const [k, v] of Object.entries(shared)) if (v !== null) Object.assign(out, { [k]: v });
  if (o.q !== undefined) {
    if (typeof o.q !== "string") throw bad("q");
    const q = o.q.trim();
    if (q.length > MAX_Q) throw bad("q too long");
    if (/\p{Cc}/u.test(q)) throw bad("q control character"); // null bytes, newlines, escapes: Postgres text refuses a null byte
    if (q) out.q = q; // empty means no keyword
  }
  if (o.postedWithin !== undefined) {
    if (!(POSTED_WITHIN as readonly unknown[]).includes(o.postedWithin)) throw bad("postedWithin");
    out.postedWithin = o.postedWithin as SearchFilters["postedWithin"];
  }
  if (o.salaryStated !== undefined && o.salaryStated !== false) {
    if (o.salaryStated !== true) throw bad("salaryStated");
    out.salaryStated = true;
  }
  return out;
}

/**
 * The filters from a page's URL. Keys are the filter names (q, occupationCode, sector, county, salaryMin, badge, postedWithin, salaryStated=true);
 * an empty value means "any" (a form's blank select), a key given twice is refused, and other keys (sort, after, before, tracking tags) are ignored.
 */
export function parseSearch(params: URLSearchParams): SearchFilters {
  const o: Record<string, unknown> = {};
  for (const k of FILTER_KEYS) {
    const all = params.getAll(k);
    if (all.length > 1) throw new BadSearchInput(`bad filter: ${k} twice`);
    const v = all[0];
    if (v === undefined || v === "") continue;
    if (k === "salaryMin" || k === "postedWithin") {
      if (!/^\d{1,7}$/.test(v)) throw new BadSearchInput(`bad filter: ${k}`);
      o[k] = Number(v);
    } else if (k === "salaryStated") {
      if (v !== "true") throw new BadSearchInput("bad filter: salaryStated");
      o[k] = true;
    } else o[k] = v;
  }
  return checkSearch(o);
}

/** The URL form of the filters, the inverse of parseSearch. */
export const searchParams = (f: SearchFilters) => new URLSearchParams(FILTER_KEYS.filter((k) => f[k] !== undefined).map((k) => [k, String(f[k])]));

/**
 * The body checkAlert takes for the same search, without the frequency the candidate picks. q, postedWithin and salaryStated have no alert
 * column the alert route accepts (it refuses free text, Q2), so they are left out: the alert then matches more than the search showed.
 */
export const toAlertBody = (f: SearchFilters) => ({
  occupationCode: f.occupationCode ?? null, sector: f.sector ?? null, county: f.county ?? null, salaryMin: f.salaryMin ?? null, badge: f.badge ?? null,
});

/** A short hash of the checked filters, carried in the cursor so a cursor works only with the filters it was made for. */
export const filterHash = (f: SearchFilters) =>
  createHash("sha256").update(JSON.stringify(FILTER_KEYS.map((k) => f[k] ?? null))).digest("base64url").slice(0, 16);
const NO_FILTERS = filterHash({});

/**
 * The SOC 2010 code a keyword names ("doctor", "staff nurses", "software developer"), read by the matcher's title rules, the same rules that file
 * every fetched job: so "doctor" finds the "Consultant Physician" jobs. null for a word that names no one code ("manager", "engineer"), and for a
 * keyword in search syntax (quotes, a minus, "or"): that searcher wrote a query, so only words are matched. A final plural s is tried off too.
 */
export function keywordOccupation(q: string): string | null {
  if (/"|(^|\s)-|\bor\b/i.test(q)) return null;
  for (const t of [q, q.replace(/\b([a-z]{3,}[a-rt-z])s\b/gi, "$1")]) {
    const code = occupation(t, "").occupationCode;
    if (/^\d{4}$/.test(code)) return code;
  }
  return null;
}

// The keyword as title words (SR1): English stop words out (ts_debug marks them; "or" stays for the websearch syntax), then that syntax on the
// 'simple' dictionary, so no stemming ("developer" is not "development", "doctor" not "doctorate"). Phrases loosen to AND (the title vector keeps
// stop words, so "head of nursing" as a phrase would miss), a plural s comes off words of 5 letters or more ("nurses", not "aws" or "news"), and
// a word of 3 letters or more matches as a word start ("nurse" finds "nurses"). Lexemes hold no space and the text between them always does, so the
// patterns touch lexemes only. Built-in dictionaries only: the deploy runs before a migration is applied.
const titleQuery = (q: string) =>
  String.raw`nullif(regexp_replace(regexp_replace(regexp_replace(websearch_to_tsquery('simple', (select string_agg(case when d.lexemes = '{}' and lower(d.token) <> 'or' then ' ' else d.token end, '' order by d.n) ` +
  String.raw`from ts_debug('english', ${q}::text) with ordinality d(alias, description, token, dictionaries, dictionary, lexemes, n)))::text, '<[-0-9]+>', '&', 'g'), ` +
  String.raw`'''([^''\s]{3,}[^s''\s])s''', '''\1''', 'g'), '''([^''\s]{3,})''', '''\1'':*', 'g'), '')::tsquery`;

/**
 * The filters as SQL, every value a parameter numbered after `values`: `with` holds the keyword's CTEs or is empty, `where` the terms to AND on,
 * `byAdvert` a boolean expression: true when the keyword's jobs are the advert fallback. The keyword (SR1, 8 Dec 2026, the engineer chose C):
 *  - kt: the occupation it names (keywordOccupation), or its words in the title or employer name (titleQuery; index job_live_title_words, 0082).
 *  - ka: only when it names no occupation and kt is empty, the old match on title, employer and advert with stemming (search_vector, index
 *    job_live_search), so a skill only adverts name ("python") still finds jobs; the page then says so. Never for an occupation word: "doctor"
 *    with no doctor jobs is an empty list, not adverts that ask for a doctorate.
 * Each is a materialized CTE matched once on its index: checked row by row, search_vector comes out of TOAST, which cost over 1,000 pages for a
 * common word on the full-size fill (test/perf/search.perf.ts). kt ignores the other filters, so whether ka runs depends on the keyword alone.
 * ponytail: an occupation word with another word ("nurse cork", "software engineer microsoft") gives the whole occupation; the other word is not
 * required. Split the keyword per word if searches like that turn up.
 */
export function filterSql(f: SearchFilters, values: unknown[]): { with: string; where: string; byAdvert: string } {
  const p = (v: unknown) => (values.push(v), `$${values.length}`);
  const pay = "num_nonnulls(job.salary_low, job.salary_high) > 0";
  const t: string[] = [];
  let cte = "", byAdvert = "false";
  if (f.q !== undefined) {
    const q = p(f.q);
    // A query of stop words or punctuation only parses to nothing: then there is no keyword filter (the list is not emptied).
    const web = `websearch_to_tsquery('english', ${q}::text)`;
    const occ = keywordOccupation(f.q);
    const named = occ === null ? "" : `occupation_code = ${p(occ)}::text or `;
    cte = `kt as materialized (select id from job where status = 'live' and (${named}to_tsvector('simple', title || ' ' || employer_name) @@ (select ${titleQuery(q)})))`;
    if (occ === null) {
      cte += `, ka as materialized (select id from job where status = 'live' and search_vector @@ ${web} and not exists (select 1 from kt))`;
      byAdvert = "exists (select 1 from ka)";
    }
    t.push(`(numnode(${web}) = 0 or job.id in (select id from kt)${occ === null ? " or job.id in (select id from ka)" : ""})`);
  }
  if (f.occupationCode !== undefined) t.push(`job.occupation_code = ${p(f.occupationCode)}::text`);
  if (f.sector !== undefined) t.push(`job.sector = ${p(f.sector)}::text`);
  if (f.county !== undefined) t.push(`job.county = ${p(f.county)}::text`);
  if (f.salaryMin !== undefined) t.push(`${pay} and job.salary_sort >= ${p(f.salaryMin)}::int`);
  if (f.badge !== undefined) t.push(`job.badge = ${p(f.badge)}::text`);
  if (f.postedWithin !== undefined) t.push(`job.posted_at > now() - ${p(f.postedWithin)}::int * interval '1 day'`);
  if (f.salaryStated) t.push(pay);
  return { with: cte, where: t.map((x) => ` and ${x}`).join(""), byAdvert };
}

// The sort keys that follow (not quota_full) and come before id. Full-quota jobs sort last on every sort (#85).
// sponsor (#154, #157): permits in the last 5 years, then newest. -1 means no confirmed DETE link, so those come after the rest.
export const KEYS: Record<Sort, { col: string; kind: "int" | "time" }[]> = {
  sponsor: [{ col: "sponsor_sort", kind: "int" }, { col: "posted_at", kind: "time" }],
  newest: [{ col: "posted_at", kind: "time" }],
  salary: [{ col: "salary_sort", kind: "int" }],
};
export const CAST = { int: "int", time: "timestamptz" } as const;

// ===== cursors: an opaque token for the row a page starts or ends at =====
export type Cursor = { sort: Sort; quotaFull: boolean; keys: string[]; id: string };

const INT = /^-?\d{1,10}$/;
// Text from Postgres keeps the microseconds a JavaScript Date would lose. A 4-digit year from 1970 on, and Date.parse rejects a month 13.
const TIME = /^(19[7-9]\d|2\d{3})-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d(:?\d\d)?)$/;
const ID = /^[1-9]\d{0,18}$/;
const MAX_BIGINT = 2n ** 63n - 1n;
export const validId = (s: unknown): s is string => typeof s === "string" && ID.test(s) && BigInt(s) <= MAX_BIGINT;
// Postgres writes the zone as +00, which Date.parse refuses, so it gets :00 first.
export const isTime = (s: string) => TIME.test(s) && !Number.isNaN(Date.parse(s.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")));
const validKey = (kind: "int" | "time", s: unknown): s is string =>
  typeof s === "string" && (kind === "int" ? INT.test(s) && Number(s) >= -1 && Number(s) <= 2147483647 : isTime(s));

/** `f` is the filterHash of the filters the cursor's list ran with. */
export function encodeCursor(c: Cursor, f = NO_FILTERS): string {
  return Buffer.from(JSON.stringify({ s: c.sort, q: c.quotaFull, k: c.keys, i: c.id, f })).toString("base64url");
}

/** Throws BadSearchInput for anything that is not exactly a token this module made for this sort and these filters. */
export function decodeCursor(sort: Sort, token: unknown, f = NO_FILTERS): Cursor {
  const bad = () => new BadSearchInput("bad cursor");
  if (typeof token !== "string" || token.length > 300 || !/^[A-Za-z0-9_-]+$/.test(token)) throw bad();
  let o: { s?: unknown; q?: unknown; k?: unknown; i?: unknown; f?: unknown };
  try {
    o = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    throw bad();
  }
  const kinds = KEYS[sort];
  if (o === null || typeof o !== "object" || o.s !== sort || o.f !== f || typeof o.q !== "boolean" || !Array.isArray(o.k) || o.k.length !== kinds.length) throw bad();
  if (!kinds.every((k, i) => validKey(k.kind, (o.k as unknown[])[i])) || !validId(o.i)) throw bad();
  return { sort, quotaFull: o.q, keys: o.k as string[], id: o.i };
}

// ===== the list =====
// What a card shows, plus the key texts the cursor needs. posted_text is the time with its microseconds.
export const LIST =
  "job.id, job.title, job.employer_name, job.county, job.salary_low, job.salary_high, job.pay_grade, job.pass_route, job.badge, job.quota_full, " +
  "job.posted_at, job.posted_at::text as posted_text, job.sponsor_sort, job.salary_sort, s.last_ok_at, " +
  "job.contract_months, job.permit_history, job.source, job.organisation_id";
/** LIST plus the employer's page slug and logo (the CARD_JOINS' `emp`). A scoped page reads them apart (public-pages.ts): it knows the company, or reads the page's employers in one statement. */
export const LIST_WITH_EMPLOYER = `${LIST}, emp.slug as employer_slug, emp.logo_url as employer_logo_url`;
export const SOURCE = "left join job_source s on s.id = job.job_source_id"; // "last checked" is the source's last good fetch
// What a card's columns need: SOURCE and the employer's page slug and logo. Every query that uses it joins on a page of at most 21 ids, and `limit 1` keeps
// the employer a one-row index lookup per card (a plain join let the planner read organisation whole, 100+ pages, for a rare occupation code).
export const CARD_JOINS = `${SOURCE} left join lateral (select o.slug, o.logo_url from organisation o where o.id = job.organisation_id limit 1) emp on true`;
export const LIVE = "job.status = 'live' and job.closes_at > now()"; // the one visibility rule; 'infinity' passes

type Query = { text: string; values: unknown[] };
/** A page size a caller may ask for: 1 to PAGE_SIZE. A visitor gets fewer (public-read.ts, #46). */
export const pageSize = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= PAGE_SIZE;

/**
 * One page: the first page (with the capped count from the same index walk), or the page after or before a cursor.
 * Fetches one row more than a page, to know whether there is a further page.
 */
export function listQuery(sort: Sort, cursor?: Cursor, dir: "after" | "before" = "after", filters: SearchFilters = {}, size = PAGE_SIZE): Query {
  if (!pageSize(size)) throw new BadSearchInput("bad page size"); // written into the text, so only a whole number from 1 to PAGE_SIZE
  const keys = KEYS[sort].map((k) => k.col);
  const desc = (d: string) => ["(not job.quota_full)", ...keys.map((k) => `job.${k}`), "job.id"].map((c) => `${c} ${d}`).join(", ");
  if (!cursor) {
    const ks = keys.map((k, i) => `${k} as k${i}`).join(", ");
    const page = keys.map((_, i) => `k${i}`);
    const values: unknown[] = [];
    const { with: kw, where, byAdvert } = filterSql(filters, values);
    return {
      text:
        `with ${kw && `${kw}, `}hits as materialized (select id, (not quota_full) as r, ${ks} from job where ${LIVE}${where} ` +
        `order by (not quota_full) desc, ${keys.map((k) => `${k} desc`).join(", ")}, id desc limit ${COUNT_CAP + 1}) ` +
        `select ${LIST_WITH_EMPLOYER}, (select count(*) from hits)::int as capped, ${byAdvert} as by_advert ` +
        `from (select id, r, ${page.join(", ")} from hits order by r desc, ${page.map((k) => `${k} desc`).join(", ")}, id desc limit ${size + 1}) page ` +
        `join job on job.id = page.id ${CARD_JOINS} order by page.r desc, ${page.map((k) => `page.${k} desc`).join(", ")}, page.id desc`,
      values,
    };
  }
  const row = ["$1::boolean", ...KEYS[sort].map((k, i) => `$${i + 2}::${CAST[k.kind]}`), `$${keys.length + 2}::bigint`].join(", ");
  const op = dir === "after" ? "<" : ">";
  const values: unknown[] = [!cursor.quotaFull, ...cursor.keys, cursor.id];
  const { with: kw, where, byAdvert } = filterSql(filters, values);
  const order = `order by ${desc(dir === "after" ? "desc" : "asc")}`;
  const walk = `where ${LIVE}${where} and ((not job.quota_full), ${keys.map((k) => `job.${k}`).join(", ")}, job.id) ${op} (${row}) ${order} limit ${size + 1}`;
  // The walk takes only ids, so it stays in the index and does not read every row it skips (a rare word skips most rows), and the joins of the card
  // run on the page's 21 rows only (a join beside the walk let the planner sort 450 rows and read organisation row by row).
  const text = `with ${kw && `${kw}, `}page as materialized (select job.id from job ${walk}) select ${LIST_WITH_EMPLOYER}, ${byAdvert} as by_advert from page join job on job.id = page.id ${CARD_JOINS} ${order}`;
  return { text, values };
}

export type ListRow = {
  id: string; title: string; employer_name: string; county: string | null; salary_low: number | null; salary_high: number | null;
  pay_grade: string | null; pass_route: string; badge: string | null; quota_full: boolean; posted_at: Date; posted_text: string;
  sponsor_sort: number; salary_sort: number; last_ok_at: Date | null; capped?: number; by_advert?: boolean;
  contract_months: number | null; permit_history: string; source: string; employer_slug: string; employer_logo_url: string | null;
};
/** A row of LIST alone: the employer is added by the caller (a scoped page). */
export type ScopedRow = Omit<ListRow, "employer_slug" | "employer_logo_url"> & { organisation_id: string };

export type JobCard = {
  id: string; title: string; employerName: string; county: string | null; salaryLow: number | null; salaryHigh: number | null;
  salaryLine: string | null; payGrade: string | null; passRoute: string; badge: string | null; quotaFull: boolean; postedAt: Date;
  /** Permits in the last 5 years when the employer has any, for "Sponsored N permits". null when none or not linked. */
  sponsorPermits: number | null;
  /** The "last checked" date: when the job's source last fetched without error. */
  lastCheckedAt: Date | null;
  contractMonths: number | null;
  /** has_history, first_time or not_linked: what the employer's DETE history is. */
  permitHistory: string;
  /** fetched, employer, agency or admin_manual. */
  source: string;
  /** The employer's page and logo; a card with no logo shows the initials of employerName. */
  employerSlug: string;
  employerLogoUrl: string | null;
  /** "Pay scale for this grade: EUR X to Y" when payGrade is a grade of the pay scales in force (#269), else null. */
  payScaleLine: string | null;
};
export type JobList = {
  jobs: JobCard[];
  /** A cursor for the next page, or null at the end. */
  next: string | null;
  /** A cursor for the previous page. null on the first page, and on a page reached backwards when there is no earlier one. */
  previous: string | null;
  /** First page only (carry it in the link, later pages do not count): n stops at 200, more means over 200. */
  count: { n: number; more: boolean } | null;
  /** True when no title, employer or occupation matched the keyword and these are jobs whose advert mentions it (filterSql, SR1). */
  byAdvert: boolean;
};

const NUM = new Intl.NumberFormat("en-IE");
/** The salary text of a card, without "a year": the page adds the unit. A pay grade stands in when no salary is stated (#67). */
export function salaryLine(low: number | null, high: number | null, payGrade: string | null): string | null {
  const eur = (n: number) => `€${new Intl.NumberFormat("en-IE").format(n)}`;
  if (low !== null && high !== null) return low === high ? eur(low) : `${eur(low)} to ${eur(high)}`;
  if (low !== null) return `From ${eur(low)}`;
  if (high !== null) return `Up to ${eur(high)}`;
  return payGrade || null;
}

/** The pay scale line of a grade in the scales in force (#269), or null. Placeholder wording. */
export const payScaleLine = (rules: RulesSnapshot, grade: string | null): string | null => {
  const g = payScaleOf(rules, grade);
  return g ? `Pay scale for this grade: EUR ${NUM.format(g.firstEur)} to ${NUM.format(g.lastEur)}` : null;
};

export const card = (r: ListRow, rules: RulesSnapshot | null = null): JobCard => ({
  id: r.id, title: r.title, employerName: r.employer_name, county: r.county, salaryLow: r.salary_low, salaryHigh: r.salary_high,
  salaryLine: salaryLine(r.salary_low, r.salary_high, r.pay_grade), payGrade: r.pay_grade, passRoute: r.pass_route, badge: r.badge,
  quotaFull: r.quota_full, postedAt: r.posted_at, sponsorPermits: r.sponsor_sort > 0 ? r.sponsor_sort : null, lastCheckedAt: r.last_ok_at,
  contractMonths: r.contract_months, permitHistory: r.permit_history, source: r.source, employerSlug: r.employer_slug, employerLogoUrl: r.employer_logo_url,
  payScaleLine: rules ? payScaleLine(rules, r.pay_grade) : null,
});
/** The cards of some rows. The rules are read only when a card has a pay grade (getRules keeps them 5 minutes), so a page of plain jobs costs no statement. */
export async function listCards(db: Db, rows: ListRow[]): Promise<JobCard[]> {
  const rules = rows.some((r) => r.pay_grade !== null) ? await getRules(db) : null;
  return rows.map((r) => card(r, rules));
}

export function cursorOf(sort: Sort, r: Pick<ListRow, "id" | "quota_full" | "sponsor_sort" | "salary_sort" | "posted_text">, f = NO_FILTERS): string {
  const value = { sponsor_sort: String(r.sponsor_sort), salary_sort: String(r.salary_sort), posted_at: r.posted_text } as Record<string, string>;
  return encodeCursor({ sort, quotaFull: r.quota_full, keys: KEYS[sort].map((k) => value[k.col]!), id: r.id }, f);
}

/**
 * Live jobs a candidate may see, sponsor history first by default (#157), narrowed by `filters` (parseSearch). At most one of `after` and
 * `before`; a cursor works only with the sort and filters it was made with. `limit` (1 to PAGE_SIZE, default PAGE_SIZE) is the page size.
 */
export async function listJobs(db: Db, opts: { sort?: Sort; after?: string; before?: string; filters?: SearchFilters; limit?: number } = {}): Promise<JobList> {
  const size = opts.limit ?? PAGE_SIZE;
  const sort = opts.sort ?? "sponsor";
  if (!SORTS.includes(sort)) throw new BadSearchInput("unknown sort");
  if (opts.after !== undefined && opts.before !== undefined) throw new BadSearchInput("after and before together");
  const filters = checkSearch(opts.filters);
  const f = filterHash(filters);
  const dir = opts.before !== undefined ? "before" : "after";
  const token = opts.after ?? opts.before;
  const { text, values } = listQuery(sort, token === undefined ? undefined : decodeCursor(sort, token, f), dir, filters, size);
  const all = (await db.query<ListRow>(text, values)).rows;
  const more = all.length > size;
  const rows = all.slice(0, size);
  if (dir === "before") rows.reverse(); // read backwards, shown forwards
  const first = rows[0];
  const last = rows.at(-1);
  const jobs = await listCards(db, rows);
  const beyond = more && first && last ? cursorOf(sort, dir === "before" ? first : last, f) : null;
  return {
    jobs,
    next: dir === "before" ? (last ? cursorOf(sort, last, f) : null) : beyond,
    previous: dir === "before" ? beyond : token !== undefined && first ? cursorOf(sort, first, f) : null,
    count: token === undefined ? { n: Math.min(all[0]?.capped ?? 0, COUNT_CAP), more: (all[0]?.capped ?? 0) > COUNT_CAP } : null,
    byAdvert: all[0]?.by_advert === true,
  };
}

/**
 * The statement behind sectorCounts: the live jobs of the search, grouped by sector. The sector filter itself is left out (a filter panel shows what
 * each other sector would give); every other filter counts, the keyword included, by the list's own filter SQL.
 */
export function sectorCountsQuery(filters: SearchFilters = {}): Query {
  const rest = checkSearch(filters);
  delete rest.sector;
  const values: unknown[] = [];
  const { with: kw, where } = filterSql(rest, values);
  return { text: `${kw && `with ${kw} `}select job.sector, count(*)::int as n from job where ${LIVE}${where} group by job.sector`, values };
}
/** Each sector of ALERT_SECTORS with its live jobs (the LIVE rule) for the search `filters` (all live jobs when none), zero included. */
export async function sectorCounts(db: Db, filters: SearchFilters = {}): Promise<{ sector: Sector; jobs: number }[]> {
  const q = sectorCountsQuery(filters);
  const r = await db.query<{ sector: string; n: number }>(q.text, q.values);
  const n = new Map(r.rows.map((x) => [x.sector, x.n]));
  return ALERT_SECTORS.map((sector) => ({ sector, jobs: n.get(sector) ?? 0 }));
}
export const SECTOR_COUNTS = sectorCountsQuery().text;

// ===== one job =====
const JOB =
  "select job.id, job.organisation_id, job.source, job.title, job.employer_name, job.county, job.sector, job.occupation_code, job.contract_type, " +
  "job.contract_months, job.permit_type, job.badge, job.salary_low, job.salary_high, job.health_insurance_eur, job.pay_grade, job.pass_route, " +
  "job.posted_at, job.closes_at, job.permit_history, job.application_route, job.own_page_url, job.permit_employer_kind, job.permit_employer_name, " +
  "job.quota_full, t.advert_text, s.last_ok_at, o.slug, o.display_name, o.website, o.logo_url, o.short_description, o.kind, o.claims_removed_at " +
  `from job join organisation o on o.id = job.organisation_id left join job_text t on t.job_id = job.id ${SOURCE} ` +
  `where job.id = $1::bigint and ${LIVE}`;

type JobRow = {
  id: string; organisation_id: string; source: string; title: string; employer_name: string; county: string | null; sector: string | null;
  occupation_code: string | null; contract_type: string | null; contract_months: number | null; permit_type: string; badge: string | null;
  salary_low: number | null; salary_high: number | null; health_insurance_eur: number | null; pay_grade: string | null; pass_route: string;
  posted_at: Date; closes_at: Date | number; permit_history: string; application_route: string; own_page_url: string | null;
  permit_employer_kind: string | null; permit_employer_name: string | null; advert_text: string | null; last_ok_at: Date | null;
  slug: string; display_name: string; website: string | null; logo_url: string | null; short_description: string | null; kind: string;
  quota_full: boolean; claims_removed_at: Date | null;
};

export type JobPage = {
  id: string; source: string; title: string; employerName: string; county: string | null; sector: string | null; occupationCode: string | null;
  contractType: string | null; contractMonths: number | null; permitType: string; applicationRoute: string; ownPageUrl: string | null;
  permitEmployerKind: string | null; permitEmployerName: string | null;
  salaryLow: number | null; salaryHigh: number | null; salaryLine: string | null; healthInsuranceEur: number | null; payGrade: string | null; passRoute: string;
  postedAt: Date; closesAt: Date | null; // null: a fetched job has no life limit
  advertText: string | null;
  employer: { id: string; slug: string; name: string; website: string | null; logoUrl: string | null; shortDescription: string | null; kind: string };
  /** The badge: 'critical_skills_eligible', 'general_permit_eligible' (a fetched chef or care worker job on the General permit, CH1, CH2), or 'sponsor_confirmed' on an employer's signed job, or null. */
  badge: string | null;
  /** "Sponsored {permits} permits since {since}" (#152): DETE permits of the last 5 years from a confirmed link. null when not linked or none. */
  sponsored: { permits: number; since: number } | null;
  permitHistory: string;
  lastCheckedAt: Date | null;
  /** For the standing line "Our check is guidance, not a permit decision. Only DETE decides. Rules last checked on [date]." (#94) */
  rulesCheckedOn: string;
  /** The health registration the role needs (S6), or null. */
  registration: Registration | null;
  /** When payGrade is a grade code of the pay scales in force (#269): its scale and the line "Pay scale for this grade: EUR X to Y" (placeholder wording). */
  payScale: { code: string; title: string; firstEur: number; lastEur: number; line: string } | null;
  /** The job's quota is full (job.quota_full, #85): it sorts last in lists and the page shows a notice. */
  quotaFull: boolean;
  /** The standing line of #94 with the date in force ("Our check is guidance, not a permit decision. Only DETE decides. Rules last checked on [date]."). */
  standingLine: string;
  /** The minimums in force, so the page can say what a degree changes without a checker call per click (B6). nonList is null when that route is off; the General figures are null until a version has them. */
  minimums: JobMinimums;
  /** DETE permits of the employer for every year since 2019, with the peak year and the trend (the company page's block), null when no DETE name is linked. */
  permits: Permits | null;
  /** The employer's labels, as on the company page: first-time sponsor, permit history not linked yet, sponsorship claims removed. */
  employerLabels: CompanyLabel[];
  /** The condition the role's code carries that no list names (CONDITIONS, placeholder wording), or null. */
  condition: string | null;
  /** True when the stated pay is a range whose low end is under the minimum for the permit type and whose high end reaches it. Such a job has no badge ("pay depends on where you start"). */
  salaryRangeCrosses: boolean;
};
export type CompanyLabel = "First-time sponsor" | "Permit history not linked yet" | "Sponsorship claims removed";
/** The labels of an employer from its permit history and whether its sponsorship claims were removed (one rule for the company page and the job page). */
export const employerLabels = (permitHistory: string, claimsRemovedAt: Date | null): CompanyLabel[] => [
  ...(permitHistory === "first_time" ? (["First-time sponsor"] as const) : []),
  ...(permitHistory === "not_linked" ? (["Permit history not linked yet"] as const) : []),
  ...(claimsRemovedAt ? (["Sponsorship claims removed"] as const) : []),
];
export type JobMinimums = {
  criticalSkills: number; graduate: number; graduateMonths: number; nonList: number | null; minContractMonths: number; standardWeekHours: number;
  general: number | null; generalLower: number | null; generalLowerCodes: string[] | null;
};
export const jobMinimums = (m: Minimums): JobMinimums => ({
  criticalSkills: m.criticalSkills, graduate: m.graduate, graduateMonths: m.graduateMonths, nonList: m.nonListRoute ? m.nonList : null,
  minContractMonths: m.minContractMonths, standardWeekHours: m.standardWeekHours,
  general: m.general ?? null, generalLower: m.generalLower ?? null, generalLowerCodes: m.generalLowerCodes ? [...m.generalLowerCodes] : null,
});

/** One live job with what its page shows, or null when the id is not a live job (queued, closed, expired, hidden, under review, unknown or not an id). */
export async function getJob(db: Db, id: string | number, now = new Date()): Promise<JobPage | null> {
  const key = String(id);
  if (!validId(key)) return null;
  const r = (await db.query<JobRow>(JOB, [key])).rows[0];
  if (!r) return null;
  // One DETE statement gives the per-year block and the last 5 calendar years ("since" is no earlier than the start of that window).
  const [deteRows, rules] = await Promise.all([db.query<{ year: number; month: number | null; permits: number }>(PERMITS, [r.organisation_id]), getRules(db)]);
  const g = payScaleOf(rules, r.pay_grade), m = rules.minimums;
  const sponsored = sponsoredOf(deteRows.rows, now);
  // ponytail: the minimum for the standard week (the candidate role cannot read weekly_hours), so a long week that raises the minimum is not seen here
  const base = r.permit_type === "general" ? m.general : m.criticalSkills;
  return {
    id: r.id, source: r.source, title: r.title, employerName: r.employer_name, county: r.county, sector: r.sector, occupationCode: r.occupation_code,
    contractType: r.contract_type, contractMonths: r.contract_months, permitType: r.permit_type, applicationRoute: r.application_route, ownPageUrl: r.own_page_url,
    permitEmployerKind: r.permit_employer_kind, permitEmployerName: r.permit_employer_name,
    salaryLow: r.salary_low, salaryHigh: r.salary_high, salaryLine: salaryLine(r.salary_low, r.salary_high, r.pay_grade),
    healthInsuranceEur: r.health_insurance_eur, payGrade: r.pay_grade, passRoute: r.pass_route,
    postedAt: r.posted_at, closesAt: r.closes_at instanceof Date ? r.closes_at : null,
    advertText: r.advert_text,
    employer: { id: r.organisation_id, slug: r.slug, name: r.display_name, website: r.website, logoUrl: r.logo_url, shortDescription: r.short_description, kind: r.kind },
    badge: r.badge, sponsored, permitHistory: r.permit_history, lastCheckedAt: r.last_ok_at, rulesCheckedOn: rules.minimums.checkedOn,
    registration: registrationFor(r.occupation_code, r.title),
    payScale: g ? { code: g.code, title: g.title, firstEur: g.firstEur, lastEur: g.lastEur, line: payScaleLine(rules, r.pay_grade)! } : null,
    quotaFull: r.quota_full, standingLine: standingLine(m.checkedOn), minimums: jobMinimums(m), permits: summarisePermits(deteRows.rows, now),
    employerLabels: employerLabels(r.permit_history, r.claims_removed_at), condition: (r.occupation_code && CONDITIONS[r.occupation_code]) || null,
    salaryRangeCrosses: base !== undefined && checkSalary(r.salary_low, r.salary_high, base) === "range crosses",
  };
}

/** The statements one job page runs, for the page budget: the job, then the DETE permits (PERMITS). */
export const JOB_QUERY = JOB;
