import { NextRequest, NextResponse } from "next/server";
import { ensureScannerIndexes, getDatabase } from "@/lib/mongodb";
import { getBadgeAttendee } from "@/lib/badge-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const registrationPattern = /^[A-Z0-9][A-Z0-9/-]{0,39}$/;
const guestProjection = { _id: 0, regNum: 1, name: 1, mobile_number: 1 } as const;

function response(status: string, message: string, guest?: Record<string, unknown>, checkin?: unknown) {
  return NextResponse.json({ status, message, guest, checkin });
}

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const normalizedRegNum = typeof payload.regNum === "string" ? payload.regNum.trim().toUpperCase() : "";
    const day = Number(payload.day);

    if (!normalizedRegNum || !Number.isInteger(day)) {
      return NextResponse.json({ status: "invalid", error: "Registration number and entry day are required." }, { status: 400 });
    }
    if (!registrationPattern.test(normalizedRegNum)) {
      return NextResponse.json({ status: "invalid", message: "This QR code does not contain a valid registration ID." }, { status: 400 });
    }
    if (day < 1 || day > 8) {
      return NextResponse.json({ status: "invalid", error: "Entry day must be between 1 and 8." }, { status: 400 });
    }

    const db = await getDatabase();
    await ensureScannerIndexes(db);
    const invitations = db.collection("meḥfil-e-yash-invitations");
    const checkins = db.collection("meḥfil-e-yash-checkins");
    const invitation = await invitations.findOne({ regNum: normalizedRegNum }, { projection: guestProjection });
    const badge = invitation ? undefined : await getBadgeAttendee(normalizedRegNum);

    if (!invitation && !badge) {
      return response("not_found", "This registration ID is not in the attendee list.");
    }

    const guest = {
      name: badge?.name ?? String(invitation?.name ?? ""),
      mobile_number: String(invitation?.mobile_number ?? ""),
      regNum: normalizedRegNum,
    };
    const checkinTime = new Date();
    try {
      const result = await checkins.updateOne(
        { regNum: normalizedRegNum, day },
        { $setOnInsert: { ...guest, day, checkin_time: checkinTime } },
        { upsert: true },
      );

      if (result.upsertedCount === 1) {
        return response("checked_in", `${guest.name} checked in successfully for Day ${day}.`, guest, { time: checkinTime });
      }

      const existing = await checkins.findOne({ regNum: normalizedRegNum, day }, { projection: { _id: 0, checkin_time: 1 } });
      return response("already_checked_in", `${guest.name} has already checked in for Day ${day}.`, guest, { time: existing?.checkin_time ?? null });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const existing = await checkins.findOne({ regNum: normalizedRegNum, day }, { projection: { _id: 0, checkin_time: 1 } });
        return response("already_checked_in", `${guest.name} has already checked in for Day ${day}.`, guest, { time: existing?.checkin_time ?? null });
      }
      throw error;
    }
  } catch (error) {
    console.error("Scan error:", error);
    return NextResponse.json({ status: "error", error: "Could not process this scan. Check the connection and try again." }, { status: 500 });
  }
}
