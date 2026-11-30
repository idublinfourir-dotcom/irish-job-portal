// CP1: the command-line job writers (the daily fetch, permit history refresh, job expiry and rules run in .github/workflows/daily-fetch.yml; the WRC
// import in weekly-registers.yml) run outside the candidate deployment, so the workflow's last step clears the cached job pages once, after they ran:
//   REVALIDATE_SECRET=... CANDIDATE_AUTH_URL=... node packages/db/src/revalidate-cli.ts
// It always exits 0: the job changes have committed, and the pages' own 300 s lifetime is the backstop. One line out, never the secret.
import { JOB_PATHS, revalidateCandidate, revalidateOn } from "./revalidate.ts";

export async function main(env: Record<string, string | undefined>, log: (line: string) => void, send: typeof fetch = fetch): Promise<number> {
  if (!revalidateOn(env)) return log("revalidate: off (REVALIDATE_SECRET or CANDIDATE_AUTH_URL not set), the pages clear on their own within 300 s"), 0;
  log((await revalidateCandidate(env, JOB_PATHS, send)) ? "revalidate: job pages cleared" : "revalidate: not cleared, the pages clear on their own within 300 s");
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.env, console.log);
