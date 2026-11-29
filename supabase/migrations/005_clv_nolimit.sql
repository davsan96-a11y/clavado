-- Sin límite de jugadores
create or replace function clv_join_room(p_code text, p_name text, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r clv_rooms;
  pl clv_players;
begin
  select * into r from clv_rooms where code = upper(trim(coalesce(p_code, ''))) for update;
  if not found then raise exception 'Esa sala no existe' using hint = 'clv_no_room'; end if;
  pl := clv__new_player(r.id, p_name, p_emoji);
  if r.phase not in ('lobby', 'final') and clv__is_elim(r.settings) then
    update clv_players set eliminated_round = 0 where id = pl.id;
  end if;
  update clv_rooms set version = version + 1 where id = r.id;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;
