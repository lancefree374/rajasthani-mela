import { NextResponse } from "next/server";
import { EVENT_DATES } from "@/lib/event-config";
import { getTicketTotals } from "@/lib/ticket-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const totals = await getTicketTotals();
    const total = Object.values(totals).reduce((sum, count) => sum + count, 0);
    return NextResponse.json({
      totals,
      total,
      eventDates: EVENT_DATES,
      generationStatus: {
        staffBadges: "ready",
        guest: "50_source_ids_have_no_dated_template_slot",
        choki_dhani: "waiting_for_template",
        counter_sale: "100_source_ids_have_no_dated_template_slot",
        member: "date_ranges_not_encoded_in_rows_and_66_generic_ids_have_no_dated_template_slot",
        parking: "waiting_for_template_and_scan_rules",
        vendor: "waiting_for_template_and_scan_rules",
      },
      datedTemplateCapacity: { guest: 20000, counter_sale: 31500, member: 19000 },
    }, { headers: { "Cache-Control": "private, max-age=300, stale-while-revalidate=600" } });
  } catch (error) {
    console.error("Ticket source error:", error);
    return NextResponse.json({
      error: "Could not reconcile the ticket workbooks.",
      ...(process.env.NODE_ENV === "development" ? { detail: error instanceof Error ? error.message : String(error) } : {}),
    }, { status: 500 });
  }
}
