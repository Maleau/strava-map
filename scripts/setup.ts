/**
 * Installation en une commande (macOS, Windows, Linux) : `npm run setup`.
 * 1. crée .env.local s'il n'existe pas (demande l'utilisateur / mot de passe PostgreSQL) ;
 * 2. crée la base si besoin et vérifie que PostGIS est installé ;
 * 3. applique les migrations.
 * Relançable sans risque : ce qui existe déjà n'est pas touché.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { createInterface } from "node:readline/promises";
import postgres from "postgres";
import { runMigrations } from "./lib/migrations";

const ENV_FILE = ".env.local";

async function createEnvFile() {
  // Postgres.app (macOS) : utilisateur = compte du Mac, sans mot de passe.
  // Installeur Windows : utilisateur « postgres », mot de passe choisi à l'installation.
  const defaultUser = process.platform === "win32" ? "postgres" : userInfo().username;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log("Création de .env.local (réglages de l'application).");
  const user = (await rl.question(`Utilisateur PostgreSQL [${defaultUser}] : `)).trim() || defaultUser;
  const password = await rl.question("Mot de passe PostgreSQL (Entrée s'il n'y en a pas) : ");
  rl.close();

  const auth = encodeURIComponent(user) + (password ? ":" + encodeURIComponent(password) : "");
  const url = `postgres://${auth}@localhost:5432/strava_map`;
  const env = readFileSync(".env.local.example", "utf8")
    .replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${url}`)
    .replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET=${randomBytes(32).toString("hex")}`)
    .replace(/^LOCAL_MODE=.*$/m, "LOCAL_MODE=1");
  writeFileSync(ENV_FILE, env);
  console.log("✓ .env.local créé.");
}

async function ensureDatabase(url: string) {
  const target = new URL(url);
  const dbName = decodeURIComponent(target.pathname.slice(1));
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => {}, connect_timeout: 10 });
  try {
    const [exists] = await sql`select 1 from pg_database where datname = ${dbName}`;
    if (!exists) {
      await sql`create database ${sql(dbName)}`;
      console.log(`✓ Base « ${dbName} » créée.`);
    }
    const [postgis] = await sql`select 1 from pg_available_extensions where name = 'postgis'`;
    if (!postgis) {
      throw new Error(
        "PostGIS n'est pas installé dans PostgreSQL. Sous Windows : lancer « Stack Builder » " +
          "(installé avec PostgreSQL) → Spatial Extensions → PostGIS. Voir le README.",
      );
    }
  } finally {
    await sql.end();
  }
}

function explain(e: unknown) {
  const err = e as { code?: string; message?: string };
  if (err.code === "ECONNREFUSED")
    return "PostgreSQL ne répond pas sur localhost. Est-il bien installé et démarré ? (voir le README)";
  if (err.code === "28P01" || err.code === "28000")
    return "Utilisateur ou mot de passe PostgreSQL refusé. Supprime .env.local puis relance `npm run setup`.";
  return err.message ?? String(e);
}

async function main() {
  if (!existsSync(ENV_FILE)) await createEnvFile();
  else console.log("✓ .env.local existe déjà (non modifié).");

  process.loadEnvFile(ENV_FILE);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquant dans .env.local");

  await ensureDatabase(url);
  await runMigrations(url);
  console.log("\nTout est prêt. Lance l'application avec : npm run dev");
}

main().catch((e) => {
  console.error("\n✗ " + explain(e));
  process.exit(1);
});
