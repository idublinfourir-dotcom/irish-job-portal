// The weekly registers workflow's shape (no workflow linter in the repo): cron, permissions, secret scoping, and that the WRC step still runs after a CRO failure.
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const yml = readFileSync(new URL("../../../.github/workflows/weekly-registers.yml", import.meta.url), "utf8");
const step = (name: string) => yml.split(/^ {6}- /m).find((s) => s.startsWith(`name: ${name}`)) ?? "";
const cro = step("Import CRO companies");
const wrc = step("Import WRC agency list");
const watch = step("Watch DETE notices and lists");
const sweep = step("Sweep orphan files");

it("runs weekly on Sunday and by hand", () => {
  expect([...yml.matchAll(/^\s*- cron: "([^"]+)"/gm)].map((m) => m[1])).toEqual(["23 3 * * 0"]);
  expect(yml).toMatch(/^ {2}workflow_dispatch:/m);
});
it("keeps read-only permissions and the one-at-a-time group", () => {
  expect(yml).toMatch(/^permissions:\n {2}contents: read$/m);
  expect(yml).toMatch(/group: weekly-registers\n\s+cancel-in-progress: false/);
});
it("uses only the known secrets, each in its own step", () => {
  expect([...new Set([...yml.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]))].sort()).toEqual(["ADMIN_DATABASE_URL", "BACKUP_DATABASE_URL", "FETCHER_DATABASE_URL", "FILES_S3_KEY_ID", "FILES_S3_SECRET", "REVALIDATE_SECRET", "CANDIDATE_AUTH_URL"].sort());
  expect(cro).toMatch(/FETCHER_DATABASE_URL: \$\{\{ secrets\.FETCHER_DATABASE_URL \}\}/);
  expect(cro).not.toMatch(/ADMIN_DATABASE_URL/);
  expect(wrc).toMatch(/WRC_ADMIN_DATABASE_URL: \$\{\{ secrets\.ADMIN_DATABASE_URL \}\}/);
  expect(wrc).not.toMatch(/FETCHER_DATABASE_URL/);
  expect(watch).toMatch(/DETE_WATCH_ADMIN_DATABASE_URL: \$\{\{ secrets\.ADMIN_DATABASE_URL \}\}/);
  expect(watch).not.toMatch(/FETCHER_DATABASE_URL/);
  expect(yml.match(/secrets\./g)).toHaveLength(8);
  // OPS-3 (30 Nov 2026): the backup login and the files key reach the sweep step only.
  for (const s of ["BACKUP_DATABASE_URL", "FILES_S3_KEY_ID", "FILES_S3_SECRET"]) {
    expect(sweep).toMatch(new RegExp(`secrets\\.${s}\\b`));
    for (const other of [cro, wrc, watch]) expect(other).not.toMatch(new RegExp(`secrets\\.${s}\\b`));
  }
  expect(sweep).toMatch(/SWEEP_BACKUP_DATABASE_URL: \$\{\{ secrets\.BACKUP_DATABASE_URL \}\}/);
  expect(sweep).not.toMatch(/FETCHER_DATABASE_URL|ADMIN_DATABASE_URL/);
});
it("the WRC steps run even when the CRO step failed", () => {
  expect(wrc).toMatch(/if: \$\{\{ !cancelled\(\) \}\}/);
  expect(step("Install pdftotext")).toMatch(/if: \$\{\{ !cancelled\(\) \}\}/);
  expect(yml.indexOf("Import WRC agency list")).toBeGreaterThan(yml.indexOf("Import CRO companies"));
});
it("calls the registers CLI, which exists", () => {
  expect(cro).toMatch(/node packages\/db\/src\/registers-cli\.ts cro/);
  expect(wrc).toMatch(/node packages\/db\/src\/registers-cli\.ts wrc/);
  expect(existsSync(new URL("../src/registers-cli.ts", import.meta.url))).toBe(true);
});
it("the DETE watch (D5) runs after the imports even when one failed, and its command exists", () => {
  expect(watch).toMatch(/if: \$\{\{ !cancelled\(\) \}\}/);
  expect(watch).toMatch(/node packages\/db\/src\/dete-watch-cli\.ts\n/);
  expect(yml.indexOf("Watch DETE notices and lists")).toBeGreaterThan(yml.indexOf("Import WRC agency list"));
  expect(existsSync(new URL("../src/dete-watch-cli.ts", import.meta.url))).toBe(true);
});
it("the orphan sweep (OPS-3) runs last, even when an earlier step failed, and its command exists", () => {
  expect(sweep).toMatch(/if: \$\{\{ !cancelled\(\) \}\}/);
  expect(sweep).toMatch(/node packages\/db\/src\/retention-cli\.ts sweep\n/);
  expect(sweep).toMatch(/FILES_S3_BUCKET: irish-job-portal-files\n/);
  expect(yml.indexOf("Sweep orphan files")).toBeGreaterThan(yml.indexOf("Watch DETE notices and lists"));
  expect(existsSync(new URL("../src/retention-cli.ts", import.meta.url))).toBe(true);
});
it("clears the cached job pages after the WRC import, with the two revalidate values in that step only (CP1)", () => {
  const s = step("Clear the cached job pages");
  expect(s).toMatch(/if: \$\{\{ !cancelled\(\) \}\}/);
  expect(s).toMatch(/REVALIDATE_SECRET: \$\{\{ secrets\.REVALIDATE_SECRET \}\}/);
  expect(s).toMatch(/CANDIDATE_AUTH_URL: \$\{\{ secrets\.CANDIDATE_AUTH_URL \}\}/);
  expect(s).toMatch(/run: node packages\/db\/src\/revalidate-cli\.ts/);
  expect(yml.indexOf("name: Clear the cached job pages")).toBeGreaterThan(yml.indexOf("name: Import WRC agency list"));
  expect(existsSync(new URL("../src/revalidate-cli.ts", import.meta.url))).toBe(true);
});
