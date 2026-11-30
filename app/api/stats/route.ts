import { NextRequest, NextResponse } from "next/server";
import { ensureScannerIndexes, getDatabase } from "@/lib/mongodb";
import { ensureEventDates } from "@/lib/event-config";
import { getTicketTotals } from "@/lib/ticket-data";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const day = searchParams.get("day");

    const db = await getDatabase();
    await Promise.all([ensureScannerIndexes(db), ensureEventDates(db)]);
    const checkins = db.collection("rajasthani_mela_checkins");

    const ticketTotals = await getTicketTotals();
    const totalGuests = Object.values(ticketTotals).reduce((sum, count) => sum + count, 0);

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
