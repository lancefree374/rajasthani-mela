import { getTicketRecords } from "../lib/ticket-data";
import { closeDatabase } from "../lib/mongodb";
import { seedTicketRecords } from "../lib/ticket-store";

async function main() {
  const records = await getTicketRecords();
  const result = await seedTicketRecords(records);
  console.log(JSON.stringify({ sourceRecords: records.length, ...result }, null, 2));
}

main()
  .catch((error: unknown) => {
    console.error("Ticket database seeding failed:", error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
