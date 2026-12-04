// Sound, made on the fly with Web Audio (no sound files): a low ambient pad for the dark
// between stars, an engine hum that follows the flame, a rising ping for each scan, a chime
// for each find (longer for rarer ones), a bell on docking, coins for a job paid, a tick when
// the pointer finds a world, a buzz for hull damage and a chord when the survey ends.

const RARITY_NOTES = { common: [660], uncommon: [660, 880], rare: [523, 784, 1046], legendary: [392, 587, 784, 1175] };
const PAD_VOLUME = 0.035;

export function createSoundBoard() {
  let ac = null;
  let hum = null;
  let humGain = null;
  let padGain = null;
  let muted = false;

  /** A slow open fifth, a little detuned, breathing under everything. */
  function startPad() {
    padGain = ac.createGain();
    padGain.gain.value = 0;
    padGain.gain.setTargetAtTime(PAD_VOLUME, ac.currentTime, 3);
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.connect(padGain).connect(ac.destination);
    for (const [freq, detune] of [[55, -6], [82.4, 5], [110, 3]]) {
      const o = ac.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      o.detune.value = detune;
      // Each voice swells and fades on its own slow cycle, so the chord never sits still.
      const voice = ac.createGain();
      voice.gain.value = 0.5;
      const lfo = ac.createOscillator();
      lfo.frequency.value = 0.05 + freq / 4000;
      const depth = ac.createGain();
      depth.gain.value = 0.35;
      lfo.connect(depth).connect(voice.gain);
      o.connect(voice).connect(filter);
      o.start();
      lfo.start();
    }
  }

  function wake() {
    if (ac) return;
    try {
      ac = new AudioContext();
      hum = ac.createOscillator();
      hum.type = 'sawtooth';
      hum.frequency.value = 52;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      humGain = ac.createGain();
      humGain.gain.value = 0;
      hum.connect(filter).connect(humGain).connect(ac.destination);
      hum.start();
      startPad();
    } catch {
      ac = null;
    }
  }

  function tone(freq, start, dur, type = 'sine', vol = 0.12, slideTo = null) {
    if (!ac || muted) return;
    const t = ac.currentTime + start;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function play(event) {
    switch (event.type) {
      case 'scan':
        tone(380, 0, 0.5, 'sine', 0.1, 1400);
        tone(1400, 0.35, 0.4, 'triangle', 0.04);
        break;
      case 'discovery':
        (RARITY_NOTES[event.rarity] ?? [660]).forEach((f, i) => tone(f, i * 0.11, 0.6 + i * 0.1, 'triangle', 0.1));
        break;
      case 'echo':
        // A sonar ping and its fainter return; a wonder's echo answers twice.
        tone(1180, 0, 0.35, 'sine', 0.07);
        tone(1180, 0.32, 0.5, 'sine', 0.03);
        if (event.strong) tone(1570, 0.6, 0.6, 'sine', 0.03);
        break;
      case 'lead':
        // A find's lead: the same ping as a wonder's echo, after the find's own chord has rung.
        tone(1180, 0.9, 0.35, 'sine', 0.06);
        tone(1180, 1.22, 0.5, 'sine', 0.025);
        tone(1570, 1.5, 0.6, 'sine', 0.03);
        break;
      case 'engage':
        tone(event.mode === 'burn' ? 90 : 140, 0, 0.6, 'sawtooth', 0.06, event.mode === 'burn' ? 220 : 180);
        break;
      case 'dock':
      case 'refuel':
        tone(880, 0, 0.5, 'sine', 0.08);
        tone(1320, 0.12, 0.5, 'sine', 0.06);
        break;
      case 'hazard':
        tone(110, 0, 0.35, 'square', 0.05, 70);
        break;
      case 'land':
      case 'liftoff':
        tone(70, 0, 0.7, 'sawtooth', 0.07, event.type === 'land' ? 40 : 160);
        break;
      case 'pickup':
        tone(990, 0, 0.25, 'triangle', 0.08);
        break;
      case 'job':
        // A survey job paid: two bright coins.
        tone(1046, 0, 0.18, 'triangle', 0.07);
        tone(1568, 0.09, 0.32, 'triangle', 0.06);
        break;
      case 'hover':
        // The pointer finds a world and its price: the faintest tick.
        tone(1760, 0, 0.06, 'sine', 0.015);
        break;
      case 'end':
        [262, 330, 392, 523].forEach((f) => tone(f, 0, 1.6, 'triangle', 0.05));
        break;
      case 'grade':
        // The grade stamped onto the results: a thump, and a bright bell for an S or an A.
        tone(120, 0, 0.3, 'sine', 0.12, 60);
        if (event.grade === 'S' || event.grade === 'A') [784, 1047].forEach((f, i) => tone(f, 0.05 + i * 0.09, 0.9, 'triangle', 0.06));
        break;
      default:
        break;
    }
  }

  return {
    wake,
    play,
    /** Engine hum follows the flame (0..1). */
    engine(level) {
      if (!ac || !humGain) return;
      humGain.gain.setTargetAtTime(muted ? 0 : level * 0.07, ac.currentTime, 0.05);
      hum.frequency.setTargetAtTime(48 + level * 30, ac.currentTime, 0.1);
    },
    toggleMute() {
      muted = !muted;
      if (ac && padGain) padGain.gain.setTargetAtTime(muted ? 0 : PAD_VOLUME, ac.currentTime, 0.2);
      return muted;
    },
  };
}
