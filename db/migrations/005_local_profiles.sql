-- Profils sans Strava (import d'export / de fichiers GPX) : pas de jetons OAuth.
alter table athletes alter column access_token drop not null;
alter table athletes alter column refresh_token drop not null;
alter table athletes alter column token_expires_at drop not null;
alter table athletes add column if not exists kind text not null default 'strava'
  check (kind in ('strava', 'local', 'demo'));
update athletes set kind = 'demo' where id = -1;
-- origine des activités : API Strava, export Strava (.zip) ou fichier isolé
alter table activities add column if not exists source text not null default 'api';
