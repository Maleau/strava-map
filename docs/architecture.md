# Architecture

Référence technique de Strava Map. Pour les règles de travail et les commandes, voir [CLAUDE.md](../CLAUDE.md). Pour l'usage, voir [README.md](../README.md).

## Vue d'ensemble

```
Navigateur                                   Serveur Next.js (route handlers)          Postgres + PostGIS
──────────                                   ────────────────────────────────          ──────────────────
ImportView ── lit le .zip (zip.js, FIT, GPX) ─► POST /api/import ── setTrack ──────────► activities, track_pieces
HeatmapView ◄── polylignes ──────────────────── GET /api/activities ◄──────────────────── activities
ZonesList / ZoneView ◄── % + GeoJSON ───────── GET /api/zones[/key] ── buildZone ───────► zones, segments
                                                    │   (after())  ── Nominatim/Overpass (OSM)
                                                    └─ ensureMatched ── matchHits ──────► segment_hits, zone_matches
ZoneView (clic voie) ──────────────────────────► POST /api/exclusions ────────────────────► way_exclusions
```

## Arborescence

| Chemin | Rôle |
|---|---|
| `src/app/` | Pages (`/`, `/zones`, `/zones/[key]`, `/zones/new`, `/import`) et routes API |
| `src/app/api/auth/*` | `strava/login`, `strava/callback`, `demo`, `local`, `logout` |
| `src/app/api/activities` | Activités de l'athlète sur une plage de dates (`?from&to`) : `{id, t: sport, d: date, m: distance, p: polyline}` + liste des sports |
| `src/app/api/import` | Lots d'activités importées (≤ 50, validées par zod), dédoublonnage, remplacement d'un tracé simplifié par un détaillé |
| `src/app/api/sync` | Synchronisation via l'API Strava (profils `strava` uniquement) |
| `src/app/api/zones` | `GET` liste + % ; `POST` crée une zone dessinée |
| `src/app/api/zones/[key]` | `key` = slug du catalogue ou id. Construit la zone en arrière-plan si besoin (`after()`), `?retry=1`, `?fields=stats` (complétion seule), `?from&to&types=Run,Ride` (passages filtrés par dates et sports ; `sports` = nombre d'activités par sport dans la zone sur la période), `?acts=only:1,2` / `except:3` (choix d'activités ; `activities` = activités passées dans la zone, sans ce filtre, avec `zm` = longueur de voies couverte), `DELETE` (zones perso) |
| `src/app/api/exclusions` | `POST {wayId, excluded, name?}` : exclusion manuelle d'une voie |
| `src/components/` | Composants client (cartes, panneaux, import) |
| `src/lib/` | Logique serveur (voir ci-dessous) + `client.ts` (helpers navigateur) |
| `src/lib/importer/` | Code navigateur : `parse.ts` (GPX, TCX, FIT, CSV Strava, gzip, Douglas-Peucker), `archive.ts` (lecture du zip, envoi par lots) |
| `db/migrations/` | Schéma SQL versionné |
| `scripts/` | `migrate.ts`, `seed-demo.ts`, `rebuild-zones.ts`, `make-test-export.ts` (fausse archive Strava) |
| `tests/` | `osm.test.ts`, `matching.test.ts` (base locale requise), `importer.test.ts`, `fixtures.ts` |

## Modules `src/lib`

| Fichier | Contenu |
|---|---|
| `db.ts` | Singleton `db()` (lib `postgres`) |
| `session.ts` | Cookie JWT, `requireAthleteId()`, `handle()` (gestion d'erreurs des routes) |
| `errors.ts` | `HttpError(status, message)` |
| `local.ts` / `demo.ts` | Profils local (-2) et démo (-1) |
| `strava.ts` / `sync.ts` | OAuth, refresh token, pagination, streams GPS, budget de rate limit, reprise (`backfill_done`) |
| `tracks.ts` | `setTrack` (stocke et découpe le tracé), `matchHits` (calcul des passages) |
| `osm.ts` | `fetchBoundary`, `fetchNetwork` (Overpass, miroirs + backoff), filtres `isAccessibleWay` / `isClosedArea`, `splitAtIntersections` |
| `catalog.ts` | Catalogue des zones + `MANUAL_CLOSED_AREAS` |
| `zones.ts` | `buildZone`, `ensureMatched`, `zoneCompletion`, `zoneGeometry`, `listZones`, `setWayExcluded` |
| `range.ts` | Parsing `?from&to` |

## Schéma de données

| Table | Colonnes clés | Notes |
|---|---|---|
| `athletes` | `id`, `kind` (`strava`/`local`/`demo`), tokens (nullables), `backfill_done` | id Strava, ou -1 / -2 |
| `activities` | `id`, `athlete_id`, `sport_type`, `start_date`, `distance_m`, `summary_polyline`, `track` (geography), `track_detailed`, `source` (`api`/`import`) | id Strava ; sans id Strava, id dérivé d'un sha256 |
| `track_pieces` | `activity_id`, `start_date`, `geom` | Tracé coupé en morceaux de ≤ 32 sommets, pour un index spatial sélectif |
| `zones` | `slug` (catalogue), `kind`, `owner_athlete_id`, `osm_ref`, `geom`, `total_length_m`, `status`, `error`, `build_started_at`, `build_info` (jsonb) | `status` : `pending → building → ready / error` ; un `building` de plus de 10 min peut être repris |
| `segments` | `zone_id`, `osm_way_id`, `name`, `highway`, `geom`, `length_m`, `match_m` | Tronçons ≤ 25 m |
| `segment_hits` | `segment_id`, `activity_id`, `athlete_id`, `activity_date` | Passages datés |
| `zone_matches` | `zone_id`, `athlete_id` | Passages à jour pour ce couple |
| `way_exclusions` | `athlete_id`, `osm_way_id`, `name` | Exclusions manuelles |
| `schema_migrations` | `name` | Migrations appliquées |

Fonctions SQL (migration 007) : `sm_beside(p, k, f, lim)` (point « à côté » d'un tronçon), `sm_parallel(a, b)` (|cos| de l'angle), `sm_rank(highway)` (1 piéton/cyclable, 2 desserte, 3 rue).

## Pipeline d'une zone (`buildZone`)

Une seule transaction ; le statut passe en `building` via un `update … where` qui sert de verrou.

1. **Contour** : Nominatim (`osm_ref`) pour le catalogue, polygone dessiné (≤ 40 km²) pour une zone perso.
2. **Réseau** : une requête Overpass sur la bbox renvoie les ways `highway=*` et les espaces fermés (+ `MANUAL_CLOSED_AREAS`). Filtre `isAccessibleWay`.
3. **Découpage** : coupure aux carrefours (nœuds partagés), découpe au contour (`ST_Intersection`), puis tronçons ≤ 25 m (`ST_LineSubstring`).
4. **Espaces fermés** : polygones assemblés (`ST_BuildArea`), rétrécis de 4 m, dans une table temporaire indexée. On supprime les tronçons dont le milieu est à l'intérieur. Les km retirés par espace vont dans `build_info`.
5. **Doublons** : copie EPSG:3857 indexée (`seg_tmp`). Un tronçon est supprimé si son début, son milieu et sa fin sont « à côté » (décalage latéral 1 m à `lim`, projection dans l'emprise) d'une voie parallèle (|cos| > 0,85) :
   - de rang supérieur à ≤ 18 m (trottoir, piste ou contre-allée) ;
   - ou de même nom et de rang 3 à ≤ 30 m (chaussée séparée).
   La voie gardée prend `match_m = min(40, 20 + distance)`.
6. **Fin** : `total_length_m`, `build_info`, `status = 'ready'`, et `zone_matches` est vidé pour forcer le recalcul des passages.

Temps observés : 10e arr. ~25 s, bois de Vincennes ~80 s, tout Paris ~100 s. Le temps est surtout passé sur Overpass.

## Matching (`matchHits`)

- Candidats : tronçons à moins de 40 m d'un `track_piece` (index GiST).
- Le tronçon est parcouru si son début, son milieu et sa fin sont tous à moins de `match_m` du tracé, **et** si les points du tracé les plus proches du début et de la fin du tronçon sont distants d'au moins 0,5 × sa longueur. Ce test de direction écarte les rues simplement traversées.
- Déclenché par `ensureMatched` à l'ouverture d'une zone, ou par `setTrack` pour une nouvelle activité (seulement sur les zones déjà dans `zone_matches`).
- `zoneCompletion(range)` : somme des longueurs des tronçons qui ont un passage dans la plage, sur le total. Les voies de `way_exclusions` sont retirées des deux côtés.

## Import de l'export Strava (navigateur)

`activities.csv` donne les noms, types, ids Strava et le fichier de chaque activité. Les tracés viennent de `activities/*.gpx|.tcx|.fit` (éventuellement `.gz`). Chaque tracé est simplifié par Douglas-Peucker deux fois : à 2 m pour le matching, à 8 m pour la polyligne de la heatmap. L'envoi se fait par lots de 20 vers `/api/import`. Les photos ne sont jamais lues.

## Front

- `useMaplibre(style)` : crée la carte et expose `map` après `style.load`. `fitTo` et `panelPadding` cadrent la vue en tenant compte du panneau latéral.
- `useMapLabels(map)` (`useMaplibre.ts`) : affiche / masque les couches `symbol` du fond CARTO (textes), préférence commune dans `localStorage`.
- Panneaux flottants repliables (`PanelToggle`, état dans `localStorage`) ; pastilles de sports partagées (`SportFilter`) ; liste d'activités avec recherche et cases (`ActivityList`, choix en mémoire seulement : `only` + ids ou « toutes sauf » + ids, envoyé à l'API sous la forme la plus courte).
- `HeatmapView` : tous les sports sont chargés une fois, le filtre par sport est fait côté client. Modes `heat` et `raw` (préférence dans `localStorage`).
- `ZoneView` : les tronçons sont une source GeoJSON avec `id` = id du tronçon. L'état fait/à faire/exclu est porté par `feature-state`, pour qu'un changement de dates ou de sports ne recharge pas la géométrie (sports choisis dans l'URL, `?types=`). Un clic sur une voie la sélectionne (filtre sur la propriété `w` = way OSM).
- `ZoneDraw` : dessin de polygone maison (clics sur la carte).

## Déploiement (non fait)

- Base : Supabase ou tout Postgres avec PostGIS ; `npm run db:migrate` avec son `DATABASE_URL`.
- Hébergement : Vercel ou équivalent Node. `after()` doit pouvoir durer jusqu'à ~2 min pour construire une grosse zone ; sinon, sortir la construction dans un job.
- À faire avant d'ouvrir le site :
  - une vraie authentification, car le profil `local` n'a pas de mot de passe ;
  - `DEMO_MODE=0`, `SESSION_SECRET` fort, `APP_URL` ;
  - le domaine déclaré dans l'app Strava ;
  - l'attribution OSM/CARTO (déjà présente) et « Powered by Strava » si l'API est utilisée ;
  - Overpass et Nominatim publics ont des quotas, il faudrait une instance dédiée ou un cache.
