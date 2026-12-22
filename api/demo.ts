import { emptyFields, findBlockLetters, findPlotNumbers, recordTitles, type Channel, type Department, type RecordInput, type Suggestion } from "../shared/domain";

export const sampleMessages: { slug: string; title: string; sender: string; channel: Channel; text: string; attachment?: string }[] = [
  {
    slug: "booking", title: "Booking request for A-118", sender: "Imran · Rehmat Estate", channel: "WhatsApp",
    text: "AoA sir. Plot A-118 5 marla book kar dein. Client: Usman Tariq 0321-4455667. Price 44 lac, token 3 lac cash. 3 saal ki installments. Rehmat Estate - Imran",
  },
  {
    slug: "receipt", title: "Deposit slip for A-207", sender: "Farah Malik", channel: "Image", attachment: "deposit-slip.png",
    text: "BANK DEPOSIT SLIP. Plot A-207. Depositor: Farah Malik. Amount PKR 125,000. Paid on 2026-12-17 via bank transfer. Reference ET-741629.",
  },
  {
    slug: "complaint", title: "Late fee and street light", sender: "Nadia Khan", channel: "WhatsApp",
    text: "Salam, plot A-133. Maine 5 Dec ko installment jama karwa di thi phir bhi late fee lagi hai. Aur gali ki street light 1 hafte se band hai.",
  },
  {
    slug: "voice", title: "Plot enquiry in Block D", sender: "Sales desk relay", channel: "Voice note", attachment: "block-d-enquiry.mp3",
    text: "Unhein Block C mein... nahi nahi, Block D mein 10 marla chahiye, budget 75 se 80 lac.",
  },
  {
    slug: "recovery", title: "Payment promise for B-117", sender: "Recovery field team", channel: "WhatsApp",
    text: "B-117 owner Zubair Ahmed, 3 installments due. 25 Dec tak 1 lakh dene ka wada kiya hai, baqi January mein.",
  },
  {
    slug: "lead", title: "5 marla enquiry from Ahmed", sender: "Ahmed Raza", channel: "WhatsApp",
    text: "Hi, saw your ad for 5 marla plots. Budget around 40 lakh. Please call 0312-9988776. - Ahmed Raza",
  },
  {
    slug: "transfer", title: "Transfer appointment for B-208", sender: "Sara Qureshi", channel: "Email",
    text: "Please schedule a file transfer appointment for plot B-208 on 29 Dec. Owner: Sara Qureshi. Phone: 0300-7654321.",
  },
  {
    slug: "sms", title: "Bank credit for C-064", sender: "Bank notification", channel: "Bank SMS",
    text: "PKR 75,000 credited by bank transfer for plot C-064 on 2026-12-18. Ref ET-410217.",
  },
];

const currency = "(?:pkr\\s*|rs\\.?\\s*)?";
const money = "(\\d[\\d,]*(?:\\.\\d+)?)\\s*(crore|cr\\b|lakhs?|lacs?|k\\b|thousand)?";
const months = "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
const datePattern = new RegExp(`\\b(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\s+(?:${months})(?:\\s+\\d{4})?)\\b`, "i");
const amountValue = (value?: string, unit?: string) => {
  if (!value) return null;
  const scale = /^(crore|cr)$/i.test(unit ?? "") ? 10_000_000
    : /^la/i.test(unit ?? "") ? 100_000 : /^(k|thousand)$/i.test(unit ?? "") ? 1000 : 1;
  const result = Math.round(Number(value.replaceAll(",", "")) * scale);
  return Number.isSafeInteger(result) && result > 0 && result <= 10_000_000_000 ? result : null;
};

function matchingAmount(text: string, label: string) {
  const match = [...text.matchAll(new RegExp(`(?:${label})[\\s:]*${currency}${money}`, "gi"))].at(-1);
  return amountValue(match?.[1], match?.[2]);
}

// "available" and its common misspellings, Roman Urdu (khali, dastiyab, milega) and Urdu script.
const availabilityWords = /\b(?:avail|aval)\w*|\b(?:khaa?li|vacant|dastiy?aa?b|milega|milay\s*ga|mil\s+(?:sakta|skta|sakti|jaye|jae|jayega|jaega)|still\s+(?:there|open))\b|دستیاب|خالی|ملے\s*گا|مل\s*(?:سکتا|سکتی|جائے)/iu;
export const isPlotAvailabilityEnquiry = (text: string) => availabilityWords.test(text) && findPlotNumbers(text).length > 0;
export const findAvailabilityPlots = (text: string) => findPlotNumbers(
  text.replace(/(\bno\.)\s*\r?\n/gi, "$1 ").split(/(?<=[?!;])\s+|\r?\n/)
    .filter((line) => availabilityWords.test(line)).join("\n\n"),
);

const serviceWords = /\b(?:street\s*lights?|sewer(?:age)?|water supply|garbage|complaint|road damage|potholes?|gas\s+(?:supply|nahi|nahin|nhi|band|out|off|pressure)|(?:no|low)\s+gas)\b/i;

export function analyzeDemo(text: string): Suggestion {
  const common = emptyFields();
  const phone = [...text.matchAll(/(?:\+92[\s-]?3|\b03)\d{2}[\s-]?\d{7}\b/g)].at(-1)?.[0];
  const name = text.match(/(?:client|owner|depositor|customer|name)\s*:\s*([\p{L}][\p{L} .'-]{1,80}?)(?=\s*[(,;:\n]|\s+\+?\d|\.\s|\s*$)/iu)
    ?? text.match(/\bowner\s+([\p{L}][\p{L} '-]{1,80}?)(?=[,.;\n]|\s*$)/iu)
    ?? text.match(/\s-\s+([\p{L}]+(?: +[\p{L}]+){1,4})\s*$/u);
  const latestPlots = text.split(/\nFollow-up reply:\s*/).reverse().map((part) => findPlotNumbers(part)).find((plots) => plots.length) ?? [];
  common.plot = latestPlots[0] ?? null;
  common.phone = phone ?? null;
  common.customer = name?.[1]?.trim().replace(/\.$/, "") ?? null;
  common.date = [...text.matchAll(new RegExp(datePattern.source, "gi"))].at(-1)?.[1] ?? null;
  common.size = text.match(/\b(\d+(?:\.\d+)?\s*(?:marla|kanal))\b/i)?.[1]?.toLowerCase() ?? null;

  const records: RecordInput[] = [];
  const add = (department: Department, fields: Partial<typeof common> = {}, title = recordTitles[department]) =>
    records.push({ department, title, fields: { ...common, ...fields } });

  if (/\b(book\s+(?:kar|karein|this|a|plot)|book(?:ing)?\s+request|reserve|token)\b/i.test(text)) {
    const dealer = text.match(/\b(Rehmat Estate|Maple Properties|Blue Gate Real Estate)(?:\s*-\s*([\p{L} -]{1,35}))?/iu);
    const priceConflict = new RegExp(`\\bprice\\s*[: ]*${currency}${money}\\s+(?:or|ya)\\s+${currency}${money}`, "i").test(text);
    add("sales", {
      price: priceConflict ? null : matchingAmount(text, "price|sale price|total"),
      amount: matchingAmount(text, "token|deposit"),
      method: /\bcash\b/i.test(text) ? "Cash" : /\bbank transfer\b/i.test(text) ? "Bank transfer" : null,
      term: text.match(/\b(\d+\s*(?:saal|years?|months?|mahine)(?:\s+ki)?(?:\s+installments?)?)/i)?.[1] ?? null,
      dealer: dealer ? [dealer[1], dealer[2]?.trim()].filter(Boolean).join(" - ") : text.match(/\bdealer:\s*([^,.\n]{2,100})/i)?.[1]?.trim() ?? null,
    });
  }

  const isPromise = /\b(wada|waada|w[a]?ada|promise[ds]?|overdue|installments?\s+due|will\s+pay|outstanding)\b/i.test(text);
  const lateFee = /\b(late fees?|late charges?|late surcharge)\b/i.test(text);
  if (lateFee || /\b(jama|deposit slip|deposit(?:ed)?|receipt|credited|payment sent|paid|bank transfer)\b/i.test(text) && !isPromise && !records.some((record) => record.department === "sales")) {
    add("finance", {
      amount: matchingAmount(text, "amount|paid|credited|(?:pkr|rs\\.?)"),
      reference: text.match(/\b(?:ref(?:erence)?|trx|transaction(?: id)?)\s*[:#]?\s*([a-z\d-]{4,40})\b/i)?.[1] ?? null,
      method: /\bbank transfer\b/i.test(text) ? "Bank transfer" : /\bcash\b/i.test(text) ? "Cash" : null,
      details: lateFee ? "Sender reports paying the installment and disputes the late fee." : "Reconcile the reported payment against the plot ledger.",
    });
  }

  const enquiryPlots = findAvailabilityPlots(text);
  const serviceDetails = text.split(/[.!?\n]|\s+(?:aur|and)\s+/i).find((part) => serviceWords.test(part))?.trim();
  if (serviceDetails) {
    add("service", {
      plot: enquiryPlots.length ? findPlotNumbers(serviceDetails)[0] ?? null : common.plot,
      details: serviceDetails.slice(0, 1400),
    });
  }

  if (isPromise) {
    const amount = text.match(/\b(?:promise[ds]?\s+(?:to\s+pay\s+)?|will\s+pay\s+)(?:PKR\s*)?(\d[\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|k\b|crore)?/i)
      ?? text.match(/\b(\d[\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|k\b|crore)\s+(?:dene|pay)/i);
    const details = text.match(/\b(?:baqi|remaining|balance)\b[^.\n]*/i)?.[0];
    add("recovery", {
      count: Number(text.match(/\b(\d{1,4})\s+installments?\s+due/i)?.[1]) || null,
      amount: amountValue(amount?.[1], amount?.[2]),
      details: details ? details.slice(0, 1400) : null,
    });
  }

  if (/\b(file transfer|transfer (?:my |the |a )?file|possession|handover|intiqal)\b/i.test(text)) {
    add("transfer", { details: /\b(possession|handover)\b/i.test(text) ? "Possession or handover request." : "File transfer request." });
  }

  const availability = enquiryPlots.length > 0 || !records.length && isPlotAvailabilityEnquiry(text);
  if (availability || !records.length && /\b(saw your ad|budget|chahiye|looking for|interested|enquir(?:y|e)|inquir(?:y|e)|please call)\b/i.test(text)) {
    const range = text.match(new RegExp(`(?:budget|between)\\s*[: ]*${currency}${money}\\s*(?:se|to|and|[-–])\\s*${currency}${money}`, "i"));
    const blocks = findBlockLetters(text);
    const budget = matchingAmount(text, "budget\\s*(?:around|about|is|of)?");
    const block = blocks.at(-1) ?? null;
    const corrected = new Set(blocks).size > 1 && /\b(nahi|nahin|actually|sorry|correction)\b/i.test(text);
    const contactLine = availability && phone
      ? text.split(/\r?\n/).map((line) => line.trim())
        .find((line) => line.startsWith(`${phone} `) || line.endsWith(` ${phone}`))
      : undefined;
    const contactName = phone && contactLine?.replace(phone, "").split(/\s+(?:aur|and)\s+/i, 1)[0].trim()
      .match(/^[\p{L}'’-]+(?:[ \t]+[\p{L}'’-]+){1,4}$/u)?.[0];
    // One record per plot when an enquiry asks about several ("block C plot 114 aur 116 available hain?").
    const plots = availability && enquiryPlots.length && records.length ? enquiryPlots
      : availability && latestPlots.length ? latestPlots : [common.plot];
    // Plots fix their own blocks, so only a plotless enquiry with two different blocks is ambiguous.
    const conflicting = new Set(blocks).size > 1 && !corrected && plots.some((plot) => !plot);
    for (const plot of plots.slice(0, 6 - records.length)) {
      add("marketing", {
        plot,
        customer: common.customer ?? contactName ?? null,
        block: conflicting ? null : block,
        budgetMin: range ? amountValue(range[1], range[2] ?? range[4]) : null,
        budgetMax: range ? amountValue(range[3], range[4] ?? range[2]) : budget,
        details: availability ? "Sender asks whether this plot is available."
          : corrected ? "Sender corrected the requested block in the message." : null,
      }, availability ? "Plot availability enquiry" : undefined);
    }
    if (conflicting) {
      return { records, questions: ["Which block should we use for this enquiry?"] };
    }
  }

  return {
    records,
    questions: records.length ? [] : ["What would you like us to help with? Please include the plot number if this is about an existing plot."],
  };
}
