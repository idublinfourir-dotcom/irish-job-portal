// The plumbing every signed-in candidate route shares (the shape of report.ts and the portal's readPost): Origin, body cap, JSON, the body check,
// the session, a rate limit per login, then the route's own work. The candidate id always comes from the session, never the body.
// A refusal from the work (class Refuse) or from a database rule becomes a short code; anything else is thrown (a 500, nothing leaked).
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { getPool } from "./index";
import type { ReportLogin } from "./report";

export const CANDIDATE_MAX_BODY = 2048; // characters; the largest good body (a full profile) is under 1,000
export const CANDIDATE_RATE = { windowMs: 10 * 60_000, max: 60 }; // writes per login, all candidate routes together
// Reads per login: the public reads of a signed-in candidate (public-read.ts) and the signed-in GETs below share these keys (SEC-6).
export const CANDIDATE_READ_RATES = [{ windowMs: 60_000, max: 300 }]; // a person paging fast stays far under it
export type Limit = { key: string; rate: { windowMs: number; max: number } };
export const candidateReadLimits = (userId: string, side: "candidate" | "portal" = "candidate"): Limit[] =>
  CANDIDATE_READ_RATES.map((rate) => ({ key: `read:${side}:${userId}:${rate.windowMs}`, rate }));

export class Refuse extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
export type CandidateEnv = { origin: string; login: (headers: Headers) => Promise<ReportLogin> };

export const isObject = (b: unknown): b is Record<string, unknown> => typeof b === "object" && b !== null && !Array.isArray(b);
/** True when the object has no key outside `keys`. */
export const only = (b: Record<string, unknown>, keys: readonly string[]) => Object.keys(b).every((k) => keys.includes(k));
export const hasControl = (s: string) => /[\p{Cc}\p{Cf}]/u.test(s);

const no = (status: number, code: string) => Response.json({ code }, { status });

// One statement, the pool's rate-limit table; every own limit (candidate writes, uploads, reports, the portal's POSTs) goes through it. The table is
// the app's own: each app role may write only its own. last_request holds the END of the window, as in packages/auth/src/email-limit.ts: Better
// Auth deletes rows whose last_request is older than its longest window (better-auth rate-limiter, deleteExpiredRows), so storing the last call's
// time would let a 10-minute or hour-long count restart after a few minutes' pause.
export const rateSql = (table: RateTable) =>
  `insert into ${table} as r (id, key, count, last_request) values ($1, $2, 1, $3::bigint + $4::bigint)
     on conflict (key) do update set count = case when r.last_request <= $3::bigint then 1 else r.count + 1 end,
       last_request = case when r.last_request <= $3::bigint then $3::bigint + $4::bigint else r.last_request end
     returning count, last_request`;
type RateTable = "candidate_rate_limit" | "portal_rate_limit";
/** The client address as Vercel gives it (the only address header trusted; the auth pools read the same one). Every other header is ignored. */
export const clientAddress = (h: Headers) => (h.get("x-vercel-forwarded-for") ?? "").split(",")[0]!.trim().slice(0, 64) || "none";
/** Counts one call under `key`: the count in this window and the window's end (ms since 1970). */
export async function countRate(table: RateTable, key: string, rate: { windowMs: number }): Promise<{ count: number; end: number }> {
  const { rows } = await getPool().query(rateSql(table), [randomUUID(), key, Date.now(), rate.windowMs]);
  return { count: rows[0].count, end: Number(rows[0].last_request) };
}
/** PERF-3: rateSql for n keys in one statement (one round trip, one connection): $1 is now, then id, key and window for each row. The rows go in the
 *  caller's order, so two requests for the same keys lock them in the same order. The keys must differ (one row may not be updated twice). */
export const ratesSql = (table: RateTable, n: number) =>
  `insert into ${table} as r (id, key, count, last_request) values ${Array.from({ length: n }, (_, i) => `($${3 * i + 2}, $${3 * i + 3}, 1, $1::bigint + $${3 * i + 4}::bigint)`).join(", ")}
     on conflict (key) do update set count = case when r.last_request <= $1::bigint then 1 else r.count + 1 end,
       last_request = case when r.last_request <= $1::bigint then excluded.last_request else r.last_request end
     returning key, count, last_request`;
/** Counts one call under each key, in one statement: the counts and window ends in the order given. */
export async function countRates<L extends { key: string; rate: { windowMs: number } }>(table: RateTable, limits: L[]): Promise<(L & { count: number; end: number })[]> {
  const { rows } = await getPool().query<{ key: string; count: number; last_request: string }>(ratesSql(table, limits.length), [Date.now(), ...limits.flatMap((l) => [randomUUID(), l.key, l.rate.windowMs])]);
  const by = new Map(rows.map((r) => [r.key, r]));
  return limits.map((l) => ({ ...l, count: by.get(l.key)!.count, end: Number(by.get(l.key)!.last_request) }));
}
export const withinRate = async (table: RateTable, key: string, rate: { windowMs: number; max: number }) => (await countRate(table, key, rate)).count <= rate.max;
const writeLimits = (userId: string): Limit[] => [{ key: `candidate:${userId}`, rate: CANDIDATE_RATE }];

/** One transaction on one connection. */
export async function inTransaction<T>(db: pg.Pool, work: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query("begin");
    const r = await work(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally { c.release(); }
}

// The database's own refusals as codes. A job that never went live and a job that does not exist look the same (JOB_NOT_FOUND).
function refusalFor(e: unknown): Refuse | null {
  if (e instanceof Refuse) return e;
  const { code, message = "" } = (e ?? {}) as { code?: string; message?: string };
  if (code === "23503") return new Refuse(404, "JOB_NOT_FOUND");
  if (code === "23514") return new Refuse(400, "BAD_REQUEST");
  if (code !== "P0001") return null;
  if (message.includes("never live")) return new Refuse(404, "JOB_NOT_FOUND");
  if (message.includes("saved jobs full")) return new Refuse(409, "SAVED_LIMIT");
  return new Refuse(403, "REFUSED"); // the tracker guard and any other rule: fail closed, no detail
}

// Counted only once the login passes, so no session, a portal or a staff cookie writes no count; every key is made from the session's id.
const overAny = (table: RateTable, limits: (userId: string) => Limit[]) => async (userId: string) => (await countRates(table, limits(userId))).some((c) => c.count > c.rate.max);
async function run(env: CandidateEnv, headers: Headers, over: (userId: string) => Promise<boolean>, work: (userId: string) => Promise<unknown>): Promise<Response> {
  const who = await env.login(headers);
  if ("refused" in who) return who.refused === "no_session" ? no(401, "NO_SESSION") : no(403, who.refused === "reauth_required" ? "REAUTH_REQUIRED" : "REFUSED");
  if (await over(who.userId)) return no(429, "TOO_MANY_REQUESTS");
  try { return Response.json(await work(who.userId)); } catch (e) {
    const r = refusalFor(e);
    if (r) return no(r.status, r.code);
    throw e;
  }
}

// F1 (30 Nov 2026): the Requests a page render builds for its own reads (apps/candidate/lib/data.ts), each with the render's one shared read count
// (true when over). A WeakMap, not a header, so nothing from outside can mark a request; a request from Next (an API GET) is never in it.
const pageCounts = new WeakMap<Request, (userId: string) => Promise<boolean>>();
/** Marks `request` as a page read that shares `over`, the render's one read count, instead of counting its own. Returns the request. */
export const sharedReadCount = (request: Request, over: (userId: string) => Promise<boolean>) => (pageCounts.set(request, over), request);

/** A GET: needs a session, no Origin. SEC-6: counted per login with the read limit, and `extra` limits (the export's) in the same statement. `side` portal:
 *  the portal's case timeline shares this plumbing, so it counts in the portal's own table (app_portal may not write the candidate's). A page read
 *  (sharedReadCount) with no `extra` uses the render's one count instead. */
export const candidateRead = (request: Request, env: CandidateEnv, work: (db: pg.Pool, userId: string, url: URL) => Promise<unknown>, extra?: (userId: string) => Limit[], side: "candidate" | "portal" = "candidate") => {
  const shared = side === "candidate" && !extra ? pageCounts.get(request) : undefined;
  return run(env, request.headers, shared ?? overAny(`${side}_rate_limit`, (id) => [...candidateReadLimits(id, side), ...(extra?.(id) ?? [])]), (userId) => work(getPool(), userId, new URL(request.url)));
};

/** A POST, PUT or DELETE: Origin, body cap, JSON, the body check, session, rate limit, then the work. */
export async function candidateWrite<T>(request: Request, env: CandidateEnv, check: (b: unknown) => T | null, work: (db: pg.Pool, userId: string, body: T) => Promise<unknown>): Promise<Response> {
  if (request.headers.get("origin") !== env.origin) return no(403, "BAD_ORIGIN");
  if (Number(request.headers.get("content-length") ?? 0) > CANDIDATE_MAX_BODY) return no(413, "BODY_TOO_LARGE"); // before the body is read
  const text = await request.text();
  if (text.length > CANDIDATE_MAX_BODY) return no(413, "BODY_TOO_LARGE");
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return no(400, "BAD_REQUEST"); }
  const body = check(parsed);
  if (body === null) return no(400, "BAD_REQUEST");
  return run(env, request.headers, overAny("candidate_rate_limit", writeLimits), (userId) => work(getPool(), userId, body));
}
