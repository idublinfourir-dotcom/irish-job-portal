// CH2 (8 December 2026), NEW BEHAVIOUR, not in the Python. DETE's Ineligible list names trades that CAN get a General Employment Permit
// (packages/fetcher/data/occupation-lists.json, entries with "with the exception of"). These rules give those titles the Ineligible 4-digit
// code the exception sits under, so the route table can see them. They sit just before the broad driver/operator rule (classify.py:37), which
// would otherwise send them to non-cs-other, and after every rule above it, so no title another rule codes today is taken (checked over
// 1,345 live titles and the 1,303 labelled adverts: only target jobs changed). Narrow on purpose: a title must name the job DETE names.
//   8211 large goods vehicle drivers: the exception needs a CE or C1E licence, which the advert text shows (packages/rules/src/general-exceptions.ts).
//   8213 bus and coach drivers: the exception needs a D, DE, D1 or D1E licence.
//   9111 farm workers: dairy farm assistants and pig farm assistants.
//   8111 food process operatives: meat processor operative and seafood operative (meat boners and deboners are the same job).
//   5319 other construction trades: plastic lining technicians, steel fixers, fencing operators and erectors, curtain wallers.
//   5433 fishmongers: fish filleter.        9119 other agriculture occupations: horticulture worker.        8229 other mobile machine operatives: concrete pump operator.
//   8125 metal working machine operatives: a CNC operator or operative. DETE lets a Computer Numerical Control Operative in through every process and
//        plant operative code, 8111 to 8129, and a title cannot say which, so the one generic code is used. A CNC machinist, setter or programmer is
//        not an operative (SOC 5221 machine tool setters, on neither list) and keeps today's answer.
// Paramedics are not here: the matcher already codes them 3213 (PHECC paramedics, Critical Skills), apart from 6142 ambulance staff.
import type { TitleRule } from "./titleRules";

// A title that names a trainer, a mechanic, a manager and so on is not the worker: it keeps today's answer.
const NOT_WORKER = String.raw`^(?!.*\b(trainer|instructor|assessor|mechanics?|fitter|technician|engineer|manager|supervisor|dispatcher|coordinator|controller)\b)`;
const rule = (pattern: string, code: string): TitleRule => ({ line: 0, pattern, code, onList: "no", confidence: "high" });

export const TRADE_RULES: readonly TitleRule[] = [
  rule(NOT_WORKER + String.raw`(?=.*(\b(hgv|lgv|heavy goods( vehicle)?|truck|artic|articulated|lorry|rigid|class 1|class one|category c|cat c)\W+dri[vb]ers?\b|\bdri[vb]ers?\W+(hgv|lgv|c ?\+ ?e|class 1|artic)\b))`, "8211"),
  rule(NOT_WORKER + String.raw`(?=.*\b(bus|minibus|coach)\W+dri[vb]ers?\b)`, "8213"),
  rule(NOT_WORKER + String.raw`(?=.*\b(dairy|pig)\s+(farm\s+)?assis\w*)`, "9111"),
  rule(String.raw`\bmeat\s+process(ing|or)\s+operat(ive|or)s?\b|\b(de ?)?boners?\b|\bseafood\s+(process(ing|or)\s+)?operat(ive|or)s?\b`, "8111"),
  rule(String.raw`\bsteel ?fixers?\b|\bcurtain[- ]?wallers?\b|\bfenc(ing|e)\s+(operat(or|ive)s?|erectors?)\b|\bplastic\s+lining\s+technicians?\b`, "5319"),
  rule(String.raw`\b(fish\s+)?filleters?\b`, "5433"),
  rule(String.raw`\bhorticultur(e|al)\s+(workers?|operatives?)\b`, "9119"),
  rule(String.raw`\bconcrete\s+pump\s+operat(or|ive)s?\b`, "8229"),
  rule(NOT_WORKER + String.raw`(?!.*\b(machinists?|setters?|programmers?|toolmakers?)\b)(?=.*\b(cnc|computer numerical control(led)?)\b)(?=.*\boperat(or|ive)s?\b)`, "8125"),
];

// A plain-text pre-test: the rules above use the Unicode-exact word boundary of pyRegex, which is slow on long text, so they only run on a title
// that holds one of their words. Every word a rule needs is in here (a test per rule keeps it so).
export const TRADE_GATE = /dri[vb]er|dairy|pig|meat|boner|seafood|steel|curtain|fenc|plastic|fillet|horticultur|concrete|cnc|numerical/;
