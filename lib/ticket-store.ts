import { getDatabase } from "@/lib/mongodb";
import type { TicketRecord } from "@/lib/ticket-data";

export const TICKET_COLLECTION = "rajasthani_mela_tickets";

type StoredTicket = TicketRecord & {
  regNumKey: string;
  qrValue: string;
  sourceWorkbook: string;
  seedRunId?: string;
};

function collection() {
  return getDatabase().then((db) => db.collection<StoredTicket>(TICKET_COLLECTION));
}

export async function ensureTicketIndexes() {
  const tickets = await collection();
  await Promise.all([
    tickets.createIndex({ regNumKey: 1 }, { unique: true, name: "ticket_reg_num_unique" }),
    tickets.createIndex({ category: 1, assignedDate: 1 }, { name: "ticket_category_date" }),
  ]);
}

export async function findTicketRecord(regNumKey: string) {
  const tickets = await collection();
  const record = await tickets.findOne(
    { regNumKey },
    { projection: { _id: 0, regNumKey: 0, qrValue: 0, sourceWorkbook: 0, seedRunId: 0 } },
  );
  return record ?? undefined;
}

export async function seedTicketRecords(records: TicketRecord[]) {
  if (!records.length) throw new Error("The Excel source did not contain any ticket records.");
  const tickets = await collection();
  await ensureTicketIndexes();
  const seedRunId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let inserted = 0;
  let updated = 0;

  for (let offset = 0; offset < records.length; offset += 500) {
    const batch = records.slice(offset, offset + 500);
    const operations = batch.map((record) => {
      const regNum = record.regNum.trim();
      const document: StoredTicket = {
        ...record,
        regNum,
        regNumKey: regNum.toUpperCase(),
        qrValue: regNum,
        sourceWorkbook: "data pool.xlsx",
        seedRunId,
      };
      const unset: Record<string, ""> = {};
      if (record.assignedDate) document.assignedDate = record.assignedDate;
      else {
        delete document.assignedDate;
        unset.assignedDate = "";
      }
      if (record.subcategory) document.subcategory = record.subcategory;
      else {
        delete document.subcategory;
        unset.subcategory = "";
      }
      return {
        updateOne: {
          filter: { regNumKey: document.regNumKey },
          update: {
            $set: document,
            ...(Object.keys(unset).length ? { $unset: unset } : {}),
          },
          upsert: true,
        },
      };
    });
    const result = await tickets.bulkWrite(operations, { ordered: false });
    inserted += result.upsertedCount;
    updated += result.modifiedCount;
  }

  const removed = await tickets.deleteMany({ seedRunId: { $ne: seedRunId } });
  const total = await tickets.countDocuments();
  return { total, inserted, updated, removed: removed.deletedCount };
}
