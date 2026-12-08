// Performance (check 5): the first-load JavaScript and the stylesheet of the two services pages (P26) stay inside F1's size budget (packages/ui/src/size-budget.ts). Reads the build
// (`next build` in apps/admin), so it is skipped when there is none. The combine adds this file to `test:size`.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BUDGET, entryHtml, measure, overBudget } from "../../packages/ui/src/size-budget";

const next = path.join(import.meta.dirname, ".next");
const built = existsSync(path.join(next, "build-manifest.json"));
const ROUTES = ["services", "services/[id]"];

const pageHtml = (route: string): string => entryHtml(next, route ? `${route}/page` : "page");

describe.skipIf(!built)("first-load size of the P26 pages", () => {
  it.each(ROUTES)("/%s is inside the JS and CSS budget", (route) => {
    const m = measure(next, pageHtml(route));
    console.log(`P26 /${route}: JS ${m.jsGzip} gzip in ${m.jsFiles} files, CSS ${m.cssGzip} gzip`);
    expect(overBudget(m)).toEqual([]);
    expect(m.jsGzip).toBeLessThanOrEqual(BUDGET.jsGzipBytes);
  });
});
