// CP1: the shared part of the "a job change clears the candidate site's cached job pages" tests. Each test file keeps its own three hoisted lines
// (vi.mock cannot be shared), which record next/server's after() tasks and next/cache's revalidatePath calls into `state`:
//   const { state } = vi.hoisted(() => ({ state: { after: [] as (() => unknown)[], cleared: [] as [string, string | undefined][] } }));
//   vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: unknown) => { if (typeof fn === "function") state.after.push(fn as () => unknown); } }));
//   vi.mock("next/cache", () => ({ revalidatePath: (p: string, t?: string) => { state.cleared.push([p, t]); } }));
// clearing(state), called inside a describe, turns the call on for that block only and stubs fetch with the real candidate route: no network.
import { afterAll, beforeAll, expect, vi } from "vitest";
import { counted } from "./staff-routes-harness";

export type Recorded = { after: (() => unknown)[]; cleared: [string, string | undefined][] };
export const SECRET = "fake-revalidate-secret-fake-revalidate-secret";

export function clearing(state: Recorded) {
  const c = {
    calls: 0, failing: false, JOBS: [] as [string, string | undefined][],
    /** Runs the after() tasks as Next does once the answer is sent; returns what the candidate route cleared. */
    flush: async () => { await Promise.all(state.after.splice(0).map((f) => f())); return state.cleared.splice(0); },
    /** Nothing pending, no call counted. */
    reset: async () => { await c.flush(); c.calls = 0; },
    /** `fn` with the call off (no secret), as in production before the secret is set. */
    off: async <T>(fn: () => Promise<T>) => { delete process.env.REVALIDATE_SECRET; try { return await fn(); } finally { process.env.REVALIDATE_SECRET = SECRET; } },
    /** `fn` with the candidate site failing: the write must still answer and commit, one log line, never the secret. */
    failingSite: async <T>(fn: () => Promise<T>) => {
      c.failing = true;
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const out = await fn();
        expect(await c.flush()).toEqual([]);
        expect(err).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(err.mock.calls)).not.toContain(SECRET);
        return out;
      } finally { c.failing = false; err.mockRestore(); }
    },
    /** The write's statements with the call on and off are the same, and the clearing reads no database. `on` and `off` must be the same kind of write. */
    sameStatements: async (on: () => Promise<unknown>, off: () => Promise<unknown>) => {
      await c.flush();
      const [, nOn] = await counted(on);
      const [cleared, nFlush] = await counted(c.flush);
      const [, nOff] = await c.off(() => counted(off));
      expect(await c.flush()).toEqual([]);
      expect([nOn, cleared, nFlush]).toEqual([nOff, c.JOBS, 0]);
      return nOn;
    },
  };
  beforeAll(async () => {
    c.JOBS = (await import("../src/revalidate")).JOB_PATHS.map((t) => [t.path, t.type]);
    const { POST } = await import("../../../apps/candidate/app/api/revalidate/route");
    Object.assign(process.env, { REVALIDATE_SECRET: SECRET, CANDIDATE_AUTH_URL: "http://localhost:3000" });
    vi.stubGlobal("fetch", async (url: URL | string, init?: RequestInit) => { c.calls++; if (c.failing) throw new TypeError("fetch failed"); return POST(new Request(url, init)); });
  });
  afterAll(() => { vi.unstubAllGlobals(); for (const k of ["REVALIDATE_SECRET", "CANDIDATE_AUTH_URL"]) delete process.env[k]; });
  return c;
}
