-- Tracés découpés en petits morceaux (≤ 32 sommets) : index spatial beaucoup plus sélectif
-- et calculs de distance rapides pour le matching tronçon <-> activité.
create table if not exists track_pieces (
  id          bigserial primary key,
  activity_id bigint not null references activities(id) on delete cascade,
  athlete_id  bigint not null,
  start_date  timestamptz not null,
  geom        geography(LineString, 4326) not null
);
create index if not exists track_pieces_activity on track_pieces (activity_id);
create index if not exists track_pieces_geom_gix on track_pieces using gist (geom);
