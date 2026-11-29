import { NextRequest, NextResponse } from "next/server";
import { ensureScannerIndexes, getDatabase } from "@/lib/mongodb";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const day = searchParams.get("day");

    const db = await getDatabase();
    await ensureScannerIndexes(db);
    const invitations = db.collection("meḥfil-e-yash-invitations");
    const checkins = db.collection("meḥfil-e-yash-checkins");

    const totalGuests = await invitations.estimatedDocumentCount();

    const matchStage: any = {};
    if (day) {
      const parsedDay = Number(day);
      if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 8) {
        return NextResponse.json({ error: "Day must be between 1 and 8." }, { status: 400 });
      }
      matchStage.day = parsedDay;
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
        .find({ day: Number(day) })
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
