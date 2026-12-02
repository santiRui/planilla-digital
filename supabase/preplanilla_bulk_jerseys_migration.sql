-- Ejecutar en Supabase antes de guardar varios dorsales desde la preplanilla.
-- La funcion actualiza todos los dorsales en una transaccion, incluso intercambios.
create or replace function public.update_match_jerseys(p_match_id uuid, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  home_id uuid;
  away_id uuid;
  temporary_number integer;
  change_row record;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'No hay dorsales para actualizar';
  end if;
  if jsonb_array_length(p_changes) = 0 then
    raise exception 'No hay dorsales para actualizar';
  end if;

  select home_team_id, away_team_id into home_id, away_id
  from public.matches where id = p_match_id;
  if not found then
    raise exception 'Partido no encontrado';
  end if;

  -- Bloquear los planteles evita que dos mesas cambien dorsales al mismo tiempo.
  perform 1 from public.players
  where team_id in (home_id, away_id)
  order by team_id, id for update;

  if exists (
    select 1 from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
    where c.player_id is null or c.jersey_number is null or c.jersey_number not between 0 and 999
  ) or exists (
    select 1 from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
    group by c.player_id having count(*) > 1
  ) or exists (
    select 1 from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
    left join public.players p on p.id = c.player_id
    where p.id is null or p.team_id not in (home_id, away_id)
  ) then
    raise exception 'Dorsales o jugadores invalidos para este partido';
  end if;

  if exists (
    select 1 from public.players p
    left join jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
      on c.player_id = p.id
    where p.team_id in (home_id, away_id)
    group by p.team_id, coalesce(c.jersey_number, p.jersey_number)
    having count(*) > 1
  ) then
    raise exception 'Ese dorsal ya pertenece a otro jugador del equipo' using errcode = '23505';
  end if;

  -- El indice UNIQUE es inmediato; se usan dorsales temporales negativos dentro
  -- de la misma transaccion para permitir permutas sin exponer estados parciales.
  select least(-1, coalesce(min(jersey_number), 0) - 1) into temporary_number
  from public.players where team_id in (home_id, away_id);
  for change_row in
    select c.player_id, c.jersey_number
    from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
  loop
    update public.players set jersey_number = temporary_number
    where id = change_row.player_id;
    temporary_number := temporary_number - 1;
  end loop;

  for change_row in
    select c.player_id, c.jersey_number
    from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
  loop
    update public.players set jersey_number = change_row.jersey_number
    where id = change_row.player_id;
  end loop;
end;
$$;

revoke all on function public.update_match_jerseys(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_match_jerseys(uuid, jsonb) to service_role;
