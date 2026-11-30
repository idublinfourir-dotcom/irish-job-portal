import { describe, expect, it } from "vitest";
import { sessionPoolerWarning } from "./index";

// PF1 (30 Nov 2026): the web apps must use Supavisor's transaction mode on Vercel. Unit only: no database, no network.
const pooler = (port: number) => `postgresql://app_candidate.ref:s3cret-pass@aws-0-eu-west-1.pooler.supabase.com:${port}/postgres`;

describe("sessionPoolerWarning", () => {
  it("warns on Vercel for the session-mode pooler (5432)", () => {
    expect(sessionPoolerWarning(pooler(5432), { VERCEL: "1" })).toMatch(/port 5432.*6543/);
  });
  it("is quiet for transaction mode, off Vercel (CLIs, tests) and for other hosts", () => {
    expect(sessionPoolerWarning(pooler(6543), { VERCEL: "1" })).toBeNull();
    expect(sessionPoolerWarning(pooler(5432), {})).toBeNull();
    expect(sessionPoolerWarning("postgresql://u:p@localhost:5432/portal", { VERCEL: "1" })).toBeNull();
    expect(sessionPoolerWarning("postgresql://u:p@db.ref.supabase.co:5432/postgres", { VERCEL: "1" })).toBeNull();
  });
  it("never repeats the URL, the login or the password", () => {
    const w = sessionPoolerWarning(pooler(5432), { VERCEL: "1" })!;
    for (const secret of ["s3cret-pass", "app_candidate", "aws-0-eu-west-1", "postgresql://"]) expect(w).not.toContain(secret);
  });
  it("a hostile URL is matched as text only", () => {
    expect(sessionPoolerWarning("x".repeat(100_000) + ".pooler.supabase.com:5432/", { VERCEL: "1" })).not.toBeNull();
    expect(sessionPoolerWarning("", { VERCEL: "1" })).toBeNull();
  });
});
