import { worksheetRows } from "@/lib/badge-data";
import type { TicketRecord } from "@/lib/ticket-data";

export const MEMBER_ANY_ONE_DAY_WORKBOOK = "member any 1day entry ticket data.xlsx";
export const MEMBER_ANY_ONE_DAY_SHEET = "Sheet1";
export const MEMBER_ANY_ONE_DAY_ARTWORK = "any one day entry ticket design.pdf";
export const MEMBER_ANY_ONE_DAY_CAPACITY = 2000;
export const MEMBER_ANY_ONE_DAY_PREFIX = "ENTMEMA1D-";
export const MEMBER_ANY_ONE_DAY_QR_SIZE = 156;
export const MEMBER_ANY_ONE_DAY_QR_PANEL = {
  centerX: 389,
  centerYFromTop: 595,
  width: 334,
  height: 190,
};

export async function loadMemberAnyOneDayRecords(): Promise<TicketRecord[]> {
  const rows = await worksheetRows(MEMBER_ANY_ONE_DAY_WORKBOOK, MEMBER_ANY_ONE_DAY_SHEET);
  const headerIndex = rows.findIndex((row) =>
    row.get("A")?.trim().toLowerCase() === "sl" &&
    row.get("B")?.trim().toLowerCase() === "name" &&
    row.get("C")?.trim().toLowerCase() === "reg.no.",
  );
  if (headerIndex < 0) throw new Error(`The ${MEMBER_ANY_ONE_DAY_WORKBOOK} workbook is missing its SL, name, and reg.no. columns.`);

  const records: TicketRecord[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const regNum = row.get("C")?.trim() ?? "";
    if (!regNum) continue;
    records.push({
      regNum,
      name: row.get("B")?.trim() ?? "Member",
      category: "member_any_one_day_entry",
      subcategory: "Member Any One Day (24th–31st December 2026)",
      dateAssignment: "event_once",
    });
  }

  if (records.length !== MEMBER_ANY_ONE_DAY_CAPACITY) {
    throw new Error(`Expected ${MEMBER_ANY_ONE_DAY_CAPACITY} Member Any One Day records in Column C; found ${records.length}.`);
  }
  const ids = records.map((record) => record.regNum);
  if (new Set(ids).size !== MEMBER_ANY_ONE_DAY_CAPACITY) {
    throw new Error("Member Any One Day workbook contains duplicate registration numbers.");
  }
  const expectedIds = new Set(Array.from({ length: MEMBER_ANY_ONE_DAY_CAPACITY }, (_, index) => `${MEMBER_ANY_ONE_DAY_PREFIX}${index + 1}`));
  if (ids.some((id) => !expectedIds.has(id)) || ids[0] !== `${MEMBER_ANY_ONE_DAY_PREFIX}1` || ids.at(-1) !== `${MEMBER_ANY_ONE_DAY_PREFIX}${MEMBER_ANY_ONE_DAY_CAPACITY}`) {
    throw new Error("Member Any One Day registration numbers do not exactly match ENTMEMA1D-1 through ENTMEMA1D-2000 in workbook order.");
  }
  return records;
}
