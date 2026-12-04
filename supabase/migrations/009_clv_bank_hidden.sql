-- Subasta: opción de bolsa oculta
create or replace function clv__settings(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  d constant jsonb := '{"game":"blind","mode":"classic","start":"together","rounds":8,"min_ms":3000,"max_ms":30000,
    "precision":"tenths","no_over":false,"scoring":"position","bonus":true,"sound":true,"theme":"neutral",
    "clock":"hidden","source":"years","bank_ms":60000,"cats":[],"input":"type","bank_hidden":false}';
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
    'bank_hidden', coalesce((s->>'bank_hidden')::boolean, false),
    'input', case when s->>'input' in ('type','slider') then s->>'input' else 'type' end,
    'cats', coalesce((select jsonb_agg(distinct x) from jsonb_array_elements_text(case when jsonb_typeof(s->'cats') = 'array' then s->'cats' else '[]'::jsonb end) x where x in ('historia','cine','musica','ciencia','deporte','geo','animales','espana','navidad','cifras')), '[]'::jsonb)
  );
end $$;


update clv_rooms set settings = clv__settings(settings);
