import { NextRequest, NextResponse } from "next/server";
import { ensureScannerIndexes, getDatabase } from "@/lib/mongodb";
import { EVENT_ID, dateForDay, ensureEventDates, eventDay } from "@/lib/event-config";
import { getTicketRecord } from "@/lib/ticket-data";
import { buildScanKey, TICKET_SCAN_POLICIES } from "@/lib/scan-policy";
import { findChokiPrintAssignment } from "@/lib/choki-print-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const registrationPattern = /^[A-Z0-9][A-Z0-9/-]{0,39}$/;
type Location = "gate" | "dinner";

function response(status: string, message: string, guest?: Record<string, unknown>, checkin?: unknown) {
  return NextResponse.json({ status, message, guest, checkin });
}

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const regNum = typeof payload.regNum === "string" ? payload.regNum.trim().toUpperCase() : "";
    const rawLocation = typeof payload.location === "string" ? payload.location.toLowerCase() : "gate";
    const location: Location | undefined = rawLocation === "gate" || rawLocation === "dinner" ? rawLocation : undefined;
    const eventDate = typeof payload.eventDate === "string"
      ? payload.eventDate
      : dateForDay(Number(payload.day));

    if (!regNum || !eventDate) {
      return NextResponse.json({ status: "invalid", message: "Registration ID and event date are required." }, { status: 400 });
    }
    if (!registrationPattern.test(regNum)) {
      return NextResponse.json({ status: "invalid", message: "Invalid QR Code" }, { status: 400 });
    }
    if (!location) {
      return NextResponse.json({ status: "invalid", message: "Select Gate or Dinner Area." }, { status: 400 });
    }
    const day = eventDay(eventDate);
    if (!day) {
      return NextResponse.json({ status: "invalid", message: "This scan date is outside the configured event dates." }, { status: 400 });
    }

    const record = await getTicketRecord(regNum);
    if (!record) return response("not_found", "Invalid QR Code");

    const categoryPolicy = record.category === "choki_dhani"
      ? TICKET_SCAN_POLICIES.choki_dhani
      : record.category === "vendor"
        ? TICKET_SCAN_POLICIES.vendor
        : null;
    if ((record.category === "choki_dhani" || record.category === "vendor") && !categoryPolicy) {
      return response("configuration_required", `${record.category === "vendor" ? "Vendor" : "Choki Dhani"} scan rules are not configured.`);
    }
    if (categoryPolicy && !categoryPolicy.allowedLocations.includes(location)) {
      return response("invalid", `This ticket is not valid at the ${location === "gate" ? "Gate" : "Dinner Area"}.`);
    }
    if (record.category === "choki_dhani") {
      const printAssignment = findChokiPrintAssignment(record);
      if (printAssignment?.eventDate && printAssignment.eventDate !== eventDate) {
        return response("invalid", `This Choki Dhani ticket is assigned to ${printAssignment.eventDate}.`);
      }
    }

    if ((record.category === "member_complimentary" || record.category === "member_generic") && !record.assignedDate) {
      return response("configuration_required", "This Member ID has no dated ticket slot in the supplied print quantities.");
    }
    if (record.dateAssignment === "unmapped" && record.category !== "vendor") {
      return response("configuration_required", "Parking scan rules are not specified in the source workbook.");
    }
    if (record.dateAssignment === "event_daily" && location !== "gate") {
      return response("invalid", "This dated ticket or badge is scanned at the Gate.");
    }
    if (record.assignedDate && record.assignedDate !== eventDate) {
      return response("invalid", `This ticket is assigned to ${record.assignedDate}; the selected event date does not match.`);
    }
    if (record.dateAssignment === "event_once" && location !== "gate") {
      return response("invalid", "This ticket is valid at the Gate only.");
    }
    const db = await getDatabase();
    const [, configuredDates] = await Promise.all([ensureScannerIndexes(db), ensureEventDates(db)]);
    if (!configuredDates.has(eventDate)) {
      return NextResponse.json({ status: "invalid", message: "This date is not active in the configured event dates." }, { status: 400 });
    }
    const checkins = db.collection("rajasthani_mela_checkins");
    const scanKey = buildScanKey(EVENT_ID, categoryPolicy, location, record.dateAssignment, eventDate, regNum);
    const checkinTime = new Date();
    const guest = { name: record.name, regNum: record.regNum, category: record.category, subcategory: record.subcategory ?? "" };
    const duplicateMessage = record.category === "choki_dhani"
      ? location === "gate" ? "Already Scanned at Gate" : "Already Scanned at Dinner"
      : `${record.name} has already checked in${record.dateAssignment === "event_daily" ? ` on ${eventDate}` : " during this event"}.`;
    const successMessage = record.category === "choki_dhani"
      ? location === "gate" ? "Gate Entry Successful" : "Dinner Entry Successful"
      : `${record.name} checked in successfully for ${eventDate}.`;

    try {
      const result = await checkins.updateOne(
        { scanKey },
        { $setOnInsert: { ...guest, scanKey, eventId: EVENT_ID, eventDate, day, location, checkin_time: checkinTime } },
        { upsert: true },
      );
      if (result.upsertedCount === 1) {
        return response("checked_in", successMessage, guest, { time: checkinTime, eventDate, day, location });
      }
      const existing = await checkins.findOne({ scanKey }, { projection: { _id: 0, checkin_time: 1 } });
      return response("already_checked_in", duplicateMessage, guest, { time: existing?.checkin_time ?? null, eventDate, day, location });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const existing = await checkins.findOne({ scanKey }, { projection: { _id: 0, checkin_time: 1 } });
        return response("already_checked_in", duplicateMessage, guest, { time: existing?.checkin_time ?? null, eventDate, day, location });
      }
      throw error;
    }
  } catch (error) {
    console.error("Scan error:", error);
    return NextResponse.json({ status: "error", message: "Could not process this scan. Check the connection and try again." }, { status: 500 });
  }
}
