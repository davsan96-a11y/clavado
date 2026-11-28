import { test, expect } from '@playwright/test';
import { rpc } from './helpers';

/**
 * Reglas del servidor sin interfaz: puntuación, "sin pasarse", eliminación, permisos,
 * idempotencia y plazos. En modo "a su ritmo" se puede enviar cualquier tiempo por RPC.
 */

type Who = { code: string; id: string; secret: string; name: string };

async function room(names: string[], settings: Record<string, unknown>) {
  const h = await rpc('clv_create_room', { p_name: names[0], p_emoji: '🦊' });
  const host: Who = { code: h.code, id: h.player_id, secret: h.secret, name: names[0] };
  const others: Who[] = [];
  for (const n of names.slice(1)) {
    const j = await rpc('clv_join_room', { p_code: h.code, p_name: n, p_emoji: '🐻' });
    others.push({ code: h.code, id: j.player_id, secret: j.secret, name: n });
  }
  await rpc('clv_update_settings', { ...w(host), p_settings: settings });
  return { host, others, all: [host, ...others], pin: h.host_pin as string };
}
const w = (p: Who) => ({ p_code: p.code, p_player_id: p.id, p_secret: p.secret });
const st = (p: Who) => rpc('clv_get_state', w(p));
const submit = (p: Who, round: number, ms: number | null, status = 'ok') =>
  rpc('clv_submit', { ...w(p), p_round: round, p_elapsed_ms: ms, p_status: status });

test('ajustes: valores raros se corrigen', async () => {
  const { host } = await room(['H1'], { rounds: 99, min_ms: 5, max_ms: 1, mode: 'nope', precision: 'x', theme: 'xmas' });
  const s = (await st(host)).settings;
  expect(s).toMatchObject({ rounds: 20, min_ms: 50, max_ms: 50, mode: 'classic', precision: 'tenths', theme: 'xmas' });
  await rpc('clv_update_settings', { ...w(host), p_settings: { rounds: 1, min_ms: 400000, max_ms: 'abc' } });
  const s2 = (await st(host)).settings;
  expect(s2.rounds).toBe(3);
  expect(s2.min_ms).toBe(300000);
  expect(s2.max_ms).toBe(300000);
});

test('puntuación por puesto, bonus ¡clavado!, nulo y "no paró"', async () => {
  const { host, others, all } = await room(['H2', 'A', 'B', 'C', 'D'], {
    start: 'solo', rounds: 3, min_ms: 10000, max_ms: 10000, precision: 'seconds',
  });
  await rpc('clv_start', w(host));
  const s = await st(host);
  expect(s.phase).toBe('counting');
  expect(s.target_ms).toBe(10000);
  expect(s.participant_ids).toHaveLength(5);
  await submit(host, 1, 10050); // +50: clavado (umbral 100 ms)
  await submit(others[0], 1, 9700); // -300
  await submit(others[1], 1, 10300); // +300 (empate con A)
  await submit(others[2], 1, null, 'void');
  // Durante la cuenta nadie ve los tiempos de los demás
  const mid = await st(others[3]);
  expect(mid.round_results).toBeUndefined();
  expect(JSON.stringify(mid)).not.toContain('9700');
  expect(mid.done_ids).toHaveLength(4);
  // El anfitrión cierra: D no paró
  await rpc('clv_close_round', { ...w(host), p_round: 1 });
  const r = await st(others[3]);
  expect(r.phase).toBe('results');
  const by = Object.fromEntries(r.round_results.map((x: any) => [x.player_id, x]));
  expect(by[host.id]).toMatchObject({ rank: 1, points: 13, clavado: true, err_ms: 50 });
  expect(by[others[0].id]).toMatchObject({ rank: 2, points: 8, err_ms: -300 });
  expect(by[others[1].id]).toMatchObject({ rank: 2, points: 8, err_ms: 300 });
  expect(by[others[2].id]).toMatchObject({ status: 'void', points: 0 });
  expect(by[others[3].id]).toMatchObject({ status: 'dnf', points: 0 });
  expect(r.scores[0]).toMatchObject({ player_id: host.id, points: 13, rank: 1, clavados: 1 });
  // Enviar tarde no cambia nada
  const late = await submit(others[3], 1, 10000);
  expect(late.late).toBe(true);
  // Siguiente ronda idempotente: dos toques → una sola ronda nueva
  await Promise.all([
    rpc('clv_next_round', { ...w(host), p_round: 1 }),
    rpc('clv_next_round', { ...w(host), p_round: 1 }),
  ]);
  expect((await st(host)).round).toBe(2);
  // Los demás no pueden hacer cosas de anfitrión
  await expect(rpc('clv_close_round', { ...w(others[0]), p_round: 2 })).rejects.toThrow(/anfitrión/);
  await rpc('clv_finish_early', w(host));
  const f = await st(all[1]);
  expect(f.phase).toBe('final');
  expect(f.history).toHaveLength(1); // la ronda 2 a medias no cuenta
});

test('por precisión y sin pasarse', async () => {
  const { host, others } = await room(['H3', 'A', 'B'], {
    start: 'solo', min_ms: 2000, max_ms: 2000, scoring: 'precision', no_over: true, bonus: true,
  });
  await rpc('clv_start', w(host));
  await submit(host, 1, 2010); // se pasa 10 ms → detrás de los que no se pasan, 0 puntos
  await submit(others[0], 1, 1500); // -500 → 75 puntos
  await submit(others[1], 1, 1990); // -10 → 100 + 25 (clavado, umbral 20 ms)
  const r = await st(host);
  const by = Object.fromEntries(r.round_results.map((x: any) => [x.player_id, x]));
  expect(by[others[1].id]).toMatchObject({ rank: 1, points: 125, clavado: true });
  expect(by[others[0].id]).toMatchObject({ rank: 2, points: 75 });
  expect(by[host.id]).toMatchObject({ rank: 3, points: 0, over: true, clavado: false });
});

test('todos a la vez: no se puede enviar antes del 0, listos y empezar ya', async () => {
  const { host, others } = await room(['H4', 'A', 'B'], { start: 'together', min_ms: 1000, max_ms: 1000 });
  await rpc('clv_start', w(host));
  expect((await st(host)).phase).toBe('target');
  await rpc('clv_ready', { ...w(others[0]), p_round: 1 });
  await rpc('clv_ready', { ...w(others[0]), p_round: 1 }); // doble toque
  let s = await st(host);
  expect(s.ready_ids).toEqual([others[0].id]);
  await rpc('clv_start_now', { ...w(host), p_round: 1 });
  s = await st(host);
  expect(s.phase).toBe('counting');
  expect(s.go_at - s.server_now).toBeGreaterThan(3000);
  expect(s.go_at - s.server_now).toBeLessThan(3600);
  await expect(submit(others[1], 1, 1000)).rejects.toThrow(/Todavía no/);
  // El plazo es 0 + objetivo × 3 + 10 s
  expect(s.deadline - s.go_at).toBe(13000);
});

test('eliminación: cae el peor; empate en el último puesto; entra tarde y mira', async () => {
  const { host, others } = await room(['H5', 'A', 'B', 'C'], { start: 'solo', mode: 'elimination', min_ms: 1000, max_ms: 1000 });
  await rpc('clv_start', w(host));
  await submit(host, 1, 1000);
  await submit(others[0], 1, 1100);
  await submit(others[1], 1, 1500);
  await submit(others[2], 1, 500); // los dos peores empatan (±500): caen los dos
  let s = await st(host);
  expect(s.players.filter((p: any) => p.eliminated_round === 1).map((p: any) => p.name).sort()).toEqual(['B', 'C']);
  const late = await rpc('clv_join_room', { p_code: host.code, p_name: 'Tarde', p_emoji: '🐸' });
  await rpc('clv_next_round', { ...w(host), p_round: 1 });
  s = await st(host);
  expect(s.participant_ids.sort()).toEqual([host.id, others[0].id].sort());
  expect(s.players.find((p: any) => p.id === late.player_id).eliminated_round).toBe(0);
  // Si todos los que quedan empatan (los dos no paran), no cae nadie
  await rpc('clv_close_round', { ...w(host), p_round: 2 });
  s = await st(host);
  expect(s.players.filter((p: any) => p.eliminated_round === null)).toHaveLength(2);
  await rpc('clv_next_round', { ...w(host), p_round: 2 });
  await submit(host, 3, 1001);
  await submit(others[0], 3, 1400);
  s = await st(host);
  expect(s.players.find((p: any) => p.id === others[0].id).eliminated_round).toBe(3);
  await rpc('clv_next_round', { ...w(host), p_round: 3 });
  s = await st(host);
  expect(s.phase).toBe('final');
  expect(s.scores.slice(0, 2).map((x: any) => x.name)).toEqual(['H5', 'A']);
  expect(s.scores[0].rank).toBe(1);
  expect(s.scores[1].rank).toBe(2);
  expect(s.scores[s.scores.length - 1].name).toBe('Tarde');
});

test('rey del tiempo y por turnos: quién elige; expulsar a quien elige', async () => {
  const { host, others } = await room(['H6', 'A', 'B'], { start: 'solo', mode: 'king', min_ms: 1000, max_ms: 5000 });
  await rpc('clv_start', w(host));
  let s = await st(host);
  expect(s.phase).toBe('counting'); // la 1ª ronda es al azar
  const t = s.target_ms;
  await submit(host, 1, t + 400);
  await submit(others[0], 1, t + 5);
  await submit(others[1], 1, t - 900);
  await rpc('clv_next_round', { ...w(host), p_round: 1 });
  s = await st(others[1]);
  expect(s.phase).toBe('choosing');
  expect(s.chooser_id).toBe(others[0].id);
  await expect(
    rpc('clv_choose_time', { ...w(others[1]), p_round: 2, p_target_ms: 3000 }),
  ).rejects.toThrow(/No te toca/);
  await rpc('clv_choose_time', { ...w(others[0]), p_round: 2, p_target_ms: 999999 }); // se limita al rango
  s = await st(host);
  expect(s.target_ms).toBe(5000);
  expect(s.chosen_by).toBe(others[0].id);

  // Por turnos: elige cada uno por orden de llegada; si se expulsa a quien elige, sale al azar
  const t2 = await room(['H7', 'A', 'B'], { start: 'solo', mode: 'turns', min_ms: 1000, max_ms: 2000 });
  await rpc('clv_start', w(t2.host));
  s = await st(t2.host);
  expect(s.chooser_id).toBe(t2.host.id);
  await rpc('clv_choose_time', { ...w(t2.host), p_round: 1, p_target_ms: 1500 });
  for (const p of t2.all) await submit(p, 1, 1500);
  await rpc('clv_next_round', { ...w(t2.host), p_round: 1 });
  s = await st(t2.host);
  expect(s.chooser_id).toBe(t2.others[0].id);
  await rpc('clv_kick_player', { ...w(t2.host), p_target: t2.others[0].id });
  s = await st(t2.host);
  expect(s.phase).toBe('counting');
  expect(s.chosen_by).toBeNull();
  expect(s.participant_ids).toHaveLength(2);
});

test('escalera: los tiempos crecen; precisión de décimas', async () => {
  const { host } = await room(['H8'], { start: 'solo', mode: 'ladder', rounds: 4, min_ms: 1000, max_ms: 9000 });
  await rpc('clv_start', w(host));
  const targets: number[] = [];
  for (let r = 1; r <= 4; r++) {
    const s = await st(host);
    targets.push(s.target_ms);
    expect(s.target_ms % 100).toBe(0);
    await submit(host, r, 1000);
    await rpc('clv_next_round', { ...w(host), p_round: r });
  }
  expect([...targets].sort((a, b) => a - b)).toEqual(targets);
  expect(targets[0]).toBeLessThanOrEqual(3000);
  expect(targets[3]).toBeGreaterThanOrEqual(7000);
  expect((await st(host)).phase).toBe('final');
});

test('PIN: recuperar anfitrión y jugador; bloqueo tras 5 fallos', async () => {
  const { host, others, pin } = await room(['H9', 'A'], {});
  const r = await rpc('clv_recover_player', { p_code: host.code, p_pin: pin, p_name: ' a ' });
  expect(r.player_id).toBe(others[0].id);
  const bad = pin === '0000' ? '1111' : '0000';
  for (let i = 0; i < 5; i++) {
    const x = await rpc('clv_recover_host', { p_code: host.code, p_pin: bad });
    expect(x.error).toBe('PIN incorrecto');
  }
  const locked = await rpc('clv_recover_host', { p_code: host.code, p_pin: pin });
  expect(locked.error).toMatch(/Demasiados intentos/);
});

test('las tablas no se pueden leer directamente', async () => {
  const fs = await import('node:fs');
  const env = fs.readFileSync('.env', 'utf8');
  const url = /VITE_SUPABASE_URL=(.*)/.exec(env)![1].trim();
  const key = /VITE_SUPABASE_ANON_KEY=(.*)/.exec(env)![1].trim();
  for (const t of ['clv_rooms', 'clv_players', 'clv_attempts', 'clv_rounds']) {
    const r = await fetch(`${url}/rest/v1/${t}?select=*`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    expect(r.ok, t).toBe(false);
  }
  await expect(rpc('clv__close_round', { p_room: '00000000-0000-0000-0000-000000000000' })).rejects.toThrow();
});
