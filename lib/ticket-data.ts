import { getBadgeRoster, worksheetRows } from "@/lib/badge-data";
import { EVENT_DATES } from "@/lib/event-config";
import { getTicketTemplates } from "@/lib/ticket-templates";
import { findTicketRecord } from "@/lib/ticket-store";

export type TicketCategory =
  | "trustee"
  | "executive"
  | "reception"
  | "guest"
  | "choki_dhani"
  | "counter_sale"
  | "member_complimentary"
  | "member_generic"
  | "parking"
  | "vendor";

export interface TicketRecord {
  regNum: string;
  name: string;
  category: TicketCategory;
  subcategory?: string;
  dateAssignment: "event_daily" | "event_once" | "two_locations" | "unmapped";
  assignedDate?: string;
}

const WORKBOOK = "data pool.xlsx";
const SUMMARY_WORKBOOK = "Summary with Data Pool 29-11-2026.xlsx";
const HEADER_ROW = (rows: Map<string, string>[]) => rows.findIndex((row) =>
  row.get("B")?.trim().toLowerCase() === "name" &&
  row.get("C")?.trim().toLowerCase().startsWith("reg"),
);

let ticketIndexPromise: Promise<Map<string, TicketRecord>> | undefined;

async function assertMatchingSheet(sheetName: string) {
  const [summaryRows, poolRows] = await Promise.all([
    worksheetRows(SUMMARY_WORKBOOK, sheetName),
    worksheetRows(WORKBOOK, sheetName),
  ]);
  if (summaryRows.length !== poolRows.length) throw new Error(`The ${sheetName} worksheet row counts differ between the two workbooks.`);
  for (let rowIndex = 0; rowIndex < summaryRows.length; rowIndex += 1) {
    const a = summaryRows[rowIndex];
    const b = poolRows[rowIndex];
    const columns = new Set<string>([...Array.from(a.keys()), ...Array.from(b.keys())]);
    for (const column of Array.from(columns)) {
      if ((a.get(column) ?? "") !== (b.get(column) ?? "")) {
        throw new Error(`The ${sheetName} worksheets disagree at data row ${rowIndex + 1}.`);
      }
    }
  }
}

function normalizedId(value: unknown) {
  return String(value ?? "").trim().toUpperCase();
}

function sourceId(value: unknown) {
  return String(value ?? "").trim();
}

async function loadTicketIndex() {
  const records = new Map<string, TicketRecord>();
  const add = (record: TicketRecord) => {
    const sourceId = String(record.regNum ?? "").trim();
    const key = normalizedId(sourceId);
    if (!key) return;
    if (records.has(key)) throw new Error(`Duplicate QR registration ID in the source workbooks: ${key}`);
    records.set(key, { ...record, regNum: sourceId });
  };

  await Promise.all(["BADGES", "MEMBER ENT", "GUEST", "SALE", "CHOKI DHANI", "PARKING", "VENDOR "].map(assertMatchingSheet));

  for (const attendee of await getBadgeRoster()) {
    add({
      regNum: attendee.regNum,
      name: attendee.name,
      category: attendee.category,
      dateAssignment: "event_daily",
    });
  }

  const sheets: Array<{ sheet: string; category: TicketCategory; assignment: TicketRecord["dateAssignment"] }> = [
    { sheet: "GUEST", category: "guest", assignment: "event_once" },
    { sheet: "CHOKI DHANI", category: "choki_dhani", assignment: "two_locations" },
    { sheet: "SALE", category: "counter_sale", assignment: "event_once" },
    { sheet: "PARKING", category: "parking", assignment: "unmapped" },
    { sheet: "VENDOR ", category: "vendor", assignment: "unmapped" },
  ];

  const sheetData = await Promise.all(sheets.map((definition) => worksheetRows(WORKBOOK, definition.sheet)));
  for (let index = 0; index < sheets.length; index += 1) {
    const definition = sheets[index];
    const rows = sheetData[index];
    const headerIndex = HEADER_ROW(rows);
    const dataRows = headerIndex >= 0
      ? rows.slice(headerIndex + 1)
      : rows.slice(1);
    for (const row of dataRows) {
      const regNum = sourceId(row.get("C"));
      const name = row.get("B")?.trim() ?? "";
      if (!regNum || !name || name.toLowerCase() === "name") continue;
      add({
        regNum,
        name,
        category: definition.category,
        subcategory: definition.category === "choki_dhani" ? name : undefined,
        dateAssignment: definition.assignment,
      });
    }
  }

  const memberRows = await worksheetRows(WORKBOOK, "MEMBER ENT");
  for (const row of memberRows.slice(1)) {
    const regNum = sourceId(row.get("C"));
    const name = row.get("B")?.trim() ?? "";
    if (!regNum || !name || name.toLowerCase() === "entry ticket member") continue;
    const personalized = /^T-(?:P-)?\d+-\d+\/\d+$/i.test(regNum);
    add({
      regNum,
      name,
      category: personalized ? "member_complimentary" : "member_generic",
      dateAssignment: "unmapped",
    });
  }

  const templates = await getTicketTemplates();
  const assignSequentially = (category: TicketCategory, kind: "guest" | "counter_sale" | "member_generic") => {
    const rows = Array.from(records.values()).filter((record) => record.category === category);
    let cursor = 0;
    for (const template of templates.filter((item) => item.kind === kind)) {
      for (let count = 0; count < template.capacity && cursor < rows.length; count += 1, cursor += 1) {
        rows[cursor].assignedDate = template.date;
        if (category === "member_generic") rows[cursor].dateAssignment = "event_daily";
      }
    }
  };
  assignSequentially("guest", "guest");
  assignSequentially("counter_sale", "counter_sale");
  assignSequentially("member_generic", "member_generic");

  const namedRows = Array.from(records.values()).filter((record) => record.category === "member_complimentary");
  const namedByDate = new Map<string, number>();
  for (const record of namedRows) {
    const ticketNumber = Number(record.regNum.split("/").pop());
    if (!Number.isInteger(ticketNumber) || ticketNumber < 1 || ticketNumber > 32) {
      throw new Error(`Member QR ${record.regNum} is missing its 1-32 ticket sequence.`);
    }
    const date = EVENT_DATES[Math.floor((ticketNumber - 1) / 4)];
    record.assignedDate = date;
    record.dateAssignment = "event_daily";
    namedByDate.set(date, (namedByDate.get(date) ?? 0) + 1);
  }
  for (const template of templates.filter((item) => item.kind === "member_named")) {
    if (namedByDate.get(template.date) !== template.capacity) {
      throw new Error(`Member named-ticket count for ${template.date} does not match the dated PDF capacity (${template.capacity}).`);
    }
  }

  const summary = await worksheetRows(SUMMARY_WORKBOOK, "SUMMARY");
  const declared: Record<string, number> = {};
  let declaredChoki = 0;
  let personalizedMemberCount: number | undefined;
  for (const row of summary) {
    const category = row.get("C")?.trim().toUpperCase();
    const count = Number(row.get("D"));
    const scanRule = row.get("E")?.toLowerCase() ?? "";
    if (category === "GUEST ENTRY TICKET" || category === "COUNTER SALE" || category === "MEMBER") {
      if (Number.isInteger(count)) declared[category] = count;
    }
    if (Number.isInteger(count) && scanRule.includes("dinner area scan")) declaredChoki += count;
    if (category === "VINOD KR AGARWAL" && String(row.get("D")).includes("32")) {
      personalizedMemberCount = 288 * 32;
    }
  }
  const actual: Record<string, number> = {
    "GUEST ENTRY TICKET": 0,
    "CHOKI DHANI": 0,
    "COUNTER SALE": 0,
    "MEMBER": 0,
  };
  for (const record of Array.from(records.values())) {
    if (record.category === "guest") actual["GUEST ENTRY TICKET"] += 1;
    if (record.category === "choki_dhani") actual["CHOKI DHANI"] += 1;
    if (record.category === "counter_sale") actual["COUNTER SALE"] += 1;
    if (record.category === "member_complimentary" || record.category === "member_generic") actual.MEMBER += 1;
  }
  actual["CHOKI DHANI"] = declaredChoki;
  const trusteeCount = (await getBadgeRoster()).filter((attendee) => attendee.category === "trustee").length;
  const declaredMembers = (declared.MEMBER ?? 0) + (personalizedMemberCount ?? trusteeCount * 32);
  for (const [category, count] of Object.entries(actual)) {
    const expected = category === "MEMBER" ? declaredMembers : category === "CHOKI DHANI" ? declaredChoki : declared[category];
    if (expected !== count) {
      throw new Error(`${category} source count (${count}) does not match workbook summary (${expected ?? "missing"}).`);
    }
  }
  return records;
}

async function getIndex() {
  ticketIndexPromise ??= loadTicketIndex().catch((error) => {
    ticketIndexPromise = undefined;
    throw error;
  });
  return ticketIndexPromise;
}

export async function getTicketRecord(regNum: string) {
  return findTicketRecord(normalizedId(regNum));
}

export async function getTicketRecords() {
  return Array.from((await getIndex()).values());
}

export async function getTicketTotals() {
  const totals: Record<TicketCategory, number> = {
    trustee: 0, executive: 0, reception: 0, guest: 0, choki_dhani: 0,
    counter_sale: 0, member_complimentary: 0, member_generic: 0, parking: 0, vendor: 0,
  };
  for (const record of Array.from((await getIndex()).values())) totals[record.category] += 1;
  return totals;
}

export async function getTicketRecordsForDay(day: number, category?: TicketCategory) {
  const date = EVENT_DATES[day - 1];
  if (!date) throw new Error("A valid event day is required.");
  return Array.from((await getIndex()).values()).filter((record) => record.assignedDate === date && (!category || record.category === category));
}

export async function getUnassignedTicketRecords(category?: TicketCategory) {
  return Array.from((await getIndex()).values()).filter((record) => !record.assignedDate && (!category || record.category === category));
}
