// Prueba de carga en tiempo real: N clientes independientes (cada uno con su WebSocket) juegan una
// partida "todos a la vez" con la misma sincronización que la app (broadcast desde la BD + sondeo).
// Mide lo importante de este juego:
//   - margen: cuánto antes del 0 se entera cada móvil de que empieza la cuenta (debe ver el 3-2-1)
//   - cuánto tardan todos en ver los resultados tras el último toque
//
// Uso: node scripts/stress.mjs [jugadores=30] [rondas=3]
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const N = Number(process.argv[2] || 30);
const ROUNDS = Number(process.argv[3] || 3);
const env = Object.fromEntries(
  fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => l.trim().split(/=(.*)/s).slice(0, 2)),
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stats = { rpcErrors: [], bumps: 0, polls: 0, fetches: 0, channelErrors: [] };
let offset = 0; // hora del servidor ≈ Date.now() + offset (mismo cálculo que la app)

class Client {
  constructor(name) {
    this.name = name;
    this.sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    this.version = -1;
    this.state = null;
    this.firstSeen = new Map(); // "fase:ronda" -> Date.now()
  }
  async rpc(fn, args) {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) {
      stats.rpcErrors.push(`${this.name} ${fn}: ${error.message}`);
      throw new Error(error.message);
    }
    return data;
  }
  who() {
    return { p_code: this.code, p_player_id: this.id, p_secret: this.secret };
  }
  schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.refresh();
    }, 150);
  }
  refresh() {
    if (this.inflight) {
      this.again = true;
      return this.loop;
    }
    this.inflight = true;
    this.loop = (async () => {
      try {
        do {
          this.again = false;
          stats.fetches++;
          const s = await this.rpc('clv_get_state', this.who());
          if (s.version >= this.version) {
            this.version = s.version;
            this.state = s;
            const k = `${s.phase}:${s.round}`;
            if (!this.firstSeen.has(k)) this.firstSeen.set(k, Date.now());
          }
        } while (this.again);
      } catch {
        /* contado */
      } finally {
        this.inflight = false;
      }
    })();
    return this.loop;
  }
  async connect(code, id, secret) {
    Object.assign(this, { code, id, secret });
    await new Promise((resolve) => {
      this.ch = this.sb
        .channel(`clv:${code}`)
        .on('broadcast', { event: 'bump' }, () => {
          stats.bumps++;
          this.schedule();
        })
        .subscribe((st, err) => {
          if (st === 'SUBSCRIBED') {
            this.refresh();
            resolve();
          } else if (st !== 'CLOSED') stats.channelErrors.push(`${this.name} ${st} ${err?.message ?? ''}`);
        });
    });
    this.poll = setInterval(async () => {
      stats.polls++;
      const { data } = await this.sb.from('clv_room_signal').select('version').eq('code', code).maybeSingle();
      if (data && Number(data.version) !== this.version) this.schedule();
    }, 3000);
  }
  async act(fn, args = {}) {
    const r = await this.rpc(fn, { ...this.who(), ...args });
    await this.refresh();
    return r;
  }
  close() {
    clearInterval(this.poll);
    this.sb.removeAllChannels();
  }
}

async function waitUntil(pred, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(20);
  }
  return false;
}

const t = Date.now();
const host = new Client('host');
// Desfase de reloj: la llamada más rápida de 5
let best = Infinity;
for (let i = 0; i < 5; i++) {
  const d0 = Date.now();
  const s = Number(await host.rpc('clv_now', {}));
  const rtt = Date.now() - d0;
  if (rtt < best) {
    best = rtt;
    offset = s - (d0 + rtt / 2);
  }
}
const r = await host.rpc('clv_create_room', { p_name: 'Host', p_emoji: '🦊' });
await host.connect(r.code, r.player_id, r.secret);
const players = await Promise.all(
  Array.from({ length: N - 1 }, async (_, i) => {
    const c = new Client(`p${i + 1}`);
    const j = await c.rpc('clv_join_room', { p_code: r.code, p_name: `Jugador ${i + 1}`, p_emoji: '🐻' });
    await c.connect(r.code, j.player_id, j.secret);
    return c;
  }),
);
const all = [host, ...players];
console.log(`Sala ${r.code}: ${all.length} clientes conectados en ${Date.now() - t} ms (rtt ${best} ms)`);
await host.act('clv_update_settings', { p_settings: { rounds: ROUNDS, min_ms: 1000, max_ms: 2000, start: 'together' } });
await host.act('clv_start');

const margins = [];
const resultsLag = [];
let errors = 0;
for (let k = 1; k <= ROUNDS; k++) {
  if (!(await waitUntil(() => all.every((c) => c.state?.phase === 'target' && c.state.round === k)))) {
    console.log(`  ¡ERROR! ronda ${k}: no todos ven el objetivo`);
    errors++;
  }
  // Listo repartido en ~2 s
  await Promise.all(all.map((c) => sleep(Math.random() * 2000).then(() => c.act('clv_ready', { p_round: k }))));
  const ok = await waitUntil(() => all.every((c) => c.state?.phase === 'counting' && c.state.round === k && c.state.go_at));
  if (!ok) {
    console.log(`  ¡ERROR! ronda ${k}: no todos reciben la cuenta atrás`);
    errors++;
  }
  const goAt = host.state.go_at;
  const target = host.state.target_ms;
  // Margen = cuánto antes del 0 lo supo cada móvil (en hora del servidor)
  const m = all.map((c) => goAt - (c.firstSeen.get(`counting:${k}`) + offset));
  margins.push(...m);
  // Cada uno "toca" en el 0 + objetivo ± 400 ms
  await Promise.all(
    all.map(async (c) => {
      const wait = goAt - (Date.now() + offset) + target + (Math.random() - 0.5) * 800;
      await sleep(Math.max(0, wait));
      const elapsed = Math.round(Date.now() + offset - goAt);
      await c.act('clv_submit', { p_round: k, p_elapsed_ms: elapsed, p_status: 'ok' });
    }),
  );
  const last = Date.now();
  await waitUntil(() => all.every((c) => c.state?.phase === 'results' && c.state.round === k));
  const lag = Math.max(...all.map((c) => (c.firstSeen.get(`results:${k}`) ?? Infinity) - last));
  resultsLag.push(lag);
  const rr = host.state.round_results ?? [];
  if (rr.length !== all.length || rr.some((x) => x.status !== 'ok')) {
    console.log(`  ¡ERROR! ronda ${k}: resultados incompletos (${rr.length})`);
    errors++;
  }
  console.log(
    `  Ronda ${k}: objetivo ${target} ms · margen antes del 0: mín ${Math.round(Math.min(...m))} ms · ` +
      `resultados en todos: ${lag} ms tras el último toque`,
  );
  await host.act('clv_next_round', { p_round: k });
}
await waitUntil(() => all.every((c) => c.state?.phase === 'final'));
const finals = all.filter((c) => c.state.phase === 'final').length;

const sorted = [...margins].sort((a, b) => a - b);
console.log('\nResultado');
console.log(`  clientes: ${all.length} · en pantalla final: ${finals} · errores: ${errors}`);
console.log(`  margen antes del 0 (ver el 3-2-1): mín ${Math.round(sorted[0])} ms · p5 ${Math.round(sorted[Math.floor(sorted.length * 0.05)])} ms (de 3500)`);
console.log(`  resultados en todos tras el último toque: máx ${Math.max(...resultsLag)} ms`);
console.log(`  broadcasts: ${stats.bumps} · sondeos: ${stats.polls} · get_state: ${stats.fetches}`);
console.log(`  errores RPC: ${stats.rpcErrors.length}${stats.rpcErrors.length ? ' → ' + stats.rpcErrors.slice(0, 5).join(' | ') : ''}`);
console.log(`  errores de canal: ${stats.channelErrors.length}`);
console.log(`  duración total: ${((Date.now() - t) / 1000).toFixed(1)} s`);
all.forEach((c) => c.close());
process.exit(0);
