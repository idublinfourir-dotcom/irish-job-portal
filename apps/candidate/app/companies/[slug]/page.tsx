// /companies/<slug>: one company (P9, frame C12). A merged company redirects to the company it was merged into (308, the slug is the page's address); an unknown,
// rejected or closed company, or a slug that is not a slug, is the 404 page. A company with no live job still has its page. CP1 (#308): cached at the CDN for
// 5 minutes, read as a visitor through lib/cached.ts (the first 6 live jobs); a candidate's saved marks come from the saved route in the browser
// (SavedMarksFromApi), the rest follows the hint switch, and "See all N jobs" goes to /companies/<slug>/jobs (per request). Rendered on its first visit, never at build.
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { cachedCompany } from "../../../lib/cached";
import { companyPath } from "../../../lib/paths";
import { breadcrumbLd } from "../../../lib/seo";
import { PageLd } from "../../_content/ld";
import { meta } from "../../_content/meta";
import { SavedMarksFromApi } from "../../jobs/client";
import { CompanyView, companyCrumbs, type CompanyData } from "../company-view";

type Props = { params: Promise<{ slug: string }> };

export const revalidate = 300;
export const generateStaticParams = async () => [];
const load = async (slug: string) => (await cachedCompany(slug)) as CompanyData | { merged: string } | null;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await load((await params).slug);
  if (!c || "merged" in c) return { title: "Company not found" };
  return meta(`${c.name} jobs and permit history`, `${c.name}${c.county ? ` in ${c.county}` : ""}: live jobs where a work permit is realistic, its DETE permit history and the labels we show on its jobs.`, companyPath(c.slug));
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const c = await load(slug);
  if (!c) notFound();
  if ("merged" in c) permanentRedirect(companyPath(c.merged));
  return (
    <SavedMarksFromApi>
      <PageLd make={(origin) => [breadcrumbLd(origin, companyCrumbs(c))]} />
      <CompanyView company={c} now={new Date()} signedIn={undefined} savedIds={[]} path={companyPath(slug)} />
    </SavedMarksFromApi>
  );
}
