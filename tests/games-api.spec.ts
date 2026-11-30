import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { rpc } from './helpers';

const bank = (cat: string) =>
  readFileSync(`supabase/bank/${cat}.txt`, 'utf8').split(String.fromCharCode(10)).map((l) => l.trim()).filter(Boolean).map((l) => l.split('|')[0]);

/** Reglas del servidor de Reflejos, Adivina el número y Subasta de segundos */

type Who = { code: string; id: string; secret: string; name: string };
const w = (p: Who) => ({ p_code: p.code, p_player_id: p.id, p_secret: p.secret });
const st = (p: Who) => rpc('clv_get_state', w(p));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function room(names: string[], settings: Record<string, unknown>) {
  const h = await rpc('clv_create_room', { p_name: names[0], p_emoji: '🦊' });
  const all: Who[] = [{ code: h.code, id: h.player_id, secret: h.secret, name: names[0] }];
  for (const n of names.slice(1)) {
    const j = await rpc('clv_join_room', { p_code: h.code, p_name: n, p_emoji: '🐻' });
    all.push({ code: h.code, id: j.player_id, secret: j.secret, name: n });
  }
  await rpc('clv_update_settings', { ...w(all[0]), p_settings: settings });
  return all;
}

/** Arranca la ronda "todos a la vez" y espera al 0 */
async function goRound(all: Who[], round: number) {
  for (const p of all) await rpc('clv_ready', { ...w(p), p_round: round });
  const s = await st(all[0]);
  expect(s.phase).toBe('counting');
  await sleep(Math.max(0, s.go_at - s.server_now) + 50);
  return s;
}

test('reflejos: el verde llega al azar; gana el más rápido; salida en falso al final', async () => {
  const all = await room(['R1', 'A', 'B'], { game: 'reflex', rounds: 3 });
  const [h, a, b] = all;
  await rpc('clv_start', w(h));
  let s = await st(h);
  expect(s.phase).toBe('target');
  for (const p of all) await rpc('clv_ready', { ...w(p), p_round: 1 });
  s = await st(h);
  const wait = s.go_at - s.server_now;
  expect(wait).toBeGreaterThan(2300);
  expect(wait).toBeLessThan(6200);
  // Salida en falso antes del verde: se acepta
  await rpc('clv_submit', { ...w(b), p_round: 1, p_elapsed_ms: null, p_status: 'early' });
  await sleep(wait + 50);
  await rpc('clv_submit', { ...w(h), p_round: 1, p_elapsed_ms: 310, p_status: 'ok' });
  await rpc('clv_submit', { ...w(a), p_round: 1, p_elapsed_ms: 245, p_status: 'ok' });
  s = await st(h);
  expect(s.phase).toBe('results');
  const by = Object.fromEntries(s.round_results.map((x: any) => [x.player_id, x]));
  expect(by[a.id]).toMatchObject({ rank: 1, points: 10, err_ms: 245, clavado: false });
  expect(by[h.id]).toMatchObject({ rank: 2, points: 8 });
  expect(by[b.id]).toMatchObject({ status: 'early', points: 0, rank: 3 });
});

test('adivina el número: banco de años sin repetir, respuesta oculta hasta el final de la ronda', async () => {
  const all = await room(['G1', 'A', 'B'], { game: 'guess', source: 'years', rounds: 3, no_over: true, cats: ['historia'] });
  const [h, a, b] = all;
  await rpc('clv_start', w(h));
  let s = await st(a);
  expect(s.phase).toBe('counting');
  expect(bank('historia')).toContain(s.question);
  expect(s.answer).toBeUndefined();
  expect(JSON.stringify(s)).not.toContain('"answer":1');
  // Averiguar la respuesta con una ronda de prueba no es posible: se envía y se comprueba al cerrar
  await rpc('clv_answer', { ...w(h), p_round: 1, p_answer: 1990 });
  await rpc('clv_answer', { ...w(a), p_round: 1, p_answer: 1000 });
  await rpc('clv_answer', { ...w(b), p_round: 1, p_answer: 2030 });
  s = await st(h);
  expect(s.phase).toBe('results');
  const ans = Number(s.answer);
  expect(ans).toBeGreaterThan(0);
  const by = Object.fromEntries(s.round_results.map((x: any) => [x.player_id, x]));
  expect(Number(by[h.id].err_num)).toBe(1990 - ans);
  // Sin pasarse: 2030 está por encima de cualquier respuesta del banco → detrás
  expect(by[b.id].over).toBe(true);
  expect(by[b.id].rank).toBe(3);
  const q1 = s.question;
  await rpc('clv_next_round', { ...w(h), p_round: 1 });
  s = await st(h);
  expect(s.question).not.toBe(q1);
  // Acierto exacto = ¡clavado!
  await rpc('clv_close_round', { ...w(h), p_round: 2 });
  await rpc('clv_next_round', { ...w(h), p_round: 2 });
  s = await st(h);
  expect(s.round).toBe(3);
});

test('adivina el número: preguntas propias, decimales, exacto = clavado', async () => {
  const all = await room(['G2', 'A'], { game: 'guess', source: 'custom', rounds: 8 });
  const [h, a] = all;
  await expect(rpc('clv_start', w(h))).rejects.toThrow(/al menos una pregunta/);
  await expect(
    rpc('clv_set_questions', { ...w(a), p_questions: [{ q: 'x', a: 1 }] }),
  ).rejects.toThrow(/anfitrión/);
  await rpc('clv_set_questions', {
    ...w(h),
    p_questions: [
      { q: '¿Cuánto cuesta un turrón?', a: 3.49, u: '€' },
      { q: 'vacía', a: 'no es número' },
      { q: '¿Cuántos primos somos?', a: 14 },
    ],
  });
  let s = await st(h);
  expect(s.questions).toHaveLength(2);
  expect(s.total_rounds).toBe(2);
  expect((await st(a)).questions).toBeUndefined(); // los demás no ven las respuestas
  await rpc('clv_start', w(h));
  s = await st(a);
  expect(s).toMatchObject({ question: '¿Cuánto cuesta un turrón?', unit: '€' });
  await rpc('clv_answer', { ...w(h), p_round: 1, p_answer: 3.49 });
  await rpc('clv_answer', { ...w(a), p_round: 1, p_answer: 5 });
  s = await st(a);
  const me = s.round_results.find((x: any) => x.player_id === h.id);
  expect(me).toMatchObject({ rank: 1, clavado: true, points: 13 });
  await rpc('clv_next_round', { ...w(h), p_round: 1 });
  await rpc('clv_close_round', { ...w(h), p_round: 2 });
  await rpc('clv_next_round', { ...w(h), p_round: 2 });
  expect((await st(h)).phase).toBe('final');
});

test('subasta: gana quien más aguanta, todos pagan, empate arriba = nadie, bolsa limitada', async () => {
  const all = await room(['S1', 'A', 'B'], { game: 'auction', rounds: 3, bank_ms: 10000 });
  const [h, a, b] = all;
  await rpc('clv_start', w(h));
  let s = await st(h);
  expect(s.phase).toBe('target');
  expect(s.prize).toBeGreaterThanOrEqual(1);
  expect(s.prize).toBeLessThanOrEqual(3);
  expect(s.my_bank_left).toBe(10000);
  const prize1 = s.prize;
  await goRound(all, 1);
  await rpc('clv_submit', { ...w(h), p_round: 1, p_elapsed_ms: 4000, p_status: 'ok' });
  await rpc('clv_submit', { ...w(a), p_round: 1, p_elapsed_ms: 2500, p_status: 'ok' });
  await rpc('clv_submit', { ...w(b), p_round: 1, p_elapsed_ms: 0, p_status: 'ok' });
  s = await st(a);
  expect(s.phase).toBe('results');
  // Faroles: no se ve cuánto aguantaron los demás
  const others = s.round_results.filter((x: any) => x.player_id !== a.id);
  expect(others.every((x: any) => x.elapsed_ms === undefined)).toBe(true);
  expect(s.round_results.find((x: any) => x.player_id === h.id)).toMatchObject({ rank: 1, points: prize1 });
  expect(s.my_bank_left).toBe(7500);
  expect(s.scores.every((x: any) => x.spent === null)).toBe(true);

  // Ronda 2: empate arriba → nadie gana; el anfitrión no puede pujar más de lo que le queda
  await rpc('clv_next_round', { ...w(h), p_round: 1 });
  await goRound(all, 2);
  await rpc('clv_submit', { ...w(h), p_round: 2, p_elapsed_ms: 9999, p_status: 'ok' }); // le quedan 6000
  await rpc('clv_submit', { ...w(a), p_round: 2, p_elapsed_ms: 6000, p_status: 'ok' });
  await rpc('clv_submit', { ...w(b), p_round: 2, p_elapsed_ms: 1000, p_status: 'ok' });
  s = await st(h);
  expect(s.round_results.every((x: any) => x.points === 0)).toBe(true);
  expect(s.my_bank_left).toBe(0);

  await rpc('clv_next_round', { ...w(h), p_round: 2 });
  await goRound(all, 3);
  await rpc('clv_submit', { ...w(h), p_round: 3, p_elapsed_ms: 500, p_status: 'ok' }); // sin bolsa → 0
  await rpc('clv_submit', { ...w(a), p_round: 3, p_elapsed_ms: 100, p_status: 'ok' });
  await rpc('clv_submit', { ...w(b), p_round: 3, p_elapsed_ms: 50, p_status: 'ok' });
  await rpc('clv_next_round', { ...w(h), p_round: 3 });
  s = await st(b);
  expect(s.phase).toBe('final');
  const sc = Object.fromEntries(s.scores.map((x: any) => [x.player_id, x]));
  expect(sc[h.id].spent).toBe(10000);
  expect(sc[a.id].spent).toBe(8600);
  expect(sc[b.id].spent).toBe(1050);
  expect(sc[a.id].points).toBeGreaterThanOrEqual(1);
  // El final enseña todas las pujas
  expect(s.history[0].results.find((x: any) => x.player_id === a.id).elapsed_ms).toBe(2500);
});

test('adivina el número: solo salen preguntas de las categorías elegidas', async () => {
  const all = await room(['G3', 'A'], { game: 'guess', source: 'years', rounds: 6, cats: ['navidad', 'cifras', 'inventada'] });
  const [h, a] = all;
  let s = await st(h);
  expect([...s.settings.cats].sort()).toEqual(['cifras', 'navidad']); // la inventada se descarta
  const ok = [...bank('navidad'), ...bank('cifras')];
  await rpc('clv_start', w(h));
  const seen = new Set<string>();
  for (let r = 1; r <= 6; r++) {
    s = await st(a);
    expect(s.round).toBe(r);
    expect(ok).toContain(s.question);
    seen.add(s.question);
    await rpc('clv_close_round', { ...w(h), p_round: r });
    s = await st(h);
    if (s.unit) expect(typeof s.unit).toBe('string');
    expect(Number(s.answer)).not.toBeNaN();
    await rpc('clv_next_round', { ...w(h), p_round: r });
  }
  expect(seen.size).toBe(6); // sin repetir
});

test('a ojo: sin preguntas de años ni negativas', async () => {
  const all = await room(['G4', 'A'], { game: 'guess', source: 'years', input: 'slider', rounds: 8, cats: ['historia', 'ciencia'] });
  const [h] = all;
  expect((await st(h)).settings.input).toBe('slider');
  await rpc('clv_start', w(h));
  for (let r = 1; r <= 8; r++) {
    const s = await st(h);
    expect(s.question).not.toMatch(/^¿En qué año/);
    await rpc('clv_close_round', { ...w(h), p_round: r });
    expect(Number((await st(h)).answer)).toBeGreaterThan(0);
    await rpc('clv_next_round', { ...w(h), p_round: r });
  }
});
