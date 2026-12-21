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

const plotText = (value: string) => value.toUpperCase().replace(/[\u2010-\u2014\u2212]/g, "-");
const blockLabel = String.raw`BLOCK\s*[:#]?\s*([A-Z]{1,2})`;
const plotNumberLabel = String.raw`PLOT\s*(?:(?:NO\.?|NUMBER)\s*)?[:#]?\s*(\d{2,5})`;
const plotLabelSeparator = String.raw`[\s,;:/-]+`;
const describedPlot = String.raw`(?:${blockLabel}${plotLabelSeparator}${plotNumberLabel}|${plotNumberLabel}${plotLabelSeparator}(?:IN\s+)?${blockLabel})`;
const exactDescribedPlot = new RegExp(`^${describedPlot}$`);
const mentionedDescribedPlot = new RegExp(String.raw`\b${describedPlot}(?![\w-])`, "g");

function describedPlotNumber(match: RegExpMatchArray): string {
  const [, firstBlock, lastNumber, firstNumber, lastBlock] = match;
  return `${firstBlock ?? lastBlock}-${lastNumber ?? firstNumber}`;
}

export function canonicalPlotNumber(value: string): string | null {
  const text = plotText(value).trim();
  const described = exactDescribedPlot.exec(text);
  if (described) return describedPlotNumber(described);
  const compact = text.replace(/\s+/g, "");
  const blockFirst = /^([A-Z]{1,2})-?(\d{2,5})$/.exec(compact);
  if (blockFirst) return `${blockFirst[1]}-${blockFirst[2]}`;
  const numberFirst = /^(\d{2,5})-([A-Z]{1,2})$/.exec(compact);
  return numberFirst ? `${numberFirst[2]}-${numberFirst[1]}` : null;
}

export const normalizePlot = (value: string) =>
  canonicalPlotNumber(value) ?? plotText(value).replace(/\s+/g, "");

export function findPlotNumbers(source: string): string[] {
  const text = plotText(source);
  const described = Array.from(text.matchAll(mentionedDescribedPlot), describedPlotNumber);
  const labeled = Array.from(text.matchAll(/\bPLOT\s*(?:(?:NO\.?|NUMBER)\s*)?[:#]?\s*\b([A-Z]{1,2}\s*-?\s*\d{2,5}|\d{2,5}\s*-\s*[A-Z]{1,2})(?![\w-])/g), (match) => match[1]);
  const standalone = text.match(/(?<![\w-])(?:[A-Z]{1,2}(?:\s*-\s*)?\d{2,5}|\d{2,5}\s*-\s*[A-Z]{1,2})(?![\w-])/g) ?? [];
  return [...new Set([...described, ...labeled.map(normalizePlot), ...standalone.map(normalizePlot)])];
}

export const formatMoney = (value: number) => new Intl.NumberFormat("en-PK").format(value);
