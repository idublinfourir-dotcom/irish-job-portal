// /jobs/<title>-<county>-<id>: one job (P8). The address ends in the id, which is all the page looks up; any other slug redirects to the current address
// (#288). A job that is not live is a 404, except a closed or expired job (anyone, the closed-job read B27). CP1 (Stage 3 step 6): cached at the CDN for
// 5 minutes, read as a visitor through lib/cached.ts, rendered on its first visit, never at build. Nothing of the reader is in the HTML: the signed-in
// parts (saved, stage, degree, "Did you apply?") come from the candidate routes in the browser (MyJobFromApi), the view count is POST /api/job/view
// from the same piece, and the S20 state of a hidden job a candidate saved is the 404 page's own client piece (SavedJobGone).
import { cache } from "react";
import type { Metadata } from "next";
import type { JobPage } from "@portal/db";
import { notFound, permanentRedirect } from "next/navigation";
import { cachedClosedJob, cachedJob, cachedSimilar } from "../../../lib/cached";
import { jobIdOf, jobPath } from "../../../lib/paths";
import { breadcrumbLd, canonicalUrl, jobPostingLd } from "../../../lib/seo";
import { PageLd } from "../../_content/ld";
import { meta } from "../../_content/meta";
import { fromSmall, type CardJob } from "../card";
import { MyJobFromApi } from "../client";
import { ClosedJob } from "../closed";
import { jobDescription, jobTitleText } from "../format";
import { JobView, jobCrumbs } from "../job-view";

type Props = { params: Promise<{ job: string }> };
type Small = Parameters<typeof fromSmall>[0];
type ClosedRead = { closed: true; reason: string; job: { title: string; employerName: string }; similar: Small[] };

export const revalidate = 300;
export const generateStaticParams = async () => [];

// One read per render, shared by generateMetadata and the page. The closed-job read is asked only after the job read found nothing.
const load = cache(async (id: string) => (await cachedJob(id)) as JobPage | null);
const loadClosed = cache(async (id: string) => (await cachedClosedJob(id)) as ClosedRead | null);

const idOf = async (p: Props["params"]) => jobIdOf((await p).job);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = await idOf(params);
  const j = id ? await load(id) : null;
  if (j) return meta(jobTitleText(j), jobDescription(j), jobPath(j));
  const closed = id ? await loadClosed(id) : null;
  return { title: closed ? "This job has closed" : "Job not found", robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  const seg = (await params).job;
  const id = jobIdOf(seg);
  if (!id) notFound();
  // PERF-7: both reads in one wave; one Promise.all, so a read left unused on a 404 or a redirect is never an unhandled rejection.
  const [job, similar] = await Promise.all([load(id), cachedSimilar(id) as Promise<{ jobs: Small[] } | null>]);
  const same = (a: string, b: string) => a === b || (() => { try { return decodeURIComponent(a) === b; } catch { return false; } })();

  if (!job) {
    // Not live. A job its employer closed (or that expired) gets the closed state for anyone; everything else is the 404 page, whose client piece
    // gives the S20 state to the candidate who saved or tracked a hidden or under-review job.
    const c = await loadClosed(id);
    if (!c) notFound();
    return <ClosedJob reason={c.reason} title={c.job.title} employerName={c.job.employerName} similar={(c.similar ?? []).map(fromSmall)} signedIn={false} />;
  }

  const path = jobPath(job);
  if (!same(`/jobs/${seg}`, path)) permanentRedirect(path);
  const similarCards: CardJob[] = (similar?.jobs ?? []).map(fromSmall);

  return (
    <MyJobFromApi jobId={job.id} degree={job.permitType === "critical_skills"}>
      <PageLd make={(origin) => [jobPostingLd({ ...job, url: canonicalUrl(origin, path), employerWebsite: job.employer.website }), breadcrumbLd(origin, jobCrumbs(job))]} />
      <JobView job={job} now={new Date()} path={path} similar={similarCards} />
    </MyJobFromApi>
  );
}
