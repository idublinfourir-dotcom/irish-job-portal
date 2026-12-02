// The body of a guide, help page, update, occupation text or legal text (both sites), in the body format of B16 (#303, limited Markdown, `parseBody` in
// packages/db/src/body-format.ts). ONE component for every body. Never HTML: the parser returns data, React escapes every text, and raw HTML is never set
// anywhere; a link the format does not allow arrives as plain text.
import { Fragment } from "react";
import { A } from "./link";
import { firstParagraph, parseBody, type Line } from "@portal/db/body-format";

/** The first paragraph as plain text, for a page's description. */
export { firstParagraph };

function Text({ line }: { line: Line }) {
  return line.map((p, i) =>
    p.href ? (
      <A key={i} href={p.href} className="font-semibold text-deep-green underline underline-offset-2" {...(p.href.startsWith("https://") ? { rel: "noopener noreferrer" } : {})}>{p.text}</A>
    ) : p.bold ? <strong key={i} className="font-semibold text-ink">{p.text}</strong> : <Fragment key={i}>{p.text}</Fragment>,
  );
}
const Lines = ({ lines }: { lines: Line[] }) => lines.map((l, i) => <Fragment key={i}>{i > 0 && <br />}<Text line={l} /></Fragment>);

/**
 * Below sm each table row is a card (Figma BUG page frame 682-1199, "admin bugs" frame 725-33): the first cell (`title`) its heading, every other cell
 * (`cell`) under its column name, which the cell carries as data-label. Body tables and the staff audit log use it.
 */
export const CARD_ROWS = {
  table: "max-sm:block",
  head: "max-sm:sr-only",
  body: "max-sm:flex max-sm:flex-col max-sm:gap-3",
  row: "max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:rounded-2xl max-sm:border max-sm:bg-sand max-sm:p-4",
  title: "max-sm:p-0 max-sm:border-b max-sm:border-line max-sm:pb-3 max-sm:font-semibold max-sm:text-ink",
  cell: "max-sm:p-0 max-sm:text-ink max-sm:before:mb-0.5 max-sm:before:block max-sm:before:text-[11px] max-sm:before:uppercase max-sm:before:tracking-wide max-sm:before:text-muted max-sm:before:content-[attr(data-label)]",
};

/**
 * `toc`: an "On this page" list of the section headings, when there are two or more (guides). `short` (legal texts, Figma frame 682-1199): an opening
 * "The short version" section sits in a peach card, up to the next section heading.
 */
export function Body({ text, className = "", toc = false, short = false }: { text: string; className?: string; toc?: boolean; short?: boolean }) {
  const blocks = parseBody(text);
  const sections = blocks.flatMap((b) => (b.kind === "h2" ? [b] : []));
  const lead = short && blocks[0]?.kind === "h2" && blocks[0].text === "The short version" ? blocks[0] : null;
  const next = blocks.findIndex((b, i) => i > 0 && b.kind === "h2");
  const cut = !lead ? 0 : next < 0 ? blocks.length : next;
  return (
    <div data-body className={`flex flex-col gap-4 ${className}`}>
      {toc && sections.length >= 2 && (
        <nav aria-label="On this page" className="rounded-bento border border-line p-5">
          <p className="font-semibold text-ink">On this page</p>
          <ul className="mt-2 flex flex-col gap-1.5">{sections.map((s) => <li key={s.id}><A href={`#${s.id}`} className="text-deep-green underline-offset-2 hover:underline">{s.text}</A></li>)}</ul>
        </nav>
      )}
      {lead && (
        <section aria-labelledby={lead.id} data-short className="flex flex-col gap-3 rounded-[1.25rem] bg-peach p-5 text-ink [&_h2]:mt-0 [&_h2]:text-[1rem] [&_h2]:font-semibold">
          {blocks.slice(0, cut).map(block)}
        </section>
      )}
      {blocks.slice(cut).map((b, i) => block(b, cut + i))}
    </div>
  );
}

function block(b: ReturnType<typeof parseBody>[number], i: number) {
  switch (b.kind) {
    case "h2": return <h2 key={i} id={b.id} className="mt-4 scroll-mt-6 text-[1.375rem] text-ink">{b.text}</h2>;
    case "h3": return <h3 key={i} id={b.id} className="mt-2 scroll-mt-6 text-[1.125rem] text-ink">{b.text}</h3>;
    case "ul": return <ul key={i} className="flex list-disc flex-col gap-1.5 pl-6">{b.items.map((l, j) => <li key={j}><Text line={l} /></li>)}</ul>;
    case "ol": return <ol key={i} className="flex list-decimal flex-col gap-1.5 pl-6">{b.items.map((l, j) => <li key={j}><Text line={l} /></li>)}</ol>;
    case "callout": return <div key={i} role="note" className="rounded-bento border-l-4 border-deep-green bg-pale-green px-5 py-4 text-ink"><Lines lines={b.lines} /></div>;
    case "table":
      // Below sm each row is a card (CARD_ROWS).
      return (
        <div key={i} className="overflow-x-auto">
          <table className={`w-full text-left text-ui ${CARD_ROWS.table}`}>
            <thead className={CARD_ROWS.head}><tr className="border-b border-line">{b.head.map((c, j) => <th key={j} scope="col" className="px-3 py-2 font-semibold text-ink"><Text line={c} /></th>)}</tr></thead>
            <tbody className={CARD_ROWS.body}>{b.rows.map((r, j) => (
              <tr key={j} className={`border-b border-line ${CARD_ROWS.row}`}>
                {r.map((c, k) => (
                  <td key={k} data-label={k ? b.head[k]?.map((p) => p.text).join("") : undefined} className={`px-3 py-2 ${k ? CARD_ROWS.cell : CARD_ROWS.title}`}><Text line={c} /></td>
                ))}
              </tr>
            ))}</tbody>
          </table>
        </div>
      );
    default: return <p key={i} className="break-words"><Lines lines={b.lines} /></p>;
  }
}
