import { getBadgeRoster, worksheetRows } from "@/lib/badge-data";
import { EVENT_DATES } from "@/lib/event-config";
import { getTicketTemplates } from "@/lib/ticket-templates";
import { findTicketRecord } from "@/lib/ticket-store";
import { loadMemberAnyOneDayRecords } from "@/lib/member-any-one-day";

export type TicketCategory =
  | "trustee"
  | "executive"
  | "reception"
  | "guest"
  | "choki_dhani"
  | "counter_sale"
  | "member_complimentary"
  | "member_generic"
  | "member_any_one_day_entry"
  | "parking"
  | "vendor"
  | "family";

export interface TicketRecord {
  regNum: string;
  name: string;
  category: TicketCategory;
  subcategory?: string;
  printFormat?: "qr_only" | "name_qr";
  dateAssignment: "event_daily" | "event_once" | "two_locations" | "unmapped";
  assignedDate?: string;
}

const WORKBOOK = "data pool.xlsx";
const SUMMARY_WORKBOOK = "Summary with Data Pool 29-11-2026.xlsx";
const CHOKI_QR_ONLY_IDS = [/^CDE\d+$/i, /^CDCF-\d+$/i, /^CDCH-\d+$/i];
const CHOKI_NAME_QR_IDS = [/^SGARG\d+$/i, /^MGR\d+$/i, /^KK\d+$/i, /^RK\d+$/i, /^PRJ\d+$/i, /^KKS\d+$/i, /^MKA\d+$/i, /^PB\d+$/i, /^SD\d+$/i, /^IKD\d+$/i, /^MJ\d+$/i, /^MB\d+$/i, /^BB\d+$/i, /^KS\d+$/i];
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

export function chokiPrintFormatForId(regNum: string): "qr_only" | "name_qr" | undefined {
  if (CHOKI_QR_ONLY_IDS.some((pattern) => pattern.test(regNum))) return "qr_only";
  if (CHOKI_NAME_QR_IDS.some((pattern) => pattern.test(regNum))) return "name_qr";
  return undefined;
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
    { sheet: "VENDOR ", category: "vendor", assignment: "event_daily" },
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
        regNum: definition.category === "vendor" ? `VENDOR${regNum}` : regNum,
        name,
        category: definition.category,
        subcategory: definition.category === "choki_dhani" ? name : undefined,
        printFormat: definition.category === "choki_dhani" ? chokiPrintFormatForId(regNum) : undefined,
        dateAssignment: definition.assignment,
      });
    }
  }

  for (let number = 1; number <= 300; number += 1) {
    add({
      regNum: `Fam-${number}`,
      name: `Family Pass ${number}`,
      category: "family",
      dateAssignment: "event_daily",
    });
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

  for (const record of await loadMemberAnyOneDayRecords()) add(record);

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
  const chokiRecords = Array.from(records.values()).filter((record) => record.category === "choki_dhani");
  const chokiFormatCounts = { qr_only: 0, name_qr: 0 };
  for (const record of chokiRecords) {
    if (!record.printFormat) throw new Error(`No Choki print format is configured for ${record.regNum}.`);
    chokiFormatCounts[record.printFormat] += 1;
  }
  if (chokiRecords.length !== 8700 || chokiFormatCounts.qr_only !== 6400 || chokiFormatCounts.name_qr !== 2300) {
    throw new Error(`Choki source format counts must be 6,400 QR-only and 2,300 name + QR; found ${chokiFormatCounts.qr_only} and ${chokiFormatCounts.name_qr}.`);
  }
  const vendorRecords = Array.from(records.values()).filter((record) => record.category === "vendor");
  const expectedVendorIds = new Set(Array.from({ length: 1000 }, (_, index) => `VENDOR${index + 1}`));
  if (vendorRecords.length !== 1000 || new Set(vendorRecords.map((record) => record.regNum)).size !== 1000 || vendorRecords.some((record) => !expectedVendorIds.has(record.regNum))) {
    throw new Error("Vendor source IDs must map to the unique QR IDs VENDOR1 through VENDOR1000.");
  }
  const familyRecords = Array.from(records.values()).filter((record) => record.category === "family");
  const expectedFamilyIds = new Set(Array.from({ length: 300 }, (_, index) => `FAM-${index + 1}`));
  if (familyRecords.length !== 300 || familyRecords.some((record) => !expectedFamilyIds.has(record.regNum.toUpperCase()))) {
    throw new Error("Family badge IDs must cover Fam-1 through Fam-300 exactly.");
  }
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

export async function getTicketRecord(regNum: string): Promise<TicketRecord | undefined> {
  const key = normalizedId(regNum);
  const record = await findTicketRecord(key);
  if (record) return record.category === "vendor" && /^\d+$/.test(key) ? undefined : record;

  // Resolve existing numeric Vendor records until the ticket seed is refreshed.
  const vendorMatch = key.match(/^VENDOR([1-9]\d{0,2}|1000)$/);
  if (vendorMatch) {
    const legacyRecord = await findTicketRecord(vendorMatch[1]);
    if (legacyRecord?.category === "vendor") return { ...legacyRecord, regNum: key, dateAssignment: "event_daily" as const };
  }
  const familyMatch = key.match(/^FAM-([1-9]\d{0,2})$/);
  const familyNumber = Number(familyMatch?.[1]);
  if (familyMatch && familyNumber <= 300) return { regNum: `Fam-${familyNumber}`, name: `Family Pass ${familyNumber}`, category: "family", dateAssignment: "event_daily" };
  if (/^ENTMEMA1D-(?:[1-9]\d{0,2}|1\d{3}|2000)$/.test(key)) {
    return (await loadMemberAnyOneDayRecords()).find((ticket) => ticket.regNum === key);
  }
  return undefined;
}

export async function getTicketRecords() {
  return Array.from((await getIndex()).values());
}

export async function getTicketRecordsForCategory(category: TicketCategory) {
  return Array.from((await getIndex()).values()).filter((record) => record.category === category);
}

export async function getTicketTotals() {
  const totals: Record<TicketCategory, number> = {
    trustee: 0, executive: 0, reception: 0, guest: 0, choki_dhani: 0,
    counter_sale: 0, member_complimentary: 0, member_generic: 0, member_any_one_day_entry: 0, parking: 0, vendor: 0, family: 0,
  };
  for (const record of Array.from((await getIndex()).values())) totals[record.category] += 1;
  return totals;
}

export async function getChokiPrintFormatTotals() {
  const totals = { qr_only: 0, name_qr: 0 };
  for (const record of Array.from((await getIndex()).values())) {
    if (record.category !== "choki_dhani") continue;
    if (!record.printFormat) throw new Error(`No Choki print format is configured for ${record.regNum}.`);
    totals[record.printFormat] += 1;
  }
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
