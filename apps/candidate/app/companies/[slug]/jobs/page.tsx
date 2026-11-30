// /companies/<slug>/jobs: every live job of one company (CP1, #308), the company page with paging for a signed-in candidate (Previous and Next, ?after). Per
// request, because it reads the cursor and the reader; noindex, and not in the sitemap (the cached /companies/<slug> is the page search engines get). Reads only
// through lib/data.ts. A visitor sees the first 6 and the sign-in box (the read enforces it), a later page asks them to log in. A merged company redirects.
import { cache } from "react";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { readCompany, readSaved } from "../../../../lib/data";
import { companyPath } from "../../../../lib/paths";
import { meta } from "../../../_content/meta";
import { Problem, type Failed } from "../../../_content/problem";
import { cursorOf, pagerLinks, parseTrail } from "../../../_content/trail";
import { CompanyView, companyJobsPath, type CompanyData } from "../../company-view";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// One read per request, shared by generateMetadata and the page (each request counts once against the read limit, lib/data.ts countOnce).
const load = cache((slug: string, after: string) => readCompany(new URLSearchParams({ slug, ...(after ? { after } : {}) })));

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug } = await params;
  const r = await load(slug, cursorOf((await searchParams).after) ?? "");
  if (!r.ok || "merged" in (r.data as object)) return { title: "Company not found", robots: { index: false, follow: false } };
  const c = r.data as CompanyData;
  return meta(`All jobs at ${c.name}`, `Every live job at ${c.name}${c.county ? ` in ${c.county}` : ""} where a work permit is realistic, with the DETE permit history and the labels we show on its jobs.`, companyJobsPath(c.slug), true);
}

export default async function Page({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const after = cursorOf(sp.after);
  const [r, mine] = await Promise.all([load(slug, after ?? ""), readSaved()]);
  const path = companyJobsPath(slug);
  if (!r.ok) {
    if (r.status === 404) notFound();
    return <Problem read={r as Failed} what="company page" back={{ href: companyPath(slug), label: "Open the company page" }} path={path} />;
  }
  if ("merged" in (r.data as object)) permanentRedirect(companyJobsPath((r.data as { merged: string }).merged));
  const company = r.data as CompanyData & { jobs: { next: string | null } };
  const links = pagerLinks({ base: path, after, back: parseTrail(sp.back), next: company.jobs.next });
  const savedIds = mine.ok ? ((mine.data as { saved: { jobId: string }[] }).saved ?? []).map((s) => s.jobId) : [];
  return <CompanyView company={company} now={new Date()} signedIn={mine.ok} savedIds={savedIds} path={path} {...links} />;
}
