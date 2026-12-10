import { ls } from '../app/ctx';
// UI + device sounds, synthesized with Web Audio (no files to load or license).
type Wave = OscillatorType;
const saved = (() => { try { return JSON.parse(ls.getItem('fl.audio') || 'null'); } catch { return null; } })();
let ctx: AudioContext | null = null;
let volume: number = saved?.volume ?? 0.5;
let muted: boolean = saved?.muted ?? false;
let hum: { osc: OscillatorNode; noise: AudioBufferSourceNode; gain: GainNode } | null = null;

const ac = () => { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); return ctx; };

function tone(freq: number, len = 0.07, level = 0.12, type: Wave = 'sine', at = 0, glideTo?: number) {
  if (muted || !volume) return;
  const a = ac(), t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(volume * level, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + len + 0.02);
}

export const sfx = {
  click: () => tone(520, 0.05, 0.08, 'triangle'),
  hover: () => tone(880, 0.025, 0.025, 'sine'),
  open: () => { tone(420, 0.08, 0.07, 'triangle'); tone(640, 0.1, 0.07, 'triangle', 0.06); },
  success: () => { tone(660, 0.1, 0.1); tone(880, 0.12, 0.1, 'sine', 0.08); tone(1320, 0.18, 0.08, 'sine', 0.16); },
  warn: () => { tone(300, 0.14, 0.12, 'square'); tone(240, 0.18, 0.1, 'square', 0.12); },
  beep: () => tone(1500, 0.09, 0.1, 'square'),                       // device button / GCP recorded
  recStart: () => { tone(900, 0.08, 0.1, 'square'); tone(900, 0.08, 0.1, 'square', 0.15); tone(1400, 0.2, 0.1, 'square', 0.3); },
  loop: () => { tone(1046, 0.16, 0.08); tone(1318, 0.16, 0.08, 'sine', 0.1); tone(1568, 0.3, 0.08, 'sine', 0.2); },
  spinUp: () => tone(80, 1.6, 0.12, 'sawtooth', 0, 420),
  /** Continuous scanner whine while recording: motor tone + filtered air noise. */
  hum(on: boolean) {
    if (!on || muted) { if (hum) { const h = hum; hum = null; h.gain.gain.setTargetAtTime(0, ac().currentTime, 0.15); setTimeout(() => { h.osc.stop(); h.noise.stop(); }, 600); } return; }
    if (hum) return;
    const a = ac(), gain = a.createGain(); gain.gain.value = 0; gain.connect(a.destination);
    const osc = a.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 410;
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    osc.connect(lp).connect(gain);
    const buf = a.createBuffer(1, a.sampleRate, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = a.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.8;
    const ng = a.createGain(); ng.gain.value = 0.25;
    noise.connect(bp).connect(ng).connect(gain);
    osc.start(); noise.start();
    gain.gain.setTargetAtTime(volume * 0.035, a.currentTime, 0.4);
    hum = { osc, noise, gain };
  },
  get settings() { return { volume, muted }; },
  set(s: { volume?: number; muted?: boolean }) {
    volume = s.volume ?? volume; muted = s.muted ?? muted;
    if (muted) sfx.hum(false);
    ls.setItem('fl.audio', JSON.stringify({ volume, muted }));
  },
};
