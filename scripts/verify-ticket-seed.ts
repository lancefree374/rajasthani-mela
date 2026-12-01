import { getTicketRecords, type TicketCategory } from "../lib/ticket-data";
import { closeDatabase, getDatabase } from "../lib/mongodb";
import { findTicketRecord, TICKET_COLLECTION } from "../lib/ticket-store";
import { EVENT_ID } from "../lib/event-config";
import { buildScanKey, TICKET_SCAN_POLICIES } from "../lib/scan-policy";
import { hasCompleteChokiPrintMapping } from "../lib/choki-print-config";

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
  const chokiGroups = new Map<string, string[]>();
  const chokiFormatCounts = { qr_only: 0, name_qr: 0, unclassified: 0 };
  for (const record of sourceRecords.filter((item) => item.category === "choki_dhani")) {
    const group = record.subcategory || "Uncategorized";
    const ids = chokiGroups.get(group) ?? [];
    ids.push(record.regNum);
    chokiGroups.set(group, ids);
    if (record.printFormat === "qr_only") chokiFormatCounts.qr_only += 1;
    else if (record.printFormat === "name_qr") chokiFormatCounts.name_qr += 1;
    else chokiFormatCounts.unclassified += 1;
  }
  const vendorRecords = sourceRecords.filter((record) => record.category === "vendor");
  const vendorIds = new Set(vendorRecords.map((record) => record.regNum));
  const vendorRangeComplete = vendorIds.size === 1000 && Array.from({ length: 1000 }, (_, index) => String(index + 1)).every((id) => vendorIds.has(id));
  const chokiRecord = sourceRecords.find((record) => record.category === "choki_dhani");
  const gateOnFirstDay = chokiRecord && buildScanKey(EVENT_ID, TICKET_SCAN_POLICIES.choki_dhani, "gate", chokiRecord.dateAssignment, "2026-12-24", chokiRecord.regNum);
  const gateOnLastDay = chokiRecord && buildScanKey(EVENT_ID, TICKET_SCAN_POLICIES.choki_dhani, "gate", chokiRecord.dateAssignment, "2026-12-31", chokiRecord.regNum);
  const dinnerOnFirstDay = chokiRecord && buildScanKey(EVENT_ID, TICKET_SCAN_POLICIES.choki_dhani, "dinner", chokiRecord.dateAssignment, "2026-12-24", chokiRecord.regNum);
  const scanPolicyValidated = Boolean(gateOnFirstDay && gateOnFirstDay === gateOnLastDay && gateOnFirstDay !== dinnerOnFirstDay);
  const chokiMappingComplete = hasCompleteChokiPrintMapping(sourceRecords.filter((record) => record.category === "choki_dhani"));

  const result = {
    database: db.databaseName,
    collection: TICKET_COLLECTION,
    sourceCount: sourceRecords.length,
    storedCount,
    byCategory: Object.fromEntries(categoryRows.map(({ _id, count }) => [_id, count])),
    qrPayloadMismatches: qrMismatches,
    chokiGroups: Array.from(chokiGroups, ([category, ids]) => ({ category, count: ids.length, firstId: ids[0], lastId: ids[ids.length - 1] })),
    chokiFormatCounts,
    chokiScanPolicy: { gateRepeatUsesSameEventKey: gateOnFirstDay === gateOnLastDay, dinnerUsesIndependentKey: gateOnFirstDay !== dinnerOnFirstDay },
    chokiPrintMappingComplete: chokiMappingComplete,
    vendorScanPolicyConfigured: TICKET_SCAN_POLICIES.vendor !== null,
    vendor: { count: vendorRecords.length, uniqueIds: vendorIds.size, rangeIsExactlyOneToOneThousand: vendorRangeComplete },
    sampleLookup: guestSample ? {
      found: true,
      registrationIdMatchesQrPayload: guestSample.regNum === "ENTGUEST1",
      category: guestSample.category,
    } : { found: false },
  };
  console.log(JSON.stringify(result, null, 2));

  if (
    storedCount !== sourceRecords.length || qrMismatches !== 0 || !guestSample || guestSample.regNum !== "ENTGUEST1" ||
    chokiFormatCounts.qr_only !== 6400 || chokiFormatCounts.name_qr !== 2300 || chokiFormatCounts.unclassified !== 0 ||
    vendorRecords.length !== 1000 || !vendorRangeComplete || !scanPolicyValidated || TICKET_SCAN_POLICIES.vendor !== null
  ) {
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
