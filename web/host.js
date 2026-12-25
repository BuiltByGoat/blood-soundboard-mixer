// Browser glue: WebGL, Web Audio, pointer events. Game logic, modelling and synthesis live in Blood.
const $ = (id) => document.getElementById(id);
const canvas = $("view");
const bytes = Uint8Array.from(atob(WASM), (c) => c.charCodeAt(0));
let X, H = 0n;
const mem = {
  u8: (p, n) => new Uint8Array(X.memory.buffer, p >>> 0, Number(n)),
  f32: (p, n) => new Float32Array(X.memory.buffer, p >>> 0, Number(n)),
  u32: (p, n) => new Uint32Array(X.memory.buffer, p >>> 0, Number(n)),
};
const utf8 = new TextDecoder();
const text = (p, n) => utf8.decode(mem.u8(p, n));

const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
if (gl) { gl.getExtension("EXT_color_buffer_float"); gl.getExtension("EXT_color_buffer_half_float"); gl.getExtension("OES_texture_float_linear"); }
const table = [null];
const keep = (o) => table.push(o) - 1;
let prog = null;
const where = (p, n) => {
  const name = text(p, n);
  return (prog.at[name] ??= { l: gl.getUniformLocation(prog.p, name) }).l;
};
function texture(filter, wrap) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}
const env = {
  gl_program(vp, vn, fp, fn) {
    const p = gl.createProgram(), parts = [[gl.VERTEX_SHADER, text(vp, vn)], [gl.FRAGMENT_SHADER, text(fp, fn)]].map(([k, src]) => {
      const s = gl.createShader(k);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      return s;
    });
    gl.linkProgram(p);
    return keep({ p, parts, at: {} });
  },
  gl_use(i) {
    prog = table[i];
    if (prog.parts) {
      if (!gl.getProgramParameter(prog.p, gl.LINK_STATUS))
        throw new Error(prog.parts.map((s) => gl.getShaderInfoLog(s)).join("\n") + gl.getProgramInfoLog(prog.p));
      prog.parts = null;
    }
    gl.useProgram(prog.p);
  },
  gl_floats(np, nn, kind, xp, xn) {
    const l = where(np, nn), x = mem.f32(xp, xn);
    if (!l) return;
    if (kind === 16) gl.uniformMatrix4fv(l, false, x);
    else gl[`uniform${kind}fv`](l, x);
  },
  gl_number(np, nn, x) { const l = where(np, nn); if (l) gl.uniform1i(l, x); },
  gl_bind(np, nn, unit, t) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, table[t].t);
    gl.uniform1i(where(np, nn), unit);
  },
  gl_mesh(vp, vn, ip, inn, layout) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, mem.f32(vp, vn), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mem.u32(ip, inn), gl.STATIC_DRAW);
    const sizes = [[3, 3, 2, 3, 3], [2], [3]][layout], stride = sizes.reduce((a, b) => a + b) * 4;
    let at = 0;
    sizes.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, at); at += n * 4; });
    gl.bindVertexArray(null);
    return keep({ vao, n: Number(inn) });
  },
  gl_draw(m, copies) {
    gl.bindVertexArray(table[m].vao);
    gl.drawElementsInstanced(gl.TRIANGLES, table[m].n, gl.UNSIGNED_INT, 0, copies);
  },
  gl_points(p, n) {
    if (!dots) {
      dots = { vao: gl.createVertexArray(), b: gl.createBuffer() };
      gl.bindVertexArray(dots.vao); gl.bindBuffer(gl.ARRAY_BUFFER, dots.b);
      for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); }
    }
    gl.bindVertexArray(dots.vao); gl.bindBuffer(gl.ARRAY_BUFFER, dots.b);
    gl.bufferData(gl.ARRAY_BUFFER, mem.f32(p, n), gl.STREAM_DRAW);
    gl.drawArrays(gl.POINTS, 0, Number(n) / 8);
  },
  gl_image(w, h, kind, p, n) {
    const t = texture(gl.LINEAR, kind ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (kind) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, mem.u8(p, n));
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, mem.u8(p, n));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const a = gl.getExtension("EXT_texture_filter_anisotropic");
    if (a) gl.texParameterf(gl.TEXTURE_2D, a.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return keep({ t });
  },
  gl_table(i, w, h, p, n) {
    if (!i) i = keep({ t: texture(gl.NEAREST, gl.CLAMP_TO_EDGE) });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, table[i].t);
    if (table[i].h !== h) { table[i].h = h; gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h); }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, mem.f32(p, n));
    return i;
  },
  gl_target(w, h, kind) {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (kind === 3) {
      const n = Math.min(4, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] ?? 0);
      const bufs = [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([fmt, at]) => {
        const r = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, r);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, fmt, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r);
        return r;
      });
      return keep({ f, w, h, bufs });
    }
    const t = texture(kind ? gl.LINEAR : gl.NEAREST, gl.CLAMP_TO_EDGE);
    const [int, fmt, ty] = [[gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT], [gl.RG8, gl.RG, gl.UNSIGNED_BYTE], [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], null, [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]][kind];
    gl.texImage2D(gl.TEXTURE_2D, 0, int, w, h, 0, fmt, ty, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, kind ? gl.COLOR_ATTACHMENT0 : gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
    return keep({ f, w, h, t });
  },
  gl_free(i) {
    const o = table[i];
    gl.deleteFramebuffer(o.f);
    if (o.t) gl.deleteTexture(o.t);
    o.bufs?.forEach((b) => gl.deleteRenderbuffer(b));
    table[i] = null;
  },
  gl_into(i, clear) {
    const o = i ? table[i] : { f: null, w: canvas.width, h: canvas.height };
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.f);
    gl.viewport(0, 0, o.w, o.h);
    if (clear) { gl.clearColor(0.03, 0.022, 0.016, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
  },
  gl_resolve(a, b) {
    const { f, w, h } = table[a];
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, table[b].f);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // The multisampled copy is finished with: never write it back to memory.
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
  },
  gl_state(depth, add) {
    depth ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST);
    gl.depthMask(!add);
    add ? gl.enable(gl.BLEND) : gl.disable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
  },
  gl_veil() { gl.disable(gl.DEPTH_TEST); gl.depthMask(true); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); },
  gl_full() { gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3); },
  host_sfx: (id, gain, pan, rate) => sfx(id, gain, pan, rate),
  host_layer: (id, level) => { levels[id] = level; mix(id); },
  host_tempo: (r) => tempo(r),
  host_patch: (code) => patch(code >>> 0),
  host_status: (...a) => status(...a),
  host_table: (...a) => arrange(a),
  host_dial: (i, at, on) => { dial = i < 0 ? "" : reading(i, at, on); },
  host_rack: (p, n) => { set = [...mem.f32(p, n)]; rack(set[9]); },
  host_spin: (on, seconds) => spin(on, seconds),
  host_quiet: (why) => { quiet = why; },
  host_pcm: (id, p, n) => take(id, mem.f32(p, n).slice()),
};

const RATE = 48000, SFX = 10, LAYERS_N = 12;
const pcm = [], sounds = [], levels = Array(LAYERS_N).fill(0), layers = [];
let ac = null, out = null, music = null, ear = null, muted = false, loopAt = 0, lastT = -1, lastAt = 0;
const ROOM = SFX + LAYERS_N, CURVE = SFX + LAYERS_N + 1, TOTAL = SFX + LAYERS_N + 2;
let set = null, fx = null, turning = true, lag = 0, groove = 1;
const reels = [], STILL = 0.02;
let spare = false;
const TRACK_SLOT = 100, TRACK_N = 4, XFADE = 0.04;
const TRACK_NAMES = ["Midnight 92", "Neon Drive", "Velvet Dub", "Circuit Break"];
const banks = Array.from({ length: TRACK_N }, () => []);
let track = 0, pending = -1;
const synthMs = [], askedAt = [];
function take(id, s) {
  if (id >= TRACK_SLOT) return takeTrack(id, s);
  if (pcm[id]) return;
  pcm[id] = s;
  if (ac) load(id);
}
// Synthesis takes seconds, so it runs in a small pool of workers, one sound per job. Each free worker
// picks the most wanted job at that moment, so a click jumps the queue.
const crew = [], busy = new Set(), PREFETCH = !matchMedia("(pointer: coarse)").matches;
let watch = 0;
const slot = (t, i) => TRACK_SLOT + t * LAYERS_N + i;
const made = (id) => (id >= TRACK_SLOT ? !!banks[Math.floor((id - TRACK_SLOT) / LAYERS_N)][(id - TRACK_SLOT) % LAYERS_N] : !!pcm[id]);
function nextJob() {
  const open = (id) => !made(id) && !busy.has(id);
  // Effects first, then the clicked track, then Midnight 92, then whatever else is prefetched.
  for (let id = 0; id < TOTAL; id++) if ((id < SFX || id >= ROOM) && open(id)) return id;
  const order = pending > 0 ? [pending, 0] : [0];
  if (PREFETCH) for (let t = 1; t < TRACK_N; t++) if (t !== pending) order.push(t);
  for (const t of order) for (let i = 0; i < LAYERS_N; i++) {
    const id = t ? slot(t, i) : SFX + i;
    if (open(id)) return id;
  }
  return -1;
}
function render() {
  if (spare) return pump();
  try {
    const source = `let ready;
      onmessage = ({ data }) => {
        if (data.wasm) return (ready = (async () => {
          let X;
          const env = {};
          const m = await WebAssembly.compile(data.wasm);
          for (const i of WebAssembly.Module.imports(m)) env[i.name] = () => 0;
          env.host_pcm = (id, p, n) => {
            const s = new Float32Array(X.memory.buffer, p >>> 0, Number(n)).slice();
            postMessage({ id, s }, [s.buffer]);
          };
          X = (await WebAssembly.instantiate(m, { env })).exports;
          X.__wasm_call_ctors?.();
          return X;
        })());
        ready.then((X) => {
          const at = data.id - ${TRACK_SLOT};
          if (at < 0) X.sb_sound(data.id); else X.sb_layer(Math.floor(at / ${LAYERS_N}), at % ${LAYERS_N});
        });
      };
      onunhandledrejection = (e) => { throw e.reason; };`;
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    while (crew.length < size) {
      const w = { thread: new Worker(url), jobs: [], seen: performance.now() };
      w.thread.onmessage = ({ data }) => {
        w.seen = performance.now();
        w.jobs = w.jobs.filter((id) => id !== data.id);
        busy.delete(data.id);
        take(data.id, data.s);
        feed(w);
      };
      w.thread.onerror = fallback;
      w.thread.postMessage({ wasm: bytes });
      crew.push(w);
    }
    crew.forEach(feed);
    // A worker that never answers (blocked, or out of memory) must not leave a track loading for good.
    watch ||= setInterval(() => {
      if (crew.some((w) => w.jobs.length && performance.now() - w.seen > 30000)) fallback();
    }, 5000);
  } catch { fallback(); }
}
// Two jobs in hand, so a worker never waits for a busy frame loop to hand it the next one.
function feed(w) {
  if (spare) return;
  while (w.jobs.length < 2) {
    const id = nextJob();
    if (id < 0) break;
    if (!w.jobs.length) w.seen = performance.now();
    w.jobs.push(id); busy.add(id);
    w.thread.postMessage({ id });
  }
  if (!busy.size) retire();
}
function retire() {
  for (const w of crew.splice(0)) w.thread.terminate();
  clearInterval(watch); watch = 0;
}
// No workers: make the same jobs on the page, one per task, so frames keep drawing.
function fallback() {
  if (spare) return;
  spare = true;
  retire(); busy.clear();
  pump();
}
let pumping = false;
function pump() {
  if (pumping) return;
  const id = nextJob();
  if (id < 0) return;
  pumping = true;
  setTimeout(() => {
    const at = id - TRACK_SLOT;
    if (at < 0) X.sb_sound(id); else X.sb_layer(Math.floor(at / LAYERS_N), at % LAYERS_N);
    pumping = false;
    pump();
  }, 60);
}
function load(id) {
  const s = pcm[id];
  if (!s || sounds[id] || id === CURVE) return;
  const rate = id === ROOM ? ac.sampleRate : RATE, k = RATE / rate, n = Math.floor(s.length / 2 / k) - (k === 1 ? 0 : 2);
  const b = ac.createBuffer(2, n, rate), l = b.getChannelData(0), r = b.getChannelData(1);
  for (let i = 0; i < n; i++) {
    const at = Math.floor(i * k), f = i * k - at, j = 2 * at;
    l[i] = s[j] + (f && f * (s[j + 2] - s[j])); r[i] = s[j + 1] + (f && f * (s[j + 3] - s[j + 1]));
  }
  sounds[id] = b;
  if (id >= SFX && id < ROOM) banks[0][id - SFX] = b;
  if (id === ROOM) { fx.room.buffer = b; if (pedalRoom) pedalRoom.buffer = b; } else if (id >= SFX && track === 0) layer(id - SFX);
  if (pending === 0 && ready(0)) swap(0);
  if (ready(0)) paintTracks();
}
function stalled() {
  if (!ac || ac.state !== "running") return false;
  const now = performance.now(), stuck = lastT === ac.currentTime && now - lastAt > 500;
  if (lastT !== ac.currentTime) { lastT = ac.currentTime; lastAt = now; }
  return stuck;
}
function wake() {
  try { navigator.audioSession.type = "playback"; } catch {}
  if (stalled()) { ac.close().catch(() => {}); ac = null; sounds.length = 0; layers.length = reels.length = 0; banks[0].length = 0; lastT = -1; }
  if (!ac) {
    ac = new (window.AudioContext ?? window.webkitAudioContext)({ latencyHint: "interactive" });
    out = ac.createGain();
    out.gain.value = muted ? 0 : 1;
    const limit = ac.createDynamicsCompressor();
    limit.threshold.value = -5; limit.knee.value = 6; limit.ratio.value = 8; limit.attack.value = 0.002; limit.release.value = 0.12;
    ear = ac.createAnalyser(); ear.fftSize = 2048;
    out.connect(limit).connect(ear).connect(ac.destination);
    ac.onstatechange = icon;
    music = ac.createGain(); music.gain.value = 0.8;
    fx = chain(); music.connect(fx.gain); fx.level.connect(out);
    buses = [ac.createGain(), ac.createGain()];
    for (const bus of buses) bus.connect(music);
    pedals = buildPedals();
    rack(0);
    loopAt = ac.currentTime + 0.05; lag = 0;
    for (let i = 0; i < TOTAL; i++) load(i);
    routePatch();
    if (pending >= 0 && ready(pending)) swap(pending);
    else if (track > 0 && ready(track)) for (let i = 0; i < LAYERS_N; i++) layer(i);
  }
  if (ac.state !== "running") ac.resume().then(icon, icon);
}
function chain() {
  const gain = () => ac.createGain(), f = { gain: gain(), hot: gain(), bend: ac.createWaveShaper(), cool: gain(), low: ac.createBiquadFilter(),
    high: ac.createBiquadFilter(), echo: gain(), back: gain(), send: gain(), room: ac.createConvolver(), level: gain() };
  f.bend.curve = pcm[CURVE]; f.bend.oversample = "2x";
  f.low.type = "lowpass"; f.low.Q.value = 0.5;
  f.high.type = "highshelf"; f.high.frequency.value = 2600;
  f.gain.connect(f.hot).connect(f.bend).connect(f.cool).connect(f.low).connect(f.high).connect(f.level);
  const time = 60 / trackBpm(track) * 0.75, a = ac.createDelay(1), b = ac.createDelay(1), dull = ac.createBiquadFilter(), thin = ac.createBiquadFilter();
  const left = ac.createStereoPanner(), right = ac.createStereoPanner(), wet = gain();
  a.delayTime.value = b.delayTime.value = time; left.pan.value = -0.55; right.pan.value = 0.55; wet.gain.value = 0.62;
  dull.type = "lowpass"; dull.frequency.value = 3400; dull.Q.value = 0.5; thin.type = "highpass"; thin.frequency.value = 180; thin.Q.value = 0.5;
  f.high.connect(f.echo).connect(thin).connect(dull).connect(a);
  a.connect(left).connect(wet); a.connect(f.back).connect(b); b.connect(right).connect(wet);
  f.back2 = gain(); b.connect(f.back2).connect(dull);
  f.delays = [a, b];
  wet.connect(f.level); wet.connect(f.send); f.high.connect(f.send);
  f.send.connect(f.room).connect(f.level);
  return f;
}
function rack(soft) {
  if (!fx || !set) return;
  set[3] = Math.min(set[3], ac.sampleRate / 2);
  const to = [fx.gain.gain, fx.hot.gain, fx.cool.gain, fx.low.frequency, fx.high.gain, fx.echo.gain, fx.back.gain, fx.send.gain, fx.level.gain];
  to.forEach((p, i) => {
    if (!soft) return (p.value = set[i]);
    const last = i === 8, t = ac.currentTime;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(set[i], t + (last ? set[10] : 0), last && set[10] ? 0.09 : soft);
  });
  soft ? fx.back2.gain.setTargetAtTime(set[6], ac.currentTime, soft) : (fx.back2.gain.value = set[6]);
}
function tempo(rate) {
  groove = rate;
  if (!ac || !turning) return;
  const t = ac.currentTime;
  for (const r of reels) {
    if (!r) continue;
    r.playbackRate.cancelScheduledValues(t);
    r.playbackRate.setTargetAtTime(groove, t, 0.04);
  }
}
for (const e of ["pointerdown", "mousedown", "pointerup", "touchend", "click", "keydown"])
  addEventListener(e, () => { if (muted) return; if (ac?.state !== "running" || stalled()) wake(); rouse(e); }, true);
let roused = false, hush = null;
function rouse(kind) {
  if (roused) return;
  hush ??= new Audio(wav(Float32Array.from({ length: RATE / 2 }, (_, i) => 0.0006 * Math.sin((i >> 1) * 0.03))));
  hush.play().then(() => { if (kind === "click" || kind === "touchend" || kind === "keydown") roused = true; ac?.resume(); }, () => {});
}
let loudest = 0;
function heard() {
  const ready = `${pcm.filter(Boolean).length} of ${TOTAL} sounds ready${spare ? " (made on page)" : ""}`;
  if (!ac) return `${ready}\naudio starts on your first click`;
  const x = new Float32Array(ear.fftSize);
  ear.getFloatTimeDomainData(x);
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  loudest = Math.max(loudest, peak);
  return `${ready}\naudio ${ac.state}, clock ${ac.currentTime.toFixed(1)} s, ${ac.sampleRate / 1000} kHz\noutput level ${peak.toFixed(2)}, loudest ${loudest.toFixed(2)}`;
}
function wav(s) {
  const v = new DataView(new ArrayBuffer(44 + s.length * 2)), put = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  put(0, "RIFF"); v.setUint32(4, 36 + s.length * 2, true); put(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); put(36, "data"); v.setUint32(40, s.length * 2, true);
  s.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return URL.createObjectURL(new Blob([v], { type: "audio/wav" }));
}
const trackBpm = (t) => X.sb_track_bpm(t);
const layersIn = (t) => banks[t].filter(Boolean).length;
const ready = (t) => layersIn(t) === LAYERS_N;
// An AudioBuffer needs no context, so a track can be finished before the first click.
function takeTrack(id, s) {
  const t = Math.floor((id - TRACK_SLOT) / LAYERS_N), i = (id - TRACK_SLOT) % LAYERS_N;
  if (t >= TRACK_N || banks[t][i]) return;
  const n = Math.floor(s.length / 2), b = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: RATE }), l = b.getChannelData(0), r = b.getChannelData(1);
  for (let k = 0; k < n; k++) { l[k] = s[2 * k]; r[k] = s[2 * k + 1]; }
  banks[t][i] = b;
  if (ready(t)) {
    if (askedAt[t]) synthMs[t] = Math.round(performance.now() - askedAt[t]);
    if (pending === t) swap(t);
  }
  paintTracks();
}
function chooseTrack(t) {
  t = ((t % TRACK_N) + TRACK_N) % TRACK_N;
  if (pending < 0 && t === track) return;
  if (t === track) { pending = -1; paintTracks(); return; }
  pending = t;
  wake();
  if (ready(t)) swap(t); else { askedAt[t] = performance.now(); render(); }
  paintTracks();
}
function swap(t) {
  pending = -1;
  const from = track;
  if (ac && from !== t) {
    const at = ac.currentTime + 0.01;
    layers.forEach((g, i) => {
      if (!g) return;
      g.gain.cancelScheduledValues(at);
      g.gain.setTargetAtTime(0, at, XFADE / 3);
      try { reels[i].stop(at + XFADE * 3); } catch {}
    });
    layers.length = 0; reels.length = 0;
  }
  track = t;
  X.sb_set_track(H, t);
  if (ac && from !== t) {
    const at = ac.currentTime + 0.01;
    loopAt = at; lag = 0;
    for (let i = 0; i < LAYERS_N; i++) if (banks[t][i]) { layer(i, true); layers[i].gain.setValueAtTime(0, at); layers[i].gain.setTargetAtTime(levels[i], at, XFADE / 3); }
    const dt = 60 / trackBpm(t) * 0.75;
    for (const d of fx.delays) d.delayTime.setTargetAtTime(dt, at, 0.02);
    pedals[ECHO].echo.delayTime.setTargetAtTime(60 / trackBpm(t) / 2, at, 0.02);
  }
  if (from !== t) sfx(4, 0.5, 0, 1);
  paintTracks();
}
function paintTracks() {
  const box = $("tracks");
  if (!box) return;
  [...box.querySelectorAll("button")].forEach((b, t) => {
    const on = t === track, loading = pending === t && !ready(t), done = Math.round((layersIn(t) / LAYERS_N) * 100);
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-busy", String(loading));
    b.dataset.loading = loading;
    b.style.setProperty("--done", `${done}%`);
    b.querySelector("small").textContent = loading ? `loading ${done}%` : `${Math.round(trackBpm(t))} BPM`;
  });
  box.dataset.track = track;
}
function buildTracks() {
  const box = $("tracks");
  TRACK_NAMES.forEach((name, t) => {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `<span>${name}</span><small></small>`;
    b.title = `${name} ([ / ] to switch tracks)`;
    b.addEventListener("click", () => { chooseTrack(t); b.blur(); });
    box.append(b);
  });
  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== "[" && e.key !== "]")) return;
    e.preventDefault();
    chooseTrack((pending >= 0 ? pending : track) + (e.key === "]" ? 1 : -1));
  });
  paintTracks();
}
function icon() {
  $("sound").dataset.off = muted;
  $("sound").setAttribute("aria-pressed", String(!muted));
  $("sound").title = muted ? "Turn sound on" : "Turn sound off";
}
function layer(i, atOnce) {
  const src = ac.createBufferSource(), g = ac.createGain(), len = banks[track][i].duration;
  src.buffer = banks[track][i]; src.loop = true; g.gain.value = 0;
  src.connect(g).connect(buses[i < 6 ? 0 : 1]);
  const t = Math.max(loopAt, ac.currentTime + 0.02);
  const up = loopAt + lag - t;
  if (!turning) src.playbackRate.value = STILL;
  else if (up > 0) { src.playbackRate.setValueAtTime(STILL, t); src.playbackRate.linearRampToValueAtTime(groove, t + 2 * up); }
  else src.playbackRate.value = groove;
  src.start(t, Math.max(0, t - loopAt - lag) % len);
  layers[i] = g; reels[i] = src;
  if (atOnce) g.gain.value = levels[i]; else mix(i);
}
function spin(on, seconds) {
  turning = !!on;
  if (!ac) return;
  const t = ac.currentTime + 0.02;
  if (!on) {
    for (const r of reels) {
      if (!r) continue;
      const now = r.playbackRate.value;
      r.playbackRate.cancelScheduledValues(t);
      r.playbackRate.setValueAtTime(now, t);
      r.playbackRate.linearRampToValueAtTime(STILL, t + seconds);
      r.stop(t + seconds + 0.5);
    }
    return;
  }
  layers.forEach((g, i) => { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.015); reels[i].stop(t + 0.12); });
  loopAt = t; lag = seconds / 2;
  for (let i = 0; i < LAYERS_N; i++) if (banks[track][i]) layer(i, true);
}
function mix(i) {
  if (layers[i]) layers[i].gain.setTargetAtTime(levels[i], ac.currentTime + (levels[i] ? 0.12 : 0), levels[i] ? 0.18 : 0.06);
}
function sfx(id, gain, pan, rate) {
  if (!ac || !sounds[id]) return;
  const s = ac.createBufferSource(), g = ac.createGain(), p = ac.createStereoPanner();
  s.buffer = sounds[id]; s.playbackRate.value = rate; g.gain.value = gain; p.pan.value = pan;
  s.connect(g).connect(p).connect(out); s.start();
}

// Patch bay. Each effect box hangs off the mix as a parallel send, so an unplugged effect is silent
// and the dry signal is never interrupted. Order matches jacks 4..10 in core/patch.blood.
const SOURCE_NAMES = ["Drums", "Master", "Synth", "Mixer send"];
const PEDAL_NAMES = ["Drive", "Tape wobble", "Crush", "Echo", "Warp", "Space", "Sub boost"];
const ECHO = 3;
let buses = null, pedals = null, patchCode = 0, patchNote = "", noteUntil = 0;
function patch(code) {
  if (code === patchCode) return;
  const added = PEDAL_NAMES.map((name, i) => {
    const s = (code >> (i * 3)) & 7;
    return s && s !== ((patchCode >> (i * 3)) & 7) ? `${SOURCE_NAMES[s - 1]} → ${name}` : "";
  }).filter(Boolean);
  if (patchCode && added.length) { patchNote = added.join(", "); noteUntil = performance.now() + 2500; shown = ""; }
  patchCode = code;
  routePatch();
}
function routePatch() {
  if (!ac || !pedals) return;
  const t = ac.currentTime;
  pedals.forEach((p, i) => {
    const s = (patchCode >> (i * 3)) & 7;
    p.sends.forEach((g, k) => g.gain.setTargetAtTime(s === k + 1 ? 1 : 0, t, 0.03));
    p.level.gain.setTargetAtTime(s ? p.wet : 0, t, s ? 0.03 : 0.08);
  });
}
function curve(f) {
  return Float32Array.from({ length: 2048 }, (_, i) => f((i / 2047) * 2 - 1));
}
function buildPedals() {
  const gain = (v = 1) => { const g = ac.createGain(); g.gain.value = v; return g; };
  const filter = (type, f, q = 0.7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const shaper = (f) => { const w = ac.createWaveShaper(); w.curve = curve(f); return w; };
  const lfo = (hz, depth, param) => { const o = ac.createOscillator(), g = gain(depth); o.frequency.value = hz; o.connect(g).connect(param); o.start(); };
  const wire = (...n) => n.reduce((a, b) => (a.connect(b), b));
  // Taps: drum bus, both buses, synth bus, and the mixer's own post-drive signal.
  const taps = [buses[0], music, buses[1], fx.high];
  const make = (wet, build) => {
    const input = gain(), level = gain(0);
    build(input, level);
    level.connect(fx.level);
    const sends = taps.map((from) => { const g = gain(0); from.connect(g).connect(input); return g; });
    return { sends, level, wet, input };
  };
  let echo;
  const list = [
    make(0.3, (a, z) => wire(a, gain(5), shaper((x) => Math.tanh(2.5 * x)), filter("lowpass", 4800), z)),
    make(0.8, (a, z) => {
      const d = ac.createDelay(0.1); d.delayTime.value = 0.018;
      lfo(0.9, 0.006, d.delayTime); lfo(6.5, 0.0007, d.delayTime);
      wire(a, d, filter("lowpass", 3800), z);
    }),
    make(0.34, (a, z) => wire(a, gain(3), shaper((x) => Math.round(Math.max(-1, Math.min(1, x)) * 4) / 4), filter("highpass", 250), filter("lowpass", 7000), z)),
    make(0.75, (a, z) => {
      const d = ac.createDelay(1), back = gain(0.55), dull = filter("lowpass", 2600);
      d.delayTime.value = 60 / trackBpm(track) / 2;
      wire(a, d, dull, z); wire(dull, back, d);
      echo = d;
    }),
    make(1.3, (a, z) => {
      const band = filter("bandpass", 1100, 7);
      lfo(0.35, 850, band.frequency);
      wire(a, band, z);
    }),
    make(1.1, (a, z) => {
      const room = ac.createConvolver(), wide = ac.createDelay(0.1), pan = ac.createStereoPanner();
      room.buffer = fx.room.buffer; wide.delayTime.value = 0.023; pan.pan.value = 0.8;
      wire(a, room, z); wire(room, wide, pan, z);
      pedalRoom = room;
    }),
    make(1.6, (a, z) => wire(a, filter("lowpass", 130), filter("lowpass", 130), gain(1.5), shaper((x) => Math.tanh(1.6 * x)), z)),
  ];
  list[ECHO].echo = echo;
  return list;
}
let pedalRoom = null;

const NAMES = ["Kick", "Snare", "Hats", "Perc", "Clap", "Ride", "Sub bass", "Arp", "Chords", "Lead", "Vox", "FX"];
const KNOBS = ["Gain", "Drive", "Tone", "Decay", "Level", "Tempo"];
let shown = "", dial = "", quiet = 0;
function reading(i, at, on) {
  if (i === 10) return at > 0.5 ? "Power is on" : "Power is off";
  if (i === 12) return at > 0.5 ? "Setup B" : "Setup A";
  if (i === 11) return at > 0.5 ? "Music is muted" : "Mute the music";
  if (i === 13) return "Clear every pad";
  if (i >= 6) return `${KNOBS[i - 6]} is ${at > 0.5 ? "on" : "off"}`;
  const pct = Math.round(at * 100), db = (at - 0.5) * 24, tone = Math.round(Math.abs(at - 0.5) * 200);
  const now = i === 0 ? `${db > 0.05 ? "+" : ""}${db.toFixed(1).replace("-0.0", "0.0").replace("-", "−")} dB` : i === 2 ? (tone ? `${tone}% ${at < 0.5 ? "darker" : "brighter"}` : "neutral") : `${pct}%`;
  return `${KNOBS[i]}: ${now}${i < 4 && !on ? ", switched off" : ""}`;
}
function status(active, quietNow, clock, focus, cursor) {
  canvas.style.cursor = ["default", "grab", "grabbing"][cursor];
  if (noteUntil && performance.now() > noteUntil) { noteUntil = 0; patchNote = ""; }
  const key = [active, quietNow, focus, cursor, dial, quiet, patchNote].join();
  if (key === shown) return;
  shown = key;
  $("count").textContent = `${active} of ${LAYERS_N} layers`;
  $("hint").textContent = dial ? dial : cursor === 2 ? "Drop it on a jack, or on the mat to unplug" : patchNote ? patchNote : quietNow && active ? (quietNow === 1 ? "The mixer is muted" : "The mixer is switched off")
    : focus >= 0 ? `${NAMES[focus]} pad` : active === 0 ? "Tap a pad, then drag the cables to patch effects" : "";
}
const GOAL = 60, HAND = matchMedia("(pointer: coarse)").matches, MOST = HAND ? 0.75 : 1, LEAST = HAND ? 0.4 : 0.5;
let scale = 0, wait = 3, climbed = false, steady = 0, sized = "", inner = "", fine = 2, skip = 0;
function fit() {
  const d = Math.min(devicePixelRatio || 1, fine);
  const w = Math.max(2, Math.round(canvas.clientWidth * d)), h = Math.max(2, Math.round(canvas.clientHeight * d));
  scale ||= Math.max(LEAST, Math.min(MOST, d < 1.75 ? 1 : 0.7, Math.sqrt(3e6 / (w * h))));
  const key = [w, h, scale].join();
  if (key === sized) return false;
  sized = key;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const a = Math.round(w * scale), b = Math.round(h * scale);
  inner = `${a} × ${b} (${Math.round((scale * d * 100) / (devicePixelRatio || 1))}% of native)`;
  X.sb_resize(H, a, b, w, h);
  skip = 6;
  return true;
}
function pace(mid) {
  if (mid > 1.2 / GOAL) {
    if (climbed) wait = Math.min(wait * 3, 150);
    climbed = false; steady = 0;
    if (scale > LEAST) { scale = Math.max(LEAST, scale * Math.min(0.88, Math.sqrt(1 / GOAL / mid))); fit(); }
    else if (HAND && mid > 0.04 && fine > 1.25) { fine -= 0.25; fit(); }
  } else if (++steady >= wait && scale < MOST) { steady = 0; climbed = true; scale = Math.min(MOST, scale + 0.15); fit(); }
}
let gaps = [], cpu = 0, resting = 0;
function meter() {
  const f = $("fps"), n = gaps.length;
  if (n) {
    const mean = gaps.reduce((a, b) => a + b) / n, worst = Math.max(...gaps);
    const fps = Math.round(1 / mean);
    f.dataset.level = fps >= GOAL * 0.95 ? "good" : fps >= GOAL * 0.6 ? "fair" : "poor";
    $("rate").textContent = `${fps} fps`;
    $("detail").textContent = `goal ${GOAL}, slowest frame ${Math.round(worst * 1000)} ms\nscript ${(cpu / n).toFixed(1)} ms per frame\nrendering ${inner}`;
  }
  $("rest").textContent = resting > 20 ? "resting" : "";
  gaps = []; cpu = 0; resting = 0;
  $("audio").textContent = heard();
}
const send = (kind) => (e) => {
  const r = canvas.getBoundingClientRect(), touch = e.pointerType === "touch";
  const lift = touch && kind !== 1 ? 34 : 0;
  X.sb_pointer(H, kind, ((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - lift - r.top) / r.height) * 2, touch ? 0.9 : 0.25);
};
function fail(m) { $("load").hidden = false; $("load").textContent = m; }

async function main() {
  if (!gl) return fail("This mixer needs WebGL 2, which this browser has turned off.");
  const m = await WebAssembly.instantiate(bytes, { env });
  X = m.instance.exports; X.__wasm_call_ctors?.();
  X.sb_sound(CURVE);
  render();
  const pause = () => new Promise((r) => setTimeout(r));
  await pause();
  H = X.sb_open((Date.now() & 0x7fffffff) | 1, matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0);
  for (let i = 0; i < 3; i++) { await pause(); X.sb_bake(H, i); }
  fit();
  new ResizeObserver(() => { if (fit()) X.sb_frame(H, 0, 1); }).observe(canvas);
  let last = performance.now(), seen = 0, times = [], flowing = false;
  let awake = window.top === window;
  for (const e of ["pointerup", "keydown"]) addEventListener(e, () => { awake = true; }, true);
  canvas.addEventListener("pointermove", (e) => { send(0)(e); if (!awake && !window.sbTest && seen && performance.now() - last > 11) step(performance.now()); });
  canvas.addEventListener("pointerdown", (e) => { if (e.button) return; canvas.setPointerCapture(e.pointerId); send(1)(e); });
  canvas.addEventListener("pointerup", (e) => { if (!e.button) { if (e.pointerType !== "touch") send(0)(e); send(2)(e); } });
  canvas.addEventListener("pointercancel", send(3));
  $("sound").addEventListener("click", () => {
    muted = !muted;
    wake();
    if (!muted) rouse("click");
    out.gain.setTargetAtTime(muted ? 0 : 1, ac.currentTime, 0.02);
    if (!muted) sfx(1, 0.8, 0, 1);
    icon();
  });
  icon();
  buildTracks();
  document.addEventListener("visibilitychange", () => { roused = false; if (ac) document.hidden ? ac.suspend() : ac.resume(); });
  const step = (now) => {
    const dt = Math.max(0, (now - last) / 1000); last = Math.max(last, now);
    const t0 = performance.now(), drew = X.sb_frame(H, dt, 1);
    if (seen++ === 0) { $("load").hidden = true; setInterval(meter, 1000); }
    if (drew && flowing && dt < 1) { gaps.push(dt); cpu += performance.now() - t0; if (skip > 0) skip--; else if (seen > 30 && awake) times.push(dt); }
    if (drew && !flowing) skip = Math.max(skip, 6);
    if (!drew) resting++;
    flowing = !!drew;
    if (times.length >= 24 || (times.length >= 6 && times.at(-1) > 0.08)) {
      const mid = times.sort((a, b) => a - b)[times.length >> 1];
      times = [];
      if (!window.sbTest) pace(mid);
    }
  };
  const tick = (now) => {
    if (awake || !seen || now - last > 6) step(now);
    if (!window.sbTest) requestAnimationFrame(tick);
  };
  $("fps").addEventListener("click", () => { const d = $("more"); d.hidden = !d.hidden; $("fps").setAttribute("aria-expanded", String(!d.hidden)); });
  if (window.sbTest) window.sb = { pace, get scale() { return scale; }, X, H, tick, env, pcm, sounds, levels, get ac() { return ac; }, get out() { return out; }, get fx() { return fx; }, get music() { return music; }, get pedals() { return pedals; }, get patchCode() { return patchCode; }, reels, fallback, banks, synthMs, busy, chooseTrack, get track() { return track; }, get pending() { return pending; } };
  requestAnimationFrame(tick);
}
main().catch((e) => { console.error(e); fail("The mixer could not start on this graphics driver."); });
