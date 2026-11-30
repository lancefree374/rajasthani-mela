import type { Db } from "mongodb";

export const EVENT_ID = "mefil-e-yash-2026";
export const EVENT_DATES = [
  "2026-12-24",
  "2026-12-25",
  "2026-12-26",
  "2026-12-27",
  "2026-12-28",
  "2026-12-29",
  "2026-12-30",
  "2026-12-31",
] as const;

export function eventDay(date: string): number | undefined {
  const index = EVENT_DATES.indexOf(date as (typeof EVENT_DATES)[number]);
  return index < 0 ? undefined : index + 1;
}

export function dateForDay(day: number): string | undefined {
  return Number.isInteger(day) && day >= 1 && day <= EVENT_DATES.length
    ? EVENT_DATES[day - 1]
    : undefined;
}

export async function ensureEventDates(db: Db): Promise<Set<string>> {
  eventDatesPromise ??= seedEventDates(db).catch((error) => {
    eventDatesPromise = undefined;
    throw error;
  });
  return eventDatesPromise;
}

let eventDatesPromise: Promise<Set<string>> | undefined;

async function seedEventDates(db: Db): Promise<Set<string>> {
  const collection = db.collection("event_dates");
  await collection.createIndex({ eventId: 1, date: 1 }, { unique: true, name: "event_date_unique" });
  await collection.createIndex({ eventId: 1, day: 1 }, { unique: true, name: "event_day_unique" });
  await collection.bulkWrite(
    EVENT_DATES.map((date, index) => ({
      updateOne: {
        filter: { eventId: EVENT_ID, date },
        update: { $set: { eventId: EVENT_ID, date, day: index + 1, active: true } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
  const configured = await collection.find({ eventId: EVENT_ID, active: true }, { projection: { _id: 0, date: 1 } }).toArray();
  return new Set(configured.map((entry) => String(entry.date)));
}
