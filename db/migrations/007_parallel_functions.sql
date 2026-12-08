-- Fonctions géométriques pour repérer les voies doublons (trottoirs, pistes cyclables
-- séparées, chaussées séparées d'un boulevard). Géométries en EPSG:3857, `f` = cos(latitude)
-- pour convertir les distances en mètres.

-- Le point p est-il « à côté » du tronçon k : décalage latéral entre 1 m et lim (m),
-- et projection dans l'emprise de k (pas dans son prolongement) ?
create or replace function sm_beside(p geometry, k geometry, f float8, lim float8) returns boolean
language sql immutable parallel safe as $$
  select case when l2 = 0 then false else
    t between -0.25 and 1.25 and abs(cr) / sqrt(l2) * f between 1 and lim end
  from (
    select vx * vx + vy * vy as l2,
           ((st_x(p) - ax) * vx + (st_y(p) - ay) * vy) / nullif(vx * vx + vy * vy, 0) as t,
           vx * (st_y(p) - ay) - vy * (st_x(p) - ax) as cr
    from (select st_x(st_startpoint(k)) ax, st_y(st_startpoint(k)) ay,
                 st_x(st_endpoint(k)) - st_x(st_startpoint(k)) vx,
                 st_y(st_endpoint(k)) - st_y(st_startpoint(k)) vy) a
  ) b
$$;

-- |cos| de l'angle entre deux tronçons (1 = parallèles)
create or replace function sm_parallel(a geometry, b geometry) returns float8
language sql immutable parallel safe as $$
  select coalesce(abs(ax * bx + ay * by) / nullif(sqrt(ax * ax + ay * ay) * sqrt(bx * bx + by * by), 0), 0)
  from (select st_x(st_endpoint(a)) - st_x(st_startpoint(a)) ax, st_y(st_endpoint(a)) - st_y(st_startpoint(a)) ay,
               st_x(st_endpoint(b)) - st_x(st_startpoint(b)) bx, st_y(st_endpoint(b)) - st_y(st_startpoint(b)) by) v
$$;

-- Hiérarchie des voies : 3 = rue / route, 2 = desserte / chemin carrossable, 1 = chemin piéton / cyclable
create or replace function sm_rank(highway text) returns int
language sql immutable parallel safe as $$
  select case
    when highway in ('footway', 'cycleway', 'path', 'steps', 'bridleway', 'corridor') then 1
    when highway in ('service', 'track') then 2
    else 3 end
$$;
