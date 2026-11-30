import { NextRequest, NextResponse } from "next/server";
import { ensureScannerIndexes, getDatabase } from "@/lib/mongodb";
import { EVENT_ID, dateForDay, ensureEventDates, eventDay } from "@/lib/event-config";
import { getTicketRecord } from "@/lib/ticket-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const regNum = typeof payload.regNum === "string" ? payload.regNum.trim().toUpperCase() : "";
    const location = typeof payload.location === "string" && payload.location.toLowerCase() === "dinner" ? "dinner" : "gate";
    const eventDate = typeof payload.eventDate === "string" ? payload.eventDate : dateForDay(Number(payload.day));
    if (!regNum || !eventDate || !/^[A-Z0-9][A-Z0-9/-]{0,39}$/.test(regNum)) {
      return NextResponse.json({ success: false, status: "invalid", message: "Invalid QR Code or event date." }, { status: 400 });
    }
    const day = eventDay(eventDate);
    if (!day) return NextResponse.json({ success: false, status: "invalid", message: "Date is outside the configured event." }, { status: 400 });

    const record = await getTicketRecord(regNum);
    if (!record) return NextResponse.json({ success: false, status: "not_found", message: "Invalid QR Code" });
    if (record.dateAssignment === "unmapped" || record.dateAssignment === "event_daily" && location !== "gate" || record.category.startsWith("member_") && !record.assignedDate) {
      return NextResponse.json({ success: false, status: "configuration_required", message: "This ticket needs a confirmed date or scan rule before it can be checked." });
    }
    if (record.assignedDate && record.assignedDate !== eventDate) {
      return NextResponse.json({ success: false, status: "invalid", message: `This ticket is assigned to ${record.assignedDate}; the selected event date does not match.` });
    }

    const db = await getDatabase();
    const [, configuredDates] = await Promise.all([ensureScannerIndexes(db), ensureEventDates(db)]);
    if (!configuredDates.has(eventDate)) {
      return NextResponse.json({ success: false, status: "invalid", message: "Date is not active in the configured event." }, { status: 400 });
    }
    const scanDateKey = record.dateAssignment === "event_daily" ? eventDate : "event";
    const scanKey = `${EVENT_ID}:${location}:${scanDateKey}:${regNum}`;
    const existingCheckin = await db.collection("me\u1e25fil-e-yash-checkins").findOne(
      { scanKey },
      { projection: { _id: 0, checkin_time: 1 } },
    );
    return NextResponse.json({
      success: true,
      status: existingCheckin ? "already_checked_in" : "eligible",
      message: existingCheckin ? "This ticket has already been used at this location/date." : "Ticket is eligible.",
      guest: { regNum: record.regNum, name: record.name, category: record.category },
      checkin: existingCheckin ? { time: existingCheckin.checkin_time } : null,
      eventDate,
      day,
      location,
    });
  } catch (error) {
    console.error("Lookup error:", error);
    return NextResponse.json({ success: false, error: "Could not look up this ticket." }, { status: 500 });
  }
}
