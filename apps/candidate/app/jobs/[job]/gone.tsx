"use client";
// S20 on a cached site (CP1): the job page is the same for everyone, so a hidden or under-review job is its 404. When the hint cookie is set and the
// 404 is a job's address, this asks GET /api/candidate/job (its own session check): a job the candidate saved or tracked that is not live is shown in
// its S20 words with similar jobs instead of the 404 block. A visitor, a stale hint, or a job that is not theirs: the 404 block, and no request without the hint.
import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { jobIdOf } from "../../../lib/paths";
import { fromSmall } from "../card";
import { HINTED } from "../client";
import { ClosedJob } from "../closed";

type Gone = { reason: string | null; title: string; employerName: string; similar: Parameters<typeof fromSmall>[0][] };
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
  const [gone, setGone] = useState<Gone | null>(null);
  useEffect(() => {
    const id = jobOfPath(path);
    if (!id || !HINTED.test(document.cookie)) return;
    let live = true;
    fetch(`/api/candidate/job?id=${id}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<unknown>) : null))
      .then((b) => { if (live) setGone(goneOf(b)); }, () => {});
    return () => { live = false; };
  }, [path]);
  return gone ? <ClosedJob reason={gone.reason} title={gone.title} employerName={gone.employerName} similar={gone.similar.map(fromSmall)} signedIn /> : <>{children}</>;
}
