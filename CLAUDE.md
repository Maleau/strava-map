@AGENTS.md

# Strava Map — contexte projet

Site perso de visualisation d'activités sportives (course à pied, vélo…) :
1. **Heatmap** de toutes les sorties, filtrable par dates et par sport, en mode « Heatmap » (densité) ou « Tracés » (brut).
2. **Zones** (catalogue : bois de Vincennes, bois de Boulogne, parc de Saint-Cloud, tout Paris, 20 arrondissements ; ou zone dessinée à la main) avec **% de complétion** des voies praticables, carte des tronçons faits / à faire, filtrable par dates.

Usage **perso en local** pour l'instant (multi-utilisateurs et déploiement plus tard). Langue : **français** partout (UI, commentaires, messages d'erreur, docs, réponses à l'utilisateur).

Détails techniques (pipeline zones, matching, schéma) : [docs/architecture.md](docs/architecture.md). Doc utilisateur : [README.md](README.md).

## Stack

- **Next.js 16.5** (App Router, Turbopack, `cacheComponents: true`), **React 19.3**, TypeScript, Tailwind 4.
  ⚠️ Next 16 diffère de ce que tu connais : lire `node_modules/next/dist/docs/` avant d'utiliser une API Next (cf. AGENTS.md).
- **Postgres 18 + PostGIS 3.7** en local, accès via la lib `postgres` (tagged templates, pas d'ORM). Migrations SQL brutes dans `db/migrations/`.
- **MapLibre GL 6** (fonds CARTO dark-matter / positron), pas de clé API.
- **OpenStreetMap** : Nominatim (contours) + Overpass (voies, espaces fermés).
- Import : lecture de l'export Strava `.zip` **dans le navigateur** (zip.js, @garmin/fitsdk, parseurs GPX/TCX maison).
- Tests : **vitest**.

## Commandes

```bash
npm run db:start        # Postgres local (dossier .pgdata, port 54329) — à lancer avant tout
npm run db:migrate      # applique db/migrations/*.sql pas encore appliqués
npm run setup           # install grand public multiplateforme : crée .env.local, la base, puis migre
npm run dev             # http://localhost:3000 (dans l'app Claude : preview "strava-map" de .claude/launch.json)
npm test                # vitest (le test de matching utilise la base locale : elle doit tourner)
npm run typecheck       # tsc --noEmit
npm run lint            # eslint
npm run build           # build de prod
npm run db:seed-demo    # données fictives (profil démo)
npm run zones:rebuild -- [slug|id ...]   # reconstruit le réseau des zones (toutes si aucun argument)
psql postgres://postgres@localhost:54329/strava_map   # base locale
```

Avant de déclarer une tâche finie : `npm run typecheck && npm run lint && npm test`, et vérifier dans le navigateur si l'UI est touchée (profil démo : lien sur la page d'accueil quand `DEMO_MODE=1`).

## Environnement local (pièges connus)

- **Node est épinglé** (`brew pin node`) : ne pas le mettre à jour ni le dépingler sans demander. S'il plante au lancement avec une erreur dyld `libsimdjson`, c'est qu'une mise à jour Homebrew de `simdjson` a cassé le lien : recréer un symlink de l'ancienne `.dylib` dans le dossier Cellar de la nouvelle version (voir la mémoire projet).
- `pg_ctl` refuse de démarrer (« multithreaded ») sans `LC_ALL=en_US.UTF-8` : déjà dans `npm run db:start`.
- `.env.local` (non versionné) : `DATABASE_URL`, `SESSION_SECRET`, `DEMO_MODE=1`, `LOCAL_MODE=1`, clés Strava vides. Modèle : `.env.local.example`.
- Le worker MapLibre est copié dans `public/` par les scripts npm (`predev`, `prebuild`, `postinstall`) ; ne pas l'importer via le bundler.
- Scripts npm : rester **compatibles Windows** (pas de `cp`, `rm`, `VAR=…` en préfixe ; passer par `node -e` ou un script `tsx`). Seuls `db:start`/`db:stop` sont propres au Mac de dev (Homebrew). Le README vise un public non technique (Postgres.app / installeur EDB + PostGIS, port 5432) : le garder à jour.
- Overpass est souvent saturé : `src/lib/osm.ts` essaie plusieurs miroirs avec backoff. Construire une zone prend ~20 s à ~2 min (tout Paris : ~100 s, 118 000 tronçons).

## Profils / authentification

Cookie de session JWT `sm_session` (jose, `src/lib/session.ts`). Trois sortes d'athlètes (`athletes.kind`) :
- `local` (id **-2**, `LOCAL_MODE=1`) : profil unique **sans mot de passe**, alimenté par import de l'export Strava. C'est le mode utilisé au quotidien. **Pas sûr en ligne** : il faudra une vraie auth avant tout déploiement.
- `demo` (id **-1**, `DEMO_MODE=1`, désactivé en production) : données fictives.
- `strava` : OAuth Strava (conservé, mais l'API exige un abonnement Strava payant depuis 2026, l'utilisateur n'en a pas). Affiché seulement si `STRAVA_CLIENT_ID` est défini.

## Conventions de code

- **Routes API** : `src/app/api/**/route.ts`, toujours enveloppées dans `handle()` (`src/lib/session.ts`) qui appelle `unstable_rethrow` puis convertit `HttpError` en JSON. Auth : `await requireAthleteId()`. Validation des corps avec **zod v4** (`z.iso.datetime()`…). Paramètres dynamiques typés avec `RouteContext<'/api/zones/[key]'>`. Travail long en arrière-plan avec `after()` ; route à forcer dynamique avec `await connection()`.
- **Pages** : composants serveur minces qui rendent un composant client de `src/components/`. Tout composant qui lit `usePathname`/`useParams`/`useSearchParams` doit être sous `<Suspense>` (sinon erreur de prerender avec `cacheComponents`).
- **Client** : `api<T>()`, `km()`, `pct()`, `rangeQuery()`, `SPORT_LABELS` dans `src/lib/client.ts`. Plage de dates synchronisée dans l'URL via `useDateRange()`.
- **Cartes** : `useMaplibre(style)` renvoie `map` une fois le style chargé ; les effets qui ajoutent sources/couches doivent être **idempotents** (vérifier `getSource`/`getLayer`). Le conteneur de carte est dans une `div` `absolute inset-0` (MapLibre force `position: relative`).
- **SQL** : paramètres via template `postgres` (jamais de concaténation) ; JSON/jsonb avec `tx.json(obj)` (sinon double encodage) ; `int8` est parsé en `number`. Calculs géo en `geography` (mètres) ou en EPSG:3857 avec facteur `cos(lat)`.
- **Gros volumes** : pour toute jointure spatiale sur une zone entière (ex. tout Paris), passer par une **table temporaire indexée GiST** (`create temp table … on commit drop` + `create index … using gist` + `analyze`), sinon le planificateur fait du O(n²). Voir `buildZone`.
- **Migrations** : nouveau fichier `db/migrations/NNN_nom.sql` (numérotation continue, idempotent `if not exists`), puis `npm run db:migrate`. Ne jamais modifier une migration déjà appliquée.
- Commentaires et textes UI en français, concis. Pas de nouvelle dépendance sans raison claire.

## Règles métier clés

- Une zone = ensemble de **tronçons** (≤ 25 m) issus des voies OSM praticables, coupées aux carrefours et au contour.
- Exclus du réseau : autoroutes et voies interdites aux piétons/vélos, trottoirs/traversées cartographiés à part, voies `access=private/no/customers…`, et tout ce qui est **dans un espace fermé** (cimetière, zoo, école, stade/centre sportif, hippodrome, militaire, zone privée ; liste manuelle `MANUAL_CLOSED_AREAS` dans `src/lib/catalog.ts`).
- **Doublons fusionnés** : trottoir/piste/contre-allée parallèle à une rue (≤ 18 m) et 2e chaussée d'un boulevard (même nom, ≤ 30 m) ; la voie gardée voit sa tolérance `match_m` élargie (20 → max 40 m).
- **Tronçon parcouru** : début, milieu et fin à moins de `match_m` du tracé **et** le tracé avance le long du tronçon (une rue juste traversée ne compte pas).
- **Exclusions manuelles** (`way_exclusions`) : par athlète, par way OSM, valables dans toutes ses zones.
- Les passages (`segment_hits`) sont datés → changer la plage de dates ne recalcule rien.
- Après un changement des règles de réseau : `npm run zones:rebuild`. Les passages sont recalculés automatiquement à la réouverture de chaque zone.

## Ajouts courants

- **Zone du catalogue** : une ligne dans `CATALOG` (`src/lib/catalog.ts`) avec l'id OSM (`R123` relation, `W123` way). Trouver l'id sur openstreetmap.org.
- **Espace fermé mal tagué dans OSM** : ajouter `{ osm: "way(id)" | "relation(id)", name }` à `MANUAL_CLOSED_AREAS`, puis reconstruire les zones concernées.
- **Nouveau sport** : libellé dans `SPORT_LABELS` (`src/lib/client.ts`) ; normalisation des types importés dans `normalizeSport` (`src/lib/importer/parse.ts`).

## Données et confidentialité

Les tracés de l'utilisateur sont privés : ils restent dans le navigateur et la base locale. Ne jamais les envoyer à un service externe ni les copier hors du projet. Sorties réseau existantes : tuiles CARTO, Nominatim/Overpass (contour/bbox des zones uniquement), API Strava (mode `strava`).

## Git

Dépôt GitHub **public** [Maleau/strava-map](https://github.com/Maleau/strava-map), branche `main` (suit `origin/main`). Ne committer / pousser que sur demande. Ne jamais committer `.env.local`, `.pgdata/`, ni des exports Strava.

## Pistes pour la suite

- Déploiement : Supabase (activer `postgis`) + Vercel ; `APP_URL`, vraie authentification à la place du profil local, attribution « Powered by Strava » si l'API est utilisée.
- Performance de la zone « Tout Paris » (~20 Mo de GeoJSON) : tuiles vectorielles (`ST_AsMVT`) si besoin.
- Webhook Strava / récupération des tracés détaillés en tâche de fond (mode `strava`).
- Dépendances installées mais non utilisées : `@deck.gl/*`, `terra-draw*` (candidates à supprimer).
