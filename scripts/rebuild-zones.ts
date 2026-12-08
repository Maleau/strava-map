/** Reconstruit le réseau de zones déjà construites. Usage : tsx scripts/rebuild-zones.ts [slug|id ...] (toutes par défaut) */
import { db } from "../src/lib/db";
import { catalogEntry } from "../src/lib/catalog";
import { buildZone, ensureCatalogZone } from "../src/lib/zones";

(async () => {
  const sql = db();
  const keys = process.argv.slice(2);
  // les zones du catalogue jamais ouvertes sont créées
  for (const k of keys) if (catalogEntry(k)) await ensureCatalogZone(k);
  const zones = await sql<{ id: number; name: string; slug: string | null }[]>`
    select id, name, slug from zones where (status in ('ready', 'error', 'pending') or ${keys.length > 0})
    ${keys.length ? sql`and (slug = any(${keys}) or id::text = any(${keys}))` : sql``} order by id`;
  for (const z of zones) {
    const t = Date.now();
    await sql`update zones set status = 'pending' where id = ${z.id}`;
    await buildZone(z.id);
    const [r] = await sql<{ km: number; n: number; info: unknown }[]>`
      select total_length_m / 1000 km, (select count(*)::int from segments where zone_id = z.id) n, build_info info from zones z where id = ${z.id}`;
    console.log(`${z.name}: ${r.km.toFixed(1)} km, ${r.n} tronçons, ${((Date.now() - t) / 1000).toFixed(1)} s`, JSON.stringify(r.info));
  }
  await sql.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
