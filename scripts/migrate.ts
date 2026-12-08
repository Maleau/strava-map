import { runMigrations } from "./lib/migrations";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL manquant (voir .env.local)");
  process.exit(1);
}
runMigrations(url).catch((e) => {
  console.error(e);
  process.exit(1);
});
