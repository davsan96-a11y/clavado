-- Adivina el número: banco grande por categorías (fechas y cifras). Se elige qué categorías entran.
create table if not exists clv_bank (
  id serial primary key,
  cat text not null,
  question text not null unique,
  answer numeric not null,
  unit text not null default ''
);
alter table clv_bank enable row level security;
revoke all on clv_bank from anon, authenticated;

create or replace function clv__settings(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  d constant jsonb := '{"game":"blind","mode":"classic","start":"together","rounds":8,"min_ms":3000,"max_ms":30000,
    "precision":"tenths","no_over":false,"scoring":"position","bonus":true,"sound":true,"theme":"neutral",
    "clock":"hidden","source":"years","bank_ms":60000,"cats":[]}';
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
    'bank_ms', v_bank,
    'cats', coalesce((select jsonb_agg(distinct x) from jsonb_array_elements_text(case when jsonb_typeof(s->'cats') = 'array' then s->'cats' else '[]'::jsonb end) x where x in ('historia','cine','musica','ciencia','deporte','geo','animales','espana','navidad','cifras')), '[]'::jsonb)
  );
end $$;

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
      select b.id, b.question, b.answer, nullif(b.unit, '') into v_bank, v_q, v_a, v_u from clv_bank b
      where (jsonb_array_length(s->'cats') = 0 or b.cat in (select jsonb_array_elements_text(s->'cats')))
        and b.id not in (select x.bank_id from clv_rounds x where x.room_id = p_room and x.bank_id is not null)
      order by random() limit 1;
      if v_q is null then -- se han gastado todas: se repiten
        select b.id, b.question, b.answer, nullif(b.unit, '') into v_bank, v_q, v_a, v_u from clv_bank b
        where jsonb_array_length(s->'cats') = 0 or b.cat in (select jsonb_array_elements_text(s->'cats'))
        order by random() limit 1;
      end if;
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

update clv_rooms set settings = clv__settings(settings);
