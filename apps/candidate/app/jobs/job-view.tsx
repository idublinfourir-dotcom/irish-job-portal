// The job page body (N03 dark head for a Critical Skills job, C07 light head otherwise, C08 pay and degree states, NM3 on a phone), as a pure view of the job read.
// [job]/page.tsx reads; this file only shows, the same HTML for every reader (CP1: the page is cached). What is the reader's own (saved, stage, degree,
// the "Did you apply?" prompt) comes from MyJob in the browser; what depends on sign-in alone is sent in both variants under the hint switch. Left column: head, pay, permit notes, registration, the advert, similar jobs. Right column: apply, degree box, the
// employer's permit snapshot, permit services, the report line. Below 1024 px the two columns become one stack in the order of frame NM3 (the apply card is the sticky bar).
import type { ReactNode } from "react";
import type { JobPage } from "@portal/db";
import { A, Breadcrumb, CriticalSkillsBadge, Icon, Pill, SponsorBadge, type IconName } from "@portal/ui";
import { companyPath, staticPath } from "../../lib/paths";
import { TileCard, type CardJob } from "./card";
import { DegreeBox } from "./degree-box";
import { CARE_CODE, HSE_ENTRY, careRole, chefException, generalException, publicPayTier, type PublicPayCandidates } from "@portal/rules";
import { criticalSkillsResult, generalMinimumOf, generalResult, type DegreeChoice, type DegreeResult, type Pay } from "./degree";
import { JobActions, ReportJob, SaveButton } from "./client";
import { ago, capFirst, contractText, euro, permitFeeLabel } from "./format";
import { BySignIn, ForCandidate, GeneralPermitBadge, Hl, Join, Logo, wrap } from "./parts";

/** Launch B: applying on the site is behind the flag (D72, D78). Off: a job whose route is `on_site` shows no apply button. */
export const LAUNCH_B_APPLY = false;

export type JobViewProps = { job: JobPage; now: Date; path: string; similar: CardJob[] };
/** The degree answer of the server HTML (no profile is read on a cached page); DegreeBox takes the candidate's from MyJob. */
const DEFAULT_DEGREE: DegreeChoice = "relevant";

export const safeApplyUrl = (j: Pick<JobPage, "applicationRoute" | "ownPageUrl">) =>
  j.applicationRoute === "own_page" && j.ownPageUrl && /^https?:\/\/[^\s]+$/i.test(j.ownPageUrl) ? j.ownPageUrl : null;

const TREND = { up: "rising", down: "falling", flat: "steady" } as const;
const PERMIT = { critical_skills: "Critical Skills Employment Permit", general: "General Employment Permit" } as const;
// Rezoomo's job page gives only this line as its description (the full text loads by script), so it is not shown as one (Figma BUG page, 1 Dec 2026).
// ponytail: hides the stub only; reading Rezoomo's full text is its own TRACKER row.
const STUB = / is looking to fill the role of [^\n]* Apply today!$/;
export const advertBody = (text: string | null) => (text && !STUB.test(text) ? text : null);

const SOURCE: Record<string, (j: JobPage) => string> = {
  fetched: () => "Collected from the employer's own site",
  employer: () => "Posted by the employer",
  agency: (j) => (j.permitEmployerName ? `Posted by a recruitment agency. Permit employer: ${j.permitEmployerName}` : "Posted by a recruitment agency"),
  admin_manual: () => "Added by our team",
};

const Card = ({ children, className = "", ...rest }: { children: ReactNode; className?: string } & Record<string, unknown>) => (
  <section {...rest} className={`flex flex-col gap-4 rounded-bento bg-sand p-6 sm:p-8 xl:p-10 ${className}`}>{children}</section>
);
const Note = ({ icon, children }: { icon: IconName; children: ReactNode }) => (
  <p className="flex items-start gap-3 rounded-card bg-lilac px-5 py-3.5 text-[15px]"><Icon name={icon} size={18} className="mt-0.5 shrink-0" />{children}</p>
);

/** How the stated pay stands against the minimum of this job: for a Critical Skills job the one of the chosen degree, else the General one. */
const HSE_ONLY: PublicPayCandidates = new Map([[HSE_ENTRY, 1]]);
const payOf = (job: JobPage): Pay => ({ passRoute: job.passRoute, salaryLow: job.salaryLow, salaryHigh: job.salaryHigh, hse: publicPayTier(job.employerName, HSE_ONLY) === 1 });
export function resultOf(job: JobPage, degree: DegreeChoice): DegreeResult | null {
  const pay = payOf(job);
  return job.permitType === "critical_skills" ? criticalSkillsResult(degree, job.minimums, pay) : generalResult(job.minimums, job.occupationCode, pay, tradeRate(job));
}
/** CH2: a fetched General trade job's rate, from its title (generalException); undefined for every other job, which keeps its code's minimum. */
const tradeRate = (job: Pick<JobPage, "badge" | "occupationCode" | "title">) =>
  job.badge === "general_permit_eligible" && job.occupationCode ? generalException(job.occupationCode, job.title, null)?.minimum : undefined;

/** The pay in the states of frame C08: stated, big company (not stated), public pay scale, a range that crosses the minimum. */
export function PayCard({ job, result }: { job: JobPage; result: DegreeResult | null }) {
  const stated = job.salaryLow !== null || job.salaryHigh !== null;
  const m = result?.kind === "minimum" ? result.minimum : null;
  const general = job.permitType === "general";
  let head: ReactNode, sub: ReactNode = null, chip: ReactNode = null, state: string;
  if (job.passRoute === "public_pay") {
    state = "public_pay";
    head = "Public sector pay scale applies";
    sub = job.payScale ? `Pay scale for this grade: ${euro(job.payScale.firstEur)} to ${euro(job.payScale.lastEur)}` : job.payGrade ? `Pay grade: ${job.payGrade}` : null;
    chip = result?.kind === "public_pay" ? <Pill tone="lilac">Salary minimum does not apply</Pill> : null;
  } else if (stated) {
    state = job.salaryRangeCrosses ? "range_crosses" : "stated";
    head = <>{job.salaryLine} a year</>;
    sub = job.salaryRangeCrosses ? "The top of the range clears the minimum" : "Stated in the advert";
    chip = job.salaryRangeCrosses ? <Pill tone="peach">Depends on starting point</Pill>
      : result?.kind === "minimum" && result.standing === "clears" ? <Pill tone="lilac"><Icon name="check" size={14} className="mr-1" />{general && m ? `Clears the General permit minimum of ${euro(m)}` : "Clears the minimum"}</Pill>
      : result?.kind === "minimum" && result.standing === "below" ? <Pill tone="lilac">Below the minimum</Pill> : null;
  } else {
    state = job.passRoute ?? "not_stated";
    head = m !== null && job.passRoute === "big_company" ? `Salary not stated, expected above ${euro(m)}` : "Salary not stated";
    sub = job.passRoute === "big_company" ? "This employer is on our list of large companies whose pay for this role clears the minimum."
      : job.passRoute === "pay_floor" ? "The employer has signed a pay floor for this role (declared by the employer)." : null;
    chip = <Pill tone="lilac">Not stated</Pill>;
  }
  return (
    <div data-pay={state} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4 rounded-bento bg-white p-4 sm:p-5">
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-pill bg-green-tint text-deep-green"><Icon name="euro" size={22} /></span>
        <div className="min-w-0 flex-1 basis-56">
          <p className="break-words font-heading text-[20px] font-semibold leading-snug">{head}</p>
          {sub && <p className="text-small text-muted">{sub}</p>}
        </div>
        {chip}
      </div>
      {job.salaryRangeCrosses && (
        <p className="flex items-start gap-3 rounded-card bg-white px-5 py-3.5 text-[15px]">
          <Icon name="info" size={18} className="mt-0.5 shrink-0 text-deep-green" />
          <span>
            Pay depends on where you start in this range. The top of the range clears the minimum, the bottom does not.
            {job.permitType === "critical_skills" && ` Recent graduates have a lower minimum of ${euro(job.minimums.graduate)}.`}
            {job.healthInsuranceEur !== null && ` Employer-paid health insurance of ${euro(job.healthInsuranceEur)} a year also counts.`}
          </span>
        </p>
      )}
      {!job.salaryRangeCrosses && stated && job.healthInsuranceEur !== null && (
        <p className="text-small text-muted">Employer-paid health insurance of {euro(job.healthInsuranceEur)} a year also counts.</p>
      )}
    </div>
  );
}

/** The employer's labels, without "Permit history not linked yet" when the page itself shows permits (the label is copied onto the job when the DETE files are loaded, so rows added another way can leave it behind). */
const labelsOf = (job: JobPage) => job.employerLabels.filter((l) => l !== "Permit history not linked yet" || !(job.sponsored || (job.permits?.byYear.length ?? 0) > 0));

function Snapshot({ job }: { job: JobPage }) {
  const p = job.permits;
  const labels = labelsOf(job);
  const max = Math.max(1, ...(p?.byYear.map((y) => y.permits) ?? []));
  return (
    <Card aria-labelledby="snapshot">
      <h2 id="snapshot" className="text-[22px] sm:text-[24px]">Employer permit snapshot</h2>
      {labels.length > 0 && <div className="flex flex-wrap gap-2">{labels.map((l) => <Pill key={l} tone={l === "Sponsorship claims removed" ? "peach" : "lilac"}>{l}</Pill>)}</div>}
      {job.sponsored && <p>Sponsored {job.sponsored.permits} {job.sponsored.permits === 1 ? "permit" : "permits"} since {job.sponsored.since}.</p>}
      {p && p.byYear.length > 0 && (
        <>
          <ol aria-label="DETE permits by year" className="flex h-36 items-end gap-1.5">
            {p.byYear.map((y) => (
              <li key={y.year} className="flex flex-1 flex-col items-center justify-end gap-1.5">
                <span className="sr-only">{y.year}: {y.permits} permits</span>
                <span aria-hidden="true" className={`w-full max-w-9 rounded-pill ${y.year === p.peakYear ? "bg-deep-green" : "bg-ink"}`} style={{ height: `${Math.max(14, Math.round((y.permits / max) * 104))}px` }} />
                <span aria-hidden="true" className="text-[11px] text-muted">{String(y.year).slice(-2)}</span>
              </li>
            ))}
          </ol>
          <p className="flex flex-wrap gap-2">
            {p.peakYear !== null && <Pill tone="lilac">Peak {p.peakYear}</Pill>}
            {p.trend && <Pill tone="outline">Trend: {TREND[p.trend]}</Pill>}
          </p>
          {p.latestMonth && <p className="text-small text-muted">Latest month: {p.latestMonth.permits} {p.latestMonth.permits === 1 ? "permit" : "permits"} in {new Date(Date.UTC(p.latestMonth.year, p.latestMonth.month - 1)).toLocaleString("en-IE", { month: "long", year: "numeric", timeZone: "UTC" })}</p>}
        </>
      )}
      <A href={companyPath(job.employer.slug)} className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-pill border-[1.5px] border-ink px-5 font-semibold no-underline hover:bg-hover-light">
        See company page <Icon name="arrow" size={16} />
      </A>
    </Card>
  );
}

/** Frame N03's dark head (a Critical Skills job) or C07's light head (a sponsor-confirmed or General job). */
function Head({ job, now, result }: { job: JobPage; now: Date; result: DegreeResult | null }) {
  const dark = job.permitType === "critical_skills";
  const posted = ago(job.postedAt, now);
  const checked = ago(job.lastCheckedAt, now);
  const contract = contractText(job.contractMonths);
  const stated = job.salaryLow !== null || job.salaryHigh !== null;
  const note = job.badge === "sponsor_confirmed" ? "The employer's claim, not our check" : job.badge ? "Our rule check, not an employer promise" : null;
  const meta: [IconName, string][] = [
    ...(job.county ? ([["pin", job.county]] as [IconName, string][]) : []),
    ...(contract ? ([["briefcase", `Fixed term, ${contract}`]] as [IconName, string][]) : []),
    ["file", (PERMIT as Record<string, string>)[job.permitType] ?? capFirst(job.permitType)],
    ...(posted ? ([["clock", `Posted ${posted}`]] as [IconName, string][]) : []),
    ...(checked ? ([["clock", `Last checked ${checked}`]] as [IconName, string][]) : []),
  ];
  const badges = (
    <>
      {job.badge === "critical_skills_eligible" && <CriticalSkillsBadge />}
      {job.badge === "general_permit_eligible" && <GeneralPermitBadge />}
      {job.badge === "sponsor_confirmed" && <SponsorBadge />}
      {job.quotaFull && <Pill tone="peach" className="min-h-0 px-3 py-[5px] text-[13px] font-semibold">Permit quota full</Pill>}
    </>
  );
  const employer = (
    <div className="flex items-center gap-4">
      <Logo name={job.employer.name} url={job.employer.logoUrl} className="size-14 sm:size-16" />
      <div className="min-w-0">
        <p className="break-words font-heading text-[18px] font-semibold leading-snug"><A href={companyPath(job.employer.slug)} className={`no-underline hover:underline ${dark ? "text-white" : "text-deep-green"}`}>{job.employerName}</A></p>
        <p className={`break-words text-small ${dark ? "text-white/75" : "text-muted"}`}>
          {[job.county, job.sponsored && `${job.sponsored.permits} ${job.sponsored.permits === 1 ? "permit" : "permits"} since ${job.sponsored.since}`].filter(Boolean).join(" · ")}
        </p>
      </div>
    </div>
  );
  const metaRow = (
    <ul className="flex flex-wrap gap-2">
      {meta.map(([icon, text], i) => (
        <li key={i} className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-pill px-3.5 text-small font-medium ${dark ? "bg-lilac text-ink" : "bg-white text-ink"}`}>
          <Icon name={icon} size={14} />{text}
        </li>
      ))}
    </ul>
  );
  const save = <ForCandidate><span className="lg:hidden"><SaveButton jobId={job.id} title={job.title} saved={false} /></span></ForCandidate>;
  if (dark)
    return (
      <section data-head="dark" className="flex flex-col gap-6 rounded-bento bg-ink p-6 text-white sm:gap-7 sm:p-9">
        <div className="flex items-start justify-between gap-3">{employer}{save}</div>
        <h1 className="break-words text-[2.1rem] leading-[1.6] text-ink sm:text-[4rem] sm:leading-[1.4]">
          <span className="rounded-2xl bg-white px-3 box-decoration-clone sm:px-4">{job.title}</span>
        </h1>
        {metaRow}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 sm:mt-6">
          <div className="flex flex-col items-start gap-2">
            <span className="flex flex-wrap gap-2">{badges}</span>
            {note && <span className="text-small text-white/80">{note}</span>}
          </div>
          {stated && (
            <div className="text-right">
              <p className="font-heading text-[2.6rem] font-semibold leading-none text-white sm:text-[3.4rem]">{job.salaryLine}</p>
              <p className="mt-1 text-small text-white/80">a year{result?.kind === "minimum" && result.standing === "clears" ? ` · clears the ${euro(result.minimum)} minimum` : ""}</p>
            </div>
          )}
        </div>
      </section>
    );
  return (
    <section data-head="light" className="flex flex-col gap-5 rounded-bento bg-sand p-6 sm:p-9">
      <div className="flex items-start justify-between gap-3">{employer}{save}</div>
      <h1 className="break-words text-[2.1rem] sm:text-[3.4rem]">{job.title}</h1>
      {metaRow}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex flex-wrap gap-2">{badges}</span>
        {note && <span className="text-small text-muted">{note}</span>}
        {job.employerLabels.includes("First-time sponsor") && <Pill tone="peach" className="min-h-0 px-3 py-[5px] text-[13px] font-semibold">First-time sponsor</Pill>}
      </div>
      <PayCard job={job} result={result} />
    </section>
  );
}

/**
 * The lines of a General job by its code (GENERAL_ROUTES in @portal/rules): the permit, what DETE asks of the worker, where the job may not be, the code's General
 * minimum and the employer's own test. CH1 chefs: the years from the role in the title (only read, never shown raw), no fast food. CH2 care workers: the lower
 * minimum on its week, the QQI Level 5 DETE expects by the renewal, no private household. CH2 trades: the exception DETE names, its conditions (the driver licence)
 * and the minimum from the title.
 */
export function generalNotes(job: Pick<JobPage, "title" | "badge" | "permitType" | "minimums" | "occupationCode">): [IconName, string][] {
  if (job.badge !== "general_permit_eligible" || job.permitType !== "general") return [];
  const m = job.minimums, test: [IconName, string] = ["info", "The employer must also meet the General permit's own conditions, including the labour market test."];
  if (job.occupationCode === CARE_CODE && careRole(job.title)) {
    const min = generalMinimumOf(m, CARE_CODE);
    return [
      ["file", "This is a General Employment Permit job."],
      ...(min != null ? ([["euro", `The General permit minimum for care work is ${euro(min)} a year, on a ${m.standardWeekHours}-hour week.`]] as [IconName, string][]) : []),
      ["degree", "To renew the permit after 2 years working in Ireland, DETE expects a relevant QQI Level 5 qualification."],
      ["warning", "Not for work in a private household."],
      test,
    ];
  }
  const trade = job.occupationCode ? generalException(job.occupationCode, job.title, null) : null;
  if (trade) {
    const min = generalMinimumOf(m, job.occupationCode, trade.minimum);
    return [
      ["file", "This is a General Employment Permit job."],
      ["briefcase", `DETE's Ineligible list makes an exception for this job: ${trade.label}.`],
      ...trade.conditions.map((c): [IconName, string] => ["warning", c]),
      ...(min != null ? ([["euro", `The General permit minimum for this job is ${euro(min)} a year, on a ${m.standardWeekHours}-hour week.`]] as [IconName, string][]) : []),
      test,
    ];
  }
  const chef = chefException(job.title);
  if (!chef) return [];
  const g = m.general;
  return [
    ["file", "This is a General Employment Permit job."],
    ["briefcase", `You need at least ${chef.years} years' experience as ${/^[aeiou]/.test(chef.role) ? "an" : "a"} ${chef.role}.`],
    ["warning", "Not for fast food outlets."],
    ...(g != null ? ([["euro", `The General permit minimum is ${euro(g)} a year.`]] as [IconName, string][]) : []),
    test,
  ];
}
/** CH1's name for `generalNotes`, kept for its tests. */
export const generalChefNotes = generalNotes;

/** The breadcrumb of the page, also its markup. */
export const jobCrumbs = (job: { title: string; sector: string | null }) => [{ label: "Find a job", href: "/jobs" }, ...(job.sector ? [{ label: capFirst(job.sector), href: `/jobs?sector=${encodeURIComponent(job.sector)}` }] : []), { label: job.title }];

export function JobView({ job, now, path, similar }: JobViewProps) {
  const m = job.minimums;
  const cs = job.permitType === "critical_skills";
  const result = resultOf(job, DEFAULT_DEGREE);
  const years = contractText(m.minContractMonths);
  const stated = job.salaryLow !== null || job.salaryHigh !== null;
  const applyUrl = safeApplyUrl(job);
  const body = advertBody(job.advertText);
  const onSiteOff = job.applicationRoute === "on_site" && !LAUNCH_B_APPLY;
  const notes: [IconName, string][] = [
    ...(cs ? ([["calendar", `Critical Skills permit needs a job offer of at least ${years}.`]] as [IconName, string][]) : []),
    ...(cs ? ([["degree", `Needs a relevant degree${job.registration?.degreeNote ? ` (${job.registration.degreeNote})` : ""}${m.nonList !== null ? `, or a salary of ${euro(m.nonList)} or more` : ""}.`]] as [IconName, string][]) : []),
    ...generalNotes(job),
    ...(job.condition ? ([["briefcase", job.condition]] as [IconName, string][]) : []),
  ];
  const dark = cs;
  return (
    <>
      <div className={`${wrap} pb-28 pt-6 lg:pb-10`}>
        <Breadcrumb items={jobCrumbs(job)} />
        <div className="mt-4 flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start lg:gap-5">
          <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
            <div className="order-1 flex flex-col gap-4 lg:order-none lg:gap-5">
              <Head job={job} now={now} result={result} />
              {dark && (!stated || job.salaryRangeCrosses || job.healthInsuranceEur !== null) && <Card><PayCard job={job} result={result} /></Card>}
              {job.quotaFull && (
                <section data-quota-notice aria-labelledby="quota" className="flex items-start gap-3 rounded-bento bg-peach p-5 sm:px-7">
                  <Icon name="warning" size={20} className="mt-0.5 shrink-0" />
                  <div>
                    <h2 id="quota" className="font-heading text-[16px] font-semibold leading-snug">Quota notice: places for this occupation are full</h2>
                    <p className="text-small">Permits for this occupation are limited by a quota, and its places are full for now.</p>
                  </div>
                </section>
              )}
            </div>
            {notes.length > 0 && (
              <Card aria-labelledby="notes" className="order-3 lg:order-none">
                <h2 id="notes" className="text-[22px] sm:text-[24px]">{cs ? <>Permit <Hl c="peach">notes</Hl> for this job</> : "Permit conditions"}</h2>
                <div className="flex flex-col gap-3">{notes.map(([icon, text]) => <Note key={text} icon={icon}>{text}</Note>)}</div>
              </Card>
            )}
            {job.registration && (
              <Card aria-labelledby="registration" className="order-6 lg:order-none">
                <h2 id="registration" className="text-[22px] sm:text-[24px]">Registration</h2>
                <p>{job.registration.line}</p>
                {job.registration.steps.length > 0 && <ol className="list-decimal pl-6">{job.registration.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
                <p><A href={job.registration.body.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-deep-green underline underline-offset-2">{job.registration.body.name}</A></p>
              </Card>
            )}
            {(body || applyUrl) && (
              <Card aria-labelledby="about" className="order-5 lg:order-none">
                <h2 id="about" className="text-[22px] sm:text-[24px]">About <Hl c="lilac">the job</Hl></h2>
                {body ? <p className="whitespace-pre-line break-words text-muted">{body}</p> : (
                  <p className="text-muted">The employer&apos;s advert has the full description. <A href={applyUrl!} target="_blank" rel="noopener noreferrer" className="font-semibold text-deep-green underline underline-offset-2">Read the full advert</A></p>
                )}
              </Card>
            )}
            <p className="order-10 text-small text-muted lg:order-none">{job.standingLine} {(SOURCE[job.source] ?? SOURCE.fetched!)(job)}.</p>
            {similar.length > 0 && (
              <section aria-labelledby="similar" className="order-11 flex flex-col gap-4 lg:order-none lg:mt-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="similar" className="text-[26px] sm:text-[32px]">More jobs <Hl c="green">like this</Hl></h2>
                  <A href="/jobs" className="inline-flex min-h-[34px] items-center gap-1.5 rounded-pill bg-lilac-soft px-3.5 text-small font-semibold text-deep-green no-underline hover:bg-lilac">See all <Icon name="arrow" size={14} /></A>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{similar.slice(0, 3).map((j, i) => <TileCard key={j.id} job={j} dark={i > 0} />)}</div>
              </section>
            )}
          </div>

          <div className="contents lg:flex lg:flex-col lg:gap-5">
            <JobActions
              jobId={job.id} title={job.title} applyUrl={applyUrl} path={path}
              unavailable={onSiteOff ? "Applying for this job is not open yet." : "The employer has not given a page to apply on."}
            />
            {cs && <div className="order-4 lg:order-none"><DegreeBox minimums={m} pay={payOf(job)} initial={DEFAULT_DEGREE} /></div>}
            <div className="order-6 lg:order-none"><Snapshot job={job} /></div>
            <A href={staticPath("permit-services")!} className="order-7 flex items-start justify-between gap-4 rounded-bento bg-ink p-6 text-white no-underline lg:order-none">
              <span>
                <span className="block font-heading text-[22px] font-semibold leading-snug">Got an offer? We can handle your permit</span>
                <span className="mt-2 block text-small text-white/75">Our services team prepares the application; the employer or agency pays for that. Permit fee: {permitFeeLabel(job.permitType).toLowerCase()}.</span>
              </span>
              <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-pill bg-deep-green"><Icon name="up-right" size={18} /></span>
            </A>
            <p className="order-8 flex items-center gap-3 rounded-bento bg-peach p-5 text-[15px] font-semibold lg:order-none"><Icon name="warning" size={20} className="shrink-0" />No genuine employer asks you to pay for a job offer. Report it.</p>
            <div className="order-9 lg:order-none"><BySignIn signedIn={undefined} yes={<ReportJob jobId={job.id} title={job.title} signedIn path={path} />} no={<ReportJob jobId={job.id} title={job.title} signedIn={false} path={path} />} /></div>
          </div>
        </div>
      </div>
      <Join />
    </>
  );
}
