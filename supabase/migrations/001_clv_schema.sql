-- ¡Clavado! · cronómetro mental
-- Todos los objetos llevan prefijo clv_. Nada fuera de ese prefijo se modifica
-- (salvo añadir clv_room_signal a la publicación supabase_realtime).

-- ───────────── Tablas ─────────────
create table clv_rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-HJ-NPR-Z]{4}$'),
  host_player_id uuid,
  host_pin text not null check (host_pin ~ '^[0-9]{4}$'),
  pin_fails int not null default 0,
  pin_locked_until timestamptz,
  settings jsonb not null default '{}'::jsonb,
  phase text not null default 'lobby'
    check (phase in ('lobby', 'choosing', 'target', 'counting', 'results', 'final')),
  round int not null default 0,
  chooser_id uuid,
  choose_deadline timestamptz,
  version bigint not null default 0,
  created_at timestamptz default now()
);

create table clv_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references clv_rooms(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 16),
  emoji text not null check (char_length(emoji) between 1 and 16),
  secret uuid not null default gen_random_uuid(),
  -- null = sigue en juego; n = eliminado en la ronda n; 0 = entró tarde a una eliminación (mira)
  eliminated_round int,
  joined_at timestamptz default clock_timestamp()
);
create unique index clv_players_room_name_uq on clv_players (room_id, lower(name));
create index clv_players_room_idx on clv_players (room_id);

alter table clv_rooms
  add constraint clv_rooms_chooser_fk foreign key (chooser_id) references clv_players(id) on delete set null;

create table clv_rounds (
  room_id uuid not null references clv_rooms(id) on delete cascade,
  round int not null,
  target_ms int not null check (target_ms between 1 and 600000),
  chosen_by uuid references clv_players(id) on delete set null,
  started_at timestamptz not null default clock_timestamp(),
  go_at timestamptz,
  deadline timestamptz,
  closed boolean not null default false,
  primary key (room_id, round)
);

create table clv_attempts (
  room_id uuid not null,
  round int not null,
  player_id uuid not null references clv_players(id) on delete cascade,
  ready boolean not null default false,
  elapsed_ms int check (elapsed_ms between 1 and 1800000),
  status text not null default 'pending' check (status in ('pending', 'ok', 'dnf', 'void')),
  err_ms int,
  rank int,
  points int not null default 0,
  clavado boolean not null default false,
  over boolean not null default false,
  primary key (room_id, round, player_id),
  foreign key (room_id, round) references clv_rounds(room_id, round) on delete cascade
);
create index clv_attempts_player_idx on clv_attempts (player_id);

-- Señal pública mínima: solo código y versión. Es lo único que anon puede leer.
create table clv_room_signal (
  code text primary key,
  version bigint not null default 0
);

alter table clv_rooms enable row level security;
alter table clv_players enable row level security;
alter table clv_rounds enable row level security;
alter table clv_attempts enable row level security;
alter table clv_room_signal enable row level security;

revoke all on clv_rooms, clv_players, clv_rounds, clv_attempts, clv_room_signal from anon, authenticated;
grant select on clv_room_signal to anon, authenticated;
create policy clv_room_signal_read on clv_room_signal for select to anon, authenticated using (true);

alter publication supabase_realtime add table clv_room_signal;

-- Señal + aviso inmediato (Realtime Broadcast desde la BD) en cada cambio de la sala
create or replace function clv__sync_signal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    delete from clv_room_signal where code = old.code;
    return old;
  end if;
  insert into clv_room_signal (code, version) values (new.code, new.version)
  on conflict (code) do update set version = excluded.version;
  begin
    perform realtime.send(jsonb_build_object('v', new.version), 'bump', 'clv:' || new.code, false);
  exception when others then
    null; -- los clientes sondean la versión cada 3 s
  end;
  return new;
end $$;

create trigger clv_rooms_signal
after insert or update of version or delete on clv_rooms
for each row execute function clv__sync_signal();

-- ───────────── Helpers internos ─────────────

create or replace function clv__ms(ts timestamptz) returns bigint
language sql immutable as $$ select (extract(epoch from ts) * 1000)::bigint $$;

-- Parámetros con valores por defecto y validados
create or replace function clv__settings(p jsonb) returns jsonb
language plpgsql immutable as $$
declare
  d constant jsonb := '{"mode":"classic","start":"together","rounds":8,"min_ms":3000,"max_ms":30000,
    "precision":"tenths","no_over":false,"scoring":"position","bonus":true,"sound":true,"theme":"neutral"}';
  s jsonb := d || coalesce(p, '{}'::jsonb);
  v_min int;
  v_max int;
  v_rounds int;
begin
  begin v_min := (s->>'min_ms')::numeric::int; exception when others then v_min := 3000; end;
  begin v_max := (s->>'max_ms')::numeric::int; exception when others then v_max := 30000; end;
  begin v_rounds := (s->>'rounds')::numeric::int; exception when others then v_rounds := 8; end;
  v_min := least(300000, greatest(50, coalesce(v_min, 3000)));
  v_max := least(300000, greatest(50, coalesce(v_max, 30000)));
  if v_max < v_min then v_max := v_min; end if;
  v_rounds := least(20, greatest(3, coalesce(v_rounds, 8)));
  return jsonb_build_object(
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
    'theme', case when s->>'theme' in ('neutral','xmas') then s->>'theme' else 'neutral' end
  );
end $$;

-- Redondea a la precisión de la sala sin salirse del rango
create or replace function clv__round_to(p_ms numeric, s jsonb) returns int
language plpgsql immutable as $$
declare
  v_step int := case s->>'precision' when 'seconds' then 1000 when 'tenths' then 100 else 1 end;
  v_min int := (s->>'min_ms')::int;
  v_max int := (s->>'max_ms')::int;
  lo int;
  hi int;
begin
  lo := ceil(v_min::numeric / v_step) * v_step;
  hi := floor(v_max::numeric / v_step) * v_step;
  if lo > hi then
    v_step := 1; lo := v_min; hi := v_max;
  end if;
  return least(hi, greatest(lo, (round(p_ms / v_step) * v_step)::int));
end $$;

-- Tiempo objetivo automático: al azar (o creciente en Escalera)
create or replace function clv__pick_target(s jsonb, p_round int) returns int
language plpgsql volatile as $$
declare
  v_min numeric := (s->>'min_ms')::numeric;
  v_max numeric := (s->>'max_ms')::numeric;
  n int := (s->>'rounds')::int;
  lo numeric;
  hi numeric;
begin
  if s->>'mode' = 'ladder' then
    lo := v_min + (v_max - v_min) * (least(p_round, n) - 1) / n;
    hi := v_min + (v_max - v_min) * least(p_round, n) / n;
  else
    lo := v_min; hi := v_max;
  end if;
  return clv__round_to(lo + random()::numeric * (hi - lo), s);
end $$;

-- Valida jugador + secreto en la sala. p_lock: bloquea la fila de la sala (mutaciones).
create or replace function clv__auth(p_code text, p_player_id uuid, p_secret uuid, p_need_host boolean, p_lock boolean)
returns clv_rooms
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  if p_lock then
    select * into r from clv_rooms where code = upper(trim(coalesce(p_code, ''))) for update;
  else
    select * into r from clv_rooms where code = upper(trim(coalesce(p_code, '')));
  end if;
  if not found then
    raise exception 'Esa sala no existe' using hint = 'clv_no_room';
  end if;
  if not exists (select 1 from clv_players where id = p_player_id and room_id = r.id and secret = p_secret) then
    raise exception 'Ya no estás en esta sala' using hint = 'clv_auth';
  end if;
  if p_need_host and r.host_player_id is distinct from p_player_id then
    raise exception 'Solo el anfitrión puede hacer eso' using hint = 'clv_not_host';
  end if;
  return r;
end $$;

-- Devuelve null si el PIN es correcto, o el mensaje de error (sin excepción, para guardar el contador)
create or replace function clv__check_pin(p_room_id uuid, p_pin text) returns text
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  select * into r from clv_rooms where id = p_room_id for update;
  if r.pin_locked_until is not null and r.pin_locked_until > now() then
    return 'Demasiados intentos. Espera un minuto y vuelve a probar';
  end if;
  if r.host_pin = trim(coalesce(p_pin, '')) then
    if r.pin_fails > 0 then
      update clv_rooms set pin_fails = 0, pin_locked_until = null where id = r.id;
    end if;
    return null;
  end if;
  if r.pin_fails + 1 >= 5 then
    update clv_rooms set pin_fails = 0, pin_locked_until = now() + interval '1 minute' where id = r.id;
  else
    update clv_rooms set pin_fails = pin_fails + 1 where id = r.id;
  end if;
  return 'PIN incorrecto';
end $$;

create or replace function clv__new_player(p_room uuid, p_name text, p_emoji text) returns clv_players
language plpgsql security definer set search_path = public as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_emoji text := trim(coalesce(p_emoji, ''));
  pl clv_players;
begin
  if char_length(v_name) < 1 then raise exception 'Escribe tu nombre'; end if;
  if char_length(v_name) > 16 then raise exception 'El nombre es demasiado largo (máx. 16)'; end if;
  if char_length(v_emoji) < 1 or char_length(v_emoji) > 16 then raise exception 'Elige un icono'; end if;
  if exists (select 1 from clv_players where room_id = p_room and lower(name) = lower(v_name)) then
    raise exception 'Ese nombre ya está cogido' using hint = 'clv_name_taken';
  end if;
  insert into clv_players (room_id, name, emoji) values (p_room, v_name, v_emoji) returning * into pl;
  return pl;
exception when unique_violation then
  raise exception 'Ese nombre ya está cogido' using hint = 'clv_name_taken';
end $$;

-- Pone el objetivo de la ronda n y crea los intentos de los jugadores en juego
create or replace function clv__set_target(p_room uuid, p_round int, p_target int, p_chosen_by uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  s jsonb;
begin
  select * into r from clv_rooms where id = p_room;
  s := r.settings;
  delete from clv_rounds where room_id = p_room and round = p_round;
  insert into clv_rounds (room_id, round, target_ms, chosen_by, deadline)
  values (p_room, p_round, p_target, p_chosen_by,
          case when s->>'start' = 'solo'
               then clock_timestamp() + make_interval(secs => (p_target * 3 + 60000) / 1000.0) end);
  insert into clv_attempts (room_id, round, player_id)
  select p_room, p_round, p.id from clv_players p where p.room_id = p_room and p.eliminated_round is null;
  update clv_rooms set round = p_round, chooser_id = null, choose_deadline = null,
    phase = case when s->>'start' = 'solo' then 'counting' else 'target' end,
    version = version + 1
  where id = p_room;
end $$;

-- Empieza la ronda n: o alguien elige el tiempo, o sale automático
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

-- Cuenta atrás compartida: el 0 cae 3,5 s después
create or replace function clv__go(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  v_go timestamptz := clock_timestamp() + interval '3.5 seconds';
begin
  select * into r from clv_rooms where id = p_room;
  update clv_rounds set go_at = v_go,
    deadline = v_go + make_interval(secs => (target_ms * 3 + 10000) / 1000.0)
  where room_id = p_room and round = r.round;
  update clv_rooms set phase = 'counting', version = version + 1 where id = p_room;
end $$;

-- Cierra la ronda: puestos, puntos, ¡clavados! y eliminados
create or replace function clv__close_round(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  s jsonb;
  v_target int;
  v_thr numeric;
  v_no_over boolean;
  v_precision boolean;
  v_bonus boolean;
  v_worst int;
  v_losers int;
  v_total int;
begin
  select * into r from clv_rooms where id = p_room;
  s := r.settings;
  select target_ms into v_target from clv_rounds where room_id = p_room and round = r.round;
  v_thr := least(250, greatest(20, v_target * 0.01));
  v_no_over := (s->>'no_over')::boolean;
  v_precision := s->>'scoring' = 'precision';
  v_bonus := (s->>'bonus')::boolean;

  update clv_attempts set status = 'dnf' where room_id = p_room and round = r.round and status = 'pending';

  with a as (
    select player_id, status, elapsed_ms,
      case when status = 'ok' then elapsed_ms - v_target end as err,
      case when status = 'ok' then abs(elapsed_ms - v_target) end as aerr,
      (v_no_over and status = 'ok' and elapsed_ms > v_target) as is_over
    from clv_attempts where room_id = p_room and round = r.round
  ), g as (
    select *, case when status <> 'ok' then 2 when is_over then 1 else 0 end as grp from a
  ), rk as (
    select *, rank() over (order by grp, coalesce(aerr, 0)) as rnk,
      (status = 'ok' and not is_over and aerr <= v_thr) as hit
    from g
  )
  update clv_attempts t set
    rank = rk.rnk,
    err_ms = rk.err,
    over = rk.is_over,
    clavado = rk.hit,
    points = case
      when rk.status <> 'ok' then 0
      when v_precision then
        case when rk.is_over then 0 else greatest(0, round(100 * (1 - rk.aerr::numeric / v_target)))::int end
        + case when v_bonus and rk.hit then 25 else 0 end
      else
        (case rk.rnk when 1 then 10 when 2 then 8 when 3 then 6 when 4 then 5 when 5 then 4
                     when 6 then 3 when 7 then 2 when 8 then 1 else 0 end)
        + case when v_bonus and rk.hit then 3 else 0 end
    end
  from rk
  where t.room_id = p_room and t.round = r.round and t.player_id = rk.player_id;

  if s->>'mode' = 'elimination' then
    select max(rank), count(*) into v_worst, v_total from clv_attempts where room_id = p_room and round = r.round;
    select count(*) into v_losers from clv_attempts where room_id = p_room and round = r.round and rank = v_worst;
    if v_total > 1 and v_losers < v_total then
      update clv_players p set eliminated_round = r.round
      from clv_attempts a
      where a.room_id = p_room and a.round = r.round and a.rank = v_worst and p.id = a.player_id;
    end if;
  end if;

  update clv_rounds set closed = true where room_id = p_room and round = r.round;
  update clv_rooms set phase = 'results', version = version + 1 where id = p_room;
end $$;

-- Avanza sola si ya no falta nadie (todos listos → cuenta atrás; todos han parado → resultados)
create or replace function clv__maybe_advance(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  select * into r from clv_rooms where id = p_room;
  if r.phase = 'target' then
    if not exists (select 1 from clv_attempts where room_id = p_room and round = r.round and not ready) then
      perform clv__go(p_room);
    end if;
  elsif r.phase = 'counting' then
    if not exists (select 1 from clv_attempts where room_id = p_room and round = r.round and status = 'pending') then
      perform clv__close_round(p_room);
    end if;
  end if;
end $$;

create or replace function clv__scores(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with room as (select * from clv_rooms where id = p_room),
  tot as (
    select p.id, p.name, p.emoji, p.eliminated_round, p.joined_at,
      coalesce(sum(a.points) filter (where rd.closed), 0)::int as points,
      count(*) filter (where rd.closed and a.status = 'ok')::int as played,
      count(*) filter (where rd.closed and a.clavado)::int as clavados
    from clv_players p
    left join clv_attempts a on a.player_id = p.id
    left join clv_rounds rd on rd.room_id = a.room_id and rd.round = a.round
    where p.room_id = p_room
    group by p.id
  ),
  ranked as (
    select tot.*,
      case when (select settings->>'mode' from room) = 'elimination'
        then rank() over (order by coalesce(eliminated_round, 1000000) desc, points desc)
        else rank() over (order by points desc)
      end as rnk
    from tot
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'player_id', id, 'name', name, 'emoji', emoji, 'points', points, 'rank', rnk,
      'eliminated_round', eliminated_round, 'played', played, 'clavados', clavados
    ) order by rnk, lower(name)), '[]'::jsonb)
  from ranked;
$$;

create or replace function clv__round_results(p_room uuid, p_round int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'player_id', a.player_id, 'elapsed_ms', a.elapsed_ms, 'err_ms', a.err_ms, 'status', a.status,
      'rank', a.rank, 'points', a.points, 'clavado', a.clavado, 'over', a.over
    ) order by a.rank, a.err_ms is null, abs(a.err_ms), p.name), '[]'::jsonb)
  from clv_attempts a join clv_players p on p.id = a.player_id
  where a.room_id = p_room and a.round = p_round;
$$;

-- ───────────── RPC públicas ─────────────

create or replace function clv_now() returns bigint
language sql volatile as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

create or replace function clv_create_room(p_name text, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_letters constant text := 'ABCDEFGHJKLMNPRSTUVWXYZ';
  v_code text;
  v_pin text := lpad(floor(random() * 10000)::int::text, 4, '0');
  r clv_rooms;
  pl clv_players;
begin
  for attempt in 1..50 loop
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(v_letters, 1 + floor(random() * length(v_letters))::int, 1);
    end loop;
    exit when not exists (select 1 from clv_rooms where code = v_code);
    v_code := null;
  end loop;
  if v_code is null then raise exception 'No se pudo crear la sala, inténtalo otra vez'; end if;
  insert into clv_rooms (code, host_pin, settings) values (v_code, v_pin, clv__settings('{}')) returning * into r;
  pl := clv__new_player(r.id, p_name, p_emoji);
  update clv_rooms set host_player_id = pl.id, version = version + 1 where id = r.id;
  return jsonb_build_object('code', v_code, 'player_id', pl.id, 'secret', pl.secret, 'host_pin', v_pin);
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
  -- En una eliminación ya empezada, quien llega tarde mira
  if r.phase not in ('lobby', 'final') and r.settings->>'mode' = 'elimination' then
    update clv_players set eliminated_round = 0 where id = pl.id;
  end if;
  update clv_rooms set version = version + 1 where id = r.id;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;

create or replace function clv_reclaim_host(p_code text, p_pin text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  v_err text;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, true);
  v_err := clv__check_pin(r.id, p_pin);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  update clv_rooms set host_player_id = p_player_id, version = version + 1 where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_recover_host(p_code text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  pl clv_players;
  v_err text;
begin
  select * into r from clv_rooms where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Esa sala no existe' using hint = 'clv_no_room'; end if;
  v_err := clv__check_pin(r.id, p_pin);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  select * into pl from clv_players where id = r.host_player_id;
  if not found then return jsonb_build_object('error', 'El anfitrión ya no está en la sala'); end if;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;

create or replace function clv_recover_player(p_code text, p_pin text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  pl clv_players;
  v_err text;
begin
  select * into r from clv_rooms where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Esa sala no existe' using hint = 'clv_no_room'; end if;
  v_err := clv__check_pin(r.id, p_pin);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  select * into pl from clv_players
  where room_id = r.id and lower(name) = lower(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  if not found then return jsonb_build_object('error', 'No hay nadie con ese nombre en la sala'); end if;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;

create or replace function clv_get_state(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r clv_rooms;
  rd clv_rounds;
  me clv_attempts;
  v_is_host boolean;
  res jsonb;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, false);
  v_is_host := r.host_player_id = p_player_id;

  res := jsonb_build_object(
    'phase', r.phase,
    'version', r.version,
    'code', r.code,
    'server_now', clv__ms(clock_timestamp()),
    'is_host', v_is_host,
    'me_id', p_player_id,
    'settings', r.settings,
    'round', r.round,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'emoji', p.emoji,
                                          'is_host', p.id = r.host_player_id,
                                          'eliminated_round', p.eliminated_round)
                       order by p.joined_at, p.id)
      from clv_players p where p.room_id = r.id), '[]'::jsonb)
  );
  if v_is_host then
    res := res || jsonb_build_object('host_pin', r.host_pin);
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
        jsonb_build_object('ready', me.ready, 'status', me.status, 'elapsed_ms', me.elapsed_ms) end
    );
    if r.phase = 'results' then
      res := res || jsonb_build_object(
        'round_results', clv__round_results(r.id, r.round),
        'scores', clv__scores(r.id)
      );
    end if;
  elsif r.phase = 'final' then
    res := res || jsonb_build_object(
      'scores', clv__scores(r.id),
      'history', coalesce((
        select jsonb_agg(jsonb_build_object('round', x.round, 'target_ms', x.target_ms,
                                            'results', clv__round_results(r.id, x.round)) order by x.round)
        from clv_rounds x where x.room_id = r.id and x.closed), '[]'::jsonb)
    );
  end if;
  return res;
end $$;

create or replace function clv_update_settings(p_code text, p_player_id uuid, p_secret uuid, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase not in ('lobby', 'final') then raise exception 'Solo se puede cambiar en la sala de espera'; end if;
  update clv_rooms set settings = clv__settings(r.settings || coalesce(p_settings, '{}'::jsonb)),
    version = version + 1 where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_start(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase <> 'lobby' then return jsonb_build_object('ok', true); end if; -- doble toque
  delete from clv_rounds where room_id = r.id;
  update clv_players set eliminated_round = null where room_id = r.id;
  perform clv__begin_round(r.id, 1);
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_choose_time(p_code text, p_player_id uuid, p_secret uuid, p_round int, p_target_ms int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  v_t int;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, true);
  if r.phase <> 'choosing' or r.round <> p_round then return jsonb_build_object('ok', true); end if;
  if r.chooser_id is distinct from p_player_id and r.host_player_id is distinct from p_player_id then
    raise exception 'No te toca elegir el tiempo';
  end if;
  if p_target_ms is null then raise exception 'Elige un tiempo'; end if;
  v_t := least((r.settings->>'max_ms')::int, greatest((r.settings->>'min_ms')::int, p_target_ms));
  perform clv__set_target(r.id, r.round, v_t, p_player_id);
  return jsonb_build_object('ok', true, 'target_ms', v_t);
end $$;

create or replace function clv_ready(p_code text, p_player_id uuid, p_secret uuid, p_round int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, true);
  if r.phase <> 'target' or r.round <> p_round then return jsonb_build_object('ok', true); end if;
  update clv_attempts set ready = true
  where room_id = r.id and round = r.round and player_id = p_player_id and not ready;
  if found then
    update clv_rooms set version = version + 1 where id = r.id;
    perform clv__maybe_advance(r.id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_start_now(p_code text, p_player_id uuid, p_secret uuid, p_round int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase = 'target' and r.round = p_round then
    perform clv__go(r.id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_submit(p_code text, p_player_id uuid, p_secret uuid, p_round int,
                                      p_elapsed_ms int, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  rd clv_rounds;
begin
  r := clv__auth(p_code, p_player_id, p_secret, false, true);
  if r.round <> p_round or r.phase <> 'counting' then
    return jsonb_build_object('ok', true, 'late', true);
  end if;
  if p_status not in ('ok', 'void') then raise exception 'Estado no válido'; end if;
  if p_status = 'ok' and (p_elapsed_ms is null or p_elapsed_ms < 1 or p_elapsed_ms > 1800000) then
    raise exception 'Tiempo no válido';
  end if;
  select * into rd from clv_rounds where room_id = r.id and round = r.round;
  if r.settings->>'start' = 'together' and (rd.go_at is null or clock_timestamp() < rd.go_at) then
    raise exception 'Todavía no ha empezado la cuenta';
  end if;
  update clv_attempts set status = p_status,
    elapsed_ms = case when p_status = 'ok' then p_elapsed_ms end
  where room_id = r.id and round = r.round and player_id = p_player_id and status = 'pending';
  if found then
    update clv_rooms set version = version + 1 where id = r.id;
    perform clv__maybe_advance(r.id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Cualquier móvil avisa cuando vence un plazo (elegir tiempo, ronda que no acaba)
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

create or replace function clv_close_round(p_code text, p_player_id uuid, p_secret uuid, p_round int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase = 'counting' and r.round = p_round then
    perform clv__close_round(r.id);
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
  if (r.settings->>'mode' = 'elimination' and (v_active <= 1 or r.round >= 40))
     or (r.settings->>'mode' <> 'elimination' and r.round >= (r.settings->>'rounds')::int) then
    update clv_rooms set phase = 'final', version = version + 1 where id = r.id;
  else
    perform clv__begin_round(r.id, r.round + 1);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_finish_early(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase in ('lobby', 'final') then return jsonb_build_object('ok', true); end if;
  delete from clv_rounds where room_id = r.id and not closed;
  update clv_rooms set phase = 'final', chooser_id = null, choose_deadline = null, version = version + 1
  where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_restart(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  delete from clv_rounds where room_id = r.id;
  update clv_players set eliminated_round = null where room_id = r.id;
  update clv_rooms set phase = 'lobby', round = 0, chooser_id = null, choose_deadline = null,
    version = version + 1 where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function clv_kick_player(p_code text, p_player_id uuid, p_secret uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r clv_rooms;
begin
  r := clv__auth(p_code, p_player_id, p_secret, true, true);
  if p_target = p_player_id then raise exception 'No te puedes expulsar a ti mismo'; end if;
  delete from clv_players where id = p_target and room_id = r.id;
  if not found then return jsonb_build_object('ok', true); end if;
  update clv_rooms set version = version + 1 where id = r.id;
  if r.phase = 'choosing' and r.chooser_id = p_target then
    perform clv__set_target(r.id, r.round, clv__pick_target(r.settings, r.round), null);
  else
    perform clv__maybe_advance(r.id);
  end if;
  return jsonb_build_object('ok', true);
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
