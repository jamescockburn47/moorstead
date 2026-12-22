// carolBox.js — the village carol. Real public-domain MIDI arrangements played
// through a sampled church organ (MusyngKite), the combo proved in the carolbox
// prototype. Replaces the old HTML5-Audio Holst loop.
//
// It uses the GAME's AudioContext (passed in), so playback sits behind the same
// user-gesture init as the rest of the audio — browsers block sound before a
// gesture, and the game's AudioEngine.init() already runs on first interaction.
//
// The organ samples (~2.9 MB) load LAZILY the first time the carol is actually
// wanted near a yuletide village — never on boot. They're served LOCALLY from
// public/music/soundfont/church_organ-mp3.js (vendored, no gleitz CDN at runtime),
// and the MIDI from public/music/carols/. soundfont-player's `nameToUrl` option
// is what points it at the vendored file (see ensureInstrument below).
//
// Signal bus, as in the prototype: organ -> low-pass (soften the top) ->
// [dry + convolution reverb (a synthetic village-air IR)] -> master gain. main.js
// gates the whole thing (yuletide + near a village) and feeds proximity in; this
// only plays / stops and rides the master gain by distance.

import { Midi } from '@tonejs/midi';
import Soundfont from 'soundfont-player';
import { CAROLS, rotationOrder } from './carols.js';

const CAROL_BASE = '/music/carols/';
const SOUNDFONT_BASE = '/music/soundfont/';
const GAP_SECONDS = 4;            // a breath of quiet between carols
const FADE = 0.18;                // master-gain ramp, seconds — no clicks
const VOL_SCALE = 0.36;           // gentle, atmospheric headroom — warm & never overwhelming

export class CarolBox {
  constructor(audioCtx, output) {
    this.output = output;
    this.ctx = audioCtx;
    this.inst = null;             // the loaded organ (cached once loaded)
    this._loading = null;         // in-flight load promise (so we load once)
    this._running = false;        // is a rotation currently scheduled?
    this._order = null;           // the day's carol-id order
    this._seed = null;            // the day-seed that built _order
    this._idx = 0;                // position within the day's order
    this._advanceTimer = null;    // setTimeout handle for the next carol
    this._fetchSeq = 0;           // incremented each time a new fetch cycle starts
    this._disposed = false;
    this._extraOscs = [];         // handbell shimmer & sub-pedal voices for clean stop()
    this._buildBus();
  }

  _buildBus() {
    const ac = this.ctx;
    // organ + handbells feed in here -> warm low shelf -> silky low-pass ->
    // [dry + lush stereo stone-church reverb] -> soft compressor -> master gain.
    this.busIn = ac.createGain();
    this._warm = ac.createBiquadFilter();
    this._warm.type = 'lowshelf'; this._warm.frequency.value = 220; this._warm.gain.value = 3.5;
    this._lp = ac.createBiquadFilter();
    this._lp.type = 'lowpass'; this._lp.frequency.value = 3600;
    this._conv = ac.createConvolver(); this._conv.buffer = this._makeIR(3.8, 2.5);
    this._wet = ac.createGain(); this._wet.gain.value = 0.46;   // warm distant stone-church air
    this._dry = ac.createGain(); this._dry.gain.value = 0.84;
    this._comp = typeof ac.createDynamicsCompressor === 'function' ? ac.createDynamicsCompressor() : null;
    if (this._comp) {
      this._comp.threshold.value = -14; this._comp.knee.value = 18;
      this._comp.ratio.value = 3.2; this._comp.attack.value = 0.02; this._comp.release.value = 0.25;
    }
    this.master = ac.createGain(); this.master.gain.value = 0;
    this.busIn.connect(this._warm);
    this._warm.connect(this._lp);
    const tailTarget = this._comp || this.master;
    this._lp.connect(this._dry).connect(tailTarget);
    this._lp.connect(this._conv).connect(this._wet).connect(tailTarget);
    if (this._comp) this._comp.connect(this.master);
    this.master.connect(this.output || ac.destination);
  }

  // Stereo synthetic impulse response: early stone-nave reflections + warm
  // low-passed exponential decay for authentic parish church acoustics.
  _makeIR(secs, decay) {
    const ac = this.ctx;
    const len = Math.floor(ac.sampleRate * secs);
    const b = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const raw = (Math.random() * 2 - 1) * env;
        prev = prev * 0.62 + raw * 0.38; // gentle air damping of high frequencies
        d[i] = prev;
      }
      // Subtle early wall reflections (18ms, 37ms, 62ms) slightly offset L/R for stereo width
      for (const [ms, amp] of [[18 + ch * 4, 0.35], [37 + ch * 5, 0.24], [62 - ch * 3, 0.16]]) {
        const idx = Math.min(len - 1, Math.floor((ms / 1000) * ac.sampleRate));
        d[idx] += amp;
      }
    }
    return b;
  }

  _midiToHz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  _scheduleBellVoice(midi, when, dur, vel) {
    const ac = this.ctx;
    if (!ac || typeof ac.createOscillator !== 'function') return;
    const f0 = this._midiToHz(midi);
    const ring = Math.min(2.2, Math.max(0.65, dur * 1.4));
    const amp = Math.min(0.065, Math.max(0.018, vel * 0.055));
    for (const [ratio, relAmp] of [[1, 1], [2.756, 0.32]]) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0 * ratio, when);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(amp * relAmp, when + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, when + ring / ratio);
      o.connect(g).connect(this.busIn);
      o.start(when);
      o.stop(when + ring / ratio + 0.04);
      this._extraOscs.push(o);
    }
  }

  _schedulePedalVoice(midi, when, dur, vel) {
    const ac = this.ctx;
    if (!ac || typeof ac.createOscillator !== 'function') return;
    const f0 = this._midiToHz(Math.max(24, midi - 12));
    const hold = Math.min(3.0, Math.max(0.4, dur));
    const amp = Math.min(0.085, Math.max(0.025, vel * 0.07));
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f0, when);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(amp, when + 0.06);
    g.gain.setValueAtTime(amp * 0.85, when + Math.max(0.07, hold - 0.12));
    g.gain.exponentialRampToValueAtTime(0.0001, when + hold + 0.25);
    o.connect(g).connect(this.busIn);
    o.start(when);
    o.stop(when + hold + 0.3);
    this._extraOscs.push(o);
  }

  // Soft Victorian 4-part parish choir vocal layer ("ooh/aah" dual formant bandpass + gentle vibrato)
  // blended softly beneath the chamber organ & handbells for an authentic candlelit carol atmosphere.
  _scheduleChoirVoice(midi, when, dur, vel) {
    const ac = this.ctx;
    if (!ac || typeof ac.createOscillator !== 'function' || typeof ac.createBiquadFilter !== 'function') return;
    const f0 = this._midiToHz(midi);
    const hold = Math.min(2.6, Math.max(0.32, dur));
    const amp = Math.min(0.048, Math.max(0.014, vel * 0.040));

    const src1 = ac.createOscillator();
    const src2 = ac.createOscillator();
    src1.type = 'sawtooth'; src2.type = 'triangle';
    src1.frequency.setValueAtTime(f0 * 0.998, when);
    src2.frequency.setValueAtTime(f0 * 1.0025, when);

    // Subtle natural choir vibrato (5.2 Hz)
    const vib = ac.createOscillator();
    const vibG = ac.createGain();
    vib.frequency.setValueAtTime(5.2, when);
    vibG.gain.setValueAtTime(f0 * 0.006, when);
    vib.connect(vibG);
    vibG.connect(src1.frequency);
    vibG.connect(src2.frequency);

    // Dual vocal formant resonators (warm parish-choir "ooh/aah" vowel)
    const f1 = ac.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 480; f1.Q.value = 3.2;
    const f2 = ac.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1150; f2.Q.value = 4.2;
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(amp, when + Math.min(0.18, hold * 0.35));
    env.gain.setValueAtTime(amp * 0.88, when + Math.max(0.19, hold - 0.14));
    env.gain.exponentialRampToValueAtTime(0.0001, when + hold + 0.32);

    src1.connect(f1); src2.connect(f1);
    src1.connect(f2); src2.connect(f2);
    f1.connect(env); f2.connect(env);
    env.connect(this.busIn);

    const stopAt = when + hold + 0.36;
    src1.start(when); src2.start(when); vib.start(when);
    src1.stop(stopAt); src2.stop(stopAt); vib.stop(stopAt);
    this._extraOscs.push(src1, src2, vib);
  }

  // Load the church organ exactly once. The `nameToUrl` option overrides
  // soundfont-player's default gleitz CDN url and points it at the vendored file:
  // for name 'church_organ' + format 'mp3' this returns
  // '/music/soundfont/church_organ-mp3.js', which vite serves from public/.
  ensureInstrument() {
    if (this.inst) return Promise.resolve(this.inst);
    if (this._loading) return this._loading;
    this._loading = Soundfont.instrument(this.ctx, 'church_organ', {
      format: 'mp3',
      nameToUrl: (name, _sf, format) => SOUNDFONT_BASE + name + '-' + format + '.js',
      destination: this.busIn,
    }).then(inst => {
      this.inst = inst;
      this._loading = null;
      return inst;
    }).catch(err => {
      this._loading = null;        // let a later frame retry the load
      throw err;
    });
    return this._loading;
  }

  // Drive from main.js once per frame.
  //   audible : boolean — yuletide AND near a village (main.js owns the gate)
  //   dist    : distance in blocks to the nearest village (for the volume fade)
  //   daySeed : a stable per-day integer (e.g. sky.day) so the rotation is shared
  setActive(audible, dist, daySeed) {
    if (this._disposed) return;
    if (!audible) { this.stop(); return; }

    // proximity fade — full near the village, silent past ~60 blocks (as before)
    const vol = Math.max(0, 1 - dist / 60) * VOL_SCALE;
    if (this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(vol, t, FADE);
    }

    // a new day → rebuild the shared order and resume from its head
    const seed = Math.floor(daySeed) | 0;
    const newDay = (this._order === null || seed !== this._seed);
    if (newDay) {
      this._order = rotationOrder(seed);
      this._seed = seed;
      this._idx = 0;
      // cancel any in-flight advance so the next _playCurrent uses index 0
      this._clearTimer();
      this._running = false;
    }

    if (!this._running) {
      this._running = true;
      // kick the organ load + first carol; if the load fails (or no gesture yet),
      // clear _running so a later frame tries again
      this.ensureInstrument()
        .then(() => { if (this._running && !this._disposed) this._playCurrent(); })
        .catch(() => { this._running = false; });
    }
  }

  _carolFor(idx) {
    const id = this._order[idx % this._order.length];
    return CAROLS.find(c => c.id === id);
  }

  // Schedule every non-percussion note of the current carol through the organ,
  // then arm a timer to advance to the next once it finishes (+ a short gap).
  _playCurrent() {
    if (!this._running || this._disposed || !this.inst) return;
    const carol = this._carolFor(this._idx);
    if (!carol) { this._running = false; return; }

    const seq = ++this._fetchSeq;
    Midi.fromUrl(CAROL_BASE + carol.file).then(midi => {
      if (seq !== this._fetchSeq) return;   // superseded by stop() or a newer cycle
      if (!this._running || this._disposed || !this.inst) return;
      const t0 = this.ctx.currentTime + 0.3;
      let end = t0;
      let lastBellT = -9, lastPedalT = -9, lastChoirT = -9;
      for (const track of midi.tracks) {
        if (track.instrument && track.instrument.percussion) continue;
        for (const note of track.notes) {
          const when = t0 + note.time;
          const vel = Math.max(0.2, note.velocity);
          this.inst.play(note.name, when, { duration: note.duration, gain: vel * 0.82 });
          // Delicate Victorian handbell shimmer on high melody notes, soft parish choir voices
          // on vocal-range harmonies, and warm organ sub-pedal on bass notes.
          if (note.midi >= 69 && note.time - lastBellT >= 0.52) {
            this._scheduleBellVoice(note.midi, when, note.duration, vel);
            lastBellT = note.time;
          } else if (note.midi <= 48 && note.time - lastPedalT >= 0.65) {
            this._schedulePedalVoice(note.midi, when, note.duration, vel);
            lastPedalT = note.time;
          }
          if (note.midi >= 55 && note.midi <= 74 && note.duration >= 0.30 && note.time - lastChoirT >= 0.28) {
            this._scheduleChoirVoice(note.midi, when, note.duration, vel);
            lastChoirT = note.time;
          }
          const done = when + note.duration;
          if (done > end) end = done;
        }
      }
      // advance after the last note rings out, plus a breath of quiet
      const waitMs = Math.max(1, (end - this.ctx.currentTime) + GAP_SECONDS) * 1000;
      this._clearTimer();
      this._advanceTimer = setTimeout(() => {
        this._advanceTimer = null;
        if (!this._running || this._disposed) return;
        this._idx = (this._idx + 1) % this._order.length;
        this._playCurrent();
      }, waitMs);
    }).catch(() => {
      // a MIDI that won't load shouldn't wedge the rotation — skip on after a beat
      this._clearTimer();
      this._advanceTimer = setTimeout(() => {
        this._advanceTimer = null;
        if (!this._running || this._disposed) return;
        this._idx = (this._idx + 1) % this._order.length;
        this._playCurrent();
      }, GAP_SECONDS * 1000);
    });
  }

  _clearTimer() {
    if (this._advanceTimer) { clearTimeout(this._advanceTimer); this._advanceTimer = null; }
  }

  // Hush it: silence any ringing notes, fade the master, and stand the rotation
  // down. The loaded organ stays cached so re-approaching a village is instant.
  stop() {
    this._clearTimer();
    this._running = false;
    this._fetchSeq++;
    for (const o of this._extraOscs) { try { o.stop(); o.disconnect(); } catch (e) {} }
    this._extraOscs.length = 0;
    if (this.inst) { try { this.inst.stop(); } catch (e) { /* nowt playing */ } }
    if (this.master && this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(0, t, FADE);
    }
  }

  dispose() {
    this._disposed = true;
    this.stop();
    if (this.inst) { try { this.inst.stop(); } catch (e) { /* ignore */ } }
    try { if (this.master) this.master.disconnect(); } catch (e) { /* ignore */ }
    try { if (this.busIn) this.busIn.disconnect(); } catch (e) { /* ignore */ }
    try { if (this._warm) this._warm.disconnect(); } catch (e) { /* ignore */ }
    try { if (this._lp)   this._lp.disconnect();   } catch (e) { /* ignore */ }
    try { if (this._comp) this._comp.disconnect(); } catch (e) { /* ignore */ }
    try { if (this._conv) this._conv.disconnect();  } catch (e) { /* ignore */ }
    try { if (this._wet)  this._wet.disconnect();   } catch (e) { /* ignore */ }
    try { if (this._dry)  this._dry.disconnect();   } catch (e) { /* ignore */ }
    this.inst = null;
  }
}
