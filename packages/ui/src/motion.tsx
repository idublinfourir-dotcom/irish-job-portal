"use client";
// FM1 page motion: scroll reveals, count-up, the scroll-to-top button. Web Animations API plus motion.css, no library.
// Everything is added by JS after mount; the server HTML holds the final text and no hidden element.
// The home-page logo preloader and header intro were removed on 8 Dec 2026: on first load they read as a flicker and a stall.
import { useEffect, useRef } from "react";

const EASE = "cubic-bezier(.23,1,.32,1)";
const RISE = [{ opacity: 0, transform: "translateY(28px) scale(.97)", filter: "blur(4px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }];
const media = (q: string) => typeof matchMedia === "function" && matchMedia(q).matches;

/** "€40,904" at progress p (0 to 1) of a count-up, ease-out quart; null when the text holds no number. */
export function countText(orig: string, p: number): string | null {
  const m = /^(\D*)(\d[\d,]*)(.*)$/s.exec(orig);
  if (!m) return null;
  return m[1] + Math.round(Number(m[2]!.replace(/,/g, "")) * (1 - (1 - p) ** 4)).toLocaleString("en-IE") + m[3];
}

/** Wires the page and returns the cleanup. `btn` is the scroll-to-top button. */
export function mountMotion(btn: HTMLButtonElement | null): () => void {
  const root = document.documentElement;
  const reduce = media("(prefers-reduced-motion: reduce)");
  const offs: (() => void)[] = [];
  const anims: Animation[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  const counted = new Map<Element, string>();
  let raf = 0, io: IntersectionObserver | undefined;

  const play = (el: Element, kf: Keyframe[], ms: number, delay = 0) => {
    const a = el.animate(kf, { duration: ms, delay, easing: EASE, fill: "both" });
    anims.push(a);
    void a.finished.then(() => a.cancel(), () => {}); // the end frame equals the static page, so drop the fill and let CSS hover work again
    return a;
  };
  const later = (fn: () => void, ms: number) => { timers.push(setTimeout(fn, ms)); };

  const countUp = (el: Element, delay: number) => {
    const orig = counted.get(el) ?? el.textContent ?? "";
    counted.set(el, orig);
    if (countText(orig, 1) === null) return;
    el.textContent = countText(orig, 0);
    later(() => {
      const t0 = performance.now();
      const tick = (now: number) => {
        const p = Math.min(1, (now - t0) / 1100);
        el.textContent = p < 1 ? countText(orig, p) : orig;
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, delay);
  };

  // Scroll reveals and count-ups: one observer. Anything already in the viewport (or taller than 5 screens, which .12 could never reach) is left alone.
  const startScroll = () => {
    if (reduce || typeof IntersectionObserver !== "function") return;
    const all = [...document.querySelectorAll<HTMLElement>("main section, main h2, [data-lift]")];
    const blocks = all.filter((el) => !all.some((p) => p !== el && p.contains(el)));
    const counters = [...document.querySelectorAll("[data-count]")];
    const hide = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.top >= innerHeight && r.height <= innerHeight * 5;
    };
    io = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach((e, i) => {
        io?.unobserve(e.target);
        const delay = Math.min(i, 6) * 70;
        if (e.target.hasAttribute("data-count")) return countUp(e.target, delay);
        e.target.removeAttribute("data-rv");
        play(e.target, RISE, 750, delay);
      });
    }, { rootMargin: "0px 0px -12% 0px", threshold: 0.12 });
    blocks.filter(hide).forEach((el) => { el.setAttribute("data-rv", ""); io?.observe(el); });
    counters.forEach((el) => io?.observe(el));
  };

  if (btn) {
    const bar = btn.querySelector<SVGCircleElement>(".mo-bar")!, C = 2 * Math.PI * 22;
    bar.style.strokeDasharray = String(C);
    const onScroll = () => {
      const max = root.scrollHeight - innerHeight;
      bar.style.strokeDashoffset = String(C * (1 - (max > 0 ? scrollY / max : 0)));
      if (scrollY > 300) btn.setAttribute("data-on", ""); else btn.removeAttribute("data-on");
    };
    const onClick = () => scrollTo({ top: 0, behavior: reduce ? "instant" : "smooth" });
    addEventListener("scroll", onScroll, { passive: true });
    btn.addEventListener("click", onClick);
    onScroll();
    offs.push(() => removeEventListener("scroll", onScroll), () => btn.removeEventListener("click", onClick));
  }

  startScroll();

  return () => {
    timers.forEach(clearTimeout);
    cancelAnimationFrame(raf);
    anims.forEach((a) => a.cancel());
    io?.disconnect();
    counted.forEach((txt, el) => { el.textContent = txt; });
    document.querySelectorAll("[data-rv]").forEach((el) => el.removeAttribute("data-rv"));
    offs.forEach((f) => f());
  };
}

/** The scroll-to-top button; mounts the whole motion layer. Put once in each app's root layout. */
export function Motion() {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => mountMotion(btn.current), []);
  return (
    <button ref={btn} type="button" aria-label="Back to top" className="mo-stt">
      <svg className="mo-ring" viewBox="0 0 48 48" aria-hidden="true">
        <circle className="mo-trk" cx="24" cy="24" r="22" fill="none" strokeWidth="2" />
        <circle className="mo-bar" cx="24" cy="24" r="22" fill="none" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="mo-in">
        <svg viewBox="0 0 18 18" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 11l5-5 5 5" /></svg>
      </span>
    </button>
  );
}
