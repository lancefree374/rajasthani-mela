import fs from "node:fs/promises";
import path from "node:path";
import { EVENT_DATES } from "@/lib/event-config";

export type PrintableTicketKind = "guest" | "counter_sale" | "member_named" | "member_generic";

export interface TicketTemplate {
  kind: PrintableTicketKind;
  date: string;
  day: number;
  file: string;
  capacity: number;
}

const DAY_ORDINALS = ["24th", "25th", "26th", "27th", "28th", "29th", "30th", "31st"];

// These replacement artworks supersede the older dated counter-sale templates.
// The source workbook allocation remains at 4,000 tickets for each date.
const COUNTER_SALE_REPLACEMENTS: Record<number, { artwork: string; sourcePattern: RegExp }> = {
  3: { artwork: "26th counter  sale.pdf", sourcePattern: /^26th counter sale entry ticket, 4000 pc\.pdf$/i },
  4: { artwork: "27th counter sale.pdf", sourcePattern: /^27th counter sale entry ticket, 4000 pc\.pdf$/i },
  6: { artwork: "29th counter sale.pdf", sourcePattern: /^29th counter sale entry ticket, 4000pc\.pdf$/i },
};

// Measured from the blank white QR panels in the supplied 768 x 1152 point artwork.
// Values are panel bounds in PDF raster coordinates from the top of each page.
const QR_PANEL_BY_DAY: Array<[number, number, number, number]> = [
  [225, 480, 576, 668],
  [205, 504, 561, 692],
  [205, 493, 561, 681],
  [230, 502, 552, 687],
  [224, 492, 552, 685],
  [220, 504, 548, 690],
  [220, 504, 548, 690],
  [220, 504, 548, 690],
];

const cachedTemplates: { value?: Promise<TicketTemplate[]> } = {};

function classify(filename: string): PrintableTicketKind | undefined {
  const name = filename.toLowerCase();
  if (!name.includes("ticket")) return undefined;
  if (name.includes("guest")) return "guest";
  if (name.includes("counter sale") || name.includes("cunter sale")) return "counter_sale";
  if (name.includes("member")) return /name\s*[-:]\s*\d+/i.test(filename) ? "member_named" : "member_generic";
  return undefined;
}

function quantity(filename: string, kind: PrintableTicketKind): number {
  if (kind === "member_named") {
    const value = filename.match(/,\s*name\s*[-:]\s*(\d+)/i)?.[1];
    return Number(value);
  }
  if (kind === "member_generic") {
    const value = filename.match(/no\s*name\s*[-:]\s*(\d+)/i)?.[1];
    return Number(value);
  }
  if (kind === "guest") {
    const value = filename.match(/(?:quan\s*[-:]\s*)(\d+)/i)?.[1] ?? filename.match(/(\d{3,5})\s*pc/i)?.[1];
    return Number(value);
  }
  return Number(filename.match(/(\d{3,5})\s*pc/i)?.[1]);
}

async function readTemplates(): Promise<TicketTemplate[]> {
  const files = await fs.readdir(path.join(process.cwd(), "public"));
  const templates: TicketTemplate[] = [];
  for (const file of files) {
    if (!file.toLowerCase().endsWith(".pdf") || /\s\(\d+\)\.pdf$/i.test(file)) continue;
    const dayIndex = DAY_ORDINALS.findIndex((ordinal) => file.toLowerCase().startsWith(ordinal));
    const kind = classify(file);
    if (dayIndex < 0 || !kind) continue;
    const replacement = kind === "counter_sale" ? COUNTER_SALE_REPLACEMENTS[dayIndex + 1] : undefined;
    if (replacement) {
      if (replacement.sourcePattern.test(file)) {
        const capacity = quantity(file, kind);
        if (!Number.isInteger(capacity) || capacity < 1) throw new Error(`Could not read the print count from ${file}.`);
        templates.push({ kind, date: EVENT_DATES[dayIndex], day: dayIndex + 1, file: replacement.artwork, capacity });
      }
      continue;
    }
    if (kind === "member_named") {
      const namedCapacity = Number(file.match(/,\s*name\s*[-:]\s*(\d+)/i)?.[1]);
      const genericCapacity = Number(file.match(/no\s*name\s*[-:]\s*(\d+)/i)?.[1]);
      if (!Number.isInteger(namedCapacity) || !Number.isInteger(genericCapacity)) {
        throw new Error(`Could not read both Member print counts from ${file}.`);
      }
      templates.push({ kind: "member_named", date: EVENT_DATES[dayIndex], day: dayIndex + 1, file, capacity: namedCapacity });
      templates.push({ kind: "member_generic", date: EVENT_DATES[dayIndex], day: dayIndex + 1, file, capacity: genericCapacity });
      continue;
    }
    const capacity = quantity(file, kind);
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error(`Could not read the print count from ${file}.`);
    templates.push({ kind, date: EVENT_DATES[dayIndex], day: dayIndex + 1, file, capacity });
  }

  for (let day = 1; day <= 8; day += 1) {
    for (const kind of ["guest", "counter_sale", "member_named", "member_generic"] as const) {
      const matches = templates.filter((template) => template.day === day && template.kind === kind);
      if (matches.length !== 1) throw new Error(`Expected one ${kind} PDF template for event day ${day}; found ${matches.length}.`);
    }
  }
  return templates.sort((a, b) => a.day - b.day || a.kind.localeCompare(b.kind));
}

export function getTicketTemplates(): Promise<TicketTemplate[]> {
  cachedTemplates.value ??= readTemplates().catch((error) => {
    cachedTemplates.value = undefined;
    throw error;
  });
  return cachedTemplates.value;
}

export function qrPanelForDay(day: number) {
  const [left, top, right, bottom] = QR_PANEL_BY_DAY[day - 1] ?? [];
  if (![left, top, right, bottom].every(Number.isFinite)) throw new Error("Unsupported ticket template day.");
  return { centerX: (left + right) / 2, centerYFromTop: (top + bottom) / 2, width: right - left, height: bottom - top };
}
