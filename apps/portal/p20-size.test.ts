// Performance (check 5), P20: the first-load JavaScript and the stylesheet of the permit services pages stay inside F1's size budget (packages/ui/src/size-budget.ts). Reads the build
// (`next build` in apps/portal), so it is skipped when there is none; add this file to test:size at the combine. A page's load is the polyfills, the root files, and the chunks of the layout and of the page.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BUDGET, entryHtml, measure, overBudget } from "../../packages/ui/src/size-budget";

const next = path.join(import.meta.dirname, ".next");
const ROUTES = ["services", "services/[id]", "services/request"];
const built = ROUTES.every((r) => existsSync(path.join(next, "server/app", r, "page_client-reference-manifest.js"))); // a build from before these pages exist skips the test

const pageHtml = (route: string): string => entryHtml(next, route ? `${route}/page` : "page");

describe.skipIf(!built)("first-load size of the P20 pages", () => {
  it.each(ROUTES)("/%s is inside the JS and CSS budget", (route) => {
    const m = measure(next, pageHtml(route));
    console.log(`P20 /${route}: JS ${m.jsGzip} gzip in ${m.jsFiles} files, CSS ${m.cssGzip} gzip`);
    expect(overBudget(m)).toEqual([]);
    expect(m.jsGzip).toBeLessThanOrEqual(BUDGET.jsGzipBytes);
  });
});
