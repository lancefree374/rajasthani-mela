import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/mongodb";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const day = searchParams.get("day");

    const db = await getDatabase();
    const invitations = db.collection("meḥfil-e-yash-invitations");
    const checkins = db.collection("meḥfil-e-yash-checkins");

    const totalGuests = await invitations.countDocuments();

    const matchStage: any = {};
    if (day) {
      matchStage.day = parseInt(day, 10);
    }

    const checkedInCount = await checkins.countDocuments(matchStage);

    const perDayAgg = await checkins
      .aggregate([
        {
          $group: {
            _id: "$day",
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray();

    const perDay = perDayAgg.map((d) => ({
      day: d._id,
      count: d.count,
    }));

    let recentCheckins: any[] = [];
    if (day) {
      recentCheckins = await checkins
        .find({ day: parseInt(day, 10) })
        .sort({ checkin_time: -1 })
        .limit(50)
        .toArray();
    }

    return NextResponse.json({
      totalGuests,
      checkedInCount,
      perDay,
      recentCheckins: recentCheckins.map((c) => ({
        name: c.name,
        regNum: c.regNum,
        mobile_number: c.mobile_number,
        day: c.day,
        checkin_time: c.checkin_time,
      })),
    });
  } catch (error: any) {
    console.error("Stats error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to fetch stats" },
      { status: 500 },
    );
  }
}
