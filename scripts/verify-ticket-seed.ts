import { getTicketRecords, type TicketCategory } from "../lib/ticket-data";
import { closeDatabase, getDatabase } from "../lib/mongodb";
import { findTicketRecord, TICKET_COLLECTION } from "../lib/ticket-store";

async function main() {
  const sourceRecords = await getTicketRecords();
  const db = await getDatabase();
  const tickets = db.collection(TICKET_COLLECTION);
  const [storedCount, categoryRows, qrMismatches, guestSample] = await Promise.all([
    tickets.countDocuments(),
    tickets.aggregate<{ _id: TicketCategory; count: number }>([
      { $group: { _id: "$category", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]).toArray(),
    tickets.countDocuments({ $expr: { $ne: ["$qrValue", "$regNum"] } }),
    findTicketRecord("ENTGUEST1"),
  ]);

  const result = {
    database: db.databaseName,
    collection: TICKET_COLLECTION,
    sourceCount: sourceRecords.length,
    storedCount,
    byCategory: Object.fromEntries(categoryRows.map(({ _id, count }) => [_id, count])),
    qrPayloadMismatches: qrMismatches,
    sampleLookup: guestSample ? {
      found: true,
      registrationIdMatchesQrPayload: guestSample.regNum === "ENTGUEST1",
      category: guestSample.category,
    } : { found: false },
  };
  console.log(JSON.stringify(result, null, 2));

  if (storedCount !== sourceRecords.length || qrMismatches !== 0 || !guestSample || guestSample.regNum !== "ENTGUEST1") {
    throw new Error("MongoDB ticket data did not pass the source count and QR lookup checks.");
  }
}

main()
  .catch((error: unknown) => {
    console.error("Ticket database verification failed:", error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
