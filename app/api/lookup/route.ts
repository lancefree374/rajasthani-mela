import { NextRequest, NextResponse } from "next/server";
import { ensureScannerIndexes, getDatabase } from "@/lib/mongodb";
import { getBadgeAttendee } from "@/lib/badge-data";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const { regNum, day } = await req.json();
    const normalizedRegNum = typeof regNum === "string" ? regNum.trim().toUpperCase() : "";
    const parsedDay = Number(day);

    if (!normalizedRegNum || !Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 8) {
      return NextResponse.json(
        { error: "Registration number and day are required" },
        { status: 400 },
      );
    }

    if (!/^[A-Z0-9][A-Z0-9/-]{0,39}$/.test(normalizedRegNum)) {
      return NextResponse.json({ success: false, status: "invalid", message: "Invalid registration ID format." }, { status: 400 });
    }

    const db = await getDatabase();
    await ensureScannerIndexes(db);
    const invitations = db.collection("meḥfil-e-yash-invitations");
    const checkins = db.collection("meḥfil-e-yash-checkins");

    const invitation = await invitations.findOne(
      { regNum: normalizedRegNum },
      { projection: { _id: 0, regNum: 1, name: 1, mobile_number: 1 } },
    );

    const badge = invitation ? undefined : await getBadgeAttendee(normalizedRegNum);
    if (!invitation && !badge) {
      return NextResponse.json({
        success: false,
        status: "not_found",
        message: "Registration number not found",
      });
    }

    const existingCheckin = await checkins.findOne({
      regNum: normalizedRegNum,
      day: parsedDay,
    });

    return NextResponse.json({
      success: true,
      status: existingCheckin ? "already_checked_in" : "eligible",
      message: existingCheckin
        ? `Already checked in for Day ${parsedDay}`
        : `Eligible to check in for Day ${parsedDay}`,
      guest: {
        name: badge?.name ?? invitation?.name,
        mobile_number: invitation?.mobile_number ?? "",
        regNum: normalizedRegNum,
      },
      checkin: existingCheckin
        ? { time: existingCheckin.checkin_time }
        : null,
    });
  } catch (error: any) {
    console.error("Lookup error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to lookup registration" },
      { status: 500 },
    );
  }
}
