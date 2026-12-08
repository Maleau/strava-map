-- Rayon de détection par tronçon : élargi pour les rues larges dont on a fusionné
-- les trottoirs / chaussées séparées.
alter table segments add column if not exists match_m real not null default 20;
-- Résumé de construction (km exclus, km fusionnés…)
alter table zones add column if not exists build_info jsonb;
-- Voies marquées « inaccessibles » à la main (par athlète, valable dans toutes les zones)
create table if not exists way_exclusions (
  athlete_id bigint not null references athletes(id) on delete cascade,
  osm_way_id bigint not null,
  name       text,
  created_at timestamptz not null default now(),
  primary key (athlete_id, osm_way_id)
);
