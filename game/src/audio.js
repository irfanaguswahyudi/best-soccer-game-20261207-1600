// THUNDER CURL — sound: everything is synthesized with WebAudio, no
// audio files, no network. Kick thump, whistle, crowd roar and UI blips.
export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let crowdNodes = null;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function blip(freq, dur, type, gain, slideTo) {
    if (muted || !ensure()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noiseBurst(dur, gain, filterFreq) {
    if (muted || !ensure()) return;
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = filterFreq;
    f.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t);
  }

  return {
    unlock() { ensure(); },
    setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; },
    isMuted() { return muted; },
    kick(power = 0.7) { blip(150, 0.12, "sine", 0.5 * power, 55); noiseBurst(0.06, 0.25 * power, 900); },
    whistle(long = false) {
      blip(2350, long ? 0.7 : 0.25, "square", 0.12);
      blip(2400, long ? 0.7 : 0.25, "square", 0.08);
      if (long) setTimeout(() => blip(2350, 0.5, "square", 0.12), 850);
    },
    cheer(big = false) {
      noiseBurst(big ? 2.2 : 1.1, big ? 0.5 : 0.3, 1100);
      if (big) blip(520, 0.5, "sine", 0.15, 780);
    },
    // Save gasp: the whole stand inhales at once — a short high
    // noise burst that drops away. Fired on every keeper parry.
    gasp() {
      noiseBurst(0.35, 0.32, 1800);
      blip(620, 0.3, "sine", 0.1, 320);
    },
    click() { blip(880, 0.05, "triangle", 0.15); },
    startCrowd() {
      if (!ensure() || crowdNodes) return;
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 500;
      const g = ctx.createGain();
      g.gain.value = 0.045;
      src.connect(f);
      f.connect(g);
      g.connect(master);
      src.start();
      crowdNodes = { src, g };
    },
    setCrowd(level) {
      if (crowdNodes && !muted) crowdNodes.g.gain.value = 0.03 + level * 0.12;
    },
  };
}
