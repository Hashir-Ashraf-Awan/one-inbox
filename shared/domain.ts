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

// Plot references arrive as A-114, 114-A, A114, A/114, "Block A plot no. 114", "A block ka plot 114",
// "plot 114 in block A", "House 114, Street 5, Block A", "H.No 114", lists such as "plot 114 aur 116",
// "plots 60,64" and "A-114/116", and Urdu script with Urdu digits. The text is split into tokens. Compact codes are
// read directly. A plot number takes the block named beside it, or the nearest block earlier in the same sentence.
// Numbers that read as sizes, amounts, dates, times, phone groups or counts are not plot numbers.
// Every plot is returned block first: A-114.
type Token = {
  text: string; raw: string; kind: "word" | "num" | "mark"; start: number;
  joined: boolean; line: boolean; paragraph: boolean; reply: boolean;
};
type BlockRef = { letter: string; from: number; to: number };
type Mode = "labeled" | "bare";
type Code = { plot: string; number: number; to: number };
type Group = { label: number; numbers: number[]; tail: number };
type Found = { plot: string; at: number; number: number; tier: number; own: boolean };

const words = (list: string) => new Set(list.trim().split(/\s+/));
const blockWords = words("BLOCK BLOK BLOC BLCK BLK");
const plotWords = words("PLOT PLOTS PLT HOUSE");
// "Ghar" and "makan" label a number only as "ghar no 133", and "H" only as "H.No", "H#" or "H No".
const houseWords = words("GHAR MAKAN MAKAAN");
const numberWords = words("NO NOS NUMBER NUMBR NUM NMBR NBR");
const connectors = words("IN OF AT THE FROM KA KI KE K KAY KY MEIN MAIN MAI ME MEN MN M WALA WALE WALI WALAY");
const listWords = words("AUR OR AND YA");
const rangeWords = words("SE TO TILL");
// Words that can stand between a plot number and the block after it: "plot 114 hai block C", "plot 114 jo block C mein".
const trailingWords = words("HAI HAIN HE HY H IS JO DONO BOTH");
// "plot 114 ke samne, block C" is a place beside plot C-114.
const nearWords = words("SAMNE SAAMNE SAMNAY SAMNEY PAAS PASS QAREEB KAREEB NAZDEEK PEECHE PICHE PEECHAY SATH SAATH");
const fillers = words("IS SE PAR PE HAI HAIN H HY JO");
const streetWords = words("STREET ST GALI LANE");
// Short English and Roman Urdu words that are never block names ("us block", "C block pr", "11 am").
const notBlocks = words(`AB AH AM AN AS AT BE BH BY DO EH GO HA HE HI HN HO HY IF IN IS IT JI JO KA KE KI KO KR KY
  MA ME MI MN MY NA ND NE NO OF OH OK ON OR PE PM PR PY RD RS SE SO ST SY TH TK TO TU UM UP US WE WO YA YE`);
// A joined code such as AB-1234 may use any letters except a currency or number prefix: RS5000, No-114.
const notCodeLetters = words("RS NO");
// Units after a quantity: "10 marla", "10-marla", "50 lac", "30 x 60". A spaced K is also Roman Urdu for "ka".
const sizes = words(`MARLA MARLAS MARLE MARLAY MRLA MARLAH KANAL KANALS SQ SQFT SQYD SQM SQUARE FT FEET FOOT GAZ YARD
  YARDS YD YDS ACRE ACRES METER METERS X LAC LACS LAKH LAKHS CRORE CRORES CR HAZAR HAZAAR HZAR THOUSAND PERCENT FISAD`);
const currency = words("RS PKR RUPEE RUPEES RUPAY RUPAYE");
const months = words(`JAN JANUARY FEB FEBRUARY MAR MARCH APR APRIL MAY JUN JUNE JUL JULY AUG AUGUST SEP SEPT SEPTEMBER
  OCT OCTOBER NOV NOVEMBER DEC DECEMBER`);
const times = words(`SAAL SAL SAALON YEAR YEARS YRS MONTH MONTHS MAHINE MAHINA MAHINAY MAHINO MAHINON MAH DAY DAYS DIN
  DINON DINO DINOON ROZ HAFTA HAFTE HAFTON WEEK WEEKS GHANTA GHANTE GHANTON HOUR HOURS HRS MIN MINUTE MINUTES
  AM PM NOON BAJE BJE BAJAY BJAY BAJEY`);
const yearWords = words("TAK MEIN ME MAIN SE KO IN");
// Words after an unlabeled number that make it a count, a range or a street rather than a plot.
const counts = words(`SE TO TAK TILL BY FIT PLOT PLOTS PLT HOUSE HOUSES GHAR GHARON MAKAN INSTALLMENT INSTALLMENTS QIST
  QISTEIN QISTAIN QISTON KISHTEIN LOG LOGON BANDE TAREEKH TARIKH STREET ST GALI LANE ROAD`);
const facilities = words("PUMP CLUB GUEST POWER FARM COMMUNITY GUARD");
const possessives = words("MERA MERI MERE MY HAMARA HAMARI HAMARE OUR APNA APNI APNE");
const negations = words("NAHI NAHIN NAI NOT");
// A code after one of these words is a reference, flat or vehicle, not a plot: "Receipt RC-4455", "Flat 12-B".
const codeWords = words(`REF REFERENCE RECEIPT CHALLAN TXN TRX TRANSACTION TID ID INVOICE INV VOUCHER SLIP ORDER TICKET
  FLIGHT FLAT APARTMENT APT CNIC SECTOR MEMBERSHIP SHOP CAR GARI GAARI`);
// An address followed by another society or city is not an Etihad Town plot: "House 45, Block C, Johar Town".
const otherPlaces = words(`DHA BAHRIA CANTT CANTONMENT ISLAMABAD KARACHI RAWALPINDI PINDI PESHAWAR QUETTA MULTAN
  FAISALABAD SIALKOT GUJRANWALA HYDERABAD`);
const placeWords = words("TOWN SOCIETY COLONY HOUSING SCHEME ENCLAVE CITY GARDEN GARDENS");
const placeJoiners = words("IN OF");
const ownNames = words("ETIHAD EITHAD ITTEHAD ITEHAD ETTEHAD ITTIHAD");
// The English article in "a block near the park" or "is there a block with wide roads" is not block A.
const articleBefore = words("IN FOR IS THERE WANT NEED LOOKING HAVE GET BUY FIND SUCH WITH NEAR BUT ON AT OF FROM INTO ANY LIKE PREFER");
const articleAfter = words("WITH NEAR CLOSE THAT WHERE WHICH WHOSE AWAY NEXT BEHIND FACING OPPOSITE");
const abbreviations = words("NO NOS NUM NBR NMBR RS MR MRS MS DR ST SQ H BLK PLT");

// Urdu digits, Arabic letter variants, vowel marks, invisible format characters and Arabic punctuation become the
// forms the parsers read. Fractions become decimals first, because NFKC turns "5½" into "51⁄2".
export const normalizeText = (value: string) => value
  .replace(/[¼½¾]/g, (fraction) => fraction === "¼" ? ".25" : fraction === "½" ? ".5" : ".75")
  .normalize("NFKC")
  .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15))
  .replace(/\u0643/g, "\u06a9").replace(/[\u064a\u0649]/g, "\u06cc")
  .replace(/\u06cc[\u0654\u0674]/g, "\u0626").replace(/\u06d3/g, "\u0626\u06d2")
  .replace(/[\u064b-\u0652\u0670\u0640\u00ad\u061c\u200d-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, "")
  .replace(/[\u200b\u200c]/g, " ")
  .replace(/\u061f/g, "?").replace(/[\u060c\u066c]/g, ",").replace(/[\u06d4\u066b]/g, ".")
  .replace(/\u066a/g, "%").replace(/\u061b/g, ";")
  .replace(/[\u2010-\u2015\u2212]/g, "-");

const urduWords = new Map(Object.entries({
  "بلاک": "BLOCK", "پلاٹ": "PLOT", "پلاٹس": "PLOTS", "پلاٹوں": "PLOTS", "نمبر": "NO",
  "مکان": "HOUSE", "ہاؤس": "HOUSE", "ہاوس": "HOUSE", "گھر": "GHAR",
  "کا": "KA", "کی": "KI", "کے": "KE", "میں": "MEIN", "والا": "WALA", "والے": "WALE", "والی": "WALI", "اور": "AUR", "یا": "YA",
  "ہے": "HAI", "ہیں": "HAIN", "جو": "JO", "سے": "SE", "تک": "TAK", "کو": "KO", "نہیں": "NAHI", "جی": "JI",
  "سامنے": "SAMNE", "پاس": "PAAS", "قریب": "QAREEB", "نزدیک": "NAZDEEK", "پیچھے": "PEECHE", "ساتھ": "SATH",
  "میرا": "MERA", "میری": "MERI", "میرے": "MERE", "ہمارا": "HAMARA", "ہماری": "HAMARI", "ہمارے": "HAMARE",
  "مرلہ": "MARLA", "مرلے": "MARLE", "مرلا": "MARLA", "کنال": "KANAL", "لاکھ": "LAKH", "کروڑ": "CRORE", "ہزار": "HAZAR",
  "روپے": "RUPAY", "روپیہ": "RUPAY", "روپئے": "RUPAY", "فیصد": "PERCENT", "فٹ": "FT", "گز": "GAZ",
  "دن": "DIN", "دنوں": "DINON", "ہفتہ": "HAFTA", "ہفتے": "HAFTE", "مہینہ": "MAHINA", "مہینے": "MAHINE", "ماہ": "MAH",
  "سال": "SAAL", "گھنٹہ": "GHANTA", "گھنٹے": "GHANTE", "بجے": "BAJE", "منٹ": "MINUTE", "تاریخ": "TARIKH",
  "قسط": "QIST", "قسطیں": "QISTEIN", "قسطوں": "QISTON", "لوگ": "LOG", "لوگوں": "LOGON",
  "جنوری": "JANUARY", "فروری": "FEBRUARY", "مارچ": "MARCH", "اپریل": "APRIL", "مئی": "MAY", "جون": "JUNE",
  "جولائی": "JULY", "اگست": "AUGUST", "ستمبر": "SEPTEMBER", "اکتوبر": "OCTOBER", "نومبر": "NOVEMBER", "دسمبر": "DECEMBER",
  // Letter names. کے is the postposition "ke" and جی the honorific "ji", so neither names a block.
  "اے": "A", "بی": "B", "سی": "C", "ڈی": "D", "ای": "E", "ایف": "F", "ایچ": "H", "آئی": "I", "آئ": "I", "جے": "J",
  "ایل": "L", "ایم": "M", "این": "N", "او": "O", "پی": "P", "کیو": "Q", "آر": "R", "ایس": "S", "ٹی": "T", "یو": "U",
  "وی": "V", "ڈبلیو": "W", "ڈبلو": "W", "ایکس": "X", "وائی": "Y", "وائے": "Y", "زیڈ": "Z", "زی": "Z",
}).map(([urdu, latin]) => [normalizeText(urdu), latin]));

// After a letter that never joins the next one, a missing space is invisible: "اےپلاٹ" is "اے پلاٹ".
const nonJoining = "اآدڈذرڑزژوے";
function urduParts(word: string): string[] | null {
  const known = urduWords.get(word);
  if (known) return [known];
  for (let cut = 1; cut < word.length; cut++) {
    const head = nonJoining.includes(word[cut - 1]) ? urduWords.get(word.slice(0, cut)) : undefined;
    const tail = head ? urduParts(word.slice(cut)) : null;
    if (head && tail) return [head, ...tail];
  }
  return null;
}

const followUp = /\n\s*Follow-up reply:\s*/i;

function tokenize(source: string): Token[] {
  const normalized = normalizeText(source);
  // A follow-up reply is a separate message: its plots and blocks pair only with each other.
  const replies: number[] = [];
  const text = normalized.replace(new RegExp(followUp.source, "gi"), (marker, offset: number) => {
    replies.push(offset + marker.length);
    return marker.replace(/[^\n]/g, " ");
  });
  const tokens: Token[] = [];
  let end = 0;
  for (const match of text.matchAll(/[A-Za-z]+|\d+|[\p{L}\p{M}]+|\S/gu)) {
    const raw = match[0];
    const start = match.index ?? 0;
    const gap = text.slice(end, start);
    const reply = replies.some((offset) => offset > end && offset <= start);
    end = start + raw.length;
    const kind = /^\d/.test(raw) ? "num" : /^\p{L}/u.test(raw) ? "word" : "mark";
    const token: Token = {
      text: raw.toUpperCase(), raw, kind, start, joined: tokens.length > 0 && !gap,
      line: gap.includes("\n"), paragraph: reply || /\n\s*\n/.test(gap), reply,
    };
    const separate = { joined: false, line: false, paragraph: false, reply: false };
    const typo = kind === "word" ? /^(BLOCK|BLOK|BLK)([A-RT-Z])$/.exec(token.text) : null;
    const urdu = kind === "word" && !/^[A-Za-z]/.test(raw) ? urduParts(raw) : null;
    if (typo) {
      // "BlockC" is "Block C".
      tokens.push({ ...token, text: typo[1] }, { ...token, ...separate, text: typo[2], raw: raw.slice(-1), start: end - 1 });
    } else if (urdu) {
      // An Urdu word typed straight after digits is still a separate word, unless it is a letter name: "114کا", "۱۱۴سی".
      const afterNumber = tokens[tokens.length - 1]?.kind === "num";
      urdu.forEach((part, index) => tokens.push(index ? { ...token, ...separate, text: part }
        : { ...token, text: part, joined: token.joined && (!afterNumber || /^[A-Z]$/.test(part)) }));
    } else {
      tokens.push(token);
    }
  }
  return tokens;
}

function scanPlots(source: string) {
  const tokens = tokenize(source);
  const t = (index: number): Token | undefined => tokens[index];
  const text = (index: number) => t(index)?.text ?? "";
  const isWord = (index: number, set?: Set<string>) => t(index)?.kind === "word" && (!set || set.has(text(index)));
  const isMark = (index: number, marks: string) => t(index)?.kind === "mark" && marks.includes(text(index));
  const isNum = (index: number) => t(index)?.kind === "num";
  const glued = (index: number) => t(index)?.joined === true;
  const alnum = (index: number) => t(index) !== undefined && t(index)!.kind !== "mark";
  const digits = (index: number, min: number, max: number) =>
    isNum(index) && text(index).length >= min && text(index).length <= max && /[1-9]/.test(text(index));
  const letters = (index: number) => isWord(index) && /^[A-Z]{1,2}$/.test(text(index));
  const letter = (index: number) => letters(index) && !notBlocks.has(text(index));
  const shorthand = (index: number) => ["H", "K", "M"].includes(text(index));

  // An identifier must stand alone: INV-114-A, 10MARLA and 0321-4455667 contain no plot. A slash before another
  // plot code or a two- or three-digit number separates a list instead: A-114/A-116, A-118/119.
  const starts = (index: number) => !glued(index)
    || t(index - 1)!.kind === "mark" && !("-/".includes(text(index - 1)) && glued(index - 1) && alnum(index - 2));
  const ends = (index: number): boolean => {
    const next = t(index + 1);
    if (!next?.joined) return true;
    if (next.kind !== "mark") return false;
    if (!"-/".includes(next.text) || !glued(index + 2) || !alnum(index + 2)) return true;
    return next.text === "/" && (readCode(index + 2, false) !== null || digits(index + 2, 2, 3) && ends(index + 2));
  };
  const separator = (index: number) => isMark(index, "-") || isMark(index, "/") && glued(index) && glued(index + 1);
  const clauseEnd = (index: number) => !t(index) || t(index)!.kind === "mark" || t(index)!.line;
  // A114, A-114, A/114, 114-A and 114/A anywhere; after a plot label also A-7, 114A, "plot C 114" and "plot 114 C".
  function readCode(index: number, labeled: boolean): Code | null {
    const min = labeled ? 1 : 2;
    const code = (at: number, number: number): Code | null => digits(number, min, 5) && ends(number)
      && !(isWord(number + 1, sizes) && !glued(number + 1)) ? { plot: `${text(at)}-${text(number)}`, number, to: number } : null;
    if (letters(index)) {
      if (isNum(index + 1) && glued(index + 1)) return letter(index) ? code(index, index + 1) : null;
      if (separator(index + 1) && isNum(index + 2)) return notCodeLetters.has(text(index)) ? null : code(index, index + 2);
      return labeled && isNum(index + 1) && letter(index) && !shorthand(index) ? code(index, index + 1) : null;
    }
    if (!digits(index, min, 5)) return null;
    const suffix = (at: number): Code | null => letter(at) && !sizes.has(text(at)) && text(at) !== "K" && ends(at)
      ? { plot: `${text(at)}-${text(index)}`, number: index, to: at } : null;
    if (glued(index + 1) && isWord(index + 1)) return labeled ? suffix(index + 1) : null;
    if (separator(index + 1)) return suffix(index + 2);
    return labeled && text(index + 1).length === 1 && !shorthand(index + 1) && clauseEnd(index + 2) ? suffix(index + 1) : null;
  }

  // "Block C", "Block:- C", "Blk. A", "Block No. C", "C block", "C-block".
  const named = (index: number) => {
    const next = isMark(index + 1, ",:-)") ? index + 2 : index + 1;
    return isNum(next) || isWord(next, plotWords) || isWord(next, numberWords) || isMark(next, "#");
  };
  // C-1 and C1 are sub-blocks, not block C.
  const subBlock = (index: number) => isNum(index + 1) && glued(index + 1) && text(index + 1).length === 1
    || isMark(index + 1, "-") && glued(index + 1) && isNum(index + 2) && glued(index + 2) && text(index + 2).length === 1;
  const article = (index: number, word: number) => {
    const previous = t(index - 1);
    const lowercase = t(index)!.raw === "a";
    const opening = !previous || previous.kind === "mark" && ".?!".includes(previous.text) || t(index)!.line;
    return isWord(word + 1, articleAfter) && (lowercase || opening)
      || lowercase && previous?.kind === "word" && articleBefore.has(previous.text);
  };
  const blocks: BlockRef[] = [];
  for (let index = 0; index < tokens.length; index++) {
    if (!isWord(index, blockWords)) continue;
    let after = index + 1;
    if (isWord(after, numberWords) && (isMark(after + 1, ".:#-") || letter(after + 1))) after++;
    for (let step = 0; step < 3 && isMark(after, "-:#.("); step++) after++;
    let suffix = letter(after) && !subBlock(after) ? after : -1;
    // After "block", h, k and m are usually Roman Urdu for hai, ka and mein: a letter only before a plot number or label.
    if (suffix >= 0 && shorthand(suffix) && (text(suffix) !== "H" && t(suffix)!.raw !== text(suffix) || !named(suffix))) suffix = -1;
    const before = isMark(index - 1, "-") && glued(index - 1) && glued(index) ? index - 2 : index - 1;
    let prefix = before >= 0 && isWord(before) && /^([A-Z])\1?$/.test(text(before)) && !notBlocks.has(text(before))
      && starts(before) && !blocks.some((ref) => ref.to >= before) ? before : -1;
    if (prefix >= 0) {
      const previous = t(prefix - 1);
      // Spelled-out letters (V I P block), "society k block" and "a block near the park" are not blocks.
      if (previous?.kind === "word" && /^[A-Z]$/.test(previous.text)
        || ["K", "M"].includes(text(prefix)) && previous?.kind === "word"
        || text(prefix) === "A" && article(prefix, index)) prefix = -1;
    }
    const pick = prefix >= 0 && suffix >= 0
      ? shorthand(prefix) || named(suffix) && !shorthand(suffix) ? suffix : prefix
      : Math.max(prefix, suffix);
    if (pick < 0) continue;
    blocks.push(pick === suffix ? { letter: text(suffix), from: index, to: suffix } : { letter: text(prefix), from: prefix, to: index });
  }
  const blockLetters = new Set(blocks.map((ref) => isWord(ref.from, blockWords) ? ref.to : ref.from));

  const used = new Set<number>();
  const continuation = (index: number) => glued(index) && isMark(index - 1, "/-.,:") && glued(index - 1) && isNum(index - 2);
  // "60,64,70" lists plots; "12,500", "25,000" and "1,25,000" are amounts.
  const commaChain = (index: number) => {
    const groups = [text(index)];
    let at = index;
    while (isMark(at + 1, ",") && glued(at + 1) && isNum(at + 2) && glued(at + 2)) groups.push(text(at += 2));
    return groups.length > 1 && groups.every((group) => /^[1-9]\d{1,3}$/.test(group))
      && !groups.slice(1).some((group) => group.endsWith("00"))
      && !isWord(at + 1, sizes) && !isWord(at + 1, currency) && !isWord(index - 1, currency);
  };
  // A size, amount, date, time, phone group, year or count. After a plot label fewer words disqualify a number:
  // "plot 114 k samne" and "plot 207 Rs 25,000" still name plots.
  const quantity = (index: number, mode: Mode, range = false): boolean => {
    const value = text(index);
    const next = t(index + 1);
    if (isMark(index + 1, "%")) return true;
    if (next?.joined && next.kind === "word") return true;
    if (next?.joined && glued(index + 2)) {
      const second = text(index + 2);
      if (next.text === "," && isNum(index + 2)) return !commaChain(index);
      if (".:".includes(next.text) && isNum(index + 2)) return true;
      if ("-/".includes(next.text) && isWord(index + 2, sizes)) return true;
      if ("-/".includes(next.text) && isNum(index + 2)) {
        if (Number(value) <= 31 && Number(second) >= 1 && Number(second) <= 12) return true;
        if (isMark(index + 3, "-/") && glued(index + 3) && isNum(index + 4) && glued(index + 4)) return true;
        if (next.text === "-" && (mode === "bare" || value.startsWith("0") || second.length > 5)) return true;
      }
    }
    const word = next?.kind === "word" ? next.text : "";
    if (sizes.has(word) || word === "K" && mode === "bare") return true;
    if (mode === "bare" && currency.has(word)) return true;
    if (times.has(word) || months.has(word) && (mode === "bare" || word !== "MAY" && word !== "MAR")) return true;
    if (mode === "bare" && counts.has(word) && !(range && word === "TAK")) return true;
    if (/^(?:19|20)\d\d$/.test(value) && (mode === "bare" || yearWords.has(word))) return true;
    // Phone, landline and CNIC groups on the same line: 0300 1234567, 042 35123456, 111 384 424. A group that starts
    // with 0 begins a phone number of its own: "plot 064 0300 1234567".
    const group = next?.kind === "num" && !next.line ? next.text : "";
    if (group && (value.startsWith("0") ? !group.startsWith("0") || group.length >= 6
      : !group.startsWith("0") && (group.length >= 6 || mode === "bare" && isNum(index + 2) && !t(index + 2)!.line))) return true;
    // Ranges of sizes or prices: "10 se 12 marla", "40 se 50 lac", "10 ya 12 marla".
    const joiner = rangeWords.has(word) || listWords.has(word) || isMark(index + 1, "-/");
    return joiner && isNum(index + 2) && (isWord(index + 3, sizes) || isMark(index + 3, "-") && isWord(index + 4, sizes));
  };
  const usable = (index: number, mode: Mode, min = 2) =>
    digits(index, min, mode === "bare" ? 4 : 5) && !used.has(index) && !continuation(index) && !quantity(index, mode);
  // "114 aur 116", "114, 116", "114 & 116", "114/116", "60,64,70", and both ends of "114 to 118" or "114 se 118 tak".
  const list = (first: number, mode: Mode) => {
    const numbers = [first];
    for (let at = first; ;) {
      const joiner = at + 1;
      const range = isWord(joiner, rangeWords) || mode === "labeled" && isMark(joiner, "-") && glued(joiner) && glued(joiner + 1);
      if (!range && !isWord(joiner, listWords) && !isMark(joiner, ",&/")) break;
      const chain = isMark(joiner, ",") && glued(joiner) && glued(joiner + 1);
      const next = joiner + 1;
      if (!digits(next, 2, mode === "bare" ? 4 : 5) || used.has(next) || chain && !commaChain(at) || quantity(next, "bare", range)) break;
      numbers.push(next);
      at = next;
    }
    return numbers;
  };
  // A code with the numbers or codes listed after it: "A-114/116", "C-60 aur 64", "A-114, B-117".
  const readSeries = (index: number, labeled: boolean) => {
    const first = readCode(index, labeled);
    if (!first || used.has(first.number)) return null;
    const series = [first];
    for (let at = first.to; ;) {
      const joiner = at + 1;
      if (!isWord(joiner, listWords) && !isMark(joiner, ",&/")) break;
      const next = readCode(joiner + 1, labeled);
      const number = joiner + 1;
      const slash = isMark(joiner, "/") && glued(joiner) && glued(number);
      if (next && !used.has(next.number)) series.push(next);
      else if (digits(number, 2, slash ? 3 : 5) && !used.has(number) && !quantity(number, "bare")) {
        series.push({ plot: `${series[series.length - 1].plot.split("-")[0]}-${text(number)}`, number, to: number });
      } else break;
      at = series[series.length - 1].to;
    }
    for (let at = index; at <= series[series.length - 1].to; at++) used.add(at);
    return series;
  };

  const covered = new Set<number>();
  const found: Found[] = [];
  const possessive = (index: number) => isWord(index - 1, possessives)
    || (isWord(index - 1, plotWords) || isWord(index - 1, houseWords)) && isWord(index - 2, possessives);
  const elsewhere = (end: number) => {
    let at = end + 1;
    for (let step = 0; step < 3 && (isMark(at, ",-(") || isWord(at, placeJoiners)); step++) at++;
    if (t(at)?.paragraph) return false;
    if (isWord(at, otherPlaces)) return true;
    for (let name = at; name < at + 3 && isWord(name) && ![ownNames, connectors, placeWords].some((set) => set.has(text(name))); name++) {
      if (isWord(name + 1, placeWords)) return true;
    }
    return false;
  };
  const take = (plot: string, at: number, number: number, tier: number, own: boolean, spans: [number, number][]) => {
    for (const [from, to] of spans) for (let index = from; index <= to; index++) covered.add(index);
    if (!elsewhere(Math.max(...spans.map(([, to]) => to)))) found.push({ plot, at, number, tier, own });
  };

  // Plot, house and house-number labels: "plot no. 114", "house 114", "H.No 114", "ghar no 114", "114 number plot".
  const labelAt = (index: number) => {
    if (isWord(index, plotWords)) return text(index) !== "HOUSE" || !isWord(index - 1, facilities);
    if (isWord(index) && text(index) === "H" && !blockLetters.has(index)) {
      return isMark(index + 1, ".#") && glued(index + 1) || isWord(index + 1, numberWords);
    }
    return isWord(index, houseWords) && (isWord(index + 1, numberWords) || isMark(index + 1, "#"));
  };
  const groups: Group[] = [];
  for (let index = 0; index < tokens.length; index++) {
    if (used.has(index)) continue;
    if (labelAt(index)) {
      let value = index + 1;
      let strong = false;
      const skipMarks = () => {
        for (let step = 0; step < 3 && isMark(value, ".#:-"); step++, value++) if (text(value) === "#") strong = true;
      };
      skipMarks();
      if (isWord(value, numberWords)) {
        value++;
        strong = true;
      }
      // "my plot is 114" and "plot number is 114" read the number as strictly as an unlabeled one.
      const verb = isWord(value) && text(value) === "IS";
      if (verb) value++;
      skipMarks();
      const series = readSeries(value, true);
      if (series) {
        const own = possessive(index);
        for (const code of series) take(code.plot, index, code.number, 1, own, [[index, code.to]]);
      } else {
        const mode: Mode = verb ? "bare" : "labeled";
        // A single digit counts only as "plot no 5" or "house # 5".
        if (usable(value, mode, strong ? 1 : 2)) groups.push({ label: index, numbers: list(value, mode), tail: -1 });
      }
    } else if (digits(index, 2, 5) && isWord(index + 1, numberWords) && !quantity(index, "labeled")
      && (isWord(index + 2, plotWords) || isWord(index + 2, connectors) && isWord(index + 3, plotWords))) {
      groups.push({ label: index, numbers: [index], tail: isWord(index + 2, plotWords) ? index + 2 : index + 3 });
    }
  }

  // The block after the numbers, past connectors, "hai", "jo", "dono" and a street: "plot 114 in block C",
  // "House 114, Street 5, Block A". A negated block is skipped: "plot 302, block C nahi, block D".
  const negated = (ref: BlockRef) => isWord(ref.to + 1, negations) || isMark(ref.to + 1, ",") && isWord(ref.to + 2, negations);
  const streetEnd = (at: number) => {
    if (!isWord(at, streetWords)) return at;
    let end = at + 1;
    if (isWord(end, numberWords)) end++;
    for (let step = 0; step < 2 && isMark(end, "#.:"); step++) end++;
    if (!digits(end, 1, 3)) return at;
    return isMark(end + 1, ",") ? end + 2 : end + 1;
  };
  const trailing = (from: number): { ref: BlockRef; cost: number } | null => {
    let cost = 0;
    for (let at = from + 1, steps = 0; t(at) && steps < 6; steps++) {
      if (t(at)!.paragraph) return null;
      if (t(at)!.line) cost++;
      const ref = blocks.find((candidate) => candidate.from === at);
      if (ref) return negated(ref) ? trailing(ref.to + (isMark(ref.to + 1, ",") ? 2 : 1)) : { ref, cost };
      const street = streetEnd(at);
      if (street > at) {
        cost += street - at;
        at = street;
        continue;
      }
      if (![connectors, trailingWords, nearWords].some((set) => isWord(at, set)) && !isMark(at, ",(:-")) return null;
      cost++;
      at++;
    }
    return null;
  };
  const boundary = (index: number) => {
    if (!isMark(index, ".?!;")) return false;
    if (text(index) !== ".") return true;
    return !isWord(index - 1, abbreviations) && !(isNum(index - 1) && glued(index) && isNum(index + 1) && glued(index + 1));
  };
  const separated = (from: number, to: number) => {
    if (tokens.slice(from + 1, to + 1).some((token) => token.reply)) return true;
    if (tokens.slice(from + 1, to).every((token) => token.kind === "mark")) return false;
    for (let index = from + 1; index <= to; index++) if (t(index)!.paragraph || index < to && boundary(index)) return true;
    return false;
  };
  // The nearest block before the label in the same sentence: "Block C ka plot 114", "Block: C\nPlot No: 114".
  const leading = (label: number): { ref: BlockRef; cost: number } | null => {
    let ref: BlockRef | undefined;
    for (const candidate of blocks) if (candidate.to < label) ref = candidate;
    if (!ref || label - ref.to > 25 || separated(ref.to, label)) return null;
    let cost = label - ref.to - 1;
    for (let index = ref.to + 1; index <= label; index++) if (t(index)!.line) cost++;
    return { ref, cost };
  };
  const pair = (label: number, numbers: number[], ref: BlockRef) => {
    const own = possessive(label);
    for (const number of numbers) {
      if (used.has(number)) continue;
      used.add(number);
      const at = Math.min(label, number);
      take(`${ref.letter}-${text(number)}`, at, number, 1, own, [[ref.from, ref.to], [at, number]]);
    }
  };

  // Each labeled number takes the closer of the block before it and the block after it; a tie goes to the block
  // before, so "Block C plot 60, Block D plot 302" reads C-60 and D-302.
  const trailers = new Set<BlockRef>();
  const loose: number[] = [];
  const resolved = groups.map((group) => {
    const after = trailing(group.tail >= 0 ? group.tail : group.numbers[group.numbers.length - 1]);
    const before = leading(group.label);
    if (after && (!before || after.cost < before.cost)) {
      trailers.add(after.ref);
      return { ref: after.ref, trailing: true };
    }
    return before ? { ref: before.ref, trailing: false } : null;
  });
  // "plot 60 aur plot 64, dono block C mein": a labeled number listed before another one shares its block.
  for (let index = groups.length - 2; index >= 0; index--) {
    const last = groups[index].numbers[groups[index].numbers.length - 1];
    const next = resolved[index + 1];
    if (!resolved[index] && next && groups[index + 1].label === last + 2 && (isWord(last + 1, listWords) || isMark(last + 1, ",&"))) {
      resolved[index] = { ref: next.ref, trailing: false };
    }
  }
  groups.forEach((group, index) => {
    const choice = resolved[index];
    if (!choice) {
      loose.push(...group.numbers);
      return;
    }
    pair(group.label, group.numbers, choice.ref);
    // "plot 64 C block aur 302 D block", "plot 114 block C aur 116".
    let ref = choice.ref;
    for (let end = ref.to; choice.trailing && isWord(end + 1, listWords) && usable(end + 2, "bare");) {
      const own = trailing(end + 2);
      if (own) trailers.add(own.ref);
      ref = own?.ref ?? ref;
      pair(end + 2, [end + 2], ref);
      end = own ? own.ref.to : end + 2;
    }
  });

  // Numbers beside a block: "block C 114", "C block no. 114", "217 block A number plot".
  // A block that already belongs to a plot does not take another one: "Plot 207 block A # 4455".
  for (const ref of blocks) {
    if (trailers.has(ref)) continue;
    const number = ref.from - 1;
    const marker = ref.to + 1;
    const label = marker + (isMark(marker + 1, ".") ? 2 : 1);
    if (usable(number, "labeled") && !t(ref.from)?.line && isWord(marker, numberWords) && isWord(label, plotWords)) {
      pair(number, [number], ref);
      continue;
    }
    let value = ref.to + 1;
    let wrapped = false;
    if (isWord(value, numberWords)) {
      value++;
      for (let step = 0; step < 2 && isMark(value, ".#:"); step++) value++;
      wrapped = true;
    } else if (isWord(value, words("KA KI KE MEIN ME MAIN"))) {
      value++;
    } else {
      for (let step = 0; step < 2 && isMark(value, "#:,"); step++) value++;
    }
    // "Block C No.\n114" is one sentence split after "No."; otherwise a line break ends the block's reach.
    if (!wrapped && tokens.slice(ref.to + 1, value + 1).some((token) => token.line)) continue;
    if (usable(value, "bare")) pair(ref.from, list(value, "bare"), ref);
  }

  // Codes anywhere: A-114, 114-A, B117, C/114. Codes after an ID word are references, and two-letter codes such as
  // RC-4455 or PK-789 come after the plots named with a label or block.
  const codeWord = (index: number) => {
    let at = index - 1;
    for (let step = 0; step < 2 && (isMark(at, ":#.-") || isWord(at, numberWords)); step++) at--;
    return isWord(at, codeWords);
  };
  for (let index = 0; index < tokens.length; index++) {
    if (used.has(index) || !starts(index) || codeWord(index)) continue;
    const series = readSeries(index, false);
    if (!series) continue;
    const own = possessive(index);
    for (const code of series) take(code.plot, Math.min(index, code.number), code.number, /^[A-Z]{2}-/.test(code.plot) ? 2 : 1, own, [[index, code.to]]);
  }

  // For plotMentions: numbers no block or code claims, and codes written loosely ("C 114", "114A", "A-7").
  const free = tokens.flatMap((token, index) => isNum(index) && !used.has(index) && !continuation(index)
    && (digits(index, 2, 5) && !quantity(index, "bare") || loose.includes(index)) ? [token.text] : []);
  const looseCodes = tokens.flatMap((_, index) => {
    const code = !used.has(index) && starts(index) ? readCode(index, true) : null;
    return code ? [code.plot] : [];
  });
  found.sort((left, right) => left.tier - right.tier || left.at - right.at);
  return { tokens, blocks, found, loose, free, looseCodes, covered };
}

const plotKey = (value: string) => normalizePlot(value).replace(/^([A-Z]{1,2})-0+(?=\d)/, "$1-");
// The register writes C-060; senders often write C-60. Compare plots without leading zeros.
export const samePlot = (left: string, right: string) => plotKey(left) === plotKey(right);
export const uniquePlots = (plots: string[]) => plots.filter((plot, index) => plots.findIndex((other) => samePlot(other, plot)) === index);

export function findPlotNumbers(source: string): string[] {
  return uniquePlots(scanPlots(source).found.map(({ plot }) => plot));
}

export const findBlockLetters = (source: string) => scanPlots(source).blocks.map(({ letter }) => letter);

// Plots with the offset of their number in normalizeText(source), and whether the sender calls the plot their own.
export function locatePlots(source: string) {
  const { tokens, found } = scanPlots(source);
  const plots = found.filter(({ plot }, index) => found.findIndex((other) => samePlot(other.plot, plot)) === index);
  return { text: normalizeText(source), plots: plots.map(({ plot, number, own }) => ({ plot, at: tokens[number].start, own })) };
}

// The plots of the latest message part. A follow-up reply that gives only a block or only a plot number completes
// the message it answers: "plot 133 ki light" + "Block A", "Block A ki light" + "plot 133", "plot A-133" +
// "Correction: plot 112", "block C plot 114" + "sorry, block D".
const correction = /\b(?:sorry|correction|actually|nahi|nahin|galti|ghalat)\b|معذرت|غلطی|نہیں/i;
export function latestPlots(source: string): string[] {
  const parts = source.split(followUp).map((part) => {
    const scan = scanPlots(part);
    return {
      plots: uniquePlots(scan.found.map(({ plot }) => plot)),
      loose: scan.loose.map((index) => scan.tokens[index].text),
      blocks: [...new Set(scan.blocks.map(({ letter }) => letter))],
      corrected: correction.test(normalizeText(part)),
    };
  });
  const reply = parts[parts.length - 1];
  const earlier = parts.slice(0, -1);
  if (earlier.length && !reply.plots.length) {
    const plots = uniquePlots(earlier.flatMap((part) => part.plots));
    const loose = earlier.flatMap((part) => part.loose);
    const letters = [...new Set(earlier.flatMap((part) => [...part.blocks, ...part.plots.map((plot) => plot.split("-")[0])]))];
    if (reply.loose.length && !reply.blocks.length && letters.length === 1) {
      return uniquePlots(reply.loose.map((number) => `${letters[0]}-${number}`));
    }
    if (reply.blocks.length === 1 && !reply.loose.length) {
      if (loose.length && !plots.length) return uniquePlots(loose.map((number) => `${reply.blocks[0]}-${number}`));
      if (plots.length === 1 && reply.corrected) return [`${reply.blocks[0]}-${plots[0].split("-")[1]}`];
    }
  }
  return [...parts].reverse().find((part) => part.plots.length)?.plots ?? [];
}

// Whether a plot is named in the text, even when its block and number are written apart: "plot 114 hai block C",
// "C 114", "114A", or a follow-up reply that gives the block. Used to check plots proposed by the model or a search.
export function plotMentions(source: string): (plot: string) => boolean {
  const parts = source.split(followUp).map(scanPlots);
  const known = new Set<string>();
  const letters = new Set<string>();
  const numbers = new Set<string>();
  parts.forEach((part, index) => {
    for (const { plot } of part.found) {
      known.add(plotKey(plot));
      letters.add(plot.split("-")[0]);
    }
    for (const plot of part.looseCodes) known.add(plotKey(plot));
    for (const { letter } of part.blocks) letters.add(letter);
    for (const number of part.free) numbers.add(number.replace(/^0+(?=\d)/, ""));
    // A reply that names a block can move a plot named earlier: "block C plot 114" + "sorry, block D".
    if (index) {
      for (const { letter } of part.blocks) {
        for (const { plot } of parts.slice(0, index).flatMap((earlier) => earlier.found)) known.add(plotKey(`${letter}-${plot.split("-")[1]}`));
      }
    }
  });
  return (plot) => {
    const wanted = canonicalPlotNumber(plot);
    if (!wanted) return false;
    const key = plotKey(wanted);
    const [letter, number] = key.split("-");
    return known.has(key) || letters.has(letter) && numbers.has(number);
  };
}
export const mentionsPlot = (source: string, plot: string) => plotMentions(source)(plot);

export function canonicalPlotNumber(value: string): string | null {
  const tokens = tokenize(value);
  const lettersOf = (token?: Token) => token?.kind === "word" && /^[A-Z]{1,2}$/.test(token.text) ? token.text : null;
  const numberOf = (token: Token | undefined, single: boolean) => token?.kind === "num" && token.text.length <= 5
    && /[1-9]/.test(token.text) && (single || token.text.length > 1) ? token.text : null;
  // A spaced form must not read as "no 112", "11 am", "10 K" or "ka 114".
  const spacedLetters = (letters: string) => !notBlocks.has(letters) && !sizes.has(letters) && letters !== "K";
  const [first, second, third] = tokens;
  if (tokens.length === 2) {
    const [before, after] = [lettersOf(first), lettersOf(second)];
    const number = numberOf(second, second.joined);
    if (before && number) return (second.joined ? !notCodeLetters.has(before) : spacedLetters(before)) ? `${before}-${number}` : null;
    if (after && numberOf(first, false)) return spacedLetters(after) ? `${after}-${first.text}` : null;
  }
  if (tokens.length === 3 && second.kind === "mark" && "-/".includes(second.text)) {
    const [before, after] = [lettersOf(first), lettersOf(third)];
    if (before && numberOf(third, true)) return notCodeLetters.has(before) ? null : `${before}-${third.text}`;
    if (after && numberOf(first, false)) return spacedLetters(after) ? `${after}-${first.text}` : null;
  }
  // A described value such as "block C ka plot 114" counts only when it names one plot and nothing else.
  const { tokens: scanned, found, covered } = scanPlots(value);
  const plots = new Set(found.map(({ plot }) => plot));
  const filler = (token: Token) => token.kind === "mark"
    || [connectors, numberWords, plotWords, blockWords, fillers].some((set) => set.has(token.text));
  return plots.size === 1 && scanned.every((token, index) => covered.has(index) || filler(token)) ? [...plots][0] : null;
}

export const normalizePlot = (value: string) =>
  canonicalPlotNumber(value) ?? normalizeText(value).toUpperCase().replace(/\s+/g, "");

export const formatMoney = (value: number) => new Intl.NumberFormat("en-PK").format(value);
