-- Ejecutar en Supabase antes de editar dorsales desde un partido en juego.
-- El jugador y la preplanilla se actualizan en la misma transaccion.
create or replace function public.update_live_match_jersey(
  p_match_id uuid,
  p_player_id uuid,
  p_jersey_number integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  match_row public.matches%rowtype;
  preplanilla_row public.match_preplanilla_state%rowtype;
  player_team_id uuid;
  team_state jsonb;
begin
  if p_jersey_number is null or p_jersey_number not between 0 and 999 then
    raise exception 'El dorsal debe estar entre 0 y 999';
  end if;

  select * into match_row from public.matches where id = p_match_id for update;
  if not found or match_row.status <> 'en_juego' then
    raise exception 'El partido no esta en juego';
  end if;

  select * into preplanilla_row from public.match_preplanilla_state
  where match_id = p_match_id for update;
  if not found then
    raise exception 'No hay una preplanilla guardada para este partido';
  end if;

  select team_id into player_team_id from public.players
  where id = p_player_id for update;
  if not found or player_team_id not in (match_row.home_team_id, match_row.away_team_id) then
    raise exception 'El jugador no pertenece a este partido';
  end if;

  if player_team_id = match_row.home_team_id then
    team_state := preplanilla_row.home_state;
  else
    team_state := preplanilla_row.away_state;
  end if;
  -- La restriccion UNIQUE(team_id, jersey_number) protege tambien contra
  -- dorsales ocupados por jugadores que no participan de este encuentro.
  update public.players set jersey_number = p_jersey_number where id = p_player_id;
  team_state := jsonb_set(
    team_state,
    '{jerseyByPlayerId}',
    coalesce(team_state->'jerseyByPlayerId', '{}'::jsonb)
      || jsonb_build_object(p_player_id::text, p_jersey_number),
    true
  );

  if player_team_id = match_row.home_team_id then
    update public.match_preplanilla_state
    set home_state = team_state, updated_at = now()
    where match_id = p_match_id;
    preplanilla_row.home_state := team_state;
  else
    update public.match_preplanilla_state
    set away_state = team_state, updated_at = now()
    where match_id = p_match_id;
    preplanilla_row.away_state := team_state;
  end if;

  return jsonb_build_object(
    'homeState', preplanilla_row.home_state,
    'awayState', preplanilla_row.away_state
  );
end;
$$;

revoke all on function public.update_live_match_jersey(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.update_live_match_jersey(uuid, uuid, integer)
  to service_role;

-- Una cola offline puede contener intercambios de dorsales: confirmar todo
-- junto evita que una permuta falle por la restriccion UNIQUE intermedia.
create or replace function public.update_live_match_jerseys(
  p_match_id uuid,
  p_changes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  match_row public.matches%rowtype;
  preplanilla_row public.match_preplanilla_state%rowtype;
  temporary_number integer;
  change_row record;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' or
    jsonb_array_length(p_changes) not between 1 and 30 then
    raise exception 'La lista de dorsales debe contener entre 1 y 30 cambios';
  end if;

  select * into match_row from public.matches where id = p_match_id for update;
  if not found or match_row.status <> 'en_juego' then
    raise exception 'El partido no esta en juego';
  end if;
  select * into preplanilla_row from public.match_preplanilla_state
  where match_id = p_match_id for update;
  if not found then
    raise exception 'No hay una preplanilla guardada para este partido';
  end if;

  perform 1 from public.players
  where team_id in (match_row.home_team_id, match_row.away_team_id)
  order by team_id, id for update;

  if exists (
    select 1 from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
    where c.player_id is null or c.jersey_number is null or c.jersey_number not between 0 and 999
  ) or exists (
    select 1 from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
    group by c.player_id having count(*) > 1
  ) or exists (
    select 1
    from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
    left join public.players p on p.id = c.player_id
    -- El dueño del dorsal puede estar fuera del acta, pero debe ser del partido.
    where p.id is null or p.team_id not in (match_row.home_team_id, match_row.away_team_id)
  ) then
    raise exception 'Hay dorsales o jugadores invalidos para este partido';
  end if;

  if exists (
    select 1 from public.players p
    left join jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
      on c.player_id = p.id
    where p.team_id in (match_row.home_team_id, match_row.away_team_id)
    group by p.team_id, coalesce(c.jersey_number, p.jersey_number)
    having count(*) > 1
  ) then
    raise exception 'Ese dorsal ya pertenece a otro jugador del equipo' using errcode = '23505';
  end if;

  select least(-1, coalesce(min(jersey_number), 0) - 1) into temporary_number
  from public.players where team_id in (match_row.home_team_id, match_row.away_team_id);
  for change_row in
    select c.player_id, c.jersey_number, p.team_id
    from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
    join public.players p on p.id = c.player_id
  loop
    update public.players set jersey_number = temporary_number where id = change_row.player_id;
    temporary_number := temporary_number - 1;
  end loop;

  for change_row in
    select c.player_id, c.jersey_number, p.team_id
    from jsonb_to_recordset(p_changes) as c(player_id uuid, jersey_number integer)
    join public.players p on p.id = c.player_id
  loop
    update public.players set jersey_number = change_row.jersey_number where id = change_row.player_id;
    if change_row.team_id = match_row.home_team_id then
      preplanilla_row.home_state := jsonb_set(
        preplanilla_row.home_state, '{jerseyByPlayerId}',
        coalesce(preplanilla_row.home_state->'jerseyByPlayerId', '{}'::jsonb)
          || jsonb_build_object(change_row.player_id::text, change_row.jersey_number), true
      );
    else
      preplanilla_row.away_state := jsonb_set(
        preplanilla_row.away_state, '{jerseyByPlayerId}',
        coalesce(preplanilla_row.away_state->'jerseyByPlayerId', '{}'::jsonb)
          || jsonb_build_object(change_row.player_id::text, change_row.jersey_number), true
      );
    end if;
  end loop;
  update public.match_preplanilla_state
  set home_state = preplanilla_row.home_state,
      away_state = preplanilla_row.away_state,
      updated_at = now()
  where match_id = p_match_id;

  return jsonb_build_object(
    'homeState', preplanilla_row.home_state,
    'awayState', preplanilla_row.away_state
  );
end;
$$;

revoke all on function public.update_live_match_jerseys(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.update_live_match_jerseys(uuid, jsonb)
  to service_role;
