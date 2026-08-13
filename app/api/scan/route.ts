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

    if (!/^[A-Za-z0-9]{4,10}$/.test(regNum)) {
      return NextResponse.json(
        { error: "Invalid registration number format" },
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
      return NextResponse.json(
        {
          success: false,
          status: "not_found",
          message: "Registration number not found in invitation list",
        },
        { status: 200 },
      );
    }

    const existingCheckin = await checkins.findOne({
      regNum: normalizedRegNum,
      day,
    });

    if (existingCheckin) {
      return NextResponse.json({
        success: false,
        status: "already_checked_in",
        message: `${invitation.name} has already checked in for Day ${day}`,
        guest: {
          name: invitation.name,
          mobile_number: invitation.mobile_number,
          regNum: invitation.regNum,
        },
        checkin: {
          time: existingCheckin.checkin_time,
        },
      });
    }

    const checkinDoc = {
      regNum: normalizedRegNum,
      name: invitation.name,
      mobile_number: invitation.mobile_number,
      day,
      checkin_time: new Date(),
    };

    await checkins.insertOne(checkinDoc);

    return NextResponse.json({
      success: true,
      status: "checked_in",
      message: `${invitation.name} checked in successfully for Day ${day}`,
      guest: {
        name: invitation.name,
        mobile_number: invitation.mobile_number,
        regNum: invitation.regNum,
      },
      checkin: {
        time: checkinDoc.checkin_time,
      },
    });
  } catch (error: any) {
    console.error("Scan error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to process scan" },
      { status: 500 },
    );
  }
}
