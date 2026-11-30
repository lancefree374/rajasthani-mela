import { Db, MongoClient } from "mongodb";
import { EVENT_ID, dateForDay } from "@/lib/event-config";

const configuredUri: string = process.env.MONGODB_URI || process.env.MONGO_URI || "";
function normalizeMongoUri(value: string): string {
  const queryAt = value.indexOf("?");
  if (queryAt < 0) return value;
  const query = value.slice(queryAt + 1);
  // Atlas app names are commonly copied without the `appName=` key. Repair
  // that malformed single-token query without changing credentials or host.
  if (query && !query.includes("=") && !query.includes("&")) {
    return `${value.slice(0, queryAt)}?appName=${encodeURIComponent(query)}`;
  }
  return value;
}
const uri = normalizeMongoUri(configuredUri);
const dbName = process.env.MONGODB_DB || "user";

if (!uri) {
  throw new Error("Define MONGODB_URI or MONGO_URI in the server environment.");
}

type MongoCache = typeof globalThis & {
  mongoClientPromise?: Promise<MongoClient>;
  mongoDatabase?: Db;
  scannerIndexesPromise?: Promise<void>;
};

const mongoCache = globalThis as MongoCache;

export async function getDatabase(): Promise<Db> {
  if (mongoCache.mongoDatabase) return mongoCache.mongoDatabase;
  try {
    mongoCache.mongoClientPromise ??= new MongoClient(uri, {
      connectTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 50,
    }).connect();
    const client = await mongoCache.mongoClientPromise;
    mongoCache.mongoDatabase = client.db(dbName);
    return mongoCache.mongoDatabase;
  } catch (error) {
    mongoCache.mongoClientPromise = undefined;
    mongoCache.mongoDatabase = undefined;
    throw error;
  }
}

export async function closeDatabase() {
  const clientPromise = mongoCache.mongoClientPromise;
  mongoCache.mongoDatabase = undefined;
  mongoCache.mongoClientPromise = undefined;
  if (clientPromise) {
    try {
      const client = await clientPromise;
      await client.close();
    } catch {
      // A failed connection has no live client to close.
    }
  }
}

export async function ensureScannerIndexes(db: Db): Promise<void> {
  mongoCache.scannerIndexesPromise ??= (async () => {
    const checkins = db.collection("rajasthani_mela_checkins");
    await Promise.all([
      db.collection("meḥfil-e-yash-invitations").createIndex({ regNum: 1 }, { name: "regNum_lookup" }),
      checkins.createIndex({ scanKey: 1 }, { name: "unique_event_scan_key", unique: true, sparse: true }),
    ]);

    const legacy = await checkins.find(
      { scanKey: { $exists: false }, regNum: { $type: "string" }, day: { $gte: 1, $lte: 8 } },
      { projection: { _id: 1, regNum: 1, day: 1 } },
    ).toArray();
    for (let offset = 0; offset < legacy.length; offset += 500) {
      const batch = legacy.slice(offset, offset + 500).flatMap((record) => {
        const date = dateForDay(Number(record.day));
        return date ? [{
          updateOne: {
            filter: { _id: record._id, scanKey: { $exists: false } },
            update: { $set: {
              scanKey: `${EVENT_ID}:gate:${date}:${String(record.regNum).toUpperCase()}`,
              eventId: EVENT_ID,
              eventDate: date,
              location: "gate",
              category: "legacy",
            } },
          },
        }] : [];
      });
      if (batch.length) await checkins.bulkWrite(batch, { ordered: false });
    }

    try {
      await checkins.dropIndex("one_checkin_per_day");
    } catch (error) {
      if ((error as { code?: number })?.code !== 27) throw error;
    }

    await Promise.all([
      checkins.createIndex({ eventDate: 1, checkin_time: -1 }, { name: "recent_checkins_by_event_date" }),
      checkins.createIndex({ regNum: 1, eventDate: 1, location: 1 }, { name: "checkins_by_ticket_date_location" }),
    ]);
  })().catch((error) => {
    mongoCache.scannerIndexesPromise = undefined;
    throw error;
  });
  return mongoCache.scannerIndexesPromise;
}
