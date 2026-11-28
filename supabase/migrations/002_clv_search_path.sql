-- search_path fijo en los helpers que no son security definer (aviso del linter de Supabase)
alter function clv__pick_target(jsonb, int) set search_path = public;
alter function clv__ms(timestamptz) set search_path = public;
alter function clv__round_to(numeric, jsonb) set search_path = public;
alter function clv__settings(jsonb) set search_path = public;
alter function clv_now() set search_path = public;
