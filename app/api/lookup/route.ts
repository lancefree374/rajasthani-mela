import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/mongodb";

export async function POST(req: NextRequest) {
  try {
    const { regNum, day } = await req.json();

    if (!regNum || !day) {
      return NextResponse.json(
        { error: "Registration number and day are required" },
        { status: 400 },
      );
    }

    const db = await getDatabase();
    const invitations = db.collection("meḥfil-e-yash-invitations");
    const checkins = db.collection("meḥfil-e-yash-checkins");

    const normalizedRegNum = regNum.trim().toUpperCase();

    const invitation = await invitations.findOne({
      regNum: normalizedRegNum,
    });

    if (!invitation) {
      return NextResponse.json({
        success: false,
        status: "not_found",
        message: "Registration number not found",
      });
    }

    const existingCheckin = await checkins.findOne({
      regNum: normalizedRegNum,
      day,
    });

    return NextResponse.json({
      success: true,
      status: existingCheckin ? "already_checked_in" : "eligible",
      message: existingCheckin
        ? `Already checked in for Day ${day}`
        : `Eligible to check in for Day ${day}`,
      guest: {
        name: invitation.name,
        mobile_number: invitation.mobile_number,
        regNum: invitation.regNum,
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
