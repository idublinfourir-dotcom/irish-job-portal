// F1 (30 Nov 2026): candidateRead's page marker (sharedReadCount). Unit: no database (the pool points at a closed local port, so any count it
// tried would fail), no network; the login is a fake.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { candidateRead, sharedReadCount } from "./candidate-route";
import type { ReportLogin } from "./report";

beforeAll(() => { process.env.DATABASE_URL = "postgres://nobody:nothing@127.0.0.1:1/none"; process.env.DATABASE_SSL = "disable"; });
const env = (who: ReportLogin) => ({ origin: "http://localhost:3000", login: async () => who });
const req = () => new Request("http://localhost:3000/");

describe("candidateRead with the render's shared count", () => {
  it("uses the shared count with the session's id: under it the work runs, over it 429 and the work never runs", async () => {
    const work = vi.fn(async () => ({ fine: true }));
    const under = vi.fn(async () => false), over = vi.fn(async () => true);
    const ok = await candidateRead(sharedReadCount(req(), under), env({ userId: "u1" }), work);
    expect([ok.status, await ok.json()]).toEqual([200, { fine: true }]);
    expect(under).toHaveBeenCalledWith("u1");
    const no = await candidateRead(sharedReadCount(req(), over), env({ userId: "u1" }), work);
    expect([no.status, await no.json()]).toEqual([429, { code: "TOO_MANY_REQUESTS" }]);
    expect(work).toHaveBeenCalledTimes(1);
  });
  it("no session or a refused login: no count at all", async () => {
    const count = vi.fn(async () => false);
    expect((await candidateRead(sharedReadCount(req(), count), env({ refused: "no_session" }), async () => 1)).status).toBe(401);
    expect((await candidateRead(sharedReadCount(req(), count), env({ refused: "refused" }), async () => 1)).status).toBe(403);
    expect(count).not.toHaveBeenCalled();
  });
  it("an unmarked request, the export's extra limits and the portal side ignore a marker and count themselves (here: the closed database)", async () => {
    const count = vi.fn(async () => false);
    const extra = () => [{ key: "export:u1", rate: { windowMs: 1, max: 1 } }];
    await expect(candidateRead(req(), env({ userId: "u1" }), async () => 1)).rejects.toThrow();
    await expect(candidateRead(sharedReadCount(req(), count), env({ userId: "u1" }), async () => 1, extra)).rejects.toThrow();
    await expect(candidateRead(sharedReadCount(req(), count), env({ userId: "u1" }), async () => 1, undefined, "portal")).rejects.toThrow();
    expect(count).not.toHaveBeenCalled();
    // a copy of a marked request (same headers, a new object) is not marked
    const marked = sharedReadCount(req(), count);
    await expect(candidateRead(new Request(marked), env({ userId: "u1" }), async () => 1)).rejects.toThrow();
  });
});
