/** Pitidos de la cuenta atrás con Web Audio (sin ficheros) y vibración. */
let ctx: AudioContext | null = null;

/** iOS/Chrome solo dejan sonar audio tras un gesto: llamar en el toque de "Listo" */
export function unlockAudio() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    // Un pitido mudo "desbloquea" el audio en Safari
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    g.gain.value = 0;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.01);
  } catch {
    /* sin audio */
  }
}

export function beep(freq = 660, durMs = 120, volume = 0.25) {
  try {
    if (!ctx || ctx.state !== 'running') return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    const t = ctx.currentTime;
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durMs / 1000);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + durMs / 1000 + 0.02);
  } catch {
    /* nada */
  }
}

export function vibrate(ms: number) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* nada */
  }
}
