import { formatTime } from '../src/lib/time';
import { test, expect } from '@playwright/test';
import { createRoom, joinRoom, newPlayer, shot, stateOf, tapAfter, waitPhase, type P } from './helpers';

/**
 * Partida completa "todos a la vez": 1 anfitrión + 5 jugadores en contextos separados.
 * Cubre: unirse, ajustes desde la interfaz, Listo, 0 sincronizado entre móviles, precisión de la medida,
 * recarga en plena pantalla gris, "Empezar ya", cerrar ronda con alguien sin parar, que no se filtran
 * tiempos ajenos durante la cuenta, puntos contra cálculo manual y final.
 */
test('partida completa todos a la vez: 1 anfitrión + 5 jugadores', async ({ browser }) => {
  const host = await newPlayer(browser, 'Anfitrión', '🦊');
  const spec: [string, string, { width: number; height: number }?][] = [
    ['Ana', '🐻'],
    ['Berto', '🐼', { width: 375, height: 667 }],
    ['Carla', '🎅'],
    ['Dani', '🦌', { width: 375, height: 667 }],
    ['Eva', '⛄'],
  ];
  const code = await createRoom(host);
  const players: P[] = [];
  for (const [n, e, vp] of spec) {
    const p = await newPlayer(browser, n, e, vp);
    await joinRoom(p, code);
    players.push(p);
  }
  const all = [host, ...players];
  const [ana, berto, carla, dani, eva] = players;
  await expect(host.page.getByTestId('player-list').locator('li')).toHaveCount(6);

  // ───── Ajustes desde la interfaz: 1 – 2,5 s, milésimas, 3 rondas, tema Navidad
  const hp = host.page;
  await hp.getByLabel('Mínimo en segundos').fill('1');
  await hp.getByLabel('Mínimo en segundos').blur();
  await hp.getByLabel('Máximo en segundos').fill('2,5');
  await hp.getByLabel('Máximo en segundos').blur();
  await hp.getByRole('radio', { name: 'Milésimas' }).click();
  for (let i = 0; i < 5; i++) await hp.getByRole('button', { name: 'Menos rondas' }).click();
  await expect(hp.getByTestId('rounds-value')).toHaveText('3');
  await hp.getByRole('radio', { name: '🎄 Navidad' }).click();
  await expect(ana.page.getByText('3 rondas')).toBeVisible();
  await expect(ana.page.getByText('De 1 s a 2,5 s')).toBeVisible();
  await expect(ana.page.locator('html')).toHaveAttribute('data-theme', 'xmas');
  await shot(host, '01-sala-anfitrion');
  await shot(berto, '02-sala-jugador');

  // ───── Ronda 1: todos Listo, el último arranca la cuenta atrás
  await hp.getByRole('button', { name: /^Empezar ·/ }).click();
  await waitPhase(all, 'target');
  await shot(ana, '03-objetivo');
  const s1 = await stateOf(host, code);
  const target = s1.target_ms as number;
  expect(target).toBeGreaterThanOrEqual(1000);
  expect(target).toBeLessThanOrEqual(2500);
  await expect(ana.page.getByTestId('target-time')).toHaveAttribute('aria-label', /s$/);

  for (const p of [host, ana, berto, carla, dani]) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await expect(hp.getByText('5/6 listos')).toBeVisible();
  await shot(ana, '04-listo-esperando');
  for (const p of all) p.states.length = 0;
  await eva.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await waitPhase(all, 'counting');
  await expect(carla.page.getByTestId('countdown')).toBeVisible();
  await shot(carla, '05-cuenta-atras');

  // Dani recarga en plena pantalla gris: sigue contando desde el 0 real
  const delays = new Map<P, number>([
    [host, target - 300],
    [ana, target + 40],
    [berto, target - 20],
    [carla, target + 600],
    [eva, target - 900],
  ]);
  await expect(dani.page.getByTestId('gray-screen')).toBeVisible({ timeout: 10000 });
  // Recordatorio fijo de lo que hay que clavar (no el tiempo que corre)
  await expect(dani.page.getByTestId('gray-target')).toContainText('Tienes que clavar');
  await expect(dani.page.getByTestId('gray-target')).toContainText(formatTime(target));
  await shot(dani, '06-pantalla-gris');
  const daniZeroBefore = await dani.page.evaluate(() => (window as any).__clvDebug.zeroEpoch as number);
  await dani.page.reload();
  const measured = await Promise.all([...delays].map(([p, d]) => tapAfter(p, d)));
  await expect(dani.page.getByTestId('gray-screen')).toBeVisible({ timeout: 15000 });
  await shot(ana, '07-hecho-espera');
  const daniTap = await tapAfter(dani, target + 250);

  // El 0 cae a la vez en todos los móviles (mismo ordenador: mismo reloj)
  const zeros = [...measured.map((m) => m.zeroEpoch), daniZeroBefore, daniTap.zeroEpoch];
  console.log(`0 entre móviles: ${Math.round(Math.max(...zeros) - Math.min(...zeros))} ms de diferencia`);
  expect(Math.max(...zeros) - Math.min(...zeros), 'el 0 no cae a la vez en todos los móviles').toBeLessThan(80);
  // Lo medido es el instante real del toque desde el 0 (sin latencia de red), al milisegundo.
  // (Si el robot toca tarde por carga de CPU, `actual` lo refleja: eso no es fallo de la app.)
  [...delays.values()].forEach((d, i) => {
    expect(Math.abs(measured[i].elapsed - measured[i].actual), 'medida distinta del toque real').toBeLessThanOrEqual(5);
    expect(measured[i].elapsed, 'toque antes de tiempo').toBeGreaterThanOrEqual(d);
  });
  // Dani recargó en pleno gris y su intento sigue valiendo (recargar no es "salir de la app")
  expect(Math.abs(daniTap.elapsed - daniTap.actual)).toBeLessThanOrEqual(5);

  await waitPhase(all, 'results');
  await shot(ana, '08-resultados-ronda');
  await shot(host, '08-resultados-ronda-anfitrion');

  // Durante la cuenta nadie recibió tiempos ajenos
  for (const p of all) {
    for (const s of p.states.filter((x) => x.phase === 'counting')) {
      expect(s.round_results, p.name).toBeUndefined();
      expect(s.scores, p.name).toBeUndefined();
    }
  }

  // Puntos contra cálculo manual (10, 8, 6, 5, 4, 3 por error absoluto + bonus)
  const r1 = await stateOf(ana, code);
  const sorted = [...r1.round_results].sort((a: any, b: any) => Math.abs(a.err_ms) - Math.abs(b.err_ms));
  const table = [10, 8, 6, 5, 4, 3];
  const thr = Math.min(250, Math.max(20, target * 0.01));
  console.log('errores ronda 1:', sorted.map((r: any) => r.err_ms).join(', '));
  sorted.forEach((r: any) => {
    // Puesto de competición: 1 + cuántos tienen menos error (los empatados comparten puesto y puntos)
    const rank = 1 + sorted.filter((o: any) => Math.abs(o.err_ms) < Math.abs(r.err_ms)).length;
    expect(r.rank, `puesto con error ${r.err_ms}`).toBe(rank);
    expect(r.points, `puntos con error ${r.err_ms}`).toBe(table[rank - 1] + (Math.abs(r.err_ms) <= thr ? 3 : 0));
  });
  // Lo que ve cada uno en su tarjeta coincide con el servidor
  const anaRes = r1.round_results.find((r: any) => r.player_id === ana.id);
  await expect(ana.page.getByTestId('my-time')).toHaveAttribute('aria-label', /s$/);
  await expect(ana.page.getByTestId('my-err')).toContainText(
    `${(Math.abs(anaRes.err_ms) / 1000).toFixed(3).replace('.', ',')} s`,
  );

  // ───── Ronda 2: Carla no pulsa Listo → "Empezar ya"; Berto no para → cerrar ronda
  await hp.getByRole('button', { name: 'Siguiente ronda' }).click();
  await waitPhase(all, 'target');
  const t2 = (await stateOf(host, code)).target_ms as number;
  for (const p of [host, ana, berto, dani, eva]) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await hp.getByRole('button', { name: 'Empezar ya (faltan 1)' }).click();
  await waitPhase(all, 'counting');
  await Promise.all([host, ana, carla, dani, eva].map((p, i) => tapAfter(p, t2 - 200 + i * 100)));
  await expect(hp.getByTestId('done-count')).toHaveText('5 de 6 han terminado');
  await shot(host, '09-esperando-anfitrion');
  await hp.getByRole('button', { name: '⚙️ Opciones del anfitrión' }).click();
  await hp.getByRole('button', { name: 'Cerrar la ronda ya' }).click();
  await hp.getByRole('button', { name: 'Cerrar ronda' }).click();
  await waitPhase(all, 'results');
  await expect(berto.page.getByTestId('my-result')).toContainText('No paró');
  await expect(berto.page.getByTestId('gray-screen')).toHaveCount(0);

  // ───── Ronda 3 (última)
  await hp.getByRole('button', { name: 'Siguiente ronda' }).click();
  await waitPhase(all, 'target');
  const t3 = (await stateOf(host, code)).target_ms as number;
  for (const p of all) await p.page.getByRole('button', { name: 'Listo', exact: true }).click();
  await Promise.all(all.map((p, i) => tapAfter(p, t3 + (i - 3) * 70)));
  await waitPhase(all, 'results');
  await expect(hp.getByRole('button', { name: 'Ver resultados finales' })).toBeVisible();
  await hp.getByRole('button', { name: 'Ver resultados finales' }).click();
  await waitPhase(all, 'final');
  await shot(ana, '10-final');
  await shot(host, '10-final-anfitrion');

  // Totales = suma de las rondas
  const f = await stateOf(host, code);
  expect(f.history).toHaveLength(3);
  for (const sc of f.scores) {
    const sum = f.history.reduce(
      (acc: number, h: any) => acc + (h.results.find((r: any) => r.player_id === sc.player_id)?.points ?? 0),
      0,
    );
    expect(sc.points, sc.name).toBe(sum);
  }
  await expect(ana.page.getByTestId('final-podium')).toBeVisible();
  await expect(ana.page.getByTestId('awards')).toBeVisible();

  // Jugar otra vez → sala de espera con los mismos jugadores
  await hp.getByRole('button', { name: 'Jugar otra vez' }).click();
  await hp.getByRole('dialog').getByRole('button', { name: 'Jugar otra vez' }).click();
  await waitPhase(all, 'lobby');
  await expect(hp.getByTestId('player-list').locator('li')).toHaveCount(6);
});
