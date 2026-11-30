// Unit: the signed revalidate call (Stage 3 step 2). The check refuses everything not signed with the secret, not fresh or not on the fixed list; the
// caller sends nothing when it is not set up and never throws. A fake fetch stands in for the candidate site. Time budget: the check reads untrusted
// text (up to MAX_BODY characters); measured 27 Nov 2026: median 0.021 ms a call (printed), budget 1 ms.
import { describe, expect, it, vi } from "vitest";
import { main as clearCli } from "./revalidate-cli";
import { ALL_PAGES, clearJobPages, CONTENT_PATHS, checkRevalidate, JOB_PATHS, LEGAL_PATHS, MAX_BODY, REVALIDATE_HEADER, revalidateCandidate, revalidateOn, signBody } from "./revalidate";

const SECRET = "fake-revalidate-secret-fake-revalidate-secret";
const env = { REVALIDATE_SECRET: SECRET, CANDIDATE_AUTH_URL: "http://localhost:3000" };
const NOW = 1_800_000_000_000;
const signed = (o: unknown, secret = SECRET) => { const body = JSON.stringify(o); return [body, signBody(body, secret)] as const; };
const check = (o: unknown, secret?: string, now = NOW) => { const [b, s] = signed(o, secret); return checkRevalidate(b, s, env, now); };

describe("checkRevalidate", () => {
  it("passes a fresh, signed body of known paths", () => {
    for (const paths of [CONTENT_PATHS, LEGAL_PATHS, [ALL_PAGES], JOB_PATHS]) expect(check({ paths, at: NOW - 59_000 })).toEqual({ paths });
    expect(check({ paths: [{ path: "/terms" }], tags: [], at: NOW })).toEqual({ paths: [{ path: "/terms" }] });
  });
  it("refuses an unsigned, wrongly signed or tampered body", () => {
    const [body, sig] = signed({ paths: LEGAL_PATHS, at: NOW });
    for (const s of [null, "", "abc", "zz".repeat(32), signBody(body, "another-secret-another-secret-another"), sig.slice(0, -2), sig + "00"]) expect(checkRevalidate(body, s, env, NOW), String(s)).toEqual({ refused: 401, code: "BAD_SIGNATURE" });
    expect(checkRevalidate(body.replace("/terms", "/cookies"), sig, env, NOW)).toEqual({ refused: 401, code: "BAD_SIGNATURE" });
    expect(checkRevalidate("x".repeat(MAX_BODY + 1), signBody("x".repeat(MAX_BODY + 1), SECRET), env, NOW)).toEqual({ refused: 401, code: "BAD_SIGNATURE" });
  });
  it("refuses a signed body older or newer than 60 s (a replay), or with no time", () => {
    for (const at of [NOW - 60_001, NOW + 60_001, "1800000000000", null, undefined]) expect(check({ paths: LEGAL_PATHS, at }), String(at)).toEqual({ refused: 401, code: "STALE" });
  });
  it("refuses a signed body naming a path, type, key or tag off the list", () => {
    const bad: unknown[] = [
      { paths: [{ path: "/account" }], at: NOW }, { paths: [{ path: "/guides/[slug]" }], at: NOW }, { paths: [{ path: "/guides", type: "layout" }], at: NOW },
      { paths: [{ path: "/../terms" }], at: NOW }, { paths: [{ path: "/terms", extra: 1 }], at: NOW }, { paths: [], at: NOW }, { paths: "/terms", at: NOW },
      { paths: [null], at: NOW }, { paths: Array(100).fill({ path: "/terms" }), at: NOW }, { paths: [{ path: ["/terms"] }], at: NOW }, { paths: [{ path: "/terms", type: [""] }], at: NOW },
    ];
    for (const o of bad) expect(check(o), JSON.stringify(o).slice(0, 60)).toEqual({ refused: 400, code: "UNKNOWN_PATH" });
    expect(check({ paths: LEGAL_PATHS, at: NOW, tags: ["jobs"] })).toEqual({ refused: 400, code: "UNKNOWN_TAG" });
    for (const o of [{ paths: LEGAL_PATHS, at: NOW, evil: 1 }, [1], null, "x"]) expect(check(o)).toEqual({ refused: 400, code: "BAD_BODY" });
    const body = "{not json";
    expect(checkRevalidate(body, signBody(body, SECRET), env, NOW)).toEqual({ refused: 400, code: "BAD_BODY" });
  });
  it("is off (503) when the secret is missing or short, whatever the call", () => {
    const [b, s] = signed({ paths: LEGAL_PATHS, at: NOW }, "short");
    for (const e of [{}, { REVALIDATE_SECRET: "" }, { REVALIDATE_SECRET: "short" }]) expect(checkRevalidate(b, s, e, NOW)).toEqual({ refused: 503, code: "NOT_CONFIGURED" });
  });
  it("time budget: a check of the largest body stays under 1 ms", () => {
    const big = JSON.stringify({ paths: LEGAL_PATHS, at: NOW, pad: "x".repeat(MAX_BODY - 200) });
    const t: number[] = [];
    for (let i = 0; i < 51; i++) { const s = performance.now(); checkRevalidate(big, "ab".repeat(32), env, NOW); t.push(performance.now() - s); }
    const m = t.sort((a, b) => a - b)[25]!;
    process.stderr.write(`checkRevalidate median ms: ${m.toFixed(4)}\n`);
    expect(m).toBeLessThan(1);
  });
});

describe("revalidateCandidate", () => {
  it("sends the signed body to the candidate site's route", async () => {
    const send = vi.fn<typeof fetch>(async () => new Response("{}"));
    expect(await revalidateCandidate(env, LEGAL_PATHS, send)).toBe(true);
    const [url, init] = send.mock.calls[0]!;
    expect(String(url)).toBe("http://localhost:3000/api/revalidate");
    const body = init!.body as string, sig = (init!.headers as Record<string, string>)[REVALIDATE_HEADER]!;
    expect(checkRevalidate(body, sig, env)).toEqual({ paths: LEGAL_PATHS });
  });
  it("sends nothing when not set up, and never throws when the site fails or does not answer", async () => {
    const send = vi.fn(async () => new Response("{}"));
    for (const e of [{}, { REVALIDATE_SECRET: SECRET }, { CANDIDATE_AUTH_URL: "http://localhost:3000" }, { ...env, REVALIDATE_SECRET: "short" }]) {
      expect(revalidateOn(e)).toBe(false);
      expect(await revalidateCandidate(e, LEGAL_PATHS, send as unknown as typeof fetch)).toBe(false);
    }
    expect(send).not.toHaveBeenCalled();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await revalidateCandidate(env, LEGAL_PATHS, (async () => new Response("{}", { status: 401 })) as typeof fetch)).toBe(false);
    expect(await revalidateCandidate(env, LEGAL_PATHS, (async () => { throw new TypeError("fetch failed"); }) as typeof fetch)).toBe(false);
    expect(err).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });
});

describe("the job pages (CP1)", () => {
  it("JOB_PATHS names the four cached pages that show jobs, as the candidate folders spell them; a job path with a real slug is still refused", () => {
    expect(JOB_PATHS).toEqual([{ path: "/jobs/[job]", type: "page" }, { path: "/companies/[slug]", type: "page" }, { path: "/occupations/[slug]", type: "page" }, { path: "/" }]);
    for (const path of ["/jobs/[job]", "/companies/[slug]", "/occupations/[slug]"]) expect(check({ paths: [{ path, type: "layout" }], at: NOW }), path).toEqual({ refused: 400, code: "UNKNOWN_PATH" });
    for (const path of ["/jobs/123-a-job", "/companies/acme", "/jobs/[job]/../account", "/jobs"]) expect(check({ paths: [{ path, type: "page" }], at: NOW }), path).toEqual({ refused: 400, code: "UNKNOWN_PATH" });
  });
  it("clearJobPages schedules one signed call with JOB_PATHS when on, and nothing when off", async () => {
    const later: (() => Promise<boolean>)[] = [];
    const send = vi.fn<typeof fetch>(async () => new Response("{}"));
    vi.stubGlobal("fetch", send);
    try {
      for (const e of [{}, { REVALIDATE_SECRET: SECRET }, { CANDIDATE_AUTH_URL: "http://localhost:3000" }]) clearJobPages((t) => later.push(t), e);
      expect(later).toHaveLength(0);
      clearJobPages((t) => later.push(t), env);
      expect(later).toHaveLength(1);
      expect(send).not.toHaveBeenCalled(); // nothing is sent before the answer: only when Next runs the after() task
      expect(await later[0]!()).toBe(true);
      const init = send.mock.calls[0]![1]!;
      expect(checkRevalidate(init.body as string, (init.headers as Record<string, string>)[REVALIDATE_HEADER]!, env)).toEqual({ paths: JOB_PATHS });
    } finally { vi.unstubAllGlobals(); }
  });
  it("the command line sends one signed call, exits 0 when the site fails, and logs one line without the secret", async () => {
    const lines: string[] = [];
    const send = vi.fn<typeof fetch>(async () => new Response("{}"));
    expect(await clearCli(env, (l) => lines.push(l), send)).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    const init = send.mock.calls[0]![1]!;
    expect(checkRevalidate(init.body as string, (init.headers as Record<string, string>)[REVALIDATE_HEADER]!, env)).toEqual({ paths: JOB_PATHS });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await clearCli(env, (l) => lines.push(l), (async () => { throw new TypeError("fetch failed"); }) as typeof fetch)).toBe(0);
    expect(await clearCli(env, (l) => lines.push(l), (async () => new Response("{}", { status: 500 })) as typeof fetch)).toBe(0);
    err.mockRestore();
    expect(await clearCli({}, (l) => lines.push(l), send)).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(lines).toEqual(["revalidate: job pages cleared", "revalidate: not cleared, the pages clear on their own within 300 s", "revalidate: not cleared, the pages clear on their own within 300 s",
      "revalidate: off (REVALIDATE_SECRET or CANDIDATE_AUTH_URL not set), the pages clear on their own within 300 s"]);
    expect(lines.join("\n")).not.toContain(SECRET);
  });
});
