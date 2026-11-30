import { closeDatabase, getDatabase } from "../lib/mongodb";

const legacyName = "me\u1e25fil-e-yash-checkins";
const currentName = "rajasthani_mela_checkins";

async function main() {
  const db = await getDatabase();
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((item) => item.name));
  const hasLegacy = names.has(legacyName);
  const hasCurrent = names.has(currentName);

  if (hasLegacy && hasCurrent) {
    throw new Error("Both old and new check-in collections exist. No collection was changed; merge them before continuing.");
  }
  if (hasLegacy) {
    const oldCollection = db.collection(legacyName);
    const before = await oldCollection.countDocuments();
    await oldCollection.rename(currentName);
    const after = await db.collection(currentName).countDocuments();
    if (after !== before) throw new Error(`The renamed collection count changed (${before} to ${after}).`);
    console.log(JSON.stringify({ database: db.databaseName, renamed: true, collection: currentName, preservedCheckins: after }, null, 2));
    return;
  }

  const count = hasCurrent ? await db.collection(currentName).countDocuments() : 0;
  console.log(JSON.stringify({ database: db.databaseName, renamed: false, collection: currentName, preservedCheckins: count }, null, 2));
}

main()
  .catch((error: unknown) => {
    console.error("Check-in collection migration failed:", error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
