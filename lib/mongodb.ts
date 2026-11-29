import { Db, MongoClient } from "mongodb";

const uri: string = process.env.MONGODB_URI || process.env.MONGO_URI || "";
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

export async function ensureScannerIndexes(db: Db): Promise<void> {
  mongoCache.scannerIndexesPromise ??= Promise.all([
    db.collection("meḥfil-e-yash-invitations").createIndex(
      { regNum: 1 },
      { name: "regNum_lookup" },
    ),
    db.collection("meḥfil-e-yash-checkins").createIndex(
      { regNum: 1, day: 1 },
      { name: "one_checkin_per_day", unique: true },
    ),
    db.collection("meḥfil-e-yash-checkins").createIndex(
      { day: 1, checkin_time: -1 },
      { name: "recent_checkins_by_day" },
    ),
  ]).then(() => undefined).catch((error) => {
    mongoCache.scannerIndexesPromise = undefined;
    throw error;
  });
  return mongoCache.scannerIndexesPromise;
}
