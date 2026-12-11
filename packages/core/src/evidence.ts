import { formatDateLong, isIsoDate, MONTH_NAMES, type IsoDate } from "./dates";
import { Decimal, dec, formatMoney, formatRate, pct2, type Grouping } from "./money";

/**
 * The numbers behind a flag or draft, each with a name. Models write placeholders
 * ({{invoice.amount}}); code fills them in from this set and then checks that every
 * number in the final text came from it (data spec section 6).
 */
export type EvidenceValue =
  | { type: "money"; amount: string; currency: string }
  | { type: "date"; value: IsoDate }
  | { type: "int"; value: number }
  | { type: "pct"; value: string }
  | { type: "rate"; value: string }
  /** Names, identifiers and codes: inserted verbatim and allowed to contain digits. */
  | { type: "text"; value: string };

export type Evidence = Record<string, EvidenceValue>;

export const ev = {
  money: (amount: Decimal.Value, currency: string): EvidenceValue => ({ type: "money", amount: dec(amount).toFixed(2), currency }),
  date: (value: IsoDate): EvidenceValue => ({ type: "date", value }),
  int: (value: number): EvidenceValue => ({ type: "int", value }),
  pct: (value: Decimal.Value): EvidenceValue => ({ type: "pct", value: pct2(value) }),
  rate: (value: Decimal.Value): EvidenceValue => ({ type: "rate", value: dec(value).toString() }),
  text: (value: string): EvidenceValue => ({ type: "text", value }),
};

export interface RenderOptions {
  grouping?: Grouping;
}

export function formatEvidence(v: EvidenceValue, opts: RenderOptions = {}): string {
  switch (v.type) {
    case "money":
      return formatMoney(v.amount, v.currency, { grouping: opts.grouping });
    case "date":
      return formatDateLong(v.value);
    case "int":
      return String(v.value);
    case "pct":
      return `${v.value}%`;
    case "rate":
      return formatRate(v.value);
    case "text":
      return v.value;
  }
}

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

export function placeholdersIn(template: string): string[] {
  return [...new Set([...template.matchAll(PLACEHOLDER_RE)].map((m) => m[1]!))];
}

/** Placeholders the template has that a model's rewrite dropped. */
export function missingPlaceholders(template: string, rewritten: string): string[] {
  const have = new Set(placeholdersIn(rewritten));
  return placeholdersIn(template).filter((p) => !have.has(p));
}

/**
 * The other way round: puts placeholders back where a text shows a value, so a model can rework
 * the wording without seeing the amounts, names or bank details.
 */
export function toPlaceholders(text: string, evidence: Evidence, opts: RenderOptions = {}): string {
  const byText = new Map<string, string>();
  for (const [key, v] of Object.entries(evidence)) {
    const shown = formatEvidence(v, opts).trim();
    if ((shown.length > 1 || v.type === "int") && !byText.has(shown)) byText.set(shown, key);
  }
  if (!byText.size) return text;
  const values = [...byText.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // One pass, longest value first; never part of a longer word or number.
  return text.replace(new RegExp(`(?<![\\p{L}\\d]|\\d[.,])(?:${values.join("|")})(?![\\p{L}\\d]|[.,]\\d)`, "gu"), (shown) => `{{${byText.get(shown)!}}}`);
}

export interface RenderResult {
  text: string;
  /** Placeholders with no value in the evidence set; the draft can't be sent. */
  unknown: string[];
  used: string[];
}

export function renderTemplate(template: string, evidence: Evidence, opts: RenderOptions = {}): RenderResult {
  const unknown = new Set<string>();
  const used = new Set<string>();
  const text = template.replace(PLACEHOLDER_RE, (whole, key: string) => {
    const v = evidence[key];
    if (!v) {
      unknown.add(key);
      return whole;
    }
    used.add(key);
    return formatEvidence(v, opts);
  });
  return { text, unknown: [...unknown], used: [...used] };
}

export interface FoundNumber {
  text: string;
  kind: "date" | "number";
  ok: boolean;
  /** Evidence names this value matches. */
  matches: string[];
  /** Why it failed, when it's more than "not in the records". */
  why?: string;
}

export interface NumbersCheckResult {
  ok: boolean;
  found: FoundNumber[];
  failures: FoundNumber[];
}

const MONTH_RE = MONTH_NAMES.join("|");
const DATE_PATTERNS: Array<{ re: RegExp; toIso: (m: RegExpMatchArray) => string | null }> = [
  {
    // 2 November 2026
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_RE})\\s+(\\d{4})\\b`, "gi"),
    toIso: (m) => iso(Number(m[3]), monthIndex(m[2]!), Number(m[1])),
  },
  {
    // November 2, 2026
    re: new RegExp(`\\b(${MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"),
    toIso: (m) => iso(Number(m[3]), monthIndex(m[1]!), Number(m[2])),
  },
  {
    // 2026-11-02
    re: /\b(\d{4})-(\d{2})-(\d{2})\b/g,
    toIso: (m) => iso(Number(m[1]), Number(m[2]), Number(m[3])),
  },
  {
    // 02/11/2026 (DD/MM/YYYY)
    re: /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,
    toIso: (m) => iso(Number(m[3]), Number(m[2]), Number(m[1])),
  },
];

function monthIndex(name: string): number {
  return MONTH_NAMES.findIndex((n) => n.toLowerCase() === name.toLowerCase()) + 1;
}

function iso(y: number, m: number, d: number): string | null {
  const s = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isIsoDate(s) ? s : null;
}

const CURRENCIES = "USD|EUR|GBP|PKR|AED|SAR|QAR|CAD|AUD|NZD|CHF|SGD|SEK|NOK|DKK|JPY|CNY|INR";
const CURRENCY_BEFORE = new RegExp(`(?:\\b(${CURRENCIES})|\\b(Rs)\\.?|([$€£₨]))\\s{0,2}-?$`, "i");
const CURRENCY_AFTER = new RegExp(`^\\s{0,2}(?:(${CURRENCIES})\\b|([$€£₨])|(dollars?|euros?|pounds?|rupees?)\\b)`, "i");
const SYMBOLS: Record<string, string[]> = { "€": ["EUR"], "£": ["GBP"], "₨": ["PKR"], RS: ["PKR"], EURO: ["EUR"], POUND: ["GBP"], RUPEE: ["PKR", "INR"], $: ["USD", "CAD", "AUD", "NZD", "SGD"] };
SYMBOLS.DOLLAR = SYMBOLS.$!;

/** The currencies a written mark ("USD", "Rs", "dollars") can mean. */
function currenciesOf(mark: string): string[] {
  const m = mark.toUpperCase();
  return SYMBOLS[m] ?? SYMBOLS[m.replace(/S$/, "")] ?? [m];
}

const SCALE_AFTER = /^(?:k|m|mn|bn)\b|^\s?(?:hundred|thousand|lakh|lac|crore|million|billion)s?\b/i;
const PERCENT_AFTER = /^\s?(?:%|percent\b|per cent\b)/i;
const SPELLED = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
/** Amounts that dodge a digit check: "three thousand", "ten percent", and digits of other scripts (۷۵۰). */
const SPELLED_RE = new RegExp(`\\b(?:(?:${SPELLED}|a|half a)[ -])*(?:hundred|thousand|lakh|lac|crore|million|billion)s?\\b|\\b(?:${SPELLED})(?:[ -](?:${SPELLED}))?[ -](?:percent|per cent|dollars?|euros?|pounds?|rupees?)\\b|(?:(?![0-9])\\p{Nd})+`, "giu");

function mask(text: string, start: number, length: number): string {
  return text.slice(0, start) + " ".repeat(length) + text.slice(start + length);
}

/**
 * Every number and date in the rendered text must equal a value in the evidence set.
 * Identifiers (invoice numbers, IBANs, purpose codes) are text evidence or on the
 * allow-list, so their digits don't count as numbers. Anything else blocks the draft,
 * including the right figure in the wrong currency, "750k" for 750, and amounts in words.
 */
export function checkNumbers(rendered: string, evidence: Evidence, allow: string[] = []): NumbersCheckResult {
  const found: FoundNumber[] = [];
  let text = rendered;

  // 1. Mask verbatim identifiers, longest first.
  const verbatim = [
    ...Object.values(evidence)
      .filter((v): v is Extract<EvidenceValue, { type: "text" }> => v.type === "text")
      .map((v) => v.value),
    ...allow,
  ]
    .filter((s) => /\d/.test(s) || s.search(SPELLED_RE) >= 0)
    .sort((a, b) => b.length - a.length);
  for (const s of verbatim) {
    let idx = text.indexOf(s);
    while (idx !== -1) {
      text = mask(text, idx, s.length);
      idx = text.indexOf(s, idx + s.length);
    }
  }

  // 2. Dates.
  const dateValues = new Map<string, string[]>();
  for (const [k, v] of Object.entries(evidence)) {
    if (v.type === "date") dateValues.set(v.value, [...(dateValues.get(v.value) ?? []), k]);
  }
  for (const { re, toIso } of DATE_PATTERNS) {
    for (const m of [...text.matchAll(re)]) {
      const isoValue = toIso(m);
      const matches = isoValue ? (dateValues.get(isoValue) ?? []) : [];
      found.push({ text: m[0], kind: "date", ok: matches.length > 0, matches });
      text = mask(text, m.index!, m[0].length);
    }
  }

  // 3. Amounts written so that a digit check would miss them.
  for (const m of [...text.matchAll(SPELLED_RE)]) {
    if (/\d[\d,.]*\s?$/.test(text.slice(0, m.index))) continue; // "2 million": the number itself is checked below
    found.push({ text: m[0], kind: "number", ok: false, matches: [], why: "an amount has to be in plain digits to be checked" });
    text = mask(text, m.index!, m[0].length);
  }

  // 4. Remaining numbers, with the currency or % sign they carry.
  const entries = Object.entries(evidence).flatMap(([key, v]): Array<{ key: string; type: EvidenceValue["type"]; value: Decimal; currency: string | null }> => {
    if (v.type === "money") return [{ key, type: v.type, value: dec(v.amount), currency: v.currency }];
    if (v.type === "int" || v.type === "pct" || v.type === "rate") return [{ key, type: v.type, value: dec(v.value), currency: null }];
    return [];
  });
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const raw = m[0].replace(/,+$/, "");
    const end = m.index! + raw.length;
    const before = CURRENCY_BEFORE.exec(text.slice(Math.max(0, m.index! - 8), m.index));
    const rest = text.slice(end, end + 16);
    const after = before ? null : CURRENCY_AFTER.exec(rest);
    const mark = (before ?? after)?.slice(1).find(Boolean);
    const scale = SCALE_AFTER.exec(rest);
    const percent = PERCENT_AFTER.exec(rest);
    const same = entries.filter((n) => n.value.eq(dec(raw.replace(/,/g, ""))));
    const fits = same.filter((n) => {
      if (scale) return false;
      if (percent) return n.type === "pct";
      if (!mark) return true;
      return n.type === "money" ? currenciesOf(mark).includes(n.currency!) : n.type === "rate"; // a rate is quoted as "PKR 278.50"
    });
    if (fits.length || !same.length) found.push({ text: raw, kind: "number", ok: fits.length > 0, matches: fits.map((n) => n.key) });
    else {
      // The figure is in the records, but not as this: say what was written, mark and all.
      const from = before ? m.index! - before[0].length : m.index!;
      const to = end + (scale ?? percent ?? after ?? [""])[0].length;
      const money = same.find((n) => n.type === "money");
      found.push({ text: rendered.slice(from, to).trim(), kind: "number", ok: false, matches: [], why: mark && !scale && !percent && money ? `the records have this in ${money.currency}` : "the records have this figure, but not written like this" });
    }
  }

  const failures = found.filter((f) => !f.ok);
  return { ok: failures.length === 0, found, failures };
}
