/** Scan feedback tones via Web Audio — no audio files, ~instant. */
let ctx: AudioContext | null = null;

export type Tone = "ok" | "error" | "expired" | "pay";

export function beep(kind: Tone = "ok") {
  try {
    ctx ??= new AudioContext();
    const seq: [number, number][] =
      kind === "ok" ? [[1800, 60]] : kind === "pay" ? [[1400, 70], [1900, 90]] : kind === "error" ? [[320, 120], [260, 160]] : [[300, 140], [240, 140], [200, 220]];
    let t = ctx.currentTime;
    for (const [f, ms] of seq) {
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      o.type = "square";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + ms / 1000);
      t += ms / 1000 + 0.05;
    }
  } catch {
    /* audio unavailable */
  }
}
