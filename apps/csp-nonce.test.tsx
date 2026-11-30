// SEC-15 (30 Nov 2026): every script tag the portal and admin root layouts write carries the request's nonce from proxy.ts (x-nonce), so the
// Report-Only nonce policy reports nothing of ours. Next stamps its own scripts; the layout's inline first-visit script is ours to stamp.
// The full page (Next's scripts too) is measured on a production build: see the F2 hand-over.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let nonce: string | null = "bm9uY2UtdGVzdA==";
vi.mock("next/headers", () => ({ headers: async () => new Headers(nonce ? { "x-nonce": nonce } : {}) }));
vi.mock("next/font/google", () => ({ Outfit: () => ({ variable: "f1" }), DM_Sans: () => ({ variable: "f2" }) }));
vi.mock("./portal/lib/data", () => ({ readShell: async () => null }));
vi.mock("./admin/lib/data", () => ({ readSidebar: async () => null }));

const layouts = { portal: () => import("./portal/app/layout"), admin: () => import("./admin/app/layout") };

describe.each(Object.entries(layouts))("%s root layout", (_, load) => {
  const render = async () => renderToStaticMarkup(await (await load()).default({ children: <p>page</p> }));

  it("puts the request's nonce on every script tag", async () => {
    nonce = "bm9uY2UtdGVzdA==";
    const tags = (await render()).match(/<script\b[^>]*>/g) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    for (const t of tags) expect(t).toContain(`nonce="${nonce}"`);
  });

  it("a hostile header value stays one escaped attribute, not new markup", async () => {
    nonce = `x"><script>alert(1)</script>`;
    const html = await render();
    expect(html.match(/<script\b/g)).toHaveLength(1);
    expect(html).toContain('nonce="x&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"');
  });

  it("without the header (no proxy) the script has no nonce attribute", async () => {
    nonce = null;
    expect(await render()).toMatch(/<script>/);
  });
});
