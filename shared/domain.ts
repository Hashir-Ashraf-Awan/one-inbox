import { z } from "zod";

export const departments = {
  sales: "Sales",
  finance: "Finance",
  recovery: "Recovery",
  service: "Customer Service and Complaints",
  marketing: "Marketing and Leads",
  transfer: "File Transfer and Possession",
} as const;

export const departmentId = z.enum(["sales", "finance", "recovery", "service", "marketing", "transfer"]);
export type Department = z.infer<typeof departmentId>;
export const channels = z.enum(["WhatsApp", "Voice note", "Image", "Bank SMS", "Email"]);
export type Channel = z.infer<typeof channels>;

export const fieldSpecs = {
  plot: { label: "Plot number", type: "text", max: 24 },
  customer: { label: "Customer name", type: "text", max: 120 },
  phone: { label: "Phone number", type: "tel", max: 32 },
  size: { label: "Plot size", type: "text", max: 55 },
  block: { label: "Preferred block", type: "text", max: 40 },
  price: { label: "Sale price (PKR)", type: "number", max: 0 },
  amount: { label: "Amount (PKR)", type: "number", max: 0 },
  budgetMin: { label: "Budget from (PKR)", type: "number", max: 0 },
  budgetMax: { label: "Budget to (PKR)", type: "number", max: 0 },
  date: { label: "Date or timeline", type: "text", max: 72 },
  method: { label: "Payment method", type: "text", max: 64 },
  term: { label: "Installment plan", type: "text", max: 100 },
  dealer: { label: "Dealer", type: "text", max: 120 },
  reference: { label: "Payment reference", type: "text", max: 80 },
  count: { label: "Installments due", type: "number", max: 0 },
  details: { label: "Notes", type: "textarea", max: 1400 },
} as const;

export type Field = keyof typeof fieldSpecs;
const fieldKeys = Object.keys(fieldSpecs) as [Field, ...Field[]];
export const fieldsSchema = z.object(Object.fromEntries(fieldKeys.map((key) => {
  const spec = fieldSpecs[key];
  const value = spec.type === "number"
    ? z.number().int().positive().max(key === "count" ? 1200 : 10_000_000_000)
    : z.string().trim().min(1).max(spec.max);
  return [key, value.nullable()];
})) as unknown as Record<Field, z.ZodType<string | number | null>>).strict();
export type Fields = z.infer<typeof fieldsSchema>;
export const emptyFields = (): Fields => Object.fromEntries(fieldKeys.map((key) => [key, null])) as Fields;

export const layouts: Record<Department, readonly Field[]> = {
  sales: ["plot", "customer", "phone", "size", "price", "amount", "method", "term", "dealer", "details"],
  finance: ["plot", "customer", "amount", "date", "method", "reference", "details"],
  recovery: ["plot", "customer", "count", "amount", "date", "details"],
  service: ["plot", "customer", "phone", "details"],
  marketing: ["plot", "customer", "phone", "size", "block", "budgetMin", "budgetMax", "details"],
  transfer: ["plot", "customer", "phone", "date", "details"],
};

export const recordTitles: Record<Department, string> = {
  sales: "Plot booking",
  finance: "Payment reconciliation",
  recovery: "Recovery follow-up",
  service: "Service complaint",
  marketing: "Sales enquiry",
  transfer: "File transfer or possession",
};

export const recordSchema = z.object({
  department: departmentId,
  title: z.string().trim().min(3).max(100),
  fields: fieldsSchema,
}).strict();
export type RecordInput = z.infer<typeof recordSchema>;

export const suggestionSchema = z.object({
  records: z.array(recordSchema).max(6),
  questions: z.array(z.string().trim().min(5).max(240)).max(6),
}).strict();
export type Suggestion = z.infer<typeof suggestionSchema>;

export type PlotFact = { plot: string; block: string; size: string; status: string };
export type OwnerFact = { plot: string; name: string };
export type DealerFact = { name: string; company: string };
export type DuesFact = { plot: string; installments: number; amount: number };
export type Facts = { plot: PlotFact | null; owner: OwnerFact | null; dealer: DealerFact | null; dues: DuesFact | null };
export const emptyFacts = (): Facts => ({ plot: null, owner: null, dealer: null, dues: null });
export type ReviewRecord = RecordInput & { facts: Facts; questions: string[] };
export type InboxItem = {
  id: string;
  revision: number;
  title: string;
  sender: string;
  channel: Channel;
  source: string;
  attachment: string | null;
  receivedAt: string;
  status: "review" | "followup" | "approved";
  engine: "demo" | "gemini" | "openai";
  flagged: boolean;
  records: ReviewRecord[];
  questions: string[];
  resolution?: string;
  approvedAt?: string;
  approvedBy?: string;
};

// Plot references arrive as A-114, 114-A, A114, 114A, A/114, "Block A plot no. 114", "A block ka plot 114",
// "plot 114 in block A", "house no 114 block A", lists such as "plot 114 aur 116", and Urdu script with Urdu digits.
// The text is split into tokens. Compact forms are read directly; a bare plot number takes the block named
// beside it, or the nearest block earlier in the same sentence. Every plot is returned block first: A-114.
type Token = { text: string; kind: "word" | "num" | "mark"; joined: boolean; paragraph: boolean };
type BlockRef = { letter: string; from: number; to: number };

const words = (list: string) => new Set(list.split(" "));
const blockWords = words("BLOCK BLOK BLOC BLCK BLK");
const plotWords = words("PLOT PLOTS PLT HOUSE");
const numberWords = words("NO NOS NUMBER NUMBR NUM NMBR NBR");
const connectors = words("IN OF AT THE FROM KA KI KE K KAY KY MEIN MAIN MAI ME MEN MN M WALA WALE WALI WALAY");
const listWords = words("AUR OR AND YA");
// Short English and Roman Urdu words that are never block names ("C block ka plot", "us block", "114th").
const notBlocks = words("AB AH AM AN AS AT BE BY DO EH GO HA HE HI HO IF IN IS IT JI JO KA KE KI KO MA ME MI MN MY ND NE NO OF OH OK ON OR PE RD SE SO ST TH TO TU UM UP US WE WO YA YE");
// Words after a number that make it a size, amount, date, duration or count instead of a plot.
const measures = words("MARLA MARLAS MARLE KANAL KANALS LAC LACS LAKH LAKHS CRORE CRORES CR K SQ SQFT SQYD FT FEET FOOT GAZ YARD YARDS RS PKR RUPEES RUPAY PERCENT HAZAR HAZAAR THOUSAND");
const unlabeledStops = words("SE TO TAK TILL JAN JANUARY FEB FEBRUARY MAR MARCH APR APRIL MAY JUN JUNE JUL JULY AUG AUGUST SEP SEPT SEPTEMBER OCT OCTOBER NOV NOVEMBER DEC DECEMBER SAAL SAL YEAR YEARS YRS MONTH MONTHS MAHINE MAHINA DAY DAYS DIN DINON HAFTA HAFTE WEEK WEEKS GHANTA GHANTE HOUR HOURS BAJE MIN MINUTES PLOT PLOTS PLT INSTALLMENT INSTALLMENTS QIST QISTEIN KISHTEIN LOG BANDE");
const abbreviations = words("NO NOS NUM NBR NMBR RS MR MRS MS DR ST SQ H");
const urduWords = new Map(Object.entries({
  "بلاک": "BLOCK", "پلاٹ": "PLOT", "نمبر": "NO", "مکان": "HOUSE", "کا": "KA", "کی": "KI", "میں": "MEIN",
  "والا": "WALA", "والے": "WALE", "والی": "WALI", "اور": "AUR", "یا": "YA",
  "اے": "A", "بی": "B", "سی": "C", "ڈی": "D", "ای": "E", "ایف": "F", "جی": "G", "ایچ": "H", "آئی": "I", "جے": "J",
  "کے": "K", "ایل": "L", "ایم": "M", "این": "N", "او": "O", "پی": "P", "کیو": "Q", "آر": "R", "ایس": "S", "ٹی": "T",
  "یو": "U", "وی": "V", "ڈبلیو": "W", "ایکس": "X", "وائی": "Y", "زیڈ": "Z", "زی": "Z",
}).map(([urdu, latin]) => [urdu.normalize("NFKC"), latin]));

const plotText = (value: string) => value.normalize("NFKC")
  .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15))
  .replace(/\u0643/g, "\u06a9").replace(/[\u064a\u0649]/g, "\u06cc").replace(/[\u0640\u200b-\u200f]/g, "")
  .replace(/\u061f/g, "?").replace(/\u060c/g, ",").replace(/\u06d4/g, ".")
  .replace(/[\u2010-\u2015\u2212]/g, "-")
  .toUpperCase();

function tokenize(source: string): Token[] {
  const text = plotText(source);
  const tokens: Token[] = [];
  let end = 0;
  for (const match of text.matchAll(/[A-Z]+|\d+|[\p{L}\p{M}]+|\S/gu)) {
    const start = match.index ?? 0;
    const gap = text.slice(end, start);
    end = start + match[0].length;
    const kind = /^\d/.test(match[0]) ? "num" : /^[\p{L}\p{M}]/u.test(match[0]) ? "word" : "mark";
    tokens.push({
      text: kind === "word" ? urduWords.get(match[0]) ?? match[0] : match[0],
      kind, joined: tokens.length > 0 && !gap, paragraph: /\n\s*\n/.test(gap),
    });
  }
  return tokens;
}

function scanPlots(source: string) {
  const tokens = tokenize(source);
  const t = (index: number): Token | undefined => tokens[index];
  const isWord = (index: number, set: Set<string>) => t(index)?.kind === "word" && set.has(t(index)!.text);
  const isMark = (index: number, marks: string) => t(index)?.kind === "mark" && marks.includes(t(index)!.text);
  const isDigits = (index: number) => t(index)?.kind === "num" && /^\d{2,5}$/.test(t(index)!.text);
  const isLetters = (index: number) => t(index)?.kind === "word" && /^[A-Z]{1,2}$/.test(t(index)!.text) && !notBlocks.has(t(index)!.text);
  const glued = (index: number) => t(index)?.joined === true;
  const alnum = (index: number) => t(index) !== undefined && t(index)!.kind !== "mark";
  // An identifier must stand alone: INV-114-A, 10MARLA and 0321-4455667 contain no plot.
  const ends = (index: number) => !glued(index + 1)
    || t(index + 1)!.kind === "mark" && !("-/".includes(t(index + 1)!.text) && glued(index + 2) && alnum(index + 2));
  const starts = (index: number) => !glued(index)
    || t(index - 1)!.kind === "mark" && !("-/".includes(t(index - 1)!.text) && glued(index - 1) && alnum(index - 2));

  const blocks: BlockRef[] = [];
  for (let index = 0; index < tokens.length; index++) {
    if (!isWord(index, blockWords)) continue;
    const after = isMark(index + 1, "-:#") ? index + 2 : index + 1;
    const before = isMark(index - 1, "-") ? index - 2 : index - 1;
    const suffix = isLetters(after) ? after : -1;
    const prefix = before >= 0 && t(before)?.kind === "word" && /^([A-Z])\1?$/.test(t(before)!.text) && starts(before)
      && !blocks.some((ref) => ref.to >= before) ? before : -1;
    // "C block k plot": a lone K or M after the word is Roman Urdu shorthand for ka or mein.
    const pick = suffix >= 0 && (prefix < 0 || !["K", "M"].includes(t(suffix)!.text)) ? suffix : prefix;
    if (pick === suffix && suffix >= 0) blocks.push({ letter: t(suffix)!.text, from: index, to: suffix });
    else if (pick >= 0) blocks.push({ letter: t(prefix)!.text, from: prefix, to: index });
  }

  const used = new Set<number>();
  const covered = new Set<number>();
  const plots: { plot: string; at: number }[] = [];
  const take = (plot: string, at: number, ...spans: [number, number][]) => {
    plots.push({ plot, at });
    for (const [from, to] of spans) for (let index = from; index <= to; index++) covered.add(index);
  };

  const readCompact = (index: number, labeled: boolean) => {
    const separated = isMark(index + 1, "-/") && (t(index + 1)!.text === "-" || glued(index + 1) && glued(index + 2));
    if (isLetters(index)) {
      if (isDigits(index + 1) && (labeled || glued(index + 1)) && ends(index + 1)) {
        return { plot: `${t(index)!.text}-${t(index + 1)!.text}`, to: index + 1 };
      }
      if (separated && isDigits(index + 2) && ends(index + 2)) return { plot: `${t(index)!.text}-${t(index + 2)!.text}`, to: index + 2 };
    }
    if (isDigits(index)) {
      if (labeled && isLetters(index + 1) && glued(index + 1) && !measures.has(t(index + 1)!.text) && ends(index + 1)) {
        return { plot: `${t(index + 1)!.text}-${t(index)!.text}`, to: index + 1 };
      }
      if (separated && isLetters(index + 2) && ends(index + 2)) return { plot: `${t(index + 2)!.text}-${t(index)!.text}`, to: index + 2 };
    }
    return null;
  };

  // A bare number without a "plot" label must also not read as a date, duration, range or count.
  const bare = (index: number, unlabeled: boolean) => {
    if (!isDigits(index) || used.has(index)) return false;
    const next = t(index + 1);
    if (next?.joined && next.kind !== "mark") return false;
    if (next?.joined && "-.,:%".includes(next.text) && (next.text === "%" || glued(index + 2) && t(index + 2)!.kind === "num")) return false;
    const word = next?.kind === "word" ? next.text : "";
    if (measures.has(word)) return false;
    return !unlabeled || !unlabeledStops.has(word) && !/^(?:19|20)\d\d$/.test(t(index)!.text);
  };
  const list = (index: number) => {
    const numbers = [index];
    for (let at = index; (isWord(at + 1, listWords) || isMark(at + 1, ",&/")) && bare(at + 2, true); at += 2) numbers.push(at + 2);
    return numbers;
  };

  const boundary = (index: number) => {
    const token = t(index)!;
    if (token.kind !== "mark" || !".?!;".includes(token.text)) return false;
    if (token.text !== ".") return true;
    const previous = t(index - 1);
    return !(previous?.kind === "word" && abbreviations.has(previous.text))
      && !(previous?.kind === "num" && glued(index) && glued(index + 1) && t(index + 1)?.kind === "num");
  };
  const separatedClauses = (from: number, to: number) => {
    if (tokens.slice(from + 1, to + 1).some((token) => token.paragraph)) return true;
    const between = tokens.slice(from + 1, to);
    if (between.every((token) => token.kind === "mark")) return false;
    return between.some((_, offset) => boundary(from + 1 + offset));
  };
  const trailing = (index: number) => {
    let end = index + 1;
    for (let step = 0; step < 3 && (isWord(end, connectors) || isMark(end, ",(:-")); step++) end++;
    return blocks.find((ref) => ref.from > index && ref.from <= end) ?? null;
  };
  const leading = (index: number) => {
    const ref = [...blocks].reverse().find((candidate) => candidate.to < index);
    return ref && index - ref.to <= 12 && !separatedClauses(ref.to, index) ? ref : null;
  };
  const pair = (label: number, numbers: number[], ref: BlockRef | null) => {
    if (!ref) return;
    for (const number of numbers) {
      used.add(number);
      take(`${ref.letter}-${t(number)!.text}`, Math.min(label, ref.from), [ref.from, ref.to], [Math.min(label, number), number]);
    }
  };

  // Labeled numbers: "plot no. 114", "plot C-114", "house 114", "plots 114 aur 116", "114 number plot".
  for (let index = 0; index < tokens.length; index++) {
    if (isWord(index, plotWords)) {
      let value = index + 1;
      if (isWord(value, numberWords)) value++;
      for (let step = 0; step < 3 && isMark(value, ".#:-"); step++) value++;
      const compact = readCompact(value, true);
      if (compact) {
        for (let at = value; at <= compact.to; at++) used.add(at);
        take(compact.plot, index, [index, compact.to]);
      } else if (bare(value, false)) {
        const numbers = list(value);
        pair(index, numbers, trailing(numbers[numbers.length - 1]) ?? leading(index));
      }
    } else if (isDigits(index) && isWord(index + 1, numberWords)
      && (isWord(index + 2, plotWords) || isWord(index + 2, connectors) && isWord(index + 3, plotWords)) && bare(index, false)) {
      pair(index, [index], trailing(isWord(index + 2, plotWords) ? index + 2 : index + 3) ?? leading(index));
    }
  }
  // Numbers beside a block: "block C 114", "C block no. 114", "217 block A number plot".
  for (const ref of blocks) {
    const number = ref.from - 1;
    const marker = ref.to + 1;
    const label = marker + (isMark(marker + 1, ".") ? 2 : 1);
    if (bare(number, false) && !t(ref.from)?.paragraph && isWord(marker, numberWords) && isWord(label, plotWords)) {
      pair(number, [number], ref);
      continue;
    }
    let value = ref.to + 1;
    if (isWord(value, numberWords)) value++;
    for (let step = 0; step < 2 && isMark(value, "#:.,"); step++) value++;
    if (bare(value, true)) pair(ref.from, list(value), ref);
  }
  // Compact identifiers anywhere: A-114, 114-A, B117, C/114.
  for (let index = 0; index < tokens.length; index++) {
    if (used.has(index) || !starts(index)) continue;
    const compact = readCompact(index, false);
    if (!compact || used.has(compact.to)) continue;
    for (let at = index; at <= compact.to; at++) used.add(at);
    take(compact.plot, index, [index, compact.to]);
  }
  plots.sort((left, right) => left.at - right.at);
  return { tokens, blocks, plots, covered };
}

export function findPlotNumbers(source: string): string[] {
  return [...new Set(scanPlots(source).plots.map(({ plot }) => plot))];
}

export const findBlockLetters = (source: string) => scanPlots(source).blocks.map(({ letter }) => letter);

export function canonicalPlotNumber(value: string): string | null {
  const text = plotText(value).trim();
  const blockFirst = /^([A-Z]{1,2})\s*[-/]?\s*(\d{2,5})$/.exec(text);
  if (blockFirst) return `${blockFirst[1]}-${blockFirst[2]}`;
  const numberFirst = /^(\d{2,5})\s*[-/]?\s*([A-Z]{1,2})$/.exec(text);
  if (numberFirst) return `${numberFirst[2]}-${numberFirst[1]}`;
  // A described value such as "block C ka plot 114" counts only when it names one plot and nothing else.
  const { tokens, plots, covered } = scanPlots(value);
  const found = new Set(plots.map(({ plot }) => plot));
  const filler = (token: Token) => token.kind === "mark"
    || [connectors, numberWords, plotWords, blockWords].some((set) => set.has(token.text));
  return found.size === 1 && tokens.every((token, index) => covered.has(index) || filler(token)) ? [...found][0] : null;
}

export const normalizePlot = (value: string) =>
  canonicalPlotNumber(value) ?? plotText(value).replace(/\s+/g, "");

// The register writes C-060; senders often write C-60. Compare plots without leading zeros.
const plotKey = (value: string) => normalizePlot(value).replace(/^([A-Z]{1,2})-0+(?=\d)/, "$1-");
export const samePlot = (left: string, right: string) => plotKey(left) === plotKey(right);

export const formatMoney = (value: number) => new Intl.NumberFormat("en-PK").format(value);
