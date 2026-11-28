-- Varios juegos en la misma sala (settings.game):
--   blind   ⏱️ ¡Clavado! (a ciegas; con settings.clock = visible/fade es el "Reto del 10")
--   reflex  ⚡ Reflejos (toca al ponerse verde; gana el más rápido)
--   guess   🔢 Adivina el número (años del banco o preguntas propias del anfitrión)
--   auction 💰 Subasta de segundos (bolsa de tiempo; gana quien más aguanta pulsando, todos pagan)
-- Los modos y opciones que no aplican a un juego se ignoran al usarlos (no se borran), así al volver
-- al juego anterior siguen como estaban.

-- ───────────── Columnas nuevas ─────────────
alter table clv_rooms add column if not exists questions jsonb not null default '[]'::jsonb;

alter table clv_rounds drop constraint if exists clv_rounds_target_ms_check;
alter table clv_rounds add constraint clv_rounds_target_ms_check check (target_ms between 0 and 600000);
alter table clv_rounds
  add column if not exists question text,
  add column if not exists unit text,
  add column if not exists answer numeric,
  add column if not exists prize int,
  add column if not exists bank_id int;

alter table clv_attempts drop constraint if exists clv_attempts_elapsed_ms_check;
alter table clv_attempts add constraint clv_attempts_elapsed_ms_check check (elapsed_ms between 0 and 1800000);
alter table clv_attempts drop constraint if exists clv_attempts_status_check;
alter table clv_attempts add constraint clv_attempts_status_check
  check (status in ('pending', 'ok', 'dnf', 'void', 'early'));
alter table clv_attempts
  add column if not exists answer numeric,
  add column if not exists err_num numeric;

-- Banco de preguntas "¿En qué año…?"
create table if not exists clv_bank_years (
  id serial primary key,
  question text not null,
  answer int not null
);
alter table clv_bank_years enable row level security;
revoke all on clv_bank_years from anon, authenticated;

-- ───────────── Ajustes ─────────────
create or replace function clv__settings(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  d constant jsonb := '{"game":"blind","mode":"classic","start":"together","rounds":8,"min_ms":3000,"max_ms":30000,
    "precision":"tenths","no_over":false,"scoring":"position","bonus":true,"sound":true,"theme":"neutral",
    "clock":"hidden","source":"years","bank_ms":60000}';
  s jsonb := d || coalesce(p, '{}'::jsonb);
  v_min int;
  v_max int;
  v_rounds int;
  v_bank int;
begin
  begin v_min := (s->>'min_ms')::numeric::int; exception when others then v_min := 3000; end;
  begin v_max := (s->>'max_ms')::numeric::int; exception when others then v_max := 30000; end;
  begin v_rounds := (s->>'rounds')::numeric::int; exception when others then v_rounds := 8; end;
  begin v_bank := (s->>'bank_ms')::numeric::int; exception when others then v_bank := 60000; end;
  v_min := least(300000, greatest(50, coalesce(v_min, 3000)));
  v_max := least(300000, greatest(50, coalesce(v_max, 30000)));
  if v_max < v_min then v_max := v_min; end if;
  v_rounds := least(20, greatest(3, coalesce(v_rounds, 8)));
  v_bank := least(300000, greatest(10000, coalesce(v_bank, 60000)));
  return jsonb_build_object(
    'game', case when s->>'game' in ('blind','reflex','guess','auction') then s->>'game' else 'blind' end,
    'mode', case when s->>'mode' in ('classic','king','turns','host','ladder','elimination') then s->>'mode' else 'classic' end,
    'start', case when s->>'start' in ('together','solo') then s->>'start' else 'together' end,
    'rounds', v_rounds,
    'min_ms', v_min,
    'max_ms', v_max,
    'precision', case when s->>'precision' in ('seconds','tenths','ms') then s->>'precision' else 'tenths' end,
    'no_over', coalesce((s->>'no_over')::boolean, false),
    'scoring', case when s->>'scoring' in ('position','precision') then s->>'scoring' else 'position' end,
    'bonus', coalesce((s->>'bonus')::boolean, true),
    'sound', coalesce((s->>'sound')::boolean, true),
    'theme', case when s->>'theme' in ('neutral','xmas') then s->>'theme' else 'neutral' end,
    'clock', case when s->>'clock' in ('hidden','fade','visible') then s->>'clock' else 'hidden' end,
    'source', case when s->>'source' in ('years','custom') then s->>'source' else 'years' end,
    'bank_ms', v_bank
  );
end $$;

-- Rondas totales de la partida (con preguntas propias, no más que preguntas haya)
create or replace function clv__total_rounds(r clv_rooms) returns int
language sql stable security definer set search_path = public as $$
  select case
    when r.settings->>'game' = 'guess' and r.settings->>'source' = 'custom'
      then least((r.settings->>'rounds')::int, greatest(1, jsonb_array_length(r.questions)))
    else (r.settings->>'rounds')::int
  end;
$$;

-- ¿Se juega con eliminación? (la subasta no)
create or replace function clv__is_elim(s jsonb) returns boolean
language sql immutable set search_path = public as $$
  select s->>'mode' = 'elimination' and s->>'game' <> 'auction';
$$;

-- ───────────── Rondas ─────────────
create or replace function clv__set_target(p_room uuid, p_round int, p_target int, p_chosen_by uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  s jsonb;
  g text;
  v_q text;
  v_a numeric;
  v_u text;
  v_bank int;
  v_phase text;
begin
  select * into r from clv_rooms where id = p_room;
  s := r.settings;
  g := s->>'game';
  delete from clv_rounds where room_id = p_room and round = p_round;

  if g = 'guess' then
    if s->>'source' = 'custom' then
      v_q := r.questions->(p_round - 1)->>'q';
      v_a := (r.questions->(p_round - 1)->>'a')::numeric;
      v_u := nullif(r.questions->(p_round - 1)->>'u', '');
    else
      select b.id, b.question, b.answer into v_bank, v_q, v_a from clv_bank_years b
      where b.id not in (select x.bank_id from clv_rounds x where x.room_id = p_room and x.bank_id is not null)
      order by random() limit 1;
    end if;
    insert into clv_rounds (room_id, round, target_ms, question, answer, unit, bank_id, deadline)
    values (p_room, p_round, 0, coalesce(v_q, '¿?'), coalesce(v_a, 0), v_u, v_bank,
            clock_timestamp() + interval '60 seconds');
    v_phase := 'counting';
  elsif g = 'reflex' then
    insert into clv_rounds (room_id, round, target_ms) values (p_room, p_round, 0);
    v_phase := 'target';
  elsif g = 'auction' then
    insert into clv_rounds (room_id, round, target_ms, prize)
    values (p_room, p_round, 0, 1 + floor(random() * 3)::int);
    v_phase := 'target';
  else
    insert into clv_rounds (room_id, round, target_ms, chosen_by, deadline)
    values (p_room, p_round, p_target, p_chosen_by,
            case when s->>'start' = 'solo'
                 then clock_timestamp() + make_interval(secs => (p_target * 3 + 60000) / 1000.0) end);
    v_phase := case when s->>'start' = 'solo' then 'counting' else 'target' end;
  end if;

  insert into clv_attempts (room_id, round, player_id)
  select p_room, p_round, p.id from clv_players p
  where p.room_id = p_room and (p.eliminated_round is null or not clv__is_elim(s));
  update clv_rooms set round = p_round, chooser_id = null, choose_deadline = null,
    phase = v_phase, version = version + 1
  where id = p_room;
end $$;

create or replace function clv__begin_round(p_room uuid, p_round int) returns void
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  s jsonb;
  v_chooser uuid;
  v_ids uuid[];
begin
  select * into r from clv_rooms where id = p_room;
  s := r.settings;
  if s->>'game' <> 'blind' then
    perform clv__set_target(p_room, p_round, 0, null);
    return;
  end if;
  if s->>'mode' = 'king' and p_round > 1 then
    select a.player_id into v_chooser from clv_attempts a
    where a.room_id = p_room and a.round = p_round - 1 and a.rank = 1 and a.status = 'ok'
    order by random() limit 1;
  elsif s->>'mode' = 'turns' then
    select array_agg(id order by joined_at, id) into v_ids
    from clv_players where room_id = p_room and eliminated_round is null;
    if v_ids is not null then
      v_chooser := v_ids[((p_round - 1) % array_length(v_ids, 1)) + 1];
    end if;
  elsif s->>'mode' = 'host' then
    v_chooser := r.host_player_id;
  end if;

  if v_chooser is not null then
    update clv_rooms set phase = 'choosing', round = p_round, chooser_id = v_chooser,
      choose_deadline = clock_timestamp() + interval '30 seconds', version = version + 1
    where id = p_room;
  else
    perform clv__set_target(p_room, p_round, clv__pick_target(s, p_round), null);
  end if;
end $$;

-- Arranque de la ronda: 3-2-1 compartido (Reflejos: el verde llega en un momento al azar)
create or replace function clv__go(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  g text;
  v_go timestamptz;
  v_deadline timestamptz;
  v_target int;
begin
  select * into r from clv_rooms where id = p_room;
  g := r.settings->>'game';
  select target_ms into v_target from clv_rounds where room_id = p_room and round = r.round;
  if g = 'reflex' then
    v_go := clock_timestamp() + make_interval(secs => 2.5 + random() * 3.5);
    v_deadline := v_go + interval '6 seconds';
  elsif g = 'auction' then
    v_go := clock_timestamp() + interval '3.5 seconds';
    v_deadline := v_go + make_interval(secs => ((r.settings->>'bank_ms')::int + 5000) / 1000.0);
  else
    v_go := clock_timestamp() + interval '3.5 seconds';
    v_deadline := v_go + make_interval(secs => (v_target * 3 + 10000) / 1000.0);
  end if;
  update clv_rounds set go_at = v_go, deadline = v_deadline where room_id = p_room and round = r.round;
  update clv_rooms set phase = 'counting', version = version + 1 where id = p_room;
end $$;

create or replace function clv__close_round(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  s jsonb;
  g text;
  rd clv_rounds;
  v_tgt numeric;
  v_thr numeric;
  v_no_over boolean;
  v_precision boolean;
  v_bonus boolean;
  v_max int;
  v_cnt int;
  v_worst int;
  v_losers int;
  v_total int;
begin
  select * into r from clv_rooms where id = p_room;
  s := r.settings;
  g := s->>'game';
  select * into rd from clv_rounds where room_id = p_room and round = r.round;

  update clv_attempts set status = 'dnf' where room_id = p_room and round = r.round and status = 'pending';

  if g = 'auction' then
    -- Gana quien más aguantó (si hay empate arriba, nadie). Todos pagan lo que aguantaron.
    update clv_attempts set rank = null, points = 0, err_ms = null, clavado = false, over = false
    where room_id = p_room and round = r.round;
    select max(elapsed_ms) into v_max from clv_attempts
    where room_id = p_room and round = r.round and status = 'ok';
    select count(*) into v_cnt from clv_attempts
    where room_id = p_room and round = r.round and status = 'ok' and elapsed_ms = v_max;
    if coalesce(v_max, 0) > 0 and v_cnt = 1 then
      update clv_attempts set rank = 1, points = coalesce(rd.prize, 1)
      where room_id = p_room and round = r.round and status = 'ok' and elapsed_ms = v_max;
    end if;
  else
    v_tgt := case g when 'guess' then rd.answer when 'reflex' then 0 else rd.target_ms end;
    v_thr := least(250, greatest(20, rd.target_ms * 0.01));
    v_no_over := g in ('blind', 'guess') and (s->>'no_over')::boolean;
    v_precision := g = 'blind' and s->>'scoring' = 'precision';
    v_bonus := g in ('blind', 'guess') and (s->>'bonus')::boolean;

    with a as (
      select player_id, status,
        case when status = 'ok' then (case when g = 'guess' then answer else elapsed_ms::numeric end) end as val
      from clv_attempts where room_id = p_room and round = r.round
    ), b as (
      select *, val - v_tgt as err, abs(val - v_tgt) as aerr,
        (v_no_over and status = 'ok' and val > v_tgt) as is_over
      from a
    ), c as (
      select *, case when status <> 'ok' then 2 when is_over then 1 else 0 end as grp from b
    ), rk as (
      select *, rank() over (order by grp, coalesce(aerr, 0)) as rnk,
        (status = 'ok' and not is_over and
          case g when 'blind' then aerr <= v_thr when 'guess' then aerr = 0 else false end) as hit
      from c
    )
    update clv_attempts t set
      rank = rk.rnk,
      err_ms = case when g = 'guess' then null else round(rk.err)::int end,
      err_num = case when g = 'guess' then rk.err end,
      over = rk.is_over,
      clavado = coalesce(rk.hit, false),
      points = case
        when rk.status <> 'ok' then 0
        when v_precision then
          case when rk.is_over then 0 else greatest(0, round(100 * (1 - rk.aerr / greatest(v_tgt, 1))))::int end
          + case when v_bonus and rk.hit then 25 else 0 end
        else
          (case rk.rnk when 1 then 10 when 2 then 8 when 3 then 6 when 4 then 5 when 5 then 4
                       when 6 then 3 when 7 then 2 when 8 then 1 else 0 end)
          + case when v_bonus and rk.hit then 3 else 0 end
      end
    from rk
    where t.room_id = p_room and t.round = r.round and t.player_id = rk.player_id;

    if clv__is_elim(s) then
      select max(rank), count(*) into v_worst, v_total from clv_attempts where room_id = p_room and round = r.round;
      select count(*) into v_losers from clv_attempts where room_id = p_room and round = r.round and rank = v_worst;
      if v_total > 1 and v_losers < v_total then
        update clv_players p set eliminated_round = r.round
        from clv_attempts a
        where a.room_id = p_room and a.round = r.round and a.rank = v_worst and p.id = a.player_id;
      end if;
    end if;
  end if;

  update clv_rounds set closed = true where room_id = p_room and round = r.round;
  update clv_rooms set phase = 'results', version = version + 1 where id = p_room;
end $$;

-- Ranking: con p_reveal se enseña cuánto tiempo gastó cada uno en la subasta
drop function if exists clv__scores(uuid);
create or replace function clv__scores(p_room uuid, p_reveal boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  with room as (select * from clv_rooms where id = p_room),
  tot as (
    select p.id, p.name, p.emoji, p.eliminated_round, p.joined_at,
      coalesce(sum(a.points) filter (where rd.closed), 0)::int as points,
      count(*) filter (where rd.closed and a.status = 'ok')::int as played,
      count(*) filter (where rd.closed and a.clavado)::int as clavados,
      coalesce(sum(a.elapsed_ms) filter (where rd.closed and a.status = 'ok'), 0)::int as spent
    from clv_players p
    left join clv_attempts a on a.player_id = p.id
    left join clv_rounds rd on rd.room_id = a.room_id and rd.round = a.round
    where p.room_id = p_room
    group by p.id
  ),
  ranked as (
    select tot.*,
      case
        when clv__is_elim((select settings from room))
          then rank() over (order by coalesce(eliminated_round, 1000000) desc, points desc)
        when (select settings->>'game' from room) = 'auction'
          then rank() over (order by points desc, spent asc)
        else rank() over (order by points desc)
      end as rnk
    from tot
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'player_id', id, 'name', name, 'emoji', emoji, 'points', points, 'rank', rnk,
      'eliminated_round', eliminated_round, 'played', played, 'clavados', clavados,
      'spent', case when p_reveal then spent end
    ) order by rnk, lower(name)), '[]'::jsonb)
  from ranked;
$$;

create or replace function clv__round_results(p_room uuid, p_round int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'player_id', a.player_id, 'elapsed_ms', a.elapsed_ms, 'err_ms', a.err_ms, 'status', a.status,
      'rank', a.rank, 'points', a.points, 'clavado', a.clavado, 'over', a.over,
      'answer', a.answer, 'err_num', a.err_num
    ) order by a.rank nulls last, coalesce(abs(a.err_num), abs(a.err_ms)) nulls last,
               a.elapsed_ms desc nulls last, p.name), '[]'::jsonb)
  from clv_attempts a join clv_players p on p.id = a.player_id
  where a.room_id = p_room and a.round = p_round;
$$;

-- Lo que le queda de bolsa a un jugador en la subasta (rondas cerradas)
create or replace function clv__bank_left(p_room uuid, p_player uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, (select (settings->>'bank_ms')::int from clv_rooms where id = p_room)
    - coalesce((select sum(a.elapsed_ms) from clv_attempts a
                join clv_rounds rd on rd.room_id = a.room_id and rd.round = a.round
                where a.room_id = p_room and a.player_id = p_player and a.status = 'ok' and rd.closed), 0))::int;
$$;

-- ───────────── RPC públicas ─────────────
create or replace function clv_get_state(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r clv_rooms;
  rd clv_rounds;
  me clv_attempts;
  v_is_host boolean;
  g text;
  rr jsonb;
  res jsonb;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, false);
  v_is_host := r.host_player_id = p_player_id;
  g := r.settings->>'game';

  res := jsonb_build_object(
    'phase', r.phase,
    'version', r.version,
    'code', r.code,
    'server_now', clv__ms(clock_timestamp()),
    'is_host', v_is_host,
    'me_id', p_player_id,
    'settings', r.settings,
    'round', r.round,
    'total_rounds', clv__total_rounds(r),
    'questions_count', jsonb_array_length(r.questions),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'emoji', p.emoji,
                                          'is_host', p.id = r.host_player_id,
                                          'eliminated_round', p.eliminated_round)
                       order by p.joined_at, p.id)
      from clv_players p where p.room_id = r.id), '[]'::jsonb)
  );
  if v_is_host then
    res := res || jsonb_build_object('host_pin', r.host_pin);
    if r.phase = 'lobby' then
      res := res || jsonb_build_object('questions', r.questions);
    end if;
  end if;
  if g = 'auction' then
    res := res || jsonb_build_object('my_bank_left', clv__bank_left(r.id, p_player_id));
  end if;

  if r.phase = 'choosing' then
    res := res || jsonb_build_object(
      'chooser_id', r.chooser_id,
      'choose_deadline', clv__ms(r.choose_deadline),
      'prev_results', case when r.round > 1 then clv__round_results(r.id, r.round - 1) end
    );
  elsif r.phase in ('target', 'counting', 'results') then
    select * into rd from clv_rounds where room_id = r.id and round = r.round;
    select * into me from clv_attempts where room_id = r.id and round = r.round and player_id = p_player_id;
    res := res || jsonb_build_object(
      'target_ms', rd.target_ms,
      'chosen_by', rd.chosen_by,
      'question', rd.question,
      'unit', rd.unit,
      'prize', rd.prize,
      'started_at', clv__ms(rd.started_at),
      'go_at', clv__ms(rd.go_at),
      'deadline', clv__ms(rd.deadline),
      'participant_ids', coalesce((select jsonb_agg(player_id) from clv_attempts
                                   where room_id = r.id and round = r.round), '[]'::jsonb),
      'ready_ids', coalesce((select jsonb_agg(player_id) from clv_attempts
                             where room_id = r.id and round = r.round and ready), '[]'::jsonb),
      'done_ids', coalesce((select jsonb_agg(player_id) from clv_attempts
                            where room_id = r.id and round = r.round and status <> 'pending'), '[]'::jsonb),
      'my_attempt', case when me.player_id is null then null else
        jsonb_build_object('ready', me.ready, 'status', me.status, 'elapsed_ms', me.elapsed_ms,
                           'answer', me.answer) end
    );
    if r.phase = 'results' then
      rr := clv__round_results(r.id, r.round);
      if g = 'auction' then
        -- Faroles: de los demás solo se sabe quién ganó, no cuánto aguantó nadie
        rr := (select jsonb_agg(case when x->>'player_id' = p_player_id::text then x
                                     else x - 'elapsed_ms' end)
               from jsonb_array_elements(rr) x);
      end if;
      res := res || jsonb_build_object(
        'answer', rd.answer,
        'round_results', rr,
        'scores', clv__scores(r.id, false)
      );
    end if;
  elsif r.phase = 'final' then
    res := res || jsonb_build_object(
      'scores', clv__scores(r.id, true),
      'history', coalesce((
        select jsonb_agg(jsonb_build_object('round', x.round, 'target_ms', x.target_ms,
                                            'question', x.question, 'answer', x.answer, 'unit', x.unit,
                                            'prize', x.prize,
                                            'results', clv__round_results(r.id, x.round)) order by x.round)
        from clv_rounds x where x.room_id = r.id and x.closed), '[]'::jsonb)
    );
  end if;
  return res;
end $$;

-- Preguntas propias del anfitrión: [{q: texto, a: número, u: unidad opcional}]
create or replace function clv_set_questions(p_code text, p_player_id uuid, p_secret uuid, p_questions jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  v jsonb := '[]'::jsonb;
  x jsonb;
  v_q text;
  v_a numeric;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase not in ('lobby', 'final') then raise exception 'Solo se puede cambiar en la sala de espera'; end if;
  if jsonb_typeof(coalesce(p_questions, '[]'::jsonb)) <> 'array' then raise exception 'Preguntas no válidas'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_questions, '[]'::jsonb)) loop
    v_q := left(trim(coalesce(x->>'q', '')), 140);
    begin v_a := (x->>'a')::numeric; exception when others then v_a := null; end;
    if v_q <> '' and v_a is not null and abs(v_a) < 1e12 then
      v := v || jsonb_build_array(jsonb_build_object('q', v_q, 'a', v_a,
                                                    'u', left(trim(coalesce(x->>'u', '')), 12)));
    end if;
  end loop;
  if jsonb_array_length(v) > 30 then raise exception 'Máximo 30 preguntas'; end if;
  update clv_rooms set questions = v, version = version + 1 where id = r.id;
  return jsonb_build_object('ok', true, 'count', jsonb_array_length(v));
end $$;

create or replace function clv_start(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase <> 'lobby' then return jsonb_build_object('ok', true); end if;
  if r.settings->>'game' = 'guess' and r.settings->>'source' = 'custom' and jsonb_array_length(r.questions) = 0 then
    raise exception 'Añade al menos una pregunta';
  end if;
  delete from clv_rounds where room_id = r.id;
  update clv_players set eliminated_round = null where room_id = r.id;
  perform clv__begin_round(r.id, 1);
  return jsonb_build_object('ok', true);
end $$;

-- Respuesta de "Adivina el número"
create or replace function clv_answer(p_code text, p_player_id uuid, p_secret uuid, p_round int, p_answer numeric)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, true);
  if r.round <> p_round or r.phase <> 'counting' or r.settings->>'game' <> 'guess' then
    return jsonb_build_object('ok', true, 'late', true);
  end if;
  if p_answer is null or abs(p_answer) >= 1e12 then raise exception 'Escribe un número'; end if;
  update clv_attempts set status = 'ok', answer = p_answer
  where room_id = r.id and round = r.round and player_id = p_player_id and status = 'pending';
  if found then
    update clv_rooms set version = version + 1 where id = r.id;
    perform clv__maybe_advance(r.id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_submit(p_code text, p_player_id uuid, p_secret uuid, p_round int,
                                      p_elapsed_ms int, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  rd clv_rounds;
  g text;
  v_el int := p_elapsed_ms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, true);
  g := r.settings->>'game';
  if r.round <> p_round or r.phase <> 'counting' or g = 'guess' then
    return jsonb_build_object('ok', true, 'late', true);
  end if;
  if p_status not in ('ok', 'void', 'early') then raise exception 'Estado no válido'; end if;
  if p_status = 'early' and g <> 'reflex' then raise exception 'Estado no válido'; end if;
  if p_status = 'ok' then
    if v_el is null or v_el < 0 or v_el > 1800000 or (v_el < 1 and g <> 'auction') then
      raise exception 'Tiempo no válido';
    end if;
  end if;
  select * into rd from clv_rounds where room_id = r.id and round = r.round;
  if p_status = 'ok' and (g <> 'blind' or r.settings->>'start' = 'together')
     and (rd.go_at is null or clock_timestamp() < rd.go_at - interval '2 seconds') then
    raise exception 'Todavía no ha empezado la cuenta';
  end if;
  if g = 'auction' and p_status = 'ok' then
    v_el := least(v_el, clv__bank_left(r.id, p_player_id));
  end if;
  update clv_attempts set status = p_status,
    elapsed_ms = case when p_status = 'ok' then v_el end
  where room_id = r.id and round = r.round and player_id = p_player_id and status = 'pending';
  if found then
    update clv_rooms set version = version + 1 where id = r.id;
    perform clv__maybe_advance(r.id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_tick(p_code text, p_player_id uuid, p_secret uuid, p_round int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  rd clv_rounds;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, true);
  if r.round <> p_round then return jsonb_build_object('ok', true); end if;
  if r.phase = 'choosing' and (r.choose_deadline is null or clock_timestamp() >= r.choose_deadline
                               or r.chooser_id is null) then
    perform clv__set_target(r.id, r.round, clv__pick_target(r.settings, r.round), null);
  elsif r.phase = 'counting' then
    select * into rd from clv_rounds where room_id = r.id and round = r.round;
    if rd.deadline is not null and clock_timestamp() >= rd.deadline then
      perform clv__close_round(r.id);
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_next_round(p_code text, p_player_id uuid, p_secret uuid, p_round int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  v_active int;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase <> 'results' or r.round <> p_round then return jsonb_build_object('ok', true); end if;
  select count(*) into v_active from clv_players where room_id = r.id and eliminated_round is null;
  if (clv__is_elim(r.settings) and (v_active <= 1 or r.round >= 40))
     or (not clv__is_elim(r.settings) and r.round >= clv__total_rounds(r)) then
    update clv_rooms set phase = 'final', version = version + 1 where id = r.id;
  else
    perform clv__begin_round(r.id, r.round + 1);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_join_room(p_code text, p_name text, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  pl clv_players;
begin
  select * into r from clv_rooms where code = upper(trim(coalesce(p_code, ''))) for update;
  if not found then raise exception 'Esa sala no existe' using hint = 'clv_no_room'; end if;
  if (select count(*) from clv_players where room_id = r.id) >= 30 then
    raise exception 'La sala está llena (máx. 30)';
  end if;
  pl := clv__new_player(r.id, p_name, p_emoji);
  if r.phase not in ('lobby', 'final') and clv__is_elim(r.settings) then
    update clv_players set eliminated_round = 0 where id = pl.id;
  end if;
  update clv_rooms set version = version + 1 where id = r.id;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;

-- Permisos: públicas solo para anon; internas para nadie
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'clv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if left(f.proname, 5) <> 'clv__' then
      execute format('grant execute on function %s to anon', f.sig);
    end if;
  end loop;
end $$;
