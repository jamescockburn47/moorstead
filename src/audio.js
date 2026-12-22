// Procedural WebAudio: moorland ambience, realistic 3D-spatialized animal vocalizations, and gameplay SFX. No audio files.
import { playSpatialAnimalSound, ANIMAL_HEAR_RANGE } from './animalAudio.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ambientTimer = 4;
    this.dread = 0;
    this.heartTimer = 0;
    this.listenerPos = null;
    this.listenerYaw = 0;
    this._underwater = false;
    this._lastSpeciesAt = new Map();
    this._lastAnimalAt = 0;
  }

  setListener(pos, yaw = 0, underwater = false) {
    this.listenerPos = pos ? { x: pos.x, y: pos.y, z: pos.z } : null;
    this.listenerYaw = yaw || 0;
    this._underwater = !!underwater;
  }

  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.output = this.ctx.createGain();
    this.output.gain.value = this.muted ? 0 : 1;
    this.master.connect(this.output);
    this.output.connect(this.ctx.destination);

    // looping noise buffer for wind and rain
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // pink noise (Paul Kellet) for the soft ambient beds. White noise is flat —
    // its high-frequency energy reads as a constant static/hiss; pink (-3 dB/oct)
    // gives a natural rush, so the always-on wind no longer hisses under everything.
    this.pinkBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const pd = this.pinkBuf.getChannelData(0);
    let p0 = 0, p1 = 0, p2 = 0, p3 = 0, p4 = 0, p5 = 0, p6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      p0 = 0.99886 * p0 + w * 0.0555179; p1 = 0.99332 * p1 + w * 0.0750759;
      p2 = 0.96900 * p2 + w * 0.1538520; p3 = 0.86650 * p3 + w * 0.3104856;
      p4 = 0.55000 * p4 + w * 0.5329522; p5 = -0.7616 * p5 - w * 0.0168980;
      pd[i] = (p0 + p1 + p2 + p3 + p4 + p5 + p6 + w * 0.5362) * 0.11; p6 = w * 0.115926;
    }

    // ---- wind: noise -> lowpass, slow gust LFO ----
    this.windSrc = this.ctx.createBufferSource();
    this.windSrc.buffer = this.pinkBuf; this.windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 320; windFilter.Q.value = 0.6;
    this.windGain = this.ctx.createGain(); this.windGain.gain.value = 0.06;
    this.windSrc.connect(windFilter).connect(this.windGain).connect(this.master);
    this.windSrc.start();
    this.windFilter = windFilter;

    // ---- rain: noise -> highpass -> indoor-muffling lowpass ----
    this.rainSrc = this.ctx.createBufferSource();
    this.rainSrc.buffer = this.noiseBuf; this.rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass'; rainFilter.frequency.value = 2600;
    const rainLP = this.ctx.createBiquadFilter();
    rainLP.type = 'lowpass'; rainLP.frequency.value = 14000;
    this.rainGain = this.ctx.createGain(); this.rainGain.gain.value = 0;
    this.rainSrc.connect(rainFilter).connect(rainLP).connect(this.rainGain).connect(this.master);
    this.rainSrc.start();
    this.rainFilter = rainFilter;
    this.rainLP = rainLP;

    // ---- beck: a brighter, babblin' watter ----
    this.beckSrc = this.ctx.createBufferSource();
    this.beckSrc.buffer = this.noiseBuf; this.beckSrc.loop = true;
    const beckFilter = this.ctx.createBiquadFilter();
    beckFilter.type = 'bandpass'; beckFilter.frequency.value = 1100; beckFilter.Q.value = 0.5;
    this.beckGain = this.ctx.createGain(); this.beckGain.gain.value = 0;
    this.beckSrc.connect(beckFilter).connect(this.beckGain).connect(this.master);
    this.beckSrc.start();
    this.beckFilter = beckFilter;

    // ---- sea: a low surf swell ----
    this.surfSrc = this.ctx.createBufferSource();
    this.surfSrc.buffer = this.pinkBuf; this.surfSrc.loop = true;
    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'lowpass'; surfFilter.frequency.value = 420;
    this.surfGain = this.ctx.createGain(); this.surfGain.gain.value = 0;
    this.surfSrc.connect(surfFilter).connect(this.surfGain).connect(this.master);
    this.surfSrc.start();
    this.surfFilter = surfFilter;

    // ---- tap-room: a low murmur o' talk by t' fire ----
    this.pubSrc = this.ctx.createBufferSource();
    this.pubSrc.buffer = this.pinkBuf; this.pubSrc.loop = true;
    const pubFilter = this.ctx.createBiquadFilter();
    pubFilter.type = 'bandpass'; pubFilter.frequency.value = 480; pubFilter.Q.value = 0.8;
    this.pubGain = this.ctx.createGain(); this.pubGain.gain.value = 0;
    this.pubSrc.connect(pubFilter).connect(this.pubGain).connect(this.master);
    this.pubSrc.start();
    this.pubFilter = pubFilter;

    // ---- festival bonfire: a low filtered-noise roar (the body o' the blaze),
    // wi' enveloped crackle grains scheduled on top (see _scheduleCrackle). Built
    // as a bed like t' others — proximity fades this.crackleGain via setCrackle. ----
    this.crackleSrc = this.ctx.createBufferSource();
    this.crackleSrc.buffer = this.pinkBuf; this.crackleSrc.loop = true;
    const crackleFilter = this.ctx.createBiquadFilter();
    crackleFilter.type = 'lowpass'; crackleFilter.frequency.value = 380; // warm, low — a near fire, not a hiss
    this.crackleGain = this.ctx.createGain(); this.crackleGain.gain.value = 0;
    this.crackleSrc.connect(crackleFilter).connect(this.crackleGain).connect(this.master);
    this.crackleSrc.start();
    this.crackleFilter = crackleFilter;
    this._crackleLevel = 0;   // last level set by setCrackle — gates the grain scheduler
    this._crackleTimer = 0;   // counts down to t' next crackle-grain burst

    this.pubTimer = 0; this.whistleTimer = 0; this.brassTimer = 90;
  }

  setMuted(m) {
    this.muted = m;
    if (this.output) this.output.gain.value = m ? 0 : 1;
  }

  // call each frame
  update(dt, { rain = 0, windiness = 0.5, isNight = false, nearSheep = false, dread = 0,
               season = null, nearWater = 0, onCoast = 0, nearInn = 0, trainDist = null,
               fireCrackle = 0, viking = false, covered = false, underwater = false }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.dread = dread;
    this._wintry = season ? season.warmth < -0.35 : false; // curlews/frogs fall silent in deep winter
    this._underwater = !!underwater;
    // Spatial indoor & underwater muffling: submerged drops surface wind/rain/birds into a warm lowpass hydrophone hum
    const indoorWindMul = underwater ? 0.06 : (covered ? 0.42 : 1.0);
    const gust = (0.045 + windiness * 0.06 + Math.sin(t * 0.37) * 0.02 + Math.sin(t * 0.13 + 2) * 0.018) * (1 - dread * 0.35) * indoorWindMul;
    this.windGain.gain.setTargetAtTime(underwater ? 0.004 : Math.max(0.012, gust), t, 0.25);
    this.windFilter.frequency.setTargetAtTime(underwater ? 120 : ((covered ? 185 : 280) + Math.sin(t * 0.21) * (covered ? 55 : 120)), t, 0.4);
    this.rainGain.gain.setTargetAtTime(underwater ? 0 : rain * (covered ? 0.048 : 0.10), t, 0.45);
    if (this.rainFilter) this.rainFilter.frequency.setTargetAtTime(covered ? 420 : 2600, t, 0.5);
    if (this.rainLP) this.rainLP.frequency.setTargetAtTime(covered ? 850 : 14000, t, 0.5);

    // continuous beds: t' beck, t' sea swell / deep underwater hum, an' t' tap-room murmur
    this.beckGain.gain.setTargetAtTime(underwater ? 0.015 : nearWater * 0.075, t, 0.35);
    this.beckFilter.frequency.setTargetAtTime(underwater ? 240 : (1000 + Math.sin(t * 0.7) * 260), t, 0.35);
    this.surfGain.gain.setTargetAtTime(underwater ? 0.11 : (onCoast * (0.06 + (Math.sin(t * 0.18) * 0.5 + 0.5) * 0.06)), t, 0.35);
    if (this.surfFilter) this.surfFilter.frequency.setTargetAtTime(underwater ? 165 : 420, t, 0.3);
    this.pubGain.gain.setTargetAtTime(underwater ? 0 : nearInn * 0.06, t, 0.5);
    this.pubFilter.frequency.setTargetAtTime(440 + Math.sin(t * 1.3) * 80, t, 0.3); // murmur wobble

    // Soft rising bubble pops while swimming submerged
    if (underwater) {
      this._bubbleSfxT = (this._bubbleSfxT == null ? 0.35 : this._bubbleSfxT) - dt;
      if (this._bubbleSfxT <= 0) {
        this._bubbleSfxT = 0.55 + Math.random() * 1.1;
        this.bubblePop(0.08 + Math.random() * 0.06);
      }
    } else {
      this._bubbleSfxT = 0.2;
    }

    // festival fire-crackle bed: roar level set by the caller (proximity), grains
    // scheduled on top only while it's actually audible (no work near silence).
    this.setCrackle(fireCrackle, dt);

    // tap-room one-shots of an evening: pots, a laugh, t' hearth (no disembodied ghost dogs!)
    if (nearInn > 0.2) {
      this.pubTimer -= dt;
      if (this.pubTimer <= 0) {
        this.pubTimer = 2.4 + Math.random() * 4.5;
        const pr = Math.random();
        if (pr < 0.44) this.potClink(nearInn * 0.5);
        else if (pr < 0.72) this.pubLaugh(nearInn * 0.45);
        else this.hearthCrackle(nearInn * 0.5);
      }
      // an' once in a long while, a brass band on t' evening air (1900 only — no Victorian brass band in 900 AD)
      if (!viking) {
        this.brassTimer -= dt;
        if (this.brassTimer <= 0) { this.brassTimer = 150 + Math.random() * 200; this.brassBand(nearInn * 0.06); }
      }
    }

    // a distant steam whistle when t' train's abroad but not close (1900 only)
    if (!viking && trainDist != null && trainDist > 35 && trainDist < 200) {
      this.whistleTimer -= dt;
      if (this.whistleTimer <= 0) {
        this.whistleTimer = 18 + Math.random() * 24;
        this.distantWhistle(Math.max(0.05, 0.22 * (1 - trainDist / 200)));
      }
    }

    // Animal noises are now strictly anchored to actual animals via mobAmbient() -> src/animalAudio.js
    // (no disembodied global wildlife loops playing where no animals exist).
    // low dread heartbeat — felt afore tha sees him
    if (dread > 0.12) {
      this.heartTimer -= dt;
      const interval = 1.1 - dread * 0.55;
      if (this.heartTimer <= 0) {
        this.heartTimer = interval;
        this.heartbeat(0.04 + dread * 0.1);
      }
    } else {
      this.heartTimer = 0;
    }
  }

  bubblePop(vol = 0.09) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const baseF = 240 + Math.random() * 220;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(baseF, t0);
    o.frequency.exponentialRampToValueAtTime(baseF * 2.3, t0 + 0.085);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);
    o.connect(g).connect(this.master);
    o.start(t0); o.stop(t0 + 0.11);
  }

  heartbeat(vol = 0.08) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (const [f, delay] of [[58, 0], [48, 0.14]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t0 + delay);
      g.gain.linearRampToValueAtTime(vol, t0 + delay + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.22);
      o.connect(g).connect(this.master);
      o.start(t0 + delay); o.stop(t0 + delay + 0.3);
    }
  }

  // ---------- festival: bonfire crackle + church bells ----------
  // Ramp the bonfire-roar bed toward `level` (proximity, 0..~0.5) and, while it's
  // audible, schedule short crackle grains at random-ish gaps. The scheduler is
  // gated on level: near silence we ramp the roar down and do no grain work.
  setCrackle(level, dt) {
    if (!this.ctx || !this.crackleGain) return;
    const t = this.ctx.currentTime;
    this._crackleLevel = level;
    // anti-click: never slam to a hard 0 — a tiny floor, then audibly silent
    this.crackleGain.gain.setTargetAtTime(Math.max(0.0001, level), t, 0.5);
    if (level < 0.02) { this._crackleTimer = 0; return; } // hushed: don't schedule grains
    this._crackleTimer -= dt;
    if (this._crackleTimer <= 0) {
      // a wee cluster o' snaps, then a gap — fires crackle in flurries, not evenly
      const n = 1 + ((Math.random() * 3) | 0);
      for (let i = 0; i < n; i++) this._crackleGrain(t + i * (0.02 + Math.random() * 0.06), level);
      this._crackleTimer = 0.12 + Math.random() * 0.4;
    }
  }

  // one crackle grain: a tiny enveloped band-passed noise pop (a spit o' the fire).
  _crackleGrain(t0, level) {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.9;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 2200; f.Q.value = 4 + Math.random() * 6;
    const g = this.ctx.createGain();
    const peak = level * (0.18 + Math.random() * 0.5);  // grains scale wi' proximity too
    const dur = 0.02 + Math.random() * 0.05;            // very short — a snap, not a hiss
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t0); s.stop(t0 + dur + 0.02);
  }

  // bells(opts): ONE church-bell PEAL (not a bed). Rings ~8 struck tones in a
  // descending round over a few seconds, at a tenor-bell pitch. Each strike is
  // additive partials at bell ratios through a gentle low-pass; one call schedules
  // the whole peal and returns. `gain` is the peal volume (proximity-set).
  bells({ gain = 0.18 } = {}) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + 0.05;
    // a shared gentle low-pass softens the higher partials so it tolls, not clangs
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 3200; lp.Q.value = 0.4;
    const peal = this.ctx.createGain();
    peal.gain.value = Math.max(0.0001, gain); // anti-click floor; one peal = one fixed level
    lp.connect(peal).connect(this.master);
    // a descending round on a tenor-bell scale around A3 — change-ringing feel
    const base = 220; // A3, a real tenor-bell pitch
    const scale = [1, 0.891, 0.794, 0.749, 0.667, 0.595, 0.561, 0.5]; // ~A G F E D C B A (octave down)
    const gap = 0.34;
    for (let i = 0; i < scale.length; i++) this._bellStrike(base * scale[i], t0 + i * gap, lp);
  }

  // one struck bell = additive partials at bell ratios, each a sine with a near-
  // instant attack and a long exponential decay (higher partials die faster). The
  // tierce (1.2, the minor third) is what makes metal read as a *bell*.
  chime(frequency, volume = .16) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.osc('sine', frequency, t, .64, volume);
    this.osc('sine', frequency * 2.01, t, .31, volume * .4);
    this.osc('sine', frequency * 3.55, t, .14, volume * .16);
  }

  _bellStrike(f0, t0, dest) {
    if (!this.ctx) return;
    // [ratio, level, decay(s)] — hum, prime, tierce(min-3rd), quint(5th), nominal, + two upper
    const partials = [
      [0.5, 0.55, 3.6],   // hum — the deep undertone, longest ring
      [1.0, 1.00, 3.0],   // prime — the named note
      [1.2, 0.85, 2.4],   // tierce — the minor third, a bell's signature
      [1.5, 0.50, 1.8],   // quint — the fifth
      [2.0, 0.65, 1.6],   // nominal — the strike-note octave
      [2.7, 0.30, 0.9],   // upper partial — adds the metallic 'ting'
      [3.6, 0.18, 0.6],   // higher still — decays fast, just the attack shimmer
    ];
    for (const [ratio, lvl, dec] of partials) {
      const o = this.ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f0 * ratio;
      const g = this.ctx.createGain();
      const peak = 0.16 * lvl;
      g.gain.setValueAtTime(0.0001, t0);                              // from a tiny floor (no click)
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.004); // struck: near-instant attack
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dec);          // long, ringing tail
      o.connect(g).connect(dest);
      o.start(t0); o.stop(t0 + dec + 0.05);
    }
  }

  // ---------- helpers ----------
  env(gain, t0, a, peak, dec) {
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + a);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec);
  }

  osc(type, freq, t0, dur, peak = 0.2, dest = null) {
    if (!this.ctx) return null;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    const g = this.ctx.createGain();
    this.env(g, t0, 0.01, peak, dur);
    o.connect(g).connect(dest || this.master);
    o.start(t0); o.stop(t0 + dur + 0.1);
    return o;
  }

  noiseBurst(t0, dur, peak, filterFreq = 800, type = 'lowpass') {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    this.env(g, t0, 0.005, peak, dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t0); s.stop(t0 + dur + 0.1);
  }

  // ---------- animal voices (delegated to realistic 3D bioacoustic synth in src/animalAudio.js) ----------
  _playAnimal(type, vol, opts = {}) {
    return playSpatialAnimalSound(this.ctx, this.master, this.pinkBuf, this.noiseBuf, type, {
      baseVol: vol, underwater: this._underwater, ...opts,
    });
  }
  curlew(vol = 0.16) { this._playAnimal('curlew', vol); }
  baa(vol = 0.3) { this._playAnimal('sheep', vol); }
  grouseCall(vol = 0.22) { this._playAnimal('grouse', vol); }
  owl(vol = 0.14) { this._playAnimal('owl', vol); }
  moo(vol = 0.3) { this._playAnimal('cow', vol); }
  bullSnort(vol = 0.32) { this._playAnimal('bull', vol); }
  crow(vol = 0.2) { this._playAnimal('crow', vol); }
  gull(vol = 0.18) { this._playAnimal('seagull', vol); }
  pheasant(vol = 0.22) { this._playAnimal('pheasant', vol); }
  frogCroak(vol = 0.16) { this._playAnimal('frog', vol); }
  dogWoof(vol = 0.28) { this._playAnimal('dog', vol); }
  ponyCall(vol = 0.26) { this._playAnimal('pony', vol); }
  splash(vol = 0.16) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    this.noiseBurst(t0, 0.16, vol, 950 + Math.random() * 250, 'bandpass');
    this.noiseBurst(t0 + 0.04, 0.14, vol * 0.55, 2200, 'highpass');
  }

  howl(vol = 0.22) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, t0);
    o.frequency.linearRampToValueAtTime(260, t0 + 0.8);
    o.frequency.linearRampToValueAtTime(180, t0 + 1.8);
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.2);
    o.connect(f).connect(g).connect(this.master);
    o.start(t0); o.stop(t0 + 2.4);
  }

  // thunder: a low, rolling rumble (filtered noise, long decay) with a sharp
  // crack on top for a near strike (a louder call = closer). Played by the storm
  // controller a beat after each lightning flash.
  thunder(vol = 0.35) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const near = vol > 0.4;
    // the body of the rumble: low-passed noise, swelling then dying away over ~2 s
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf; s.loop = true;
    s.playbackRate.value = 0.5 + Math.random() * 0.25;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = near ? 380 : 220;
    const g = this.ctx.createGain();
    const dur = near ? 1.8 : 2.6;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + (near ? 0.04 : 0.25)); // a near crack hits at once; a far one rolls in
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    // a slow tremor in the filter = the rumble rolling across the moor
    const lfo = this.ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 3 + Math.random() * 2;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = near ? 120 : 60;
    lfo.connect(lfoG).connect(lp.frequency);
    s.connect(lp).connect(g).connect(this.master);
    s.start(t0); s.stop(t0 + dur + 0.1);
    lfo.start(t0); lfo.stop(t0 + dur + 0.1);
    // the sharp crack of a close strike, riding the front of the rumble
    if (near) this.noiseBurst(t0, 0.18, vol * 0.8, 1800, 'highpass');
  }

  // a proper two-tone steam whistle
  whistle(vol = 0.5) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (const [f, delay, dur] of [[660, 0, 0.5], [550, 0.05, 0.45], [660, 0.7, 0.9], [550, 0.72, 0.85]]) {
      const o = this.ctx.createOscillator();
      o.type = 'triangle'; o.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t0 + delay);
      g.gain.linearRampToValueAtTime(vol * 0.22, t0 + delay + 0.06);
      g.gain.setValueAtTime(vol * 0.22, t0 + delay + dur - 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + dur);
      o.connect(g).connect(this.master);
      o.start(t0 + delay); o.stop(t0 + delay + dur + 0.1);
    }
  }

  // ---------- SFX ----------
  dig(hard = 1) { this.noiseBurst(this.ctx ? this.ctx.currentTime : 0, 0.08, 0.15, 400 + hard * 300); }
  breakBlock() { this.noiseBurst(this.ctx ? this.ctx.currentTime : 0, 0.18, 0.3, 900); }
  place() { this.noiseBurst(this.ctx ? this.ctx.currentTime : 0, 0.1, 0.22, 500); }
  thud() { this.noiseBurst(this.ctx ? this.ctx.currentTime : 0, 0.15, 0.35, 200); }
  jump() { }
  // A boot pressing into snow: a soft low pack, then two or three brittle grains as the crust
  // gives. Pitch, spacing and weight vary per step, and left differs a shade from right.
  snowCrunch(side = 1, vol = 1) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted || this._underwater) return;
    const t0 = this.ctx.currentTime;
    if (t0 - (this._crunchAt ?? -1) < 0.07) return; // a crowd in step stays a crunch, not a hiss
    this._crunchAt = t0;
    const v = vol * (0.8 + Math.random() * 0.4), tone = side > 0 ? 1.06 : 0.94;
    this.noiseBurst(t0, 0.1, 0.075 * v, 420 * tone);
    const grains = 2 + (Math.random() * 2 | 0);
    for (let i = 0; i < grains; i++)
      this.noiseBurst(t0 + 0.012 + i * (0.022 + Math.random() * 0.02), 0.035, 0.06 * v / (1 + i * 0.4),
        (1500 + Math.random() * 1300) * tone, 'bandpass');
  }
  pickup() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    this.osc('sine', 600, t0, 0.08, 0.12);
    this.osc('sine', 900, t0 + 0.06, 0.1, 0.1);
  }
  craft() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    this.noiseBurst(t0, 0.06, 0.15, 1200, 'bandpass');
    this.noiseBurst(t0 + 0.1, 0.08, 0.18, 800, 'bandpass');
  }
  smelt() {
    if (!this.ctx) return;
    this.noiseBurst(this.ctx.currentTime, 0.5, 0.12, 600, 'bandpass');
  }
  eat() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) this.noiseBurst(t0 + i * 0.16, 0.07, 0.16, 1500, 'bandpass');
  }
  hurt() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const o = this.osc('square', 260, t0, 0.18, 0.16);
    if (o) o.frequency.exponentialRampToValueAtTime(120, t0 + 0.18);
  }
  toolSnap() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    this.noiseBurst(t0, 0.1, 0.3, 2200, 'highpass');
    this.osc('square', 180, t0, 0.15, 0.12);
  }
  // warning-toast cue: two soft low wooden knocks — a rap on t' door jamb, not a
  // klaxon. Struck an' woody (pitch falls away fast, a dull tap on t' transient),
  // kept quiet so it reads as "mind thissen", never a jump-scare for t' bairns.
  warnKnock(vol = 0.14) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (const [f, delay] of [[190, 0], [150, 0.17]]) {   // t' second knock sits lower
      const o = this.ctx.createOscillator();
      o.type = 'sine'; o.frequency.setValueAtTime(f, t0 + delay);
      o.frequency.exponentialRampToValueAtTime(f * 0.55, t0 + delay + 0.1); // wood, not a tone
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + delay);
      g.gain.exponentialRampToValueAtTime(vol, t0 + delay + 0.006);         // struck: instant attack
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.2);        // dies quick — a knock, no ring
      o.connect(g).connect(this.master);
      o.start(t0 + delay); o.stop(t0 + delay + 0.26);
      this.noiseBurst(t0 + delay, 0.025, vol * 0.35, 650, 'lowpass');       // t' dull knuckle tap on top
    }
  }
  mobHurt(type, emitterPos = null) {
    if (type === 'boggart') { this.boggartChitter(0.25); return; }
    const ok = this._playAnimal(type, type === 'greatbarghest' || type === 'dracula' ? 0.45 : 0.34, {
      emitterPos, listenerPos: this.listenerPos, listenerYaw: this.listenerYaw,
    });
    if (!ok) this.thud();
  }
  mobAttack(type) { if (type === 'barghest') this.growl(0.35); else this.boggartChitter(0.3); }
  // Strictly 3D-spatialized animal vocalization anchored to an ACTUAL animal's position.
  mobAmbient(type, dist, emitterPos = null, listenerPos = null, listenerYaw = null) {
    if (!this.ctx || this.muted) return false;
    if (dist != null && dist >= ANIMAL_HEAR_RANGE) return false;
    if ((type === 'curlew' || type === 'frog') && this._wintry) return false;
    if (type === 'boggart') {
      const vol = Math.max(0, 1 - (dist || 0) / ANIMAL_HEAR_RANGE) * 0.22;
      if (vol > 0.01) this.boggartChitter(vol);
      return vol > 0.01;
    }
    const now = this.ctx.currentTime;
    if (now - this._lastAnimalAt < 0.75) return false;
    if (now - (this._lastSpeciesAt.get(type) || -99) < 2.4) return false;
    const played = this._playAnimal(type, 0.32, {
      emitterPos,
      listenerPos: listenerPos || this.listenerPos,
      listenerYaw: listenerYaw != null ? listenerYaw : this.listenerYaw,
      dist,
    });
    if (played) {
      this._lastAnimalAt = now;
      this._lastSpeciesAt.set(type, now);
    }
    return played;
  }
  growl(vol = 0.25) { this._playAnimal('barghest', vol); }
  boggartChitter(vol = 0.2) {
    if (!this.ctx) return;
    let t0 = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const o = this.osc('square', 700 + Math.random() * 400, t0, 0.05, vol * 0.5);
      t0 += 0.07;
    }
  }

  // ---------- tap-room & travel ----------
  potClink(vol = 0.25) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    this.noiseBurst(t0, 0.04, vol * 0.4, 2600, 'bandpass');
    const o = this.osc('triangle', 1400 + Math.random() * 600, t0, 0.12, vol * 0.25);
    if (o) o.frequency.exponentialRampToValueAtTime(1100, t0 + 0.12);
  }
  pubLaugh(vol = 0.22) {
    if (!this.ctx) return;
    let t0 = this.ctx.currentTime;
    const base = 200 + Math.random() * 80;
    const n = 3 + ((Math.random() * 2) | 0);
    for (let i = 0; i < n; i++) { this.osc('sawtooth', base - i * 12, t0, 0.12, vol * 0.4); t0 += 0.13; }
  }
  hearthCrackle(vol = 0.2) {
    if (!this.ctx) return;
    let t0 = this.ctx.currentTime;
    for (let i = 0; i < 3 + ((Math.random() * 3) | 0); i++) {
      this.noiseBurst(t0, 0.03, vol * (0.3 + Math.random() * 0.4), 1800 + Math.random() * 1400, 'bandpass');
      t0 += 0.04 + Math.random() * 0.12;
    }
  }
  distantWhistle(vol = 0.15) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    lp.connect(this.master);
    for (const [f, delay, dur] of [[660, 0, 0.7], [550, 0.05, 0.65]]) {
      const o = this.ctx.createOscillator();
      o.type = 'triangle'; o.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t0 + delay);
      g.gain.linearRampToValueAtTime(vol * 0.2, t0 + delay + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + dur);
      o.connect(g).connect(lp);
      o.start(t0 + delay); o.stop(t0 + delay + dur + 0.1);
    }
  }
  // a fragment o' "On Ilkla Moor Baht 'at" (trad., public domain) on distant brass
  brassBand(vol = 0.06) {
    if (!this.ctx) return;
    let t0 = this.ctx.currentTime + 0.1;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1300;
    lp.connect(this.master);
    const notes = [392, 392, 440, 494, 494, 440, 392, 587]; // G G A B B A G D
    const beat = 0.42;
    for (let i = 0; i < notes.length; i++) {
      const f = notes[i], dur = beat * (i === notes.length - 1 ? 1.6 : 1);
      for (const det of [0, 4, -4]) { // stacked detuned saws = a brassy band
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth'; o.frequency.value = f + det;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(vol * 0.5, t0 + 0.06);
        g.gain.setValueAtTime(vol * 0.5, t0 + dur - 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g).connect(lp);
        o.start(t0); o.stop(t0 + dur + 0.05);
      }
      t0 += dur;
    }
  }
  // Procedural Norse bronze/cow-horn Lur call for coastal Viking longships (c. 900 AD)
  lurHorn(vol = 0.22) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, t0);
    lp.frequency.linearRampToValueAtTime(980, t0 + 0.5);
    lp.frequency.exponentialRampToValueAtTime(380, t0 + 2.4);
    lp.connect(this.master);
    for (const [ratio, gainMul] of [[1, 0.55], [1.5, 0.26], [2.01, 0.14]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(138 * ratio, t0);
      o.frequency.linearRampToValueAtTime(147 * ratio, t0 + 0.35);
      o.frequency.linearRampToValueAtTime(145 * ratio, t0 + 1.85);
      o.frequency.exponentialRampToValueAtTime(128 * ratio, t0 + 2.45);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vol * gainMul, t0 + 0.28);
      g.gain.setValueAtTime(vol * gainMul * 0.88, t0 + 1.75);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.5);
      o.connect(g).connect(lp);
      o.start(t0); o.stop(t0 + 2.55);
    }
  }
  // Procedural oak-hull timber groan when sailing a Viking longship
  shipCreak(vol = 0.14) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const dur = 0.55 + Math.random() * 0.35;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    const base = 95 + Math.random() * 45;
    o.frequency.setValueAtTime(base, t0);
    o.frequency.linearRampToValueAtTime(base * 1.28, t0 + dur * 0.45);
    o.frequency.exponentialRampToValueAtTime(base * 0.78, t0 + dur);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 220 + Math.random() * 80; bp.Q.value = 5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(bp).connect(g).connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  // Procedural rhythmic oar-dip & saltwater foam splash
  oarSplash(vol = 0.12) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    this.noiseBurst(t0, 0.22, vol, 850 + Math.random() * 250, 'bandpass');
    this.noiseBurst(t0 + 0.08, 0.18, vol * 0.65, 1600, 'highpass');
  }
}
