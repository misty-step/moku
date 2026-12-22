// Quiet Woodblock Minimal. A tap excites short, inharmonic wooden resonances.
import type { Position } from "./types";

let ctx: AudioContext | undefined;
let muted = localStorage.muted === "yes";
export const silent = () => muted;
/** Browsers start sound only on a press. Phones also stop it on a call or a
 * locked screen, so every press makes sure it is running again. */
export function unlock() {
  if (muted || !window.AudioContext) return;
  ctx ??= new AudioContext();
  if (ctx.state !== "running") void ctx.resume();
}
export function silence(on: boolean) {
  localStorage.muted = (muted = on) ? "yes" : "no";
  if (on) void ctx?.suspend();
  else unlock();
}
function strike(hz: number, level: number, duration: number, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  for (const [ratio, amp, decay] of [
    [1, 1, 1],
    [1.68, 0.36, 0.48],
    [3.81, 0.16, 0.18],
  ]) {
    const tone = ctx.createOscillator(),
      gain = ctx.createGain();
    tone.frequency.setValueAtTime(hz * ratio * 1.05, t);
    tone.frequency.exponentialRampToValueAtTime(hz * ratio, t + 0.018);
    gain.gain.setValueAtTime(0.00001, t);
    gain.gain.linearRampToValueAtTime(level * amp, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.00001, t + duration * decay);
    tone.connect(gain).connect(ctx.destination);
    tone.start(t);
    tone.stop(t + duration * decay);
  }
}
let lastBreath = -100;
export function breath() {
  if (!ctx || muted || ctx.currentTime - lastBreath < 0.085) return;
  lastBreath = ctx.currentTime;
  const buf = ctx.createBuffer(
    1,
    Math.floor(ctx.sampleRate * 0.06),
    ctx.sampleRate,
  );
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++)
    data[i] =
      (Math.random() - 0.5) * 0.016 * Math.sin((i * Math.PI) / data.length);
  const hiss = ctx.createBufferSource(),
    filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = 680;
  hiss.buffer = buf;
  hiss.connect(filter).connect(ctx.destination);
  hiss.start();
}
export function sound(
  action: "black" | "white" | "pass" | "count",
  captured = 0,
) {
  if (action === "count") {
    [392, 587, 784].forEach((hz, i) => strike(hz, 0.044, 0.86, i * 0.115));
  } else if (action === "pass") strike(494, 0.042, 0.52);
  else {
    strike(action === "black" ? 365 : 442, 0.13, 0.14);
    strike(1140, 0.065, 0.037);
    for (let i = 0; i < Math.min(11, captured); i++)
      strike(560 + ((i * 91) % 243), 0.055, 0.092, 0.084 + i * 0.043);
  }
}

/** The last move of a position, heard: a stone, what it captured, or a pass. */
export function announce(p: Position) {
  if (!p.moves.length) return;
  const i = p.moves.at(-1)!;
  let taken = 0;
  if (i >= 0) {
    const before = p.hashes.at(-2);
    if (before)
      for (const [j, c] of p.board.entries())
        if (!c && before[j] !== "0") taken++;
  }
  sound(
    p.passes === 2
      ? "count"
      : i === -1
        ? "pass"
        : p.turn === 2
          ? "black"
          : "white",
    taken,
  );
}
