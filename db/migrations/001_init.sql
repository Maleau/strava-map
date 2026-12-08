-- Strava Map — schéma initial (Postgres + PostGIS, compatible Supabase)
create extension if not exists postgis;

create table if not exists athletes (
  id               bigint primary key,            -- id Strava
  firstname        text,
  lastname         text,
  profile_url      text,
  access_token     text not null,
  refresh_token    text not null,
  token_expires_at timestamptz not null,
  last_synced_at   timestamptz,
  created_at       timestamptz not null default now()
);

create table if not exists activities (
  id               bigint primary key,            -- id Strava
  athlete_id       bigint not null references athletes(id) on delete cascade,
  name             text,
  sport_type       text not null,
  start_date       timestamptz not null,
  distance_m       double precision,
  summary_polyline text,
  -- tracé utilisé pour la complétion : détaillé (streams) si dispo, sinon summary
  track            geography(LineString, 4326),
  track_detailed   boolean not null default false,
  -- true quand on a déjà tenté de récupérer les streams (évite de réessayer en boucle)
  streams_fetched  boolean not null default false
);
create index if not exists activities_athlete_date on activities (athlete_id, start_date);
create index if not exists activities_track_gix on activities using gist (track);

create table if not exists zones (
  id               serial primary key,
  slug             text unique,                   -- zones du catalogue
  name             text not null,
  kind             text not null check (kind in ('catalog', 'custom')),
  owner_athlete_id bigint references athletes(id) on delete cascade,
  osm_ref          text,                          -- ex. R18047835
  geom             geography(MultiPolygon, 4326),
  total_length_m   double precision,
  status           text not null default 'pending' check (status in ('pending', 'building', 'ready', 'error')),
  error            text,
  created_at       timestamptz not null default now()
);

create table if not exists segments (
  id          bigserial primary key,
  zone_id     int not null references zones(id) on delete cascade,
  osm_way_id  bigint,
  name        text,
  highway     text,
  geom        geography(LineString, 4326) not null,
  length_m    double precision not null
);
create index if not exists segments_zone on segments (zone_id);
create index if not exists segments_geom_gix on segments using gist (geom);

-- Un tronçon a été parcouru par une activité (date dénormalisée pour filtrer vite)
create table if not exists segment_hits (
  segment_id    bigint not null references segments(id) on delete cascade,
  activity_id   bigint not null references activities(id) on delete cascade,
  athlete_id    bigint not null,
  activity_date timestamptz not null,
  primary key (segment_id, activity_id)
);
create index if not exists segment_hits_athlete_date on segment_hits (athlete_id, activity_date);
create index if not exists segment_hits_activity on segment_hits (activity_id);

-- Zones dont le calcul des passages est à jour pour un athlète
create table if not exists zone_matches (
  zone_id     int not null references zones(id) on delete cascade,
  athlete_id  bigint not null references athletes(id) on delete cascade,
  matched_at  timestamptz not null default now(),
  primary key (zone_id, athlete_id)
);

create table if not exists schema_migrations (
  name       text primary key,
  applied_at timestamptz not null default now()
);
