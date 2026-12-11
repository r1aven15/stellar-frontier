/* ============================================================
   Stellar Frontier: Exodus — музыка
   Три источника: процедурный космический эмбиент (по умолчанию),
   старый пэд «синтвейв» и свой файл пользователя (MP3/OGG),
   который хранится в IndexedDB и играет по кругу.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  let ctx = null;
  let bus = null;       // общий выход музыки
  let wet = null;       // шина эха
  let delaySend = null;
  let drone = null;     // постоянные узлы дрона и ветра
  let noise = null;
  let timer = null;
  let step = 0;
  let nextAt = 0;

  let vol = 0.35;
  let muted = false;
  let track = 'ambient';
  let running = false;

  let customEl = null;      // <audio> для своего трека
  let customUrl = null;
  let customName = '';

  const FILE_TRACK = 'music/ambient.mp3';
  let fileEl = null;        // <audio> для штатного трека «Space — Ambient»
  let fileFailed = false;

  /* ---------- контекст и шины ---------- */

  function ac() {
    if (!ctx) {
      // Контекст один на всю игру: иначе эффекты и музыка живут в разных
      // часах, а шины громкости не складываются в общий мастер.
      if (SF.audiobus && SF.audiobus.ctx()) ctx = SF.audiobus.ctx();
      if (!ctx) {
        const Ctx = root.AudioContext || root.webkitAudioContext;
        if (!Ctx) return null;
        ctx = new Ctx();
      }
      buildBus();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  /** Музыка уходит на свою шину, а не прямо в колонки. */
  function outputNode() {
    if (SF.audiobus) {
      const b = SF.audiobus.bus('music');
      if (b) return b;
    }
    return ctx.destination;
  }

  function buildBus() {
    bus = ctx.createGain();
    bus.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    bus.connect(comp).connect(outputNode());

    // Эхо: 0.42 c с затуханием и мягким фильтром в петле — «космос».
    delaySend = ctx.createGain();
    delaySend.gain.value = 0.55;
    const d = ctx.createDelay(1.5);
    d.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.42;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    wet = ctx.createGain();
    wet.gain.value = 0.42;
    delaySend.connect(d);
    d.connect(lp).connect(fb).connect(d);
    d.connect(wet).connect(bus);
  }

  function level() {
    return muted ? 0 : vol;
  }

  function applyGain() {
    const shared = !!(SF.audiobus && SF.audiobus.ready);
    // С общей шиной громкость музыки держит SF.audiobus, иначе получится
    // квадрат громкости: два множителя на одном пути.
    const v = shared ? 1 : Math.max(0, Math.min(1, level()));
    const fileVol = SF.audiobus ? SF.audiobus.effective('music') : v;
    if (customEl) customEl.volume = fileVol;
    if (fileEl) fileEl.volume = fileVol;
    if (!ctx || !bus) return;
    const t = ctx.currentTime;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(v * 0.9, t, 0.6);
  }

  /* ---------- голоса ---------- */

  function note(freq, t0, dur, opts) {
    const o = opts || {};
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const flt = ctx.createBiquadFilter();
    osc.type = o.type || 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.detune) osc.detune.setValueAtTime(o.detune, t0);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(o.cut || 1400, t0);
    if (o.sweep) flt.frequency.linearRampToValueAtTime(o.sweep, t0 + dur);
    flt.Q.value = 0.6;
    const peak = (o.gain || 0.03);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + (o.attack || 0.02));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(flt).connect(g).connect(bus);
    if (o.send) { const s = ctx.createGain(); s.gain.value = o.send; g.connect(s).connect(delaySend); }
    if (o.pan !== undefined && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      g.disconnect();
      g.connect(p).connect(bus);
      if (o.send) { const s2 = ctx.createGain(); s2.gain.value = o.send; p.connect(s2).connect(delaySend); }
    }
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    return osc;
  }

  /* ---------- эмбиент ---------- */

  const PADS = [
    [146.83, 174.61, 220.0, 261.63, 329.63],   // Dm9
    [116.54, 146.83, 174.61, 220.0, 293.66],   // Bbmaj7
    [87.31, 130.81, 164.81, 220.0, 261.63],    // Fmaj7
    [110.0, 130.81, 164.81, 196.0, 246.94]     // Am7
  ];
  const BELLS = [587.33, 659.25, 698.46, 783.99, 880.0, 1046.5];
  const PAD_LEN = 11.5;

  // Адаптивные слои: настроение меняет яркость дрона и «ветра», без перезапуска.
  let mood = 'calm';
  let droneFilters = [];
  let droneNoiseGain = null;
  let duckTimer = 0;

  function startDrone() {
    if (drone) return;
    const t0 = ctx.currentTime;
    drone = [];

    // Низкий дрон: две расстроенные пилы + синус-суб.
    [[73.42, 'sawtooth', 0.05], [73.9, 'sawtooth', 0.04], [36.71, 'sine', 0.09]].forEach(([f, type, gain]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      o.type = type;
      o.frequency.value = f;
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      lp.Q.value = 0.8;
      g.gain.value = gain;
      o.connect(lp).connect(g).connect(bus);
      o.start(t0);
      drone.push(o);
      droneFilters.push(lp);
      // медленное «дыхание» фильтра
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = 0.035 + Math.random() * 0.02;
      lg.gain.value = 70;
      lfo.connect(lg).connect(lp.frequency);
      lfo.start(t0);
      drone.push(lfo);
    });

    // Космический «ветер»: шум через полосовой фильтр с медленным LFO.
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520;
    bp.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.value = 0.16;
    const lfo2 = ctx.createOscillator();
    const lg2 = ctx.createGain();
    lfo2.frequency.value = 0.05;
    lg2.gain.value = 260;
    lfo2.connect(lg2).connect(bp.frequency);
    droneNoiseGain = ng;
    noise.connect(bp).connect(ng).connect(bus);
    const ns = ctx.createGain();
    ns.gain.value = 0.3;
    ng.connect(ns).connect(delaySend);
    noise.start(t0);
    lfo2.start(t0);
    drone.push(noise, lfo2);
  }

  function stopDrone() {
    if (!drone) return;
    drone.forEach((n) => { try { n.stop(); } catch (e) {} });
    drone = null;
    noise = null;
    droneFilters = [];
    droneNoiseGain = null;
  }

  /** Настроение сцены: calm — исследование, tense — тревога, combat — бой.
   *  Плавно (1.2 с) меняет срез фильтра дрона и уровень «ветра»:
   *  тот же материал звучит иначе, без щелчков и перезапуска трека. */
  function setMood(next) {
    if (!next || next === mood) return mood;
    mood = next;
    if (!ctx) return mood;
    const now = ctx.currentTime;
    const cut = mood === 'combat' ? 1100 : mood === 'tense' ? 560 : 260;
    const wind = mood === 'combat' ? 0.3 : mood === 'tense' ? 0.21 : 0.16;
    droneFilters.forEach((f) => {
      try { f.frequency.setTargetAtTime(cut, now, 1.1); } catch (e) { f.frequency.value = cut; }
    });
    if (droneNoiseGain) {
      try { droneNoiseGain.gain.setTargetAtTime(wind, now, 1.1); } catch (e) { droneNoiseGain.gain.value = wind; }
    }
    return mood;
  }

  function padChord(t0) {
    const chord = PADS[step % PADS.length];
    step++;
    chord.forEach((f, i) => {
      const pan = (i / (chord.length - 1)) * 1.2 - 0.6;
      note(f, t0, PAD_LEN, {
        type: i % 2 ? 'sine' : 'triangle', gain: 0.05, attack: 2.6,
        cut: 620, sweep: 1500, send: 0.45, pan
      });
      note(f * 2.004, t0 + 0.4, PAD_LEN * 0.8, {
        type: 'sine', gain: 0.018, attack: 3.4, cut: 2400, send: 0.6, pan: -pan * 0.7
      });
    });
  }

  function bell(t0) {
    const f = BELLS[Math.floor(Math.random() * BELLS.length)];
    const pan = Math.random() * 1.4 - 0.7;
    note(f, t0, 2.6 + Math.random() * 1.6, {
      type: 'sine', gain: 0.07, attack: 0.008, cut: 4200, send: 0.9, pan
    });
    note(f * 2, t0, 1.1, { type: 'triangle', gain: 0.026, attack: 0.006, cut: 6000, send: 0.8, pan });
  }

  function ambientSchedule() {
    if (!ctx || ctx.state !== 'running' || !running) return;
    const now = ctx.currentTime;
    if (nextAt < now) nextAt = now + 0.15;
    while (nextAt < now + 2.2) {
      padChord(nextAt);
      if (Math.random() < 0.55) bell(nextAt + 1.4 + Math.random() * PAD_LEN * 0.7);
      nextAt += PAD_LEN;
    }
  }

  /* ---------- «синтвейв»: старый пэд ---------- */

  const SYNTH = [
    [220.0, 277.18, 329.63],
    [196.0, 246.94, 293.66],
    [174.61, 220.0, 261.63],
    [196.0, 246.94, 329.63]
  ];

  function synthSchedule() {
    if (!ctx || ctx.state !== 'running' || !running) return;
    const now = ctx.currentTime;
    if (nextAt < now) nextAt = now + 0.15;
    while (nextAt < now + 2.5) {
      const chord = SYNTH[step % SYNTH.length];
      step++;
      chord.forEach((f, i) => {
        note(f, nextAt, 7.2, { type: i ? 'triangle' : 'sine', gain: 0.05, attack: 1.5, cut: 2600, send: 0.25 });
      });
      nextAt += 7.2;
    }
  }

  /* ---------- штатный трек из music/ambient.mp3 ---------- */

  function playFile() {
    if (fileFailed) { fallbackFromFile(); return; }
    if (!fileEl) {
      fileEl = new root.Audio(FILE_TRACK);
      fileEl.loop = true;
      fileEl.preload = 'auto';
      fileEl.setAttribute('playsinline', '');
      fileEl.addEventListener('error', () => {
        // Файла нет рядом с game.html — молча уходим на процедурный эмбиент.
        fileFailed = true;
        console.warn('трек ' + FILE_TRACK + ' не найден, включаю процедурный эмбиент');
        fallbackFromFile();
      });
    }
    fileEl.volume = Math.max(0, Math.min(1, level()));
    const p = fileEl.play();
    if (p && p.catch) p.catch(() => { /* дождёмся жеста, resume() повторит */ });
  }

  function fallbackFromFile() {
    if (track !== 'file') return;
    track = 'ambient';
    restart();
  }

  function stopFile() {
    if (!fileEl) return;
    try { fileEl.pause(); } catch (e) {}
  }

  /* ---------- свой файл ---------- */

  const DB_NAME = 'sf_music';
  const STORE = 'tracks';

  function db() {
    return new Promise((resolve, reject) => {
      const req = root.indexedDB && root.indexedDB.open(DB_NAME, 1);
      if (!req) return reject(new Error('no idb'));
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(key, value) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbGet(key) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbDel(key) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function stopCustom() {
    if (customEl) {
      try { customEl.pause(); } catch (e) {}
      customEl = null;
    }
    if (customUrl) { URL.revokeObjectURL(customUrl); customUrl = null; }
  }

  function playCustom(blob, name) {
    stopCustom();
    customName = name || 'свой трек';
    customUrl = URL.createObjectURL(blob);
    customEl = new root.Audio(customUrl);
    customEl.loop = true;
    customEl.volume = Math.max(0, Math.min(1, level()));
    const p = customEl.play();
    if (p && p.catch) p.catch(() => {});
  }

  async function setCustomFile(file) {
    if (!file) return { ok: false, message: 'Файл не выбран' };
    if (!/^audio\//.test(file.type) && !/\.(mp3|ogg|m4a|wav|flac|aac|opus)$/i.test(file.name)) {
      return { ok: false, message: 'Это не аудиофайл' };
    }
    if (file.size > 40 * 1024 * 1024) return { ok: false, message: 'Файл больше 40 МБ' };
    try {
      await idbSet('custom', { blob: file, name: file.name, at: Date.now() });
    } catch (e) {
      return { ok: false, message: 'Не удалось сохранить трек' };
    }
    track = 'custom';
    restart();
    playCustom(file, file.name);
    return { ok: true, name: file.name };
  }

  async function clearCustom() {
    stopCustom();
    customName = '';
    try { await idbDel('custom'); } catch (e) {}
    if (track === 'custom') setTrack('ambient');
  }

  async function restoreCustom() {
    try {
      const rec = await idbGet('custom');
      if (!rec || !rec.blob) return false;
      playCustom(rec.blob, rec.name);
      return true;
    } catch (e) { return false; }
  }

  /* ---------- управление ---------- */

  function startScheduler() {
    if (timer) return;
    running = true;
    step = 0;
    nextAt = 0;
    timer = setInterval(() => {
      if (track === 'ambient') ambientSchedule();
      else if (track === 'synth') synthSchedule();
    }, 250);
  }

  function stopScheduler() {
    running = false;
    if (timer) { clearInterval(timer); timer = null; }
  }

  function restart() {
    stopScheduler();
    stopDrone();
    stopCustom();
    stopFile();
    if (muted || vol <= 0.001) return;
    if (track === 'file') {
      playFile();
      applyGain();
      return;
    }
    if (track === 'off') return;
    // Процедурным трекам нужен контекст: после отката с файла его ещё нет.
    if (!ac()) return;
    applyGain();
    if (track === 'ambient') {
      startDrone();
      startScheduler();
    } else if (track === 'synth') {
      startScheduler();
    } else if (track === 'custom') {
      restoreCustom();
    }
  }

  function apply(cfg) {
    const c = cfg || {};
    vol = c.music === undefined ? vol : c.music;
    muted = !!c.muted;
    if (c.track) track = c.track;
    if (track !== 'file') stopFile();
    if (vol <= 0.001 || muted) {
      stopScheduler();
      stopDrone();
      stopFile();
      if (customEl) { try { customEl.pause(); } catch (e) {} }
      applyGain();
      return;
    }
    if (track === 'file') {
      // Файлу Web Audio не нужен: играет обычный <audio>, работает и без контекста.
      stopScheduler();
      stopDrone();
      if (customEl) stopCustom();
      playFile();
      applyGain();
      return;
    }
    if (!ac()) return;
    applyGain();
    if (track === 'ambient') {
      startDrone();
      startScheduler();
      if (customEl) stopCustom();
    } else if (track === 'synth') {
      stopDrone();
      if (customEl) stopCustom();
      startScheduler();
    } else if (track === 'custom') {
      stopScheduler();
      stopDrone();
      if (!customEl) restoreCustom();
      else { customEl.volume = Math.max(0, Math.min(1, level())); const p = customEl.play(); if (p && p.catch) p.catch(() => {}); }
    } else {
      stopScheduler();
      stopDrone();
      stopCustom();
    }
  }

  function setTrack(t) {
    if (t === track) return;
    track = t;
    restart();
  }

  /** Разбудить звук после жеста пользователя (Android требует жест). */
  /**
   * Жест пользователя: снимает блокировку автозапуска.
   * Файловому треку Web Audio не нужен, поэтому проверку ctx делаем только
   * для процедурных — иначе музыка не стартовала с первого тапа.
   */
  function resume() {
    if (muted || vol <= 0.001) return;
    if (track === 'file') {
      if (!fileEl || fileEl.paused) playFile();
      return;
    }
    if (track === 'custom') {
      if (customEl && customEl.paused) {
        const p = customEl.play();
        if (p && p.catch) p.catch(() => {});
      }
      return;
    }
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    // Контекст мог создаться до жеста (в suspended) — тогда планировщик ещё
    // не запущен, и без этого музыка молчала бы до перезагрузки.
    if (!running && track !== 'off') restart();
    else if (running && ctx.state === 'running') nextAt = 0;
  }

  function init() {
    if (!ac()) return;
    apply({ music: vol, muted, track });
  }

  // Сторож: после блокировки экрана/сворачивания Android любит ставить звук на паузу.
  setInterval(() => {
    if (muted || vol <= 0.001) return;
    if (track === 'file' && fileEl && fileEl.paused) playFile();
    else if (track !== 'file' && track !== 'custom' && !running && ctx && ctx.state === 'running') restart();
  }, 4000);

  root.addEventListener('pointerdown', () => { resume(); }, { passive: true });
  root.addEventListener('touchend', () => { resume(); }, { passive: true });
  root.addEventListener('click', () => { resume(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  root.addEventListener('touchstart', () => { resume(); }, { passive: true });
  root.addEventListener('keydown', () => { resume(); }, { passive: true });

  SF.music = {
    init, apply, resume, setTrack, setMood,
    get mood() { return mood; },
    setCustomFile, clearCustom, customInfo: () => ({ name: customName }),
    get track() { return track; },
    get volume() { return vol; },
    /** Куда подключена музыка: 'music' — общая шина, 'destination' — напрямую. */
    get outputName() {
      if (!SF.audiobus || !SF.audiobus.ready) return 'destination';
      return SF.audiobus.bus('music') ? 'music' : 'destination';
    },
    /** Служебное состояние для QA: что реально играет и на какой громкости. */
    get debug() {
      return {
        track, vol, muted, running, ctxState: ctx ? ctx.state : null,
        sharedCtx: ctx && SF.audiobus ? ctx === SF.audiobus.ctx() : null,
        output: SF.audiobus && SF.audiobus.ready ? 'music' : 'destination',
        file: fileEl ? {
          src: (fileEl.currentSrc || '').split('/').slice(-2).join('/'),
          paused: fileEl.paused, time: +fileEl.currentTime.toFixed(2),
          duration: +(fileEl.duration || 0).toFixed(1), volume: +fileEl.volume.toFixed(2),
          err: fileEl.error ? fileEl.error.code : null
        } : null
      };
    },
    get isPlaying() {
      if (muted || vol <= 0.001) return false;
      if (track === 'custom') return !!(customEl && !customEl.paused);
      if (track === 'file') return !!(fileEl && !fileEl.paused);
      return running;
    },
    tracks: ['file', 'ambient', 'synth', 'custom', 'off']
  };
})(window);
