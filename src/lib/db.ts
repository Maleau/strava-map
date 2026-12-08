import postgres from "postgres";

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquant (voir .env.local.example)");
  return postgres(url, {
    max: 5,
    // bigint Strava ids -> number (sûr jusqu'à 2^53)
    types: {
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
    transform: { undefined: null },
  });
}

export function db(): postgres.Sql {
  if (!globalForDb.sql) globalForDb.sql = createClient();
  return globalForDb.sql;
}
