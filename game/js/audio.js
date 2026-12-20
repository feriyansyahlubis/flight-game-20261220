// ============================================================================
// REDWALL COURIER — audio.js
// Synthesised WebAudio sound: engine hum that follows the throttle, plus
// one-shot SFX (chime, splash, thud, alarm, radio squelch). No audio files,
// no network. Created lazily on the first user gesture; M toggles mute.
// ============================================================================

let audioCtx = null;
let masterGain = null;
let engineOsc = null;
let engineGain = null;
let windGain = null;
let windFilter = null;
let muted = false;

export function ensureAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return;
  audioCtx = new Ctor();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = muted ? 0 : 0.5;
  masterGain.connect(audioCtx.destination);
  // Engine: sawtooth fundamental + lowpass, pitch/gain driven by throttle.
  engineOsc = audioCtx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc.frequency.value = 55;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 420;
  engineGain = audioCtx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(filter); filter.connect(engineGain); engineGain.connect(masterGain);
  engineOsc.start();
  // Wind rush: looped noise through a bandpass, gain/frequency follow airspeed.
  const len = Math.floor(audioCtx.sampleRate * 2);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const wind = audioCtx.createBufferSource();
  wind.buffer = buf; wind.loop = true;
  windFilter = audioCtx.createBiquadFilter();
  windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.6;
  windGain = audioCtx.createGain(); windGain.gain.value = 0;
  wind.connect(windFilter); windFilter.connect(windGain); windGain.connect(masterGain);
  wind.start();
}

export function setEngineSound(throttle, airborne) {
  if (!audioCtx || !engineOsc) return;
  const t = audioCtx.currentTime;
  engineOsc.frequency.setTargetAtTime(48 + throttle * 95, t, 0.08);
  engineGain.gain.setTargetAtTime(airborne ? 0.028 + throttle * 0.05 : throttle * 0.035, t, 0.1);
}

export function setWindSound(speedKt, airborne) {
  if (!audioCtx || !windGain) return;
  const t = audioCtx.currentTime;
  const frac = Math.max(0, Math.min(1, speedKt / 170));
  windGain.gain.setTargetAtTime(airborne ? frac * frac * 0.11 : 0, t, 0.15);
  windFilter.frequency.setTargetAtTime(380 + frac * 900, t, 0.15);
}

export function toggleMute() {
  muted = !muted;
  if (masterGain) masterGain.gain.value = muted ? 0 : 0.5;
  return muted;
}
export function isMuted() { return muted; }

// One enveloped oscillator tone — the building block for every SFX below.
export function tone(freq, durationSec, type = 'sine', volume = 0.18, slideTo = null, delaySec = 0) {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + delaySec;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + durationSec);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);
  osc.connect(gain); gain.connect(masterGain);
  osc.start(t0); osc.stop(t0 + durationSec + 0.05);
}

// Filtered noise burst — splashes, thuds, wind rush, fire crackle.
export function noiseBurst(durationSec, volume = 0.2, filterFreq = 900, delaySec = 0) {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + delaySec;
  const len = Math.max(1, Math.floor(audioCtx.sampleRate * durationSec));
  const buffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource(); src.buffer = buffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'bandpass'; filter.frequency.value = filterFreq; filter.Q.value = 0.8;
  const gain = audioCtx.createGain(); gain.gain.value = volume;
  src.connect(filter); filter.connect(gain); gain.connect(masterGain);
  src.start(t0);
}

// Named SFX vocabulary used across the game.
export const sfx = {
  click()    { tone(660, 0.06, 'triangle', 0.10); },
  ring()     { tone(880, 0.16, 'sine', 0.20); tone(1320, 0.24, 'sine', 0.16, null, 0.07); },
  objective(){ tone(740, 0.14, 'triangle', 0.18); tone(1108, 0.22, 'triangle', 0.16, null, 0.08); },
  splash()   { noiseBurst(0.55, 0.30, 700); tone(220, 0.3, 'sine', 0.08, 90); },
  drop()     { noiseBurst(0.8, 0.26, 500); },
  douse()    { noiseBurst(1.0, 0.32, 1100); tone(523, 0.3, 'sine', 0.14); tone(784, 0.4, 'sine', 0.14, null, 0.12); },
  thud()     { noiseBurst(0.25, 0.4, 180); tone(70, 0.3, 'sine', 0.3, 40); },
  scrape()   { noiseBurst(0.4, 0.3, 2400); },
  alarm()    { tone(980, 0.14, 'square', 0.07); tone(980, 0.14, 'square', 0.07, null, 0.18); },
  radio()    { noiseBurst(0.07, 0.10, 1800); tone(1400, 0.05, 'sine', 0.05, null, 0.06); },
  feat()     { tone(1046, 0.18, 'triangle', 0.16); tone(1568, 0.3, 'triangle', 0.14, null, 0.09); },
  win()      { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, 'triangle', 0.18, null, i * 0.13)); },
  lose()     { tone(392, 0.5, 'triangle', 0.18, 196); noiseBurst(0.7, 0.3, 300, 0.1); },
  buy()      { tone(1180, 0.09, 'square', 0.06); tone(1560, 0.14, 'square', 0.06, null, 0.07); },
};
