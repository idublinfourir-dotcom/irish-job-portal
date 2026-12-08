// SEC-15 (30 Nov 2026): the portal and admin send a Report-Only nonce policy (proxy.ts) and Next stamps its own scripts with that nonce.
// Since the first-visit preloader went (8 Dec 2026) the root layouts write no inline script of their own, so none of ours can go unstamped.
// The full page (Next's scripts too) is measured on a production build: see the F2 hand-over.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/font/google", () => ({ Outfit: () => ({ variable: "f1" }), DM_Sans: () => ({ variable: "f2" }) }));
vi.mock("./portal/lib/data", () => ({ readShell: async () => null }));
vi.mock("./admin/lib/data", () => ({ readSidebar: async () => null }));

const layouts = { portal: () => import("./portal/app/layout"), admin: () => import("./admin/app/layout") };

describe.each(Object.entries(layouts))("%s root layout", (_, load) => {
  it("writes no inline script of its own", async () => {
    const html = renderToStaticMarkup(await (await load()).default({ children: <p>page</p> }));
    expect(html).not.toMatch(/<script\b/);
  });
});
