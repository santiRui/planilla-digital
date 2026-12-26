-- Run manually in Supabase ONLY after reviewing the bracket and authorizing live changes.
-- Converts three finished regular-season games into quarterfinal first legs without
-- changing their scores, dates, officials or actas. Creates the missing games only.
begin;

do $$
declare
  v_tournament_id uuid := '0a81ec78-f289-400a-acc9-7872bebc90ab';
  slot record;
  v_series_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext(v_tournament_id::text));

  if not exists (
    select 1 from public.tournaments
    where id = v_tournament_id and name = 'Masculino PRO - CL 26' and format = 'normal'
  ) then
    raise exception 'Tournament identity or format changed; no changes made';
  end if;

  if exists (select 1 from public.playoff_series where playoff_series.tournament_id = v_tournament_id)
     or exists (
       select 1 from public.matches
       where matches.tournament_id = v_tournament_id and phase <> 'fase_regular'
     ) then
    raise exception 'Playoffs already exist; no changes made';
  end if;

  if (
    select count(*) from public.matches
    where matches.tournament_id = v_tournament_id
      and phase = 'fase_regular' and status = 'finalizado'
  ) <> 38 then
    raise exception 'Regular-season results changed since the bracket was checked; no changes made';
  end if;

  -- Lock and verify each exact result, including team identity and original phase.
  perform 1 from public.matches
  where matches.tournament_id = v_tournament_id
    and matches.id in (
      'e39ec9f5-ebc5-449c-9876-6d8330057d0e',
      '7650119a-3f88-47fd-b0f8-a8c3653485ac',
      '55e09d12-5570-4eea-aa38-714304ce5780'
    )
  for update;

  if (
    select count(*) from public.matches m
    join (values
      ('e39ec9f5-ebc5-449c-9876-6d8330057d0e'::uuid, '790b9562-d852-4449-b5cd-359e6c36930e'::uuid, '4423b8e4-1603-4f19-8181-61817f929623'::uuid, 50, 55),
      ('7650119a-3f88-47fd-b0f8-a8c3653485ac'::uuid, 'c79ed387-455b-4f69-9ff8-ab17e1e81012'::uuid, '5f7ea83a-f2a9-4e3f-9e30-b27ef7db0bae'::uuid, 35, 44),
      ('55e09d12-5570-4eea-aa38-714304ce5780'::uuid, '0b855814-92b3-48f5-b183-a9fcc06e44ce'::uuid, '82188e96-86d8-4488-a63c-0799136e9001'::uuid, 75, 43)
    ) as expected(id, home_id, away_id, home_score, away_score)
      on m.id = expected.id
     and m.home_team_id = expected.home_id and m.away_team_id = expected.away_id
     and m.home_score = expected.home_score and m.away_score = expected.away_score
    where m.tournament_id = v_tournament_id and m.phase = 'fase_regular'
      and m.status = 'finalizado' and m.playoff_series_id is null
      and m.series_game_number is null
  ) <> 3 then
    raise exception 'One of the three first legs changed; no changes made';
  end if;

  insert into public.tournament_playoff_config
    (tournament_id, qualified_teams, best_of_cuartos, best_of_semifinal, best_of_final, tiebreak_mode)
  values (v_tournament_id, 8, 2, 2, 1, 'labas')
  on conflict (tournament_id) do update set
    qualified_teams = excluded.qualified_teams,
    best_of_cuartos = excluded.best_of_cuartos,
    best_of_semifinal = excluded.best_of_semifinal,
    best_of_final = excluded.best_of_final,
    tiebreak_mode = excluded.tiebreak_mode;

  -- Seeds after removing the three results: 1-8, 2-7, 3-6, 4-5.
  for slot in select * from (values
    (1, '043b9d68-4c84-4947-8826-01fc302599bb'::uuid, '0e8987f5-a732-478c-8f31-b93959df6d1e'::uuid, null::uuid),
    (2, '790b9562-d852-4449-b5cd-359e6c36930e'::uuid, '4423b8e4-1603-4f19-8181-61817f929623'::uuid, 'e39ec9f5-ebc5-449c-9876-6d8330057d0e'::uuid),
    (3, 'c79ed387-455b-4f69-9ff8-ab17e1e81012'::uuid, '5f7ea83a-f2a9-4e3f-9e30-b27ef7db0bae'::uuid, '7650119a-3f88-47fd-b0f8-a8c3653485ac'::uuid),
    (4, '0b855814-92b3-48f5-b183-a9fcc06e44ce'::uuid, '82188e96-86d8-4488-a63c-0799136e9001'::uuid, '55e09d12-5570-4eea-aa38-714304ce5780'::uuid)
  ) as bracket(series_index, home_id, away_id, first_match_id)
  loop
    insert into public.playoff_series
      (tournament_id, phase, series_index, home_team_id, away_team_id, best_of)
    values (v_tournament_id, 'cuartos', slot.series_index, slot.home_id, slot.away_id, 2)
    returning id into v_series_id;

    if slot.first_match_id is not null then
      update public.matches set
        phase = 'cuartos', round = 1, playoff_series_id = v_series_id, series_game_number = 1,
        zone_code = null
      where id = slot.first_match_id;
    else
      insert into public.matches
        (tournament_id, home_team_id, away_team_id, phase, round, status, playoff_series_id, series_game_number)
      values (v_tournament_id, slot.home_id, slot.away_id, 'cuartos', 1, 'programado', v_series_id, 1);
    end if;

    insert into public.matches
      (tournament_id, home_team_id, away_team_id, phase, round, status, playoff_series_id, series_game_number)
    values (v_tournament_id, slot.away_id, slot.home_id, 'cuartos', 2, 'programado', v_series_id, 2);
  end loop;
end $$;

commit;
