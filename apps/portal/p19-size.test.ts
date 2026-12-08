// Performance (check 5): the first-load JavaScript and the stylesheet of the posting pages of slice P19 stay inside F1's size budget (packages/ui/src/size-budget.ts). Reads the build
// (`next build` in apps/portal), so it is skipped when there is none or the build is older than these pages; `test:size` runs it after the build. A page's load is the polyfills, the root
// files, and the chunks of the layout and of the page.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BUDGET, entryHtml, measure, overBudget } from "../../packages/ui/src/size-budget";

const next = path.join(import.meta.dirname, ".next");
const ROUTES = ["jobs/new", "jobs/[id]/edit"];
const built = ROUTES.every((r) => existsSync(path.join(next, `server/app/${r}/page_client-reference-manifest.js`)));

const pageHtml = (route: string): string => entryHtml(next, route ? `${route}/page` : "page");

describe.skipIf(!built)("first-load size of the P19 pages", () => {
  it.each(ROUTES)("/%s is inside the JS and CSS budget", (route) => {
    const m = measure(next, pageHtml(route));
    console.log(`P19 /${route}: JS ${m.jsGzip} gzip in ${m.jsFiles} files, CSS ${m.cssGzip} gzip`);
    expect(overBudget(m)).toEqual([]);
    expect(m.jsGzip).toBeLessThanOrEqual(BUDGET.jsGzipBytes);
  });
});
