import type { QrPanel } from "@/lib/ticket-pdf";
import type { TicketRecord } from "@/lib/ticket-data";
import { EVENT_DATES } from "@/lib/event-config";

export type ChokiPrintFormat = "qr_only" | "name_qr";

/**
 * The supplied counter/member/guest and half PDFs are universal designs. These
 * assignments intentionally carry no event date or meal sitting; dated PDFs
 * remain optional until source IDs are explicitly mapped to them.
 */
export interface ChokiPrintAssignment {
  idPrefix: string;
  firstNumber: number;
  lastNumber: number;
  printFormat: ChokiPrintFormat;
  pdfFile: string;
  eventDate: string | null;
  mealSitting: string;
  panel: QrPanel;
  qrSize: number;
}

const universalPanel: QrPanel = { centerX: 384, centerYFromTop: 449, width: 336, height: 230 };

function assignment(idPrefix: string, firstNumber: number, lastNumber: number, printFormat: ChokiPrintFormat, pdfFile: string): ChokiPrintAssignment {
  return {
    idPrefix, firstNumber, lastNumber, printFormat, pdfFile,
    eventDate: null,
    mealSitting: "Universal template; date and sitting not assigned",
    panel: universalPanel,
    qrSize: printFormat === "name_qr" ? 132 : 150,
  };
}

export const CHOKI_PRINT_ASSIGNMENTS: readonly ChokiPrintAssignment[] = [
  assignment("CDE", 1, 4000, "qr_only", "Choki Dhani counter members guest.pdf"),
  assignment("CDCF-", 1, 2000, "qr_only", "Choki Dhani counter members guest.pdf"),
  assignment("CDCH-", 1, 400, "qr_only", "Choki Dhani counter members guest half.pdf"),
  assignment("SGARG", 1, 1000, "name_qr", "Choki Dhani counter members guest.pdf"),
  ...["MGR", "KK", "RK", "PRJ", "KKS", "MKA", "PB", "SD", "IKD", "MJ", "MB", "BB", "KS"].map((prefix) =>
    assignment(prefix, 1, 100, "name_qr", "Choki Dhani counter members guest.pdf")),
];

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
  for (const assignment of CHOKI_PRINT_ASSIGNMENTS) {
    if (
      !assignment.idPrefix.trim() || !Number.isInteger(assignment.firstNumber) || !Number.isInteger(assignment.lastNumber) ||
      assignment.firstNumber < 1 || assignment.lastNumber < assignment.firstNumber || !assignment.pdfFile.trim() ||
      !assignment.mealSitting.trim() || !Number.isFinite(assignment.qrSize) || assignment.qrSize <= 0 ||
      !Number.isFinite(assignment.panel.centerX) || !Number.isFinite(assignment.panel.centerYFromTop) ||
      !Number.isFinite(assignment.panel.width) || assignment.panel.width <= 0 ||
      !Number.isFinite(assignment.panel.height) || assignment.panel.height <= 0 ||
      (assignment.eventDate !== null && !EVENT_DATES.includes(assignment.eventDate as (typeof EVENT_DATES)[number]) )
    ) return false;
  }
  for (const record of records) {
    const matches = CHOKI_PRINT_ASSIGNMENTS
      .map((assignment, index) => ({ assignment, index }))
      .filter(({ assignment }) => chokiAssignmentMatches(assignment, record));
    if (matches.length !== 1 || matches[0].assignment.printFormat !== record.printFormat) return false;
    const assignment = matches[0].assignment;
    counts[matches[0].index] += 1;
  }
  return counts.every((count) => count > 0);
}

