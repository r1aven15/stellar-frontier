/* ============================================================
   Stellar Frontier: Exodus — аудио-шины
   Один AudioContext на всю игру и три шины: интерфейс, эффекты,
   музыка. Всё идёт через мастер-гейн и мягкий лимитер, поэтому
   наложение звуков не срывает кашу и не клиппит.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const NAMES = ['ui', 'sfx', 'music'];

  let ctx = null;
  let master = null;
  let limiter = null;
  const buses = {};
  const vol = { master: 1, ui: 0.7, sfx: 0.8, music: 0.5 };
  let muted = false;
  let ducked = 0;          // до какого времени музыка приглушена (performance.now)

  function clamp01(v, def) {
    const n = Number(v);
    if (!isFinite(n)) return def;
    return Math.max(0, Math.min(1, n));
  }

  function build() {
    master = ctx.createGain();
    master.gain.value = muted ? 0 : vol.master;

    // Лимитер мягкий: держит пики при залпе эффектов, но не «дышит».
    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 8;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;
    master.connect(limiter).connect(ctx.destination);

    NAMES.forEach((name) => {
      const g = ctx.createGain();
      g.gain.value = vol[name];
      g.connect(master);
      buses[name] = g;
    });
  }

  function ac() {
    if (!ctx) {
      const Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return null;
      ctx = new Ctx();
      build();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function bus(name) {
    if (!ac()) return null;
    return buses[name] || buses.sfx;
  }

  /** Громкость шины без учёта реального AudioContext — для <audio> и тестов. */
  function effective(name) {
    if (muted) return 0;
    if (name === 'master') return vol.master;
    return vol.master * (vol[name] === undefined ? 1 : vol[name]);
  }

  /** Снять автоматизацию и поставить громкость напрямую: ползунок должен
   *  срабатывать сразу, а не «догонять» старую экспоненту. */
  function writeGain(name) {
    const node = name === 'master' ? master : buses[name];
    if (!node || !ctx) return;
    const target = name === 'master' ? (muted ? 0 : vol.master) : vol[name];
    node.gain.cancelScheduledValues(0);
    node.gain.value = target;
  }

  function setVolume(name, value) {
    const def = name === 'master' ? 1 : 0.7;
    vol[name] = clamp01(value, def);
    writeGain(name);
  }

  function setMuted(m) {
    muted = !!m;
    if (master && ctx) {
      const t = ctx.currentTime;
      const target = muted ? 0 : vol.master;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(target, t + 0.05);
    }
  }

  /** Приглушить музыку на ms — чтобы не спорила с победным аккордом или взрывом. */
  function duck(ms) {
    const c = ac();
    if (!c || !buses.music) return;
    const t = c.currentTime;
    const g = buses.music.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(vol.music * 0.35, t, 0.05);
    ducked = root.performance.now() + (ms || 600);
    root.setTimeout(() => {
      if (root.performance.now() < ducked) return;
      if (!buses.music) return;
      const t2 = c.currentTime;
      buses.music.gain.cancelScheduledValues(t2);
      buses.music.gain.setTargetAtTime(vol.music, t2, 0.25);
    }, (ms || 600) + 20);
  }

  function apply(cfg) {
    if (!cfg) return;
    vol.master = clamp01(cfg.master === undefined ? vol.master : cfg.master, 1);
    vol.ui = clamp01(cfg.ui === undefined ? vol.ui : cfg.ui, 0.7);
    vol.sfx = clamp01(cfg.sfx === undefined ? vol.sfx : cfg.sfx, 0.8);
    vol.music = clamp01(cfg.music === undefined ? vol.music : cfg.music, 0.5);
    setMuted(!!cfg.muted);
    if (!ctx) return;
    NAMES.forEach((name) => writeGain(name));
    writeGain('master');
  }

  SF.audiobus = {
    ctx: ac,
    bus,
    setVolume,
    setMuted,
    duck,
    apply,
    effective,
    get volumes() { return Object.assign({}, vol, { muted }); },
    get ready() { return !!ctx; },
    get debug() {
      return {
        keys: Object.keys(buses),
        uiIsSfx: buses.ui === buses.sfx,
        gains: NAMES.reduce((o, n) => { o[n] = buses[n] ? +buses[n].gain.value.toFixed(3) : null; return o; }, {}),
        vol: Object.assign({}, vol),
        ctxTime: ctx ? +ctx.currentTime.toFixed(2) : null
      };
    }
  };
})(window);
