// Realistic, strictly 3D-spatialized procedural bioacoustic animal vocalizations.
// Shared across ALL Moorstead worlds (Victorian 1900, Viking 900 AD, Multiplayer, Free Play).
// Every sound is anchored to an actual animal's world position with stereo panning,
// inverse-square distance attenuation, atmospheric air-absorption low-pass, and underwater muffling.

export const ANIMAL_HEAR_RANGE = 14; // blocks — quiet beyond 14m, intimate within 0..8m

// Compute pure 3D spatial acoustic parameters for an animal relative to the listener.
// Moorstead player forward vector: (-sin(yaw), 0, -cos(yaw)); right vector: (cos(yaw), 0, -sin(yaw)).
export function spatialParams(emitterPos, listenerPos, listenerYaw = 0, {
  maxRange = ANIMAL_HEAR_RANGE,
  underwater = false,
  baseVol = 0.32,
} = {}) {
  if (!emitterPos || !listenerPos) {
    return { audible: false, dist: Infinity, gain: 0, pan: 0, airCutoff: 6000 };
  }
  const dx = emitterPos.x - listenerPos.x;
  const dy = (emitterPos.y ?? 0) - (listenerPos.y ?? 0);
  const dz = emitterPos.z - listenerPos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(dist) || dist >= maxRange) {
    return { audible: false, dist, gain: 0, pan: 0, airCutoff: 1400 };
  }
  // Smooth inverse-square roll-off with clean zero edge at maxRange
  const edgeFade = Math.max(0, 1 - (dist / maxRange) ** 2);
  const atten = (1 / (1 + (dist / 6.5) ** 2)) * edgeFade;
  let gain = baseVol * atten;
  if (underwater) gain *= 0.08;
  if (gain <= 0.004) return { audible: false, dist, gain: 0, pan: 0, airCutoff: 1400 };

  const horiz = Math.hypot(dx, dz);
  const rx = Math.cos(listenerYaw), rz = -Math.sin(listenerYaw);
  const rawPan = horiz > 0.25 ? (dx * rx + dz * rz) / horiz : 0;
  // Blend panning gently to center when right on top of the animal (< 1.5m)
  const pan = Math.max(-0.92, Math.min(0.92, rawPan * Math.min(1, horiz / 1.5)));
  const dist01 = Math.min(1, dist / maxRange);
  const airCutoff = underwater ? 340 : Math.round(7400 - dist01 * 5600);
  return { audible: true, dist, gain, pan, airCutoff };
}

// Create a short-lived spatial bus (air-absorption LP -> StereoPanner -> master) for one animal call.
function createSpatialBus(ctx, master, pan, airCutoff) {
  const air = ctx.createBiquadFilter();
  air.type = 'lowpass';
  air.frequency.value = airCutoff;
  air.Q.value = 0.5;
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    air.connect(panner).connect(master);
  } else {
    air.connect(master);
  }
  return air;
}

// Filtered breath/aspirated air grain routed into `dest`.
function breath(ctx, buf, dest, t0, dur, peak, freq, type = 'bandpass', Q = 1.8) {
  if (!buf || peak <= 0.0002) return;
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.playbackRate.value = 0.8 + Math.random() * 0.45;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = Q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.025, dur * 0.28));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f).connect(g).connect(dest);
  s.start(t0, Math.random()*Math.max(0, s.buffer.duration-dur*1.25)); s.stop(t0 + dur + 0.05);
}

// Parallel vocal-tract formant filter bank (gives biological throat/nasal timbre instead of synth buzz).
function formantBank(ctx, src, dest, formants) {
  for (const [freq, Q, weight, endFreq] of formants) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, ctx.currentTime);
    if (endFreq != null) bp.frequency.linearRampToValueAtTime(endFreq, ctx.currentTime + 0.45);
    bp.Q.value = Q;
    const w = ctx.createGain();
    w.gain.value = weight;
    src.connect(bp).connect(w).connect(dest);
  }
}

// ---- Individual Bioacoustic Species Voices ----

// Soft harmonic roll-off instead of an ideal saw edge. Each throat has a
// different spectrum and small, non-repeating pitch fluctuations between breaths.
function voice(ctx, shape) {
  const o = ctx.createOscillator();
  if (shape === 'sawtooth') {
    const harmonics = new Float32Array(21);
    const slope = 1.08 + Math.random()*.28;
    for (let i=1; i<harmonics.length; i++) harmonics[i] = (.85+Math.random()*.3) / i**slope;
    o.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(21), harmonics));
  } else o.type = shape;
  const bias = Math.random()*46-23;
  o.detune.setValueAtTime(bias,ctx.currentTime);
  for (let t=.04; t<2.6; t+=.045+Math.random()*.08)
    o.detune.linearRampToValueAtTime(bias + (Math.random()-.5)*24, ctx.currentTime+t);
  return o;
}

// Swaledale sheep / lamb: nasal "m-baaah" with 3 ovine vocal formants, organic larynx tremor, & breath onset.
function playSheep(ctx, pink, noise, dest, vol, isLamb = false) {
  const t0 = ctx.currentTime;
  const dur = isLamb ? 0.36 + Math.random() * 0.24 : 0.55 + Math.random() * 0.42;
  const base = isLamb ? 350 + Math.random() * 90 : 185 + Math.random() * 65;

  const mix = ctx.createGain();
  const o1 = voice(ctx, 'sawtooth');
  const o2 = voice(ctx, 'triangle');
  o1.frequency.setValueAtTime(base * 0.94, t0);
  o1.frequency.linearRampToValueAtTime(base * 1.07, t0 + 0.09);
  o1.frequency.linearRampToValueAtTime(base * 0.98, t0 + dur * 0.65);
  o1.frequency.linearRampToValueAtTime(base * 0.86, t0 + dur);
  o2.frequency.setValueAtTime(base * 1.99, t0);
  o2.frequency.linearRampToValueAtTime(base * 1.72, t0 + dur);

  // Smooth sine vibrato (organic vocal-cord wavering — no harsh square buzzer!)
  const vib = ctx.createOscillator(); vib.type = 'sine'; vib.frequency.value = 13 + Math.random() * 5;
  const vibG = ctx.createGain(); vibG.gain.value = base * (0.042 + Math.random() * 0.025);
  vib.connect(vibG); vibG.connect(o1.frequency); vibG.connect(o2.frequency);

  const g1 = ctx.createGain(); g1.gain.value = 0.72;
  const g2 = ctx.createGain(); g2.gain.value = 0.28;
  o1.connect(g1).connect(mix); o2.connect(g2).connect(mix);

  const env = ctx.createGain();
  const trem = ctx.createOscillator(); trem.type = 'sine'; trem.frequency.value = 14 + Math.random() * 5;
  const tremG = ctx.createGain(); tremG.gain.setValueAtTime(0, t0);
  tremG.gain.linearRampToValueAtTime(vol * .13, t0 + .09);
  tremG.gain.linearRampToValueAtTime(0, t0 + dur - .05);
  trem.connect(tremG).connect(env.gain);

  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(vol * 0.5, t0 + 0.035);  // nasal "mm" onset
  env.gain.linearRampToValueAtTime(vol, t0 + 0.085);        // open "baa"
  env.gain.setValueAtTime(vol * 0.88, t0 + dur - 0.14);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  const shift = isLamb ? 1.32 : 1.0;
  formantBank(ctx, mix, env, [
    [680 * shift, 4.5, 0.9, 620 * shift],
    [1420 * shift, 6.0, 0.65, 1300 * shift],
    [2450 * shift, 7.5, 0.28, 2200 * shift],
  ]);
  env.connect(dest);
  breath(ctx, pink || noise, dest, t0, 0.07, vol * 0.14, 1700, 'bandpass', 1.4);
  breath(ctx, pink || noise, dest, t0 + dur * 0.72, 0.12, vol * 0.1, 1100, 'bandpass', 1.2);

  for (const n of [o1, o2, vib, trem]) { n.start(t0); n.stop(t0 + dur + 0.06); }
}

// Yorkshire cow / bull: warm resonant chest lowing ("mm-mooo-uhh") + soft nostril breath.
function playCow(ctx, pink, noise, dest, vol, isBull = false) {
  const t0 = ctx.currentTime;
  const dur = isBull ? 0.85 + Math.random() * 0.45 : 1.15 + Math.random() * 0.65;
  const base = isBull ? 74 + Math.random() * 20 : 108 + Math.random() * 34;

  const mix = ctx.createGain();
  const o1 = voice(ctx, 'sawtooth');
  const o2 = voice(ctx, 'sawtooth');
  o1.frequency.setValueAtTime(base * 0.86, t0);
  o1.frequency.linearRampToValueAtTime(base * 1.10, t0 + dur * 0.34);
  o1.frequency.linearRampToValueAtTime(base * 0.96, t0 + dur * 0.72);
  o1.frequency.linearRampToValueAtTime(base * 0.76, t0 + dur);
  o2.frequency.setValueAtTime(base * 0.865, t0);
  o2.frequency.linearRampToValueAtTime(base * 1.106, t0 + dur * 0.34);
  o2.frequency.linearRampToValueAtTime(base * 0.765, t0 + dur);

  const vib = ctx.createOscillator(); vib.type = 'sine'; vib.frequency.value = 4.6 + Math.random() * 1.8;
  const vibG = ctx.createGain(); vibG.gain.value = base * 0.028;
  vib.connect(vibG); vibG.connect(o1.frequency); vibG.connect(o2.frequency);

  const g1 = ctx.createGain(); g1.gain.value = 0.55;
  const g2 = ctx.createGain(); g2.gain.value = 0.45;
  o1.connect(g1).connect(mix); o2.connect(g2).connect(mix);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(vol * 0.48, t0 + 0.14);
  env.gain.linearRampToValueAtTime(vol, t0 + 0.30);
  env.gain.setValueAtTime(vol * 0.88, t0 + dur - 0.32);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  formantBank(ctx, mix, env, [
    [255, 4.2, 1.0, 340],
    [590, 4.8, 0.72, 480],
    [1080, 6.0, 0.25, 860],
  ]);
  env.connect(dest);
  breath(ctx, pink || noise, dest, t0 + dur * 0.65, 0.24, vol * 0.16, 420, 'lowpass', 0.8);
  if (isBull) breath(ctx, pink || noise, dest, t0, 0.16, vol * 0.24, 520, 'bandpass', 1.4);

  for (const n of [o1, o2, vib]) { n.start(t0); n.stop(t0 + dur + 0.08); }
}

// Sheepdog: realistic crisp collie "w-RUFF!" (single or double bark with pitch scoop + breath transient).
function playDog(ctx, pink, noise, dest, vol) {
  let t0 = ctx.currentTime;
  const count = Math.random() < 0.55 ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const dur = 0.13 + Math.random() * 0.04;
    const base = (210 + Math.random() * 65) * (i === 0 ? 1.0 : 0.88);
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(base * 0.78, t0);
    o.frequency.exponentialRampToValueAtTime(base * 1.55, t0 + 0.028);
    o.frequency.exponentialRampToValueAtTime(base * 0.62, t0 + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * (i === 0 ? 1.0 : 0.82), t0 + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    formantBank(ctx, o, env, [
      [460, 3.2, 0.95, 340],
      [1120, 4.5, 0.65, 760],
    ]);
    env.connect(dest);
    breath(ctx, noise || pink, dest, t0, 0.045, vol * 0.32, 950, 'bandpass', 1.6);
    o.start(t0); o.stop(t0 + dur + 0.04);
    t0 += 0.22 + Math.random() * 0.09;
  }
}

// Moorland pony / horse: soft fluttering nostril snort/nicker, or warm distant whinny.
function playPony(ctx, pink, noise, dest, vol) {
  const t0 = ctx.currentTime;
  if (Math.random() < 0.62) {
    // Soft lip-flutter snort / nicker ("pff-brrrr")
    const dur = 0.34 + Math.random() * 0.18;
    const s = ctx.createBufferSource();
    s.buffer = pink || noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.setValueAtTime(480, t0); bp.frequency.linearRampToValueAtTime(290, t0 + dur); bp.Q.value = 2.2;
    const g = ctx.createGain();
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 21 + Math.random() * 5;
    const lfoG = ctx.createGain(); lfoG.gain.value = vol * 0.38;
    lfo.connect(lfoG).connect(g.gain);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol * 0.85, t0 + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(bp).connect(g).connect(dest);
    s.start(t0, Math.random()*Math.max(0, s.buffer.duration-dur*1.25)); s.stop(t0 + dur + 0.05);
    lfo.start(t0); lfo.stop(t0 + dur + 0.05);
  } else {
    // Expressive equine whinny: high nasal cry sweeping down into a soft nicker tail
    const dur = 0.72 + Math.random() * 0.25;
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(520, t0);
    o.frequency.linearRampToValueAtTime(760, t0 + 0.14);
    o.frequency.exponentialRampToValueAtTime(340, t0 + dur);
    const vib = ctx.createOscillator(); vib.type = 'sine'; vib.frequency.value = 16;
    const vibG = ctx.createGain(); vibG.gain.value = 34;
    vib.connect(vibG).connect(o.frequency);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * 0.75, t0 + 0.08);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    formantBank(ctx, o, env, [[920, 4.5, 0.8, 560], [1850, 6.0, 0.55, 1100]]);
    env.connect(dest);
    o.start(t0); o.stop(t0 + dur + 0.06);
    vib.start(t0); vib.stop(t0 + dur + 0.06);
  }
}

// Pig: guttural nasal grunt / oink.
function playPig(ctx, pink, noise, dest, vol) {
  let t0 = ctx.currentTime;
  const n = 1 + ((Math.random() * 2) | 0);
  for (let i = 0; i < n; i++) {
    const dur = 0.16 + Math.random() * 0.06;
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(88 + Math.random() * 22, t0);
    o.frequency.exponentialRampToValueAtTime(165 + Math.random() * 35, t0 + dur * 0.65);
    o.frequency.exponentialRampToValueAtTime(95, t0 + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * 0.9, t0 + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    formantBank(ctx, o, env, [[380, 4.0, 0.95, 520], [920, 5.0, 0.5, 780]]);
    env.connect(dest);
    breath(ctx, pink || noise, dest, t0, dur * 0.7, vol * 0.25, 650, 'bandpass', 2.0);
    o.start(t0); o.stop(t0 + dur + 0.04);
    t0 += dur + 0.09 + Math.random() * 0.06;
  }
}

// Cat: gentle harmonic vowel meow ("mrr-eow").
function playCat(ctx, pink, noise, dest, vol) {
  const t0 = ctx.currentTime;
  const dur = 0.42 + Math.random() * 0.22;
  const base = 520 + Math.random() * 140;
  const o = voice(ctx, 'triangle');
  o.frequency.setValueAtTime(base * 0.85, t0);
  o.frequency.linearRampToValueAtTime(base * 1.18, t0 + dur * 0.35);
  o.frequency.linearRampToValueAtTime(base * 0.78, t0 + dur);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(vol * 0.75, t0 + 0.07);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  formantBank(ctx, o, env, [[750, 3.5, 0.9, 1250], [1600, 5.0, 0.5, 900]]);
  env.connect(dest);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

// Red grouse: authentic moorland woody "kok-kok-go-back-back" (warm syrinx formants + breathy cluck, no harsh square buzz).
function playGrouse(ctx, pink, noise, dest, vol) {
  let t0 = ctx.currentTime;
  const n = 4 + ((Math.random() * 2) | 0);
  for (let i = 0; i < n; i++) {
    const dur = 0.065 + i * 0.006;
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(340 - i * 24 + Math.random() * 18, t0);
    o.frequency.exponentialRampToValueAtTime(215 - i * 12, t0 + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * (0.85 - i * 0.08), t0 + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    formantBank(ctx, o, env, [[690, 4.2, 0.95], [1420, 5.5, 0.45]]);
    env.connect(dest);
    breath(ctx, noise || pink, dest, t0, 0.03, vol * 0.22, 1100, 'bandpass', 2.2);
    o.start(t0); o.stop(t0 + dur + 0.03);
    t0 += 0.095 + i * 0.018;
  }
}

// Eurasian curlew: haunting liquid rising "cour-lee" whistle + soft bubbling trill.
function playCurlew(ctx, pink, noise, dest, vol) {
  const t0 = ctx.currentTime;
  const o = voice(ctx, 'sine');
  const o2 = voice(ctx, 'sine');
  const g = ctx.createGain();
  const g2 = ctx.createGain(); g2.gain.value = 0.14;
  o.connect(g); o2.connect(g2).connect(g); g.connect(dest);

  const f0 = 960 + Math.random() * 140;
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(f0 * 1.78, t0 + 0.42);
  o2.frequency.setValueAtTime(f0 * 2, t0);
  o2.frequency.exponentialRampToValueAtTime(f0 * 3.56, t0 + 0.42);

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol * 0.72, t0 + 0.12);
  g.gain.linearRampToValueAtTime(vol * 0.32, t0 + 0.42);

  // Soft liquid bubbling tail (4 gentle glides)
  let tt = t0 + 0.48;
  for (let i = 0; i < 4; i++) {
    const lo = f0 * (1.28 - i * 0.04), hi = f0 * (1.62 - i * 0.05);
    o.frequency.setValueAtTime(lo, tt);
    o.frequency.exponentialRampToValueAtTime(hi, tt + 0.075);
    o2.frequency.setValueAtTime(lo * 2, tt);
    o2.frequency.exponentialRampToValueAtTime(hi * 2, tt + 0.075);
    tt += 0.095;
  }
  g.gain.linearRampToValueAtTime(vol * 0.65, t0 + 0.56);
  g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.18);
  breath(ctx, pink || noise, dest, t0, 0.35, vol * 0.06, 2200, 'bandpass', 3.0);
  o.start(t0); o.stop(tt + 0.24);
  o2.start(t0); o2.stop(tt + 0.24);
}

// Tawny owl: hollow wooden "hoo ... hoo-hoo-hoooo" with airy cavity breath.
function playOwl(ctx, pink, noise, dest, vol) {
  const t0 = ctx.currentTime;
  const f0 = 405 + Math.random() * 45;
  for (const [dt, dur, amp] of [[0, 0.26, 0.78], [0.58, 0.14, 0.55], [0.76, 0.58, 0.92]]) {
    const o = voice(ctx, 'sine');
    o.frequency.setValueAtTime(f0 * 1.04, t0 + dt);
    o.frequency.linearRampToValueAtTime(f0 * 0.91, t0 + dt + dur);
    const vib = ctx.createOscillator(); vib.type = 'sine'; vib.frequency.value = 6.2;
    const vibG = ctx.createGain(); vibG.gain.value = 4.5;
    vib.connect(vibG).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0 + dt);
    g.gain.linearRampToValueAtTime(vol * amp * 0.72, t0 + dt + 0.055);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + dur);
    o.connect(g).connect(dest);
    breath(ctx, pink || noise, dest, t0 + dt, dur * 0.85, vol * amp * 0.12, f0 * 1.1, 'bandpass', 4.5);
    o.start(t0 + dt); o.stop(t0 + dt + dur + 0.06);
    vib.start(t0 + dt); vib.stop(t0 + dt + dur + 0.06);
  }
}

// Crow / Raven: natural raspy avian caw with AM throat roughness + dual formants.
function playCrow(ctx, pink, noise, dest, vol) {
  let t0 = ctx.currentTime;
  const n = 2 + ((Math.random() * 2) | 0);
  for (let i = 0; i < n; i++) {
    const dur = 0.17 + Math.random() * 0.06;
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(340 + Math.random() * 45, t0);
    o.frequency.exponentialRampToValueAtTime(220, t0 + dur);
    const rasp = ctx.createOscillator(); rasp.type = 'sine'; rasp.frequency.value = 38 + Math.random() * 10;
    const raspG = ctx.createGain(); raspG.gain.value = 28;
    rasp.connect(raspG).connect(o.frequency);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * 0.72, t0 + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    formantBank(ctx, o, env, [[960, 3.6, 0.9, 820], [1920, 4.8, 0.45, 1650]]);
    env.connect(dest);
    breath(ctx, noise || pink, dest, t0, dur * 0.75, vol * 0.18, 1450, 'bandpass', 2.0);
    o.start(t0); o.stop(t0 + dur + 0.04);
    rasp.start(t0); rasp.stop(t0 + dur + 0.04);
    t0 += dur + 0.14 + Math.random() * 0.08;
  }
}

// Coastal gull: clear gliding nasal cry with soft harmonic body.
function playGull(ctx, pink, noise, dest, vol) {
  const t0 = ctx.currentTime;
  for (const [dt, hi] of [[0, 1520], [0.36, 1680], [0.68, 1380]]) {
    const dur = 0.24;
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(860, t0 + dt);
    o.frequency.linearRampToValueAtTime(hi, t0 + dt + 0.09);
    o.frequency.exponentialRampToValueAtTime(720, t0 + dt + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0 + dt);
    env.gain.linearRampToValueAtTime(vol * 0.65, t0 + dt + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + dur);
    formantBank(ctx, o, env, [[1550, 4.2, 0.85, 1250], [2600, 5.5, 0.35, 2100]]);
    env.connect(dest);
    o.start(t0 + dt); o.stop(t0 + dt + dur + 0.05);
  }
}

// Pheasant: sharp metallic double "kok-kok!" followed by wing rustle.
function playPheasant(ctx, pink, noise, dest, vol) {
  let t0 = ctx.currentTime;
  for (let i = 0; i < 2; i++) {
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(420 - i * 40, t0);
    o.frequency.exponentialRampToValueAtTime(240, t0 + 0.075);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * 0.85, t0 + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
    formantBank(ctx, o, env, [[880, 3.8, 0.9], [1760, 5.0, 0.45]]);
    env.connect(dest);
    o.start(t0); o.stop(t0 + 0.12);
    t0 += 0.15;
  }
  breath(ctx, pink || noise, dest, t0, 0.18, vol * 0.22, 650, 'bandpass', 1.2);
}

// Duck: warm nasal quack ("quaaack-quack").
function playDuck(ctx, pink, noise, dest, vol) {
  let t0 = ctx.currentTime;
  for (let i = 0; i < 2; i++) {
    const dur = i === 0 ? 0.15 : 0.11;
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(240, t0);
    o.frequency.linearRampToValueAtTime(210, t0 + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * 0.78, t0 + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    formantBank(ctx, o, env, [[920, 4.5, 0.95, 720], [1850, 6.0, 0.55, 1400]]);
    env.connect(dest);
    o.start(t0); o.stop(t0 + dur + 0.03);
    t0 += 0.18;
  }
}

// Pond frog: deep woody resonant croak ("grr-rik").
function playFrog(ctx, pink, noise, dest, vol) {
  let t0 = ctx.currentTime;
  const n = 2 + ((Math.random() * 2) | 0);
  for (let i = 0; i < n; i++) {
    const o = voice(ctx, 'sawtooth');
    o.frequency.setValueAtTime(115 + Math.random() * 25, t0);
    o.frequency.linearRampToValueAtTime(155, t0 + 0.07);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * 0.72, t0 + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);
    formantBank(ctx, o, env, [[340, 4.2, 0.95], [760, 5.0, 0.45]]);
    env.connect(dest);
    o.start(t0); o.stop(t0 + 0.11);
    t0 += 0.13 + Math.random() * 0.04;
  }
}

// Barghest / dark hound: deep guttural rumble growl with chest breath.
function playGrowl(ctx, pink, noise, dest, vol) {
  const t0 = ctx.currentTime;
  const dur = 0.75;
  const o = voice(ctx, 'sawtooth');
  o.frequency.setValueAtTime(66, t0);
  o.frequency.linearRampToValueAtTime(48, t0 + dur);
  const rasp = ctx.createOscillator(); rasp.type = 'sine'; rasp.frequency.value = 24;
  const raspG = ctx.createGain(); raspG.gain.value = 9;
  rasp.connect(raspG).connect(o.frequency);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 290;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol * 0.95, t0 + 0.09);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(lp).connect(g).connect(dest);
  breath(ctx, pink || noise, dest, t0, dur * 0.8, vol * 0.24, 340, 'lowpass', 0.8);
  o.start(t0); o.stop(t0 + dur + 0.06);
  rasp.start(t0); rasp.stop(t0 + dur + 0.06);
}

// Dispatch one spatialized realistic vocalization for `type` anchored at `emitterPos`.
export function playSpatialAnimalSound(ctx, master, pinkBuf, noiseBuf, type, {
  emitterPos = null,
  listenerPos = null,
  listenerYaw = 0,
  underwater = false,
  baseVol = 0.30,
} = {}) {
  if (!ctx || !master) return false;
  const { audible, gain, pan, airCutoff } = spatialParams(emitterPos, listenerPos, listenerYaw, { underwater, baseVol });
  if (!audible) return false;
  const dest = createSpatialBus(ctx, master, pan, airCutoff);
  switch (type) {
    case 'sheep': playSheep(ctx, pinkBuf, noiseBuf, dest, gain, false); return true;
    case 'lamb': playSheep(ctx, pinkBuf, noiseBuf, dest, gain, true); return true;
    case 'cow': playCow(ctx, pinkBuf, noiseBuf, dest, gain, false); return true;
    case 'bull': playCow(ctx, pinkBuf, noiseBuf, dest, gain, true); return true;
    case 'dog': playDog(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'pony': case 'horse': playPony(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'pig': playPig(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'cat': playCat(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'grouse': playGrouse(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'curlew': playCurlew(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'owl': playOwl(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'crow': playCrow(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'seagull': case 'gull': playGull(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'pheasant': playPheasant(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'duck': playDuck(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'frog': playFrog(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    case 'boggart':
      for (let i=0; i<3; i++) breath(ctx, pinkBuf || noiseBuf, dest, ctx.currentTime+i*.095, .12, gain*.6, 950+Math.random()*570);
      return true;
    case 'barghest': case 'greatbarghest': case 'dracula': playGrowl(ctx, pinkBuf, noiseBuf, dest, gain); return true;
    default: return false;
  }
}
