"use client";
// A sidebar link that marks the page you are on. A layout is not told the address, so this one small client part reads it.
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";
import { A } from "./link";

/** True when `path` is the link's page or a page under it ("/jobs/12" is under "/jobs"); "/" matches only itself. */
export const isCurrent = (path: string | null, href: string) => path !== null && (path === href || (href !== "/" && path.startsWith(`${href}/`)));

/** `among`: every link of the same menu, so a page under two of them ("/jobs/new" is under "/jobs") marks only the closest one. */
export const isClosest = (path: string | null, href: string, among: readonly string[] = []) => isCurrent(path, href) && !among.some((o) => o.length > href.length && isCurrent(path, o));

/**
 * The top of the sidebar (`brand`, then `chip`) and its sections. Below md the sections sit behind a Menu button beside the brand instead of a row you
 * scroll sideways (Figma "admin bugs", frame 725-30); the menu closes when the page changes, because it remembers the page it was opened on. md and up:
 * no button, the sections always show.
 */
export function SectionsMenu({ dark, brand, chip, children }: { dark?: boolean; brand: ReactNode; chip?: ReactNode; children: ReactNode }) {
  const path = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn !== null && openOn === path;
  return (
    <>
      <div className="px-4 pb-2 pt-5 max-md:pb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">{brand}</div>
          <button type="button" aria-expanded={open} aria-controls="sections" onClick={() => setOpenOn(open ? null : path)}
            className={cx("inline-flex min-h-11 shrink-0 items-center gap-2 rounded-pill px-4 text-[14px] font-medium md:hidden", dark ? "bg-ink-hover text-white" : "bg-white text-ink")}>
            <Icon name={open ? "close" : "menu"} size={18} />
            Menu
          </button>
        </div>
        {chip}
      </div>
      <nav aria-label="Sections" id="sections" className={cx("relative flex-col gap-y-4 px-3 pb-4 pt-1 md:flex", open ? "flex" : "hidden")}>
        {children}
      </nav>
    </>
  );
}

export function NavItem({ href, current, among, base, on, off, children }: { href: string; current?: string; among?: readonly string[]; base: string; on: string; off: string; children: ReactNode }) {
  const path = usePathname();
  const here = current !== undefined ? current === href : isClosest(path, href, among);
  return (
    <A href={href} aria-current={here ? "page" : undefined} className={cx(base, here ? on : off)}>
      {children}
    </A>
  );
}
