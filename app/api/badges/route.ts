import { NextResponse } from "next/server";
import { getBadgeRoster } from "@/lib/badge-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const attendees = await getBadgeRoster();
    const counts = attendees.reduce(
      (total, attendee) => ({ ...total, [attendee.category]: total[attendee.category] + 1 }),
      { trustee: 0, executive: 0, reception: 0 },
    );
    return NextResponse.json(
      { attendees, counts, total: attendees.length },
      { headers: { "Cache-Control": "private, max-age=300, stale-while-revalidate=600" } },
    );
  } catch (error) {
    console.error("Badge roster error:", error);
    return NextResponse.json({ error: "Could not read and reconcile the badge workbooks." }, { status: 500 });
  }
}
