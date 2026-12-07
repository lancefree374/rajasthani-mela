import type { QrPanel } from "@/lib/ticket-pdf";
import type { TicketRecord } from "@/lib/ticket-data";
import { EVENT_DATES } from "@/lib/event-config";

export type ChokiPrintFormat = "qr_only" | "name_qr";

export interface ChokiPrintAssignment {
  idPrefix: string;
  firstNumber: number;
  lastNumber: number;
  printFormat: ChokiPrintFormat;
  pdfFile: string;
  eventDate: string | null;
  mealSitting: string;
  commonName?: string;
  panel: QrPanel;
  qrSize: number;
  nameFontSize?: number;
}

// The measured blank QR panel in the supplied artwork. The PDF batch manifest
// records slightly different horizontal bounds for the two universal guest
// designs, so select their measured centers below rather than sharing one.
const panel = (centerX: number): QrPanel => ({
  centerX,
  centerYFromTop: 703.1056,
  width: 336.9677,
  height: 230.0366,
});
const datedPanel = panel(384.7767);
const guest730Panel = panel(387.0154);
const guest945Panel = panel(386.2654);

const ANY_DAY_730 = "Choki Dhani guest valid for any one day 7.30 (1).pdf";
const ANY_DAY_945 = "Choki Dhani guest valid for any one day 9.45 (1).pdf";
const NAME_745 = "Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf";
const NAME_945 = "Choki Dhani member valid any one day basis of name 9.45 (1).pdf";

function assignment(
  idPrefix: string,
  firstNumber: number,
  lastNumber: number,
  printFormat: ChokiPrintFormat,
  pdfFile: string,
  options: {
    eventDate?: string | null;
    mealSitting?: string;
    commonName?: string;
    panel?: QrPanel;
  } = {},
): ChokiPrintAssignment {
  return {
    idPrefix,
    firstNumber,
    lastNumber,
    printFormat,
    pdfFile,
    eventDate: options.eventDate ?? null,
    mealSitting: options.mealSitting ?? "Any one day",
    commonName: options.commonName,
    panel: options.panel ?? datedPanel,
    qrSize: printFormat === "name_qr" ? 165 : 190,
    nameFontSize: printFormat === "name_qr" ? 22 : undefined,
  };
}

const namedFirstBatch = [
  ["SD", "Sandeep Didwania"],
  ["MJ", "Manoj Jain"],
  ["MB", "Manmohan Bagri"],
  ["BB", "Brijmohan Beriwal"],
  ["KS", "Keshav Somani"],
] as const;
const namedSecondBatch = [
  ["MGR", "Madan Gopal Rathi"],
  ["KK", "Kamlesh Kejriwal"],
  ["RK", "Rajkumar Mundhra"],
  ["PRJ", "Prem Ratan Jhanwar"],
  ["KKS", "Kishor Kumar Sharma"],
  ["MKA", "Mahendra Kumar Agarwal (CL)"],
  ["PB", "Pawan Bhuwania"],
  ["IKD", "Indra Kumar Daga"],
  ["SD", "Sandeep Didwania"],
  ["MJ", "Manoj Jain"],
  ["MB", "Manmohan Bagri"],
  ["BB", "Brijmohan Beriwal"],
  ["KS", "Keshav Somani"],
] as const;

export const CHOKI_PRINT_ASSIGNMENTS: readonly ChokiPrintAssignment[] = [
  assignment("CDE", 1, 500, "qr_only", ANY_DAY_730, { panel: guest730Panel, mealSitting: "7.30; any one day" }),
  assignment("CDE", 501, 1000, "qr_only", ANY_DAY_945, { panel: guest945Panel, mealSitting: "9.45; any one day" }),
  assignment("CDE", 1001, 1150, "qr_only", "Choki Dhani guest valid for any one day 7.30 (2).pdf", { panel: guest730Panel, mealSitting: "7.30; any one day" }),
  // CDE1151 and CDE1152 are deliberately left unassigned, as requested.
  assignment("CDE", 1153, 1300, "qr_only", "Choki Dhani guest valid for any one day 9.45 (2).pdf", { panel: guest945Panel, mealSitting: "9.45; any one day" }),
  assignment("CDE", 1301, 1450, "qr_only", "Choki Dhani member valid for 24th 7.30 (1).pdf", { eventDate: EVENT_DATES[0], mealSitting: "7.30" }),
  assignment("CDE", 1451, 1600, "qr_only", "Choki Dhani member valid for 24th 9.45.pdf", { eventDate: EVENT_DATES[0], mealSitting: "9.45" }),
  assignment("CDE", 1601, 1900, "qr_only", "Choki Dhani guest valid for 24th 7.30.pdf", { eventDate: EVENT_DATES[0], mealSitting: "7.30" }),
  assignment("CDE", 1901, 2200, "qr_only", "Choki Dhani  guest  valid for 24th 9.45.pdf", { eventDate: EVENT_DATES[0], mealSitting: "9.45" }),
  assignment("CDE", 2201, 2500, "qr_only", "Choki Dhani member valid for 25th 7.30 (1).pdf", { eventDate: EVENT_DATES[1], mealSitting: "7.30" }),
  assignment("CDE", 2501, 2800, "qr_only", "Choki Dhani member valid for 25th 9.45 (1).pdf", { eventDate: EVENT_DATES[1], mealSitting: "9.45" }),
  assignment("CDE", 2801, 3100, "qr_only", "Choki Dhani guest valid for 26th 7.30 (1).pdf", { eventDate: EVENT_DATES[2], mealSitting: "7.30" }),
  assignment("CDE", 3101, 3400, "qr_only", "Choki Dhani guest valid for 26th 9.45 (1).pdf", { eventDate: EVENT_DATES[2], mealSitting: "9.45" }),
  assignment("CDE", 3401, 3700, "qr_only", "Choki Dhani member valid for 31st 7.30 (1).pdf", { eventDate: EVENT_DATES[7], mealSitting: "7.30" }),
  assignment("CDE", 3701, 4000, "qr_only", "Choki Dhani member valid for 31st 9.45 (1).pdf", { eventDate: EVENT_DATES[7], mealSitting: "9.45" }),
  assignment("CDCF-", 1, 2000, "qr_only", "Choki Dhani counter members guest (1).pdf", { mealSitting: "Counter members guest" }),
  assignment("CDCH-", 1, 400, "qr_only", "Choki Dhani counter members guest half (1).pdf", { mealSitting: "Counter members guest half" }),
  assignment("IKD", 28, 50, "name_qr", NAME_745, { commonName: "Indra Kumar", panel: guest945Panel }),
  ...namedFirstBatch.map(([prefix, commonName]) => assignment(prefix, 1, 50, "name_qr", NAME_745, { commonName, panel: guest945Panel })),
  assignment("SGARG", 501, 1000, "name_qr", NAME_945, { commonName: "Sandeep Garg", panel: guest945Panel }),
  ...namedSecondBatch.map(([prefix, commonName]) => assignment(prefix, 51, 100, "name_qr", NAME_945, { commonName, panel: guest945Panel })),
];

const SECONDARY_FIRST_HALF_PREFIXES = new Set(["MGR", "KK", "RK", "PRJ", "KKS", "MKA", "PB"]);

export function isExplicitlyUnassignedChokiId(regNum: string) {
  const id = regNum.trim().toUpperCase();
  const match = id.match(/^([A-Z]+-?)(\d+)$/);
  if (!match) return false;
  const prefix = match[1];
  const number = Number(match[2]);
  if (prefix === "CDE" && (number === 1151 || number === 1152)) return true;
  if (prefix === "SGARG" && number >= 1 && number <= 500) return true;
  if (prefix === "IKD" && number >= 1 && number <= 27) return true;
  return SECONDARY_FIRST_HALF_PREFIXES.has(prefix) && number >= 1 && number <= 50;
}

export function chokiAssignmentMatches(assignment: ChokiPrintAssignment, record: TicketRecord) {
  const id = record.regNum.trim().toUpperCase();
  const prefix = assignment.idPrefix.trim().toUpperCase();
  if (!prefix || !id.startsWith(prefix)) return false;
  const number = Number(id.slice(prefix.length));
  return Number.isInteger(number) && number >= assignment.firstNumber && number <= assignment.lastNumber;
}

export function findChokiPrintAssignment(record: TicketRecord) {
  return CHOKI_PRINT_ASSIGNMENTS.find((assignment) => chokiAssignmentMatches(assignment, record));
}

export function hasCompleteChokiPrintMapping(records: TicketRecord[]) {
  if (records.length !== 8700 || !CHOKI_PRINT_ASSIGNMENTS.length) return false;
  const counts = new Array(CHOKI_PRINT_ASSIGNMENTS.length).fill(0) as number[];
  let unassignedCount = 0;
  for (const assignment of CHOKI_PRINT_ASSIGNMENTS) {
    if (
      !assignment.idPrefix.trim() || !Number.isInteger(assignment.firstNumber) || !Number.isInteger(assignment.lastNumber) ||
      assignment.firstNumber < 1 || assignment.lastNumber < assignment.firstNumber || !assignment.pdfFile.trim() ||
      !assignment.mealSitting.trim() || !Number.isFinite(assignment.qrSize) || assignment.qrSize <= 0 ||
      !Number.isFinite(assignment.panel.centerX) || !Number.isFinite(assignment.panel.centerYFromTop) ||
      !Number.isFinite(assignment.panel.width) || assignment.panel.width <= 0 ||
      !Number.isFinite(assignment.panel.height) || assignment.panel.height <= 0 ||
      (assignment.eventDate !== null && !EVENT_DATES.includes(assignment.eventDate as (typeof EVENT_DATES)[number]))
    ) return false;
  }
  for (const record of records) {
    const matches = CHOKI_PRINT_ASSIGNMENTS
      .map((entry, index) => ({ assignment: entry, index }))
      .filter(({ assignment }) => chokiAssignmentMatches(assignment, record));
    if (matches.length === 0 && isExplicitlyUnassignedChokiId(record.regNum)) {
      unassignedCount += 1;
      continue;
    }
    if (matches.length !== 1 || matches[0].assignment.printFormat !== record.printFormat) return false;
    counts[matches[0].index] += 1;
  }
  return unassignedCount === 879 && counts.every((count) => count > 0);
}
