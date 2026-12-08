// P17c, performance: the first-load JavaScript of the permit case pages and the two emailed-link pages, from the build's own manifests (the root files, the layout's files and the page's files,
// each counted once, gzip), against the shared budget of packages/ui/src/size-budget.ts. Runs when the app has been built (`npm run build -w @portal/candidate`;
// `npm run check` runs it again after the build, test:size), skipped otherwise. Measured 25 November 2026 on the production build: see the line it prints. Add this file to test:size at the combine.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BUDGET, entryHtml, measure } from "../../../packages/ui/src/size-budget";

const NEXT = path.join(import.meta.dirname, "../.next");
const ROUTES = ["account/cases", "account/cases/[id]", "unsubscribe", "data-request"];
const built = ROUTES.every((r) => existsSync(path.join(NEXT, "server/app", r, "page_client-reference-manifest.js")));

const firstLoadJs = (route: string): number => measure(NEXT, entryHtml(NEXT, `${route}/page`)).jsGzip;

describe.skipIf(!built)("first-load JS of the permit case and emailed-link pages", () => {
  it("each page is within the shared first-load budget", () => {
    const sizes = Object.fromEntries(ROUTES.map((r) => [r, firstLoadJs(r)])); // in the test, not the describe: a skipped describe still runs its body
    process.stdout.write(`P17c first-load JS (gzip bytes): ${JSON.stringify(sizes)}\n`);
    for (const [route, size] of Object.entries(sizes)) {
      expect(size, route).toBeGreaterThan(100_000); // the measure found the files
      expect(size, route).toBeLessThanOrEqual(BUDGET.jsGzipBytes);
    }
  });
});
