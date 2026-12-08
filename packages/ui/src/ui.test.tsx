// Unit tests (no browser, no network): each component is rendered to HTML and the markup is checked.
import { COMPANIES_DIRECTORY_LIVE, SiteFooter, SiteHeader } from "./candidate-shell";
import { existsSync } from "node:fs";
import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SITE_NAME as AUTH_SITE_NAME } from "../../auth/src/email-layout";
import {
  ADMIN_ROLES, AdminShell, Breadcrumb, BUTTON_VARIANTS, Button, CandidateShell, Card, Checkbox, CookieBanner, CriticalSkillsBadge, Dialog, EmptyState, ICON_NAMES, Icon,
  Input, JobCard, MonthField, Notice, Pager, Pill, PortalShell, Radio, Select, Skeleton, SITE_NAME, SponsorBadge, Tabs, Textarea, Toggle,
} from "./index";
import { Kit } from "./kit";
import { readMonth } from "./month";

describe("brand", () => {
  it("is the same constant as the email layout", () => expect(SITE_NAME).toBe(AUTH_SITE_NAME));
});

describe("Button", () => {
  it("has a distinct look for each of the eight variants", () => {
    const classes = BUTTON_VARIANTS.map((v) => html(<Button variant={v}>x</Button>).match(/class="([^"]*)"/)![1]);
    expect(new Set(classes).size).toBe(8);
  });
  it("has the kit's heights (52, 42, chips 34) and a hover and a pressed look for every variant (frame NS4)", () => {
    expect(html(<Button size="lg">x</Button>)).toContain("min-h-[52px]");
    expect(html(<Button>x</Button>)).toContain("min-h-[42px]");
    for (const v of ["chip", "active", "filter-on"] as const) expect(html(<Button variant={v}>x</Button>)).toContain("min-h-[34px]");
    for (const v of BUTTON_VARIANTS) expect(html(<Button variant={v}>x</Button>)).toMatch(/ hover:\S+.* active:/);
    for (const v of ["outline", "danger"] as const) expect(html(<Button variant={v} disabled>x</Button>)).toMatch(/border-line bg-transparent/);
  });
  it("phone menu (frame M08): a dark panel under the bar with the six public links, then account rows or the sign-up buttons", () => {
    const open = (signedIn: boolean) => html(<SiteHeader signedIn={signedIn} />).match(/<nav aria-label="Mobile"[\s\S]*?<\/nav>/)![0];
    const visitor = open(false), me = open(true);
    for (const h of ["/jobs", "/guides", "/eligibility-checker", "/permit-services", "/help"]) for (const m of [visitor, me]) expect(m).toContain(`href="${h}"`);
    expect(visitor).toMatch(/class="[^"]*bg-ink[^"]*fixed|class="[^"]*fixed[^"]*bg-ink/);
    expect(visitor).toContain('href="/signup"');
    expect(visitor).toContain('href="/login"');
    expect(visitor).not.toContain("data-sign-out");
    for (const h of ["/account", "/account/applications", "/account/saved", "/account/alerts"]) expect(me).toContain(`href="${h}"`);
    expect(me).toContain('data-sign-out="/api/auth/candidate/sign-out"');
    expect(me).not.toContain('href="/signup"');
  });
  it("never uses the two permit badge colours", () => {
    for (const v of BUTTON_VARIANTS) expect(html(<Button variant={v}>x</Button>)).not.toMatch(/critical-skills|sponsor/);
  });
  it("is a button of type button, disabled when told", () => {
    expect(html(<Button>x</Button>)).toMatch(/^<button type="button"/);
    expect(html(<Button disabled>x</Button>)).toMatch(/disabled=""/);
  });
  it("is a link when given an href, with rel on _blank", () => {
    expect(html(<Button href="/jobs">x</Button>)).toMatch(/^<a [^>]*href="\/jobs"/);
    expect(html(<Button href="https://example.com" target="_blank">x</Button>)).toContain('rel="noopener noreferrer"');
  });
  it("drops the href of a disabled link and says so", () => {
    const h = html(<Button href="/jobs" aria-disabled="true">x</Button>);
    expect(h).not.toContain("href=");
    expect(h).toContain('aria-disabled="true"');
    expect(h).toContain('tabindex="-1"');
  });
  it("sizes differ", () => {
    expect(new Set(["sm", "md", "lg"].map((s) => html(<Button size={s as "sm"}>x</Button>))).size).toBe(3);
  });
});

describe("badges and pills", () => {
  it("Critical Skills has a shield and its own colour, Sponsor a pen and its own colour, neither the theme green", () => {
    const c = html(<CriticalSkillsBadge />);
    const s = html(<SponsorBadge />);
    expect(c).toContain("Critical Skills eligible");
    expect(c).toContain('data-icon="shield"');
    expect(c).toContain("bg-critical-skills");
    expect(s).toContain("Sponsor confirmed");
    expect(s).toContain('data-icon="pen"');
    expect(s).toContain("bg-sponsor ");
    for (const m of [c, s]) expect(m).not.toMatch(/green-tint|bg-deep-green/);
  });
  it("renders a pill with its key word", () => expect(html(<Pill tone="peach">Cork</Pill>)).toContain("Cork"));
});

describe("JobCard", () => {
  it("shows every prop and the saved state", () => {
    const h = html(<JobCard title="Staff Nurse" href="/jobs/x" employer="Acme" place="Cork" salary="€40,000" badges={<SponsorBadge />} saved />);
    for (const t of ["Staff Nurse", "Acme", "Cork", "€40,000", "Sponsor confirmed", 'href="/jobs/x"', 'aria-pressed="true"']) expect(h).toContain(t);
    expect(html(<JobCard title="T" employer="E" place="P" saved={false} />)).toContain('aria-pressed="false"');
    expect(html(<JobCard title="T" employer="E" place="P" />)).not.toContain("<button");
  });
  it("escapes its text", () => expect(html(<JobCard title="<script>x</script>" employer="E" place="P" />)).not.toContain("<script>"));
});

describe("form controls", () => {
  it("links help, note and error text to the control with aria-describedby", () => {
    const h = html(<Input label="Salary" id="sal" help="Per year" note="Below the minimum" status="blocked" error="Too low" />);
    expect(h).toContain('for="sal"');
    expect(h).toContain('aria-describedby="sal-help sal-note sal-error"');
    expect(h).toContain('aria-invalid="true"');
    for (const id of ["sal-help", "sal-note", "sal-error"]) expect(h).toContain(`id="${id}"`);
    expect(h).toContain("border-error");
  });
  it("has no describedby or invalid flag when there is nothing to describe", () => {
    const h = html(<Input label="Title" id="t" />);
    expect(h).not.toContain("aria-describedby");
    expect(h).not.toContain("aria-invalid");
  });
  it("shows the passed state with a check", () => {
    const h = html(<Input label="Role" status="passed" note="On the Critical Skills list" />);
    expect(h).toContain("border-deep-green");
    expect(h).toContain('data-icon="check"');
  });
  it("gives every control a label for its id (generated ids too)", () => {
    const h = html(
      <>
        <Input label="A" />
        <Select label="B"><option>x</option></Select>
        <Textarea label="C" />
        <Checkbox label="D" />
        <Radio label="E" />
        <Toggle label="F" />
      </>,
    );
    const ids = [...h.matchAll(/<(?:input|select|textarea)\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]!);
    expect(ids).toHaveLength(6);
    for (const id of ids) expect(h).toContain(`for="${id}"`);
    expect(new Set(ids).size).toBe(6);
  });
  it("makes Toggle a switch, Checkbox a checkbox, Radio a radio", () => {
    expect(html(<Toggle label="t" />)).toContain('role="switch"');
    expect(html(<Checkbox label="t" />)).toContain('type="checkbox"');
    expect(html(<Radio label="t" />)).toContain('type="radio"');
  });
  it("links a Toggle's help text", () => expect(html(<Toggle label="t" id="x" help="h" />)).toContain('aria-describedby="x-help"'));
});

describe("navigation", () => {
  it("Tabs select the active one", () => {
    const h = html(<Tabs label="L" items={[{ label: "A", active: true, href: "/a" }, { label: "B" }]} />);
    expect(h).toContain('role="tablist"');
    expect(h).toContain('aria-selected="true"');
    expect(h).toContain('aria-selected="false"');
  });
  it("Breadcrumb marks the last item as the current page", () => {
    const h = html(<Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Here" }]} />);
    expect(h).toContain('aria-label="Breadcrumb"');
    expect(h).toContain('aria-current="page"');
  });
  it("Pager has Previous and Next and never page numbers (#125)", () => {
    const h = html(<Pager prevHref="/p?1" nextHref="/p?3" />);
    expect(h).toContain("Previous");
    expect(h).toContain("Next");
    expect(h.replace(/<[^>]*>/g, "")).not.toMatch(/\d/);
    expect(html(<Pager nextHref="/n" />)).toContain('aria-disabled="true"');
  });
});

describe("notices and states", () => {
  it("Notice roles: status for info and success, alert for warning and error", () => {
    expect(html(<Notice kind="info">x</Notice>)).toContain('role="status"');
    expect(html(<Notice kind="success">x</Notice>)).toContain('role="status"');
    expect(html(<Notice kind="warning">x</Notice>)).toContain('role="alert"');
    expect(html(<Notice kind="error">x</Notice>)).toContain('role="alert"');
    const closed = html(<Notice kind="closed" title="Portal closed">Text from the page.</Notice>);
    expect(closed).toContain('data-notice="closed"');
    expect(closed).toContain("Text from the page.");
    expect(closed).toContain('role="status"');
  });
  it("EmptyState, Card, Skeleton", () => {
    expect(html(<EmptyState title="Nothing" action={<b>go</b>}>Why</EmptyState>)).toMatch(/<h2[^>]*>Nothing.*Why.*<b>go<\/b>/);
    expect(html(<Card as="section">x</Card>)).toMatch(/^<section/);
    expect(html(<Skeleton />)).toContain('aria-hidden="true"');
  });
  it("Dialog is a labelled dialog with a Close button", () => {
    const h = html(<Dialog open={false} onClose={() => {}} title="Close job?">body</Dialog>);
    const id = h.match(/aria-labelledby="([^"]+)"/)![1];
    expect(h).toContain(`id="${id}"`);
    expect(h).toContain('aria-label="Close"');
    expect(h).not.toMatch(/<dialog[^>]* open/);
  });
});

describe("Icon", () => {
  it("has every name the frames use", () => {
    for (const n of ["check", "arrow", "shield", "flag", "clock", "bookmark", "search", "right", "left", "pin", "globe", "briefcase", "bell", "pen", "menu", "close"]) expect(ICON_NAMES).toContain(n);
  });
  it("is decorative unless titled", () => {
    expect(html(<Icon name="check" />)).toContain('aria-hidden="true"');
    expect(html(<Icon name="check" title="Done" />)).toContain('role="img"');
  });
});

describe("candidate shell", () => {
  it("hides the companies directory link in the header, the phone menu and the footer until its page exists (C13 waits for B25 and B26; one switch, COMPANIES_DIRECTORY_LIVE)", () => {
    expect(COMPANIES_DIRECTORY_LIVE).toBe(false);
    for (const signedIn of [false, true]) {
      const h = html(<CandidateShell signedIn={signedIn}>x</CandidateShell>);
      expect(h).not.toContain('href="/companies"');
      expect(h).not.toContain(">Companies<");
    }
  });
  const nav = (h: string) => h.replace(/<[^>]*>/g, "|");
  it("shows the public nav signed out", () => {
    const h = html(<CandidateShell signedIn={false}>x</CandidateShell>);
    for (const t of ["Find a job", "Guides", "Eligibility checker", "Permit services", "For employers", "Sign in", "Create free account"]) expect(h).toContain(t);
    expect(h).not.toContain("Sign out");
  });
  it("shows public links, a bell and an account menu when signed in (frames NA1, M08)", () => {
    const h = html(<CandidateShell signedIn>x</CandidateShell>);
    for (const t of ["Find a job", "Guides", "Permit services", "Account", "Tracker", "Saved", "Alerts", "Sign out"]) expect(h).toContain(t);
    expect(h).toContain('aria-label="Notices"');
    expect(h).toContain("data-account-menu");
    expect(h).not.toContain("Create free account");
    expect(h).not.toContain("<script");
  });
  it("has no bell or account menu signed out", () => {
    const h = html(<CandidateShell signedIn={false}>x</CandidateShell>);
    expect(h).not.toContain("data-account-menu");
    expect(h).not.toContain('aria-label="Notices"');
  });
  it("Stage 3 step 4: with signedIn left out, renders both variants, each under its hint switch attribute, and no script of its own", () => {
    const h = html(<CandidateShell>x</CandidateShell>);
    const parts = (attr: string) => [...h.matchAll(new RegExp(`<div ${attr}="" class="contents">`, "g"))].length;
    expect(parts("data-in-only")).toBe(2); // the desktop account controls and the phone menu's account rows
    expect(parts("data-out-only")).toBe(3); // the desktop sign-in controls, the phone bar's Sign in, the phone menu's sign-up block
    for (const t of ["Sign out", "data-account-menu", "Create free account", "Sign in"]) expect(h).toContain(t);
    expect(h).not.toContain("<script");
    expect(html(<CandidateShell signedIn>x</CandidateShell>)).not.toMatch(/data-(in|out)-only/);
  });
  it("has a mobile menu with no script (native details)", () => expect(html(<CandidateShell>x</CandidateShell>)).toContain("<details"));
  it("fits the header between 1024 and 1280 px: compact links, Home only from xl, no display class fighting hidden (bug at 1100 px, 23 Nov)", () => {
    const h = html(<CandidateShell>x</CandidateShell>);
    const home = h.match(/<a[^>]*href="\/"[^>]*>Home<\/a>/)![0];
    expect(home).toContain("hidden xl:inline-flex");
    expect(home).not.toMatch(/class="inline-flex|\sinline-flex/);
    expect(h).toMatch(/px-1\.5 text-\[14px\][^"]*xl:px-2 xl:text-\[15px\]/);
  });
  it("footer: GeoNames credit, report line, and the two slots only when given", () => {
    const bare = html(<CandidateShell>x</CandidateShell>);
    expect(bare).toContain('href="https://www.geonames.org/"');
    expect(bare).toContain('href="https://creativecommons.org/licenses/by/4.0/"');
    expect(nav(bare)).toContain("Place names adapted from |GeoNames|, licensed |CC BY 4.0|");
    expect(nav(bare)).toContain("No genuine employer asks you to pay for a job offer. |Report it.|");
    expect(bare).not.toContain("Rules last checked");
    expect(bare).not.toContain("standing-line");
    const full = html(<CandidateShell standingLine="Our line." rulesCheckedOn="3 Nov 2026">x</CandidateShell>);
    expect(full).toContain("Our line.");
    expect(full).toContain("Rules last checked on 3 Nov 2026");
  });
  it("footer: the public data credit in the licence's own words, with both sources, the licence link and the change note (S14)", () => {
    const h = html(<CandidateShell>x</CandidateShell>);
    expect(h.match(/data-slot="public-data-credit"/g)).toHaveLength(1);
    const credit = h.match(/<p data-slot="public-data-credit">[\s\S]*?<\/p>/)![0];
    // the exact sentence of opendata.cro.ie/about and data.gov.ie/pages/opendatalicence
    expect(credit.replace(/<[^>]*>/g, "")).toBe("Contains Irish Public Sector Data licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) licence. " +
      "Sources: Department of Enterprise, Tourism and Employment (permits) and Companies Registration Office (company records), adapted by us.");
    const out = [...credit.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
    expect(out.map((a) => new URL(a.match(/href="([^"]*)"/)![1]!).host)).toEqual(["creativecommons.org", "enterprise.gov.ie", "opendata.cro.ie"]);
    for (const a of out) for (const t of ['href="https://', 'target="_blank"', 'rel="noopener noreferrer"']) expect(a).toContain(t);
    expect(credit.length).toBeLessThan(1000); // it is on every page: under 1 KB of HTML
  });
  it("footer says Cookies and links to /cookies", () => {
    const h = html(<CandidateShell>x</CandidateShell>);
    expect(h).toMatch(/href="\/cookies"[^>]*>Cookies</);
    expect(h).not.toContain("Cookie settings");
  });
  it("keeps the brand name", () => expect(html(<CandidateShell>x</CandidateShell>)).toContain(SITE_NAME));
});

describe("cookie banner", () => {
  it("has Reject and Accept of the same look and size, and a settings link", () => {
    const h = html(<CookieBanner />);
    const btn = (t: string) => h.match(new RegExp(`<button[^>]*class="([^"]*)"[^>]*>${t}</button>`))![1];
    expect(btn("Reject")).toBe(btn("Accept"));
    expect(h).toContain("Cookie settings");
  });
  it("is not part of the shell while K11 is open", () => expect(html(<CandidateShell>x</CandidateShell>)).not.toContain("Reject"));
});

describe("portal shell", () => {
  const h = html(<PortalShell companyName="Harbourline Hotels" role="Account owner" counts={{ Jobs: 5 }} current="/jobs">x</PortalShell>);
  it("lists the Launch A links only", () => {
    for (const t of ["Dashboard", "Jobs", "Post a job", "Permit services", "Company profile", "Team", "Account status", "Help"]) expect(h).toContain(t);
    for (const t of ["Applicants", "Candidate search", "Contact requests"]) expect(h).not.toContain(t);
  });
  it("without a role key shows every Launch A link; with one hides what the role cannot use", () => {
    const l = (roleKey: "viewer" | "poster" | "recruiter" | "account_owner") => [...html(<PortalShell companyName="A B" role="x" roleKey={roleKey}>x</PortalShell>).matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1]!.replace(/<span data-count[\s\S]*?<\/span>/g, "").replace(/<[^>]*>/g, "").trim());
    expect(l("viewer")).not.toContain("Post a job");
    expect(l("viewer")).not.toContain("Permit services");
    expect(l("poster")).toContain("Post a job");
    expect(l("poster")).not.toContain("Permit services");
    expect(l("recruiter")).toContain("Permit services");
  });
  it("shows company, role, initials, a count and the current page", () => {
    for (const t of ["Harbourline Hotels", "Account owner", ">HH<", "data-count"]) expect(h).toContain(t);
    expect(h).toContain('aria-current="page"');
  });
});

describe("admin shell", () => {
  const links = (roles: readonly (typeof ADMIN_ROLES)[number][]) => [...html(<AdminShell roles={roles} name="Dara">x</AdminShell>).matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1]!.replace(/<span data-count[\s\S]*?<\/span>/g, "").replace(/<[^>]*>/g, "").trim());
  it("says internal, staff only", () => expect(html(<AdminShell roles={[]} name="D">x</AdminShell>)).toContain("Internal, staff only"));
  it("hides every link that needs a role for a member with none", () => expect(links([])).toEqual(["Skip to content", "Overview", "Rules data", "Audit log", "Figures", "My data"]));
  it("shows a link only to the role that may open it", () => {
    expect(links(["account_reviewer"])).toContain("Account reviews");
    expect(links(["account_reviewer"])).not.toContain("Fetched jobs");
    expect(links(["trust_and_safety"])).toContain("Reports and strikes");
    expect(links(["content_editor"])).toContain("Content editor");
    expect(links(["content_editor"])).not.toContain("Staff and roles");
    expect(links(["administrator"])).toContain("Staff and roles");
    expect(links(["administrator"])).not.toContain("Account reviews");
  });
  it("lists the links by the backend roles (admin.yaml x-roles of each page's read)", () => {
    expect(links(["administrator"])).toEqual(expect.arrayContaining(["Services cases", "Big-company list", "Name merges", "Manual posting", "Content editor", "Staff and roles"]));
    expect(links(["fetched_job_reviewer"])).toContain("Name merges");
    expect(links(["fetched_job_reviewer"])).not.toContain("Manual posting");
    expect(links(["trust_and_safety"])).toEqual(expect.arrayContaining(["Reports and strikes", "Ban list", "Manual posting", "Name merges"]));
    expect(links(["rules_data_editor"])).toEqual(expect.arrayContaining(["Big-company list", "Content editor"]));
    expect(links(["services_case_handler"])).not.toContain("Content editor");
  });
  it("shows all the links to staff holding all seven roles", () => {
    const all = links(ADMIN_ROLES);
    for (const t of ["Overview", "Account reviews", "Fetched jobs", "Reports and strikes", "Services cases", "Rules data", "Big-company list", "Name merges", "Ban list", "Manual posting", "Content editor", "Audit log", "Staff and roles"]) expect(all).toContain(t);
  });
  it("shows count badges from props", () => expect(html(<AdminShell roles={["account_reviewer"]} name="D" counts={{ "Account reviews": 9 }}>x</AdminShell>)).toMatch(/data-count[^>]*>9</));
});

describe("kit preview", () => {
  const h = html(<Kit />);
  it("shows every variant, every icon and the five input states", () => {
    for (const v of BUTTON_VARIANTS) expect(h).toContain(`>${v}</button>`);
    for (const n of ICON_NAMES) expect(h).toContain(`data-icon="${n}"`);
    for (const t of ["Passed check", "Blocked", "Error", "Disabled", "Toggle on", "Radio one"]) expect(h).toContain(t);
  });
});

describe("a field icon (frames NS3, C26, C20: an envelope, a padlock, a building, a calendar)", () => {
  it("sits inside the left end of an Input or Select, moves the text clear of it, and is decoration only", () => {
    const withIcon = html(<Input label="Email" name="email" icon="mail" />);
    expect(withIcon).toMatch(/<svg[^>]*data-icon="mail"/);
    expect(withIcon).toMatch(/aria-hidden="true"/);
    expect(withIcon).toMatch(/class="[^"]*\bpl-12\b[^"]*"/);
    expect(html(<Select label="Employer" name="e" icon="building"><option>x</option></Select>)).toMatch(/data-icon="building"[\s\S]*<select[^>]*class="[^"]*\bpl-12\b/);
  });
  it("is absent, and the field unchanged, without the prop", () => {
    const plain = html(<Input label="Email" name="email" />);
    expect(plain).not.toMatch(/pl-12/);
    expect(plain).not.toMatch(/data-icon="mail"/);
    expect(plain).toMatch(/<label for="[^"]+"[^>]*>Email<\/label>/);
  });
});

describe("Sign out", () => {
  it("each signed-in shell calls its own app's auth route, and that route file exists (the header once posted to an address with no route)", () => {
    const shells = [
      ["candidate", "candidate", html(<CandidateShell signedIn>x</CandidateShell>)],
      ["portal", "portal", html(<PortalShell companyName="Fake Co" role="Owner">x</PortalShell>)],
      ["admin", "staff", html(<AdminShell roles={[]} name="Fake Person">x</AdminShell>)],
    ] as const;
    for (const [app, pool, h] of shells) {
      expect(new Set([...h.matchAll(/data-sign-out="([^"]*)"/g)].map((m) => m[1])), app).toEqual(new Set([`/api/auth/${pool}/sign-out`]));
      expect(existsSync(new URL(`../../../apps/${app}/app/api/auth/${pool}/[...all]/route.ts`, import.meta.url)), app).toBe(true);
    }
    expect(html(<CandidateShell signedIn={false}>x</CandidateShell>)).not.toContain("data-sign-out");
  });
});

// CP1 (30 Nov 2026): the home page's join band is data-out-only on the cached page, so the footer drops its gap and corners only while it is
// shown (a visitor, no html[data-in]); a signed-in candidate keeps the footer's gap and corners.
describe("site footer after the join band", () => {
  it("runs on from the band only for a visitor", () => {
    const cls = (/<footer class="([^"]*)"/.exec(html(<SiteFooter />))?.[1] ?? "").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
    expect(cls).toContain("[html:not([data-in])_main:has(>[data-join]:last-child)+&]:mt-0");
    expect(cls).toContain("[html:not([data-in])_main:has(>[data-join]:last-child)+&]:rounded-none");
    expect(cls).not.toMatch(/(^| )\[main:has/); // no rule that also fires for a signed-in candidate
  });
});

describe("MonthField", () => {
  const now = new Date().getUTCFullYear();
  const years = (h: string) => [...h.matchAll(/<option[^>]*value="(\d{4})"/g)].map((m) => m[1]);
  it("is a fieldset with a legend and two named, labelled selects: January to December and the years, newest first", () => {
    const h = html(<MonthField name="m" label="Month of award" />);
    expect(h).toMatch(/<fieldset[^>]*>\s*<legend[^>]*>Month of award<\/legend>/);
    expect(h).toContain('name="m-month"'); expect(h).toContain('name="m-year"');
    expect(h.match(/<label[^>]*class="sr-only"[^>]*>(Month|Year)<\/label>/g)).toHaveLength(2);
    expect(h).toContain(">January<"); expect(h).toContain(">December<"); expect(h).not.toContain('type="month"');
    expect(years(h)[0]).toBe(String(now)); expect(years(h)).toHaveLength(61);
  });
  it("preselects the default, bounds the years by min and max, and adds a default year outside them", () => {
    const h = html(<MonthField name="m" label="x" defaultValue="2026-08" min="2025-11" max="2026-11" />);
    expect(years(h)).toEqual(["2026", "2025"]);
    expect(h).toMatch(/<option[^>]*value="08"[^>]*selected/); expect(h).toMatch(/<option[^>]*value="2026"[^>]*selected/);
    expect(years(html(<MonthField name="m" label="x" defaultValue="1990-01" min="2025-11" max="2026-11" />))).toEqual(["2026", "2025", "1990"]);
    expect(html(<MonthField name="m" label="x" defaultValue="9999-99" />)).not.toMatch(/value="[^"]+"[^>]*selected/); // only the empty choice is selected
  });
  it("marks both selects required, and links help and error to the fieldset", () => {
    const h = html(<MonthField name="m" label="x" required help="Help text" error="Bad month" />);
    expect(h.match(/required=""/g)).toHaveLength(2);
    const id = /aria-describedby="([^"]+)"/.exec(h)![1]!.split(" ");
    for (const i of id) expect(h).toContain(`id="${i}"`);
    expect(id).toHaveLength(2); expect(h).toContain('role="alert"'); expect(h.match(/aria-invalid="true"/g)).toHaveLength(2);
  });
  it("readMonth joins the two parts, gives empty for neither, and passes half or hostile values on for the caller to refuse", () => {
    const of = (o: Record<string, unknown>) => readMonth("m", (k) => o[k]);
    expect(of({ "m-month": "06", "m-year": "2026" })).toBe("2026-06");
    expect(of({ "m-month": "", "m-year": "" })).toBe(""); expect(of({})).toBe("");
    expect(of({ "m-month": "06", "m-year": "" })).toBe("-06"); expect(of({ "m-month": "", "m-year": "2026" })).toBe("2026-");
    expect(of({ "m-month": "99", "m-year": "9999" })).toBe("9999-99");
    expect(of({ "m-month": "<script>".repeat(50), "m-year": ["1", "2"] }).length).toBeLessThanOrEqual(13);
  });
});
