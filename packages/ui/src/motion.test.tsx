// Unit tests of the motion layer (FM1). No DOM package is installed, so the few DOM parts motion.tsx touches are faked here; no network, no browser.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup as html } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countText, Motion, mountMotion } from "./motion";

class El {
  attrs = new Set<string>();
  style: Record<string, string> = {};
  kids: El[] = [];
  parent?: El;
  textContent = "";
  rect = { top: 0, left: 10, width: 100, height: 30 };
  qs: Record<string, El> = {};
  animate = vi.fn((...args: unknown[]) => {
    void args;
    return { finished: Promise.resolve(), cancel: vi.fn() };
  });
  setAttribute(k: string) { this.attrs.add(k); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  hasAttribute(k: string) { return this.attrs.has(k); }
  append(...c: El[]) { c.forEach((x) => { x.parent = this; this.kids.push(x); }); }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); }
  contains(o: El) { for (let n: El | undefined = o; n; n = n.parent) if (n === this) return true; return false; }
  getBoundingClientRect() { return this.rect; }
  querySelector(s: string) { return this.qs[s] ?? null; }
  addEventListener() {}
  removeEventListener() {}
}

let lists: Record<string, El[]>, doc: { documentElement: El; body: El }, io: { cb: (e: unknown[]) => void; observed: Set<El>; disconnect: () => void }, reduce: boolean;
const listeners = new Map<string, () => void>();
const fire = (...els: El[]) => io.cb(els.map((target) => ({ target, isIntersecting: true })));
const mk = (top: number, height = 100) => { const e = new El(); e.rect = { top, left: 0, width: 300, height }; return e; };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  reduce = false; lists = {}; listeners.clear();
  doc = { documentElement: new El(), body: new El() };
  io = undefined as never;
  vi.stubGlobal("document", {
    ...doc,
    createElement: vi.fn(() => new El()),
    querySelectorAll: (s: string) => lists[s] ?? [],
    querySelector: (s: string) => lists[s]?.[0] ?? null,
  });
  class IO {
    observed = new Set<El>();
    disconnect = vi.fn();
    constructor(public cb: (e: unknown[]) => void) { io = { cb, observed: this.observed, disconnect: this.disconnect }; }
    observe(e: El) { this.observed.add(e); }
    unobserve(e: El) { this.observed.delete(e); }
  }
  vi.stubGlobal("IntersectionObserver", IO);
  vi.stubGlobal("matchMedia", () => ({ matches: reduce }));
  vi.stubGlobal("requestAnimationFrame", (f: (t: number) => void) => setTimeout(() => f(performance.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("scrollY", 0);
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("addEventListener", (e: string, f: () => void) => listeners.set(e, f));
  vi.stubGlobal("removeEventListener", (e: string) => listeners.delete(e));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
// the fake `document` above copies body and documentElement by reference, so reach them through doc
const docEl = () => doc.documentElement;

describe("count-up text", () => {
  it("keeps prefix and suffix and formats like en-IE", () => {
    expect(countText("€40,904", 0)).toBe("€0");
    expect(countText("€40,904", 1)).toBe("€40,904");
    expect(countText("27%", 0.5)).toMatch(/^\d+%$/);
    expect(countText("€40,904 a year", 1)).toBe("€40,904 a year");
    expect(countText("No salary", 1)).toBeNull();
  });
  it("counts up, ends on the original text, and cleanup restores it midway", () => {
    const a = new El(), b = new El();
    a.textContent = "€40,904"; b.textContent = "27%";
    lists["[data-count]"] = [a, b];
    const stop = mountMotion(null);
    a.attrs.add("data-count"); b.attrs.add("data-count");
    expect(a.textContent).toBe("€40,904"); // the final text stays until the number is on screen
    fire(a, b);
    expect(a.textContent).toBe("€0");
    vi.advanceTimersByTime(300);
    expect(a.textContent).not.toBe("€0");
    stop();
    expect(a.textContent).toBe("€40,904");
    expect(b.textContent).toBe("27%");
    const c = new El(); c.textContent = "€10,000"; c.attrs.add("data-count"); lists["[data-count]"] = [c];
    mountMotion(null); fire(c); vi.advanceTimersByTime(1400);
    expect(c.textContent).toBe("€10,000");
  });
});

describe("scroll reveals", () => {
  it("hides only what starts below the fold, top-level only, and never a huge block", () => {
    const above = mk(100), below = mk(2000), inner = mk(2100), huge = mk(1500, 9000), outer = mk(2000);
    outer.kids = [inner]; inner.parent = outer;
    lists["main section, main h2, [data-lift]"] = [above, outer, inner, huge];
    mountMotion(null);
    expect(above.attrs.has("data-rv")).toBe(false);
    expect(huge.attrs.has("data-rv")).toBe(false);
    expect(inner.attrs.has("data-rv")).toBe(false);
    expect(outer.attrs.has("data-rv")).toBe(true);
    expect([...io.observed]).toEqual([outer]);
    expect(below.attrs.has("data-rv")).toBe(false);
    fire(outer);
    expect(outer.attrs.has("data-rv")).toBe(false);
    expect(outer.animate.mock.calls[0]![1]).toMatchObject({ duration: 750, delay: 0, easing: "cubic-bezier(.23,1,.32,1)" });
  });
  it("staggers by 70 ms, at most 6 steps", () => {
    const els = Array.from({ length: 9 }, (_, i) => mk(2000 + i * 100));
    lists["main section, main h2, [data-lift]"] = els;
    mountMotion(null);
    fire(...els);
    expect(els.map((e) => (e.animate.mock.calls[0]![1] as { delay: number }).delay)).toEqual([0, 70, 140, 210, 280, 350, 420, 420, 420]);
  });
  it("cleanup removes every hidden mark and stops the observer", () => {
    const s = mk(2000);
    lists["main section, main h2, [data-lift]"] = [s];
    lists["[data-rv]"] = [s];
    const stop = mountMotion(null);
    expect(s.attrs.has("data-rv")).toBe(true);
    stop();
    expect(s.attrs.has("data-rv")).toBe(false);
    expect(io.disconnect).toHaveBeenCalled();
  });
  it("reduced motion does nothing", () => {
    reduce = true;
    const s = mk(2000);
    lists["main section, main h2, [data-lift]"] = [s];
    mountMotion(null);
    expect(s.attrs.has("data-rv")).toBe(false);
    expect(s.animate).not.toHaveBeenCalled();
  });
});

describe("first load (preloader removed 8 Dec 2026)", () => {
  it("puts no overlay on the page and animates no header or heading", () => {
    const head = new El(), h1 = new El(), logo = mk(10, 30);
    lists = { header: [head], h1: [h1], 'a[aria-label$=", home"]': [logo] };
    mountMotion(null);
    vi.advanceTimersByTime(3000);
    expect(document.createElement).not.toHaveBeenCalled();
    expect(doc.body.kids).toHaveLength(0);
    expect(head.animate).not.toHaveBeenCalled();
    expect(h1.animate).not.toHaveBeenCalled();
  });
});

describe("scroll-to-top button", () => {
  it("shows after 300px, draws progress, scrolls instantly with reduced motion, and cleans up", () => {
    reduce = true;
    const btn = new El(), bar = new El();
    btn.qs[".mo-bar"] = bar;
    docEl().rect = { top: 0, left: 0, width: 0, height: 0 };
    Object.assign(docEl(), { scrollHeight: 2000 });
    const stop = mountMotion(btn as never);
    expect(btn.attrs.has("data-on")).toBe(false);
    vi.stubGlobal("scrollY", 600);
    listeners.get("scroll")!();
    expect(btn.attrs.has("data-on")).toBe(true);
    expect(Number(bar.style.strokeDashoffset)).toBeCloseTo(2 * Math.PI * 22 * (1 - 600 / 1200));
    stop();
    expect(listeners.has("scroll")).toBe(false);
  });
});

describe("server HTML", () => {
  it("is a real labelled button and carries no overlay and nothing hidden", () => {
    const h = html(<Motion />);
    expect(h).toMatch(/^<button[^>]*type="button"[^>]*aria-label="Back to top"/);
    expect(h).not.toMatch(/mo-pre|data-rv| style=|[^-]hidden/);
  });
});

describe("security", () => {
  const src = readFileSync(new URL("./motion.tsx", import.meta.url), "utf8");
  it("writes no markup and reaches nothing outside: no innerHTML, eval, URL, cookie or storage", () => {
    expect(src).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|eval\(|new Function|document\.write|document\.cookie|localStorage|sessionStorage|fetch\(|sendBeacon|https?:/);
  });
});
