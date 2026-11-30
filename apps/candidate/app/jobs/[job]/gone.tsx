"use client";
// S20 on a cached site (CP1): the job page is the same for everyone, so a hidden or under-review job is its 404. When the hint cookie is set and the
// 404 is a job's address, this asks GET /api/candidate/job (its own session check): a job the candidate saved or tracked that is not live is shown in
// its S20 words with similar jobs instead of the 404 block. A visitor, a stale hint, or a job that is not theirs: the 404 block, and no request without the hint.
// The 404 page is in every page's payload, so the job parts it may show are loaded only on a 404 at a job address (import() below), never site-wide.
import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { jobIdOf } from "../../../lib/paths";
import type { CardJob } from "../card";

type Small = { jobId: string; title: string; employerName: string } & Partial<Omit<CardJob, "id">>;
type Gone = { reason: string | null; title: string; employerName: string; similar: Small[] };
/** The job id of a job page address (`/jobs/<slug>-<id>`), else null. */
export const jobOfPath = (path: string | null) => {
  const seg = /^\/jobs\/([^/]+)\/?$/.exec(path ?? "")?.[1];
  return seg ? jobIdOf(seg) : null;
};
/** The S20 state from the route's answer: the candidate's own job that is no longer live, else null (a live one stays the 404 the page gave). */
export function goneOf(b: unknown): Gone | null {
  const a = b as { job?: { live?: unknown; reason?: string | null; title?: unknown; employerName?: unknown }; similar?: Gone["similar"] } | null;
  const j = a?.job;
  if (!j || j.live !== false || typeof j.title !== "string") return null;
  return { reason: j.reason ?? null, title: j.title, employerName: typeof j.employerName === "string" ? j.employerName : "", similar: Array.isArray(a.similar) ? a.similar : [] };
}

export function SavedJobGone({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [shown, setShown] = useState<ReactNode>(null);
  useEffect(() => {
    const id = jobOfPath(path);
    if (!id) return;
    let live = true;
    (async () => {
      const [{ HINTED }, { ClosedJob }, { fromSmall }] = await Promise.all([import("../client"), import("../closed"), import("../card")]);
      if (!HINTED.test(document.cookie)) return;
      const r = await fetch(`/api/candidate/job?id=${id}`, { credentials: "same-origin" });
      const g = goneOf(r.ok ? await r.json() : null);
      if (live && g) setShown(<ClosedJob reason={g.reason} title={g.title} employerName={g.employerName} similar={g.similar.map(fromSmall)} signedIn />);
    })().catch(() => {});
    return () => { live = false; };
  }, [path]);
  return shown ?? <>{children}</>;
}
