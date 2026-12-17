import { NextResponse } from "next/server";
import { EVENT_DATES } from "@/lib/event-config";
import { getChokiPrintFormatTotals, getTicketRecordsForCategory, getTicketTotals } from "@/lib/ticket-data";
import { hasCompleteChokiPrintMapping } from "@/lib/choki-print-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [totals, chokiPrintFormatTotals, chokiRecords] = await Promise.all([
      getTicketTotals(),
      getChokiPrintFormatTotals(),
      getTicketRecordsForCategory("choki_dhani"),
    ]);
    const chokiPrintingReady = hasCompleteChokiPrintMapping(chokiRecords);
    const total = Object.values(totals).reduce((sum, count) => sum + count, 0);
    return NextResponse.json({
      totals,
      total,
      eventDates: EVENT_DATES,
      generationStatus: {
        staffBadges: "ready",
        guest: "50_remaining_ids_printed_with_31st_design_and_included_in_guest_zip",
        choki_dhani: chokiPrintingReady ? "universal_template_ready_no_date_or_sitting_assigned" : "source_or_template_validation_failed",
        counter_sale: "100_source_ids_have_no_dated_template_slot",
        member: "date_ranges_not_encoded_in_rows_and_66_generic_ids_have_no_dated_template_slot",
        member_any_one_day_entry: "ready_qr_only_2000_tickets_valid_any_day_24th_through_31st_december_2026",
        parking: "artwork_available_scan_rules_missing",
        vendor: "badge_zip_ready_one_gate_scan_per_event_day",
        family: "badge_zip_ready_one_gate_scan_per_event_day",
      },
      chokiPrintFormatTotals,
      chokiPrintingReady,
      datedTemplateCapacity: { guest: 20000, counter_sale: 31500, member: 19000, member_named: 9216, member_generic: 9784 },
    }, { headers: { "Cache-Control": "private, max-age=300, stale-while-revalidate=600" } });
  } catch (error) {
    console.error("Ticket source error:", error);
    return NextResponse.json({
      error: "Could not reconcile the ticket workbooks.",
      ...(process.env.NODE_ENV === "development" ? { detail: error instanceof Error ? error.message : String(error) } : {}),
    }, { status: 500 });
  }
}
