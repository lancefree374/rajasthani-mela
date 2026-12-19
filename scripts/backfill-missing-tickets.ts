import fs from "node:fs/promises";
import path from "node:path";
import { MongoBulkWriteError, type Document } from "mongodb";
import { getTicketRecords, type TicketRecord } from "../lib/ticket-data";
import { closeDatabase, getDatabase } from "../lib/mongodb";
import { ensureTicketIndexes, TICKET_COLLECTION } from "../lib/ticket-store";

const EXPECTED_SOURCE_COUNT = 84135;
const BATCH_SIZE = 500;

type StoredTicketIdentity = Document & {
  regNumKey?: unknown;
  regNum?: unknown;
  category?: unknown;
  name?: unknown;
};

function normalizedId(value: unknown) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function legacyVendorRecord(
  record: TicketRecord,
  storedByKey: Map<string, StoredTicketIdentity>,
) {
  const match = record.regNum.match(/^VENDOR([1-9]\d{0,2}|1000)$/i);
  if (!match || record.category !== "vendor") return undefined;
  const legacy = storedByKey.get(match[1]);
  if (
    legacy?.category !== "vendor" ||
    normalizedId(legacy.name) !== normalizedId(record.name)
  ) {
    return undefined;
  }
  return match[1];
}

function storedTicket(record: TicketRecord, seedRunId: string) {
  const regNum = record.regNum.trim();
  return {
    ...record,
    regNum,
    regNumKey: regNum.toUpperCase(),
    qrValue: regNum,
    sourceWorkbook: "data pool.xlsx",
    seedRunId,
  };
}

async function main() {
  const apply = process.argv.includes("--apply");
  const sourceRecords = await getTicketRecords();
  const sourceKeys = new Set(sourceRecords.map((record) => normalizedId(record.regNum)));
  const sourceDuplicateCount = sourceRecords.length - sourceKeys.size;
  const db = await getDatabase();
  const tickets = db.collection<StoredTicketIdentity>(TICKET_COLLECTION);
  const databaseCount = await tickets.countDocuments();
  const storedRecords = await tickets.find(
    {},
    { projection: { _id: 0, regNumKey: 1, regNum: 1, category: 1, name: 1 } },
  ).toArray();
  const storedKeys = new Set<string>();
  const storedByKey = new Map<string, StoredTicketIdentity>();
  let databaseDuplicateCount = 0;
  let malformedStoredCount = 0;

  for (const record of storedRecords) {
    const key = normalizedId(record.regNumKey) || normalizedId(record.regNum);
    const regNumKey = normalizedId(record.regNumKey);
    const regNum = normalizedId(record.regNum);
    if (!key || (regNumKey && regNum && regNumKey !== regNum)) {
      malformedStoredCount += 1;
      continue;
    }
    if (storedKeys.has(key)) databaseDuplicateCount += 1;
    storedKeys.add(key);
    storedByKey.set(key, record);
  }

  const existingRecords: TicketRecord[] = [];
  const missingRecords: TicketRecord[] = [];
  const legacyVendorKeys = new Set<string>();
  let exactExistingCount = 0;
  for (const record of sourceRecords) {
    const key = normalizedId(record.regNum);
    if (storedKeys.has(key)) {
      existingRecords.push(record);
      exactExistingCount += 1;
      continue;
    }
    const legacyKey = legacyVendorRecord(record, storedByKey);
    if (legacyKey && !legacyVendorKeys.has(legacyKey)) {
      legacyVendorKeys.add(legacyKey);
      existingRecords.push(record);
      continue;
    }
    missingRecords.push(record);
  }
  const unmatchedDatabaseCount = storedRecords.length - exactExistingCount - legacyVendorKeys.size;

  const preflight = {
    sourceCount: sourceRecords.length,
    sourceUniqueCount: sourceKeys.size,
    sourceDuplicateCount,
    databaseCount,
    existingSourceCount: existingRecords.length,
    legacyVendorAliasCount: legacyVendorKeys.size,
    missingCount: missingRecords.length,
    unmatchedDatabaseCount,
    databaseDuplicateCount,
    malformedStoredCount,
    mode: apply ? "apply" : "dry-run",
  };
  console.log(JSON.stringify(preflight, null, 2));

  if (
    sourceRecords.length !== EXPECTED_SOURCE_COUNT ||
    sourceDuplicateCount !== 0 ||
    databaseDuplicateCount !== 0 ||
    malformedStoredCount !== 0 ||
    unmatchedDatabaseCount !== 0
  ) {
    throw new Error("Preflight checks failed; no ticket records were inserted.");
  }

  if (!apply) {
    console.log("Dry run only; MongoDB was not modified.");
    return;
  }

  await ensureTicketIndexes();
  const seedRunId = `backfill-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let imported = 0;
  let duplicate = 0;
  let failed = 0;

  for (let offset = 0; offset < missingRecords.length; offset += BATCH_SIZE) {
    const batch = missingRecords.slice(offset, offset + BATCH_SIZE);
    try {
      const result = await tickets.insertMany(
        batch.map((record) => storedTicket(record, seedRunId)),
        { ordered: false },
      );
      imported += result.insertedCount;
    } catch (error) {
      if (!(error instanceof MongoBulkWriteError)) {
        failed += batch.length;
        console.error(
          `Ticket insert batch failed: ${error instanceof Error ? error.message : "Unknown error"}`,
        );
        continue;
      }

      imported += error.insertedCount;
      const writeErrors = Array.isArray(error.writeErrors)
        ? error.writeErrors
        : [error.writeErrors];
      for (const writeError of writeErrors) {
        if (writeError.code === 11000) duplicate += 1;
        else failed += 1;
      }
      failed += Math.max(0, batch.length - error.insertedCount - writeErrors.length);
    }
  }

  const finalCount = await tickets.countDocuments();
  const finalRecords = await tickets.find(
    {},
    { projection: { _id: 0, regNumKey: 1, regNum: 1, category: 1, name: 1 } },
  ).toArray();
  const finalKeys = new Set<string>();
  const finalStoredByKey = new Map<string, StoredTicketIdentity>();
  for (const record of finalRecords) {
    const key = normalizedId(record.regNumKey) || normalizedId(record.regNum);
    if (!key) continue;
    finalKeys.add(key);
    finalStoredByKey.set(key, record);
  }
  const presentSourceCount = sourceRecords.filter((record) =>
    finalKeys.has(normalizedId(record.regNum)) ||
    Boolean(legacyVendorRecord(record, finalStoredByKey)),
  ).length;
  const missingAfterImport = sourceKeys.size - presentSourceCount;
  const reportDirectory = path.join(process.cwd(), "output", "tickets");
  const reportName = `ticket-backfill-missing-ids-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`;
  const reportPath = path.join(reportDirectory, reportName);
  await fs.mkdir(reportDirectory, { recursive: true });
  await fs.writeFile(
    reportPath,
    `regNum\r\n${missingRecords.map((record) => `"${record.regNum.replace(/"/g, '""')}"`).join("\r\n")}\r\n`,
    { flag: "wx" },
  );

  const result = {
    ...preflight,
    imported,
    existing: existingRecords.length,
    failed,
    duplicate,
    finalDatabaseCount: finalCount,
    sourceIdsPresentAfterImport: presentSourceCount,
    missingAfterImport,
    allSourceIdsPresent: presentSourceCount === EXPECTED_SOURCE_COUNT,
    missingIdsReport: reportPath,
  };
  console.log(JSON.stringify(result, null, 2));

  if (
    imported + existingRecords.length + failed + duplicate !== EXPECTED_SOURCE_COUNT ||
    finalCount !== EXPECTED_SOURCE_COUNT ||
    presentSourceCount !== EXPECTED_SOURCE_COUNT
  ) {
    throw new Error("Post-import verification failed; review the reported counts and missing IDs.");
  }
}

main()
  .catch((error: unknown) => {
    console.error(
      "Ticket backfill failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
