// Plant Script sandbox. Runs user/AI-authored JavaScript in a dedicated worker (no DOM, no storage,
// network globals shadowed) and builds geometry through the Rust/WASM ScriptMesh API.
// The editor terminates and restarts this worker if a script runs too long.
import init, * as W from '../pkg/runeflora.js';

const ready = init();
const HEADER_LINES = 3; // lines new Function() + "use strict" add before user code

function compile(source) {
  const shadow = ['fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'EventSource', 'indexedDB', 'caches', 'self', 'globalThis', 'postMessage', 'close', 'Worker'];
  const body = '"use strict";\n' + source +
    '\n;return { params: (typeof params !== "undefined") ? params : {}, description: (typeof description !== "undefined") ? String(description) : "", generate: (typeof generate === "function") ? generate : null };';
  // eslint-disable-next-line no-new-func
  const fn = new Function(...shadow, body);
  const mod = fn();
  if (!mod.generate) throw new Error('Script must define: function generate(p, api) { ... }');
  return mod;
}

function cleanParams(params) {
  const out = {};
  for (const [k, d] of Object.entries(params || {})) {
    if (d && typeof d === 'object' && 'value' in d) {
      out[k] = { value: d.value, min: d.min, max: d.max, step: d.step, label: d.label || k, tip: d.tip || '' };
    }
  }
  return out;
}

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  /** Rotate v around unit axis by angle (radians). */
  rotate: (v, k, ang) => { const c = Math.cos(ang), s = Math.sin(ang), d = V.dot(k, v), x = V.cross(k, v); return [v[0] * c + x[0] * s + k[0] * d * (1 - c), v[1] * c + x[1] * s + k[1] * d * (1 - c), v[2] * c + x[2] * s + k[2] * d * (1 - c)]; },
  perp: (a) => V.norm(Math.abs(a[1]) < 0.9 ? V.cross(a, [0, 1, 0]) : V.cross(a, [1, 0, 0])),
};

function makeApi(b, seed, logs) {
  const rnd = mulberry32(seed >>> 0 || 1);
  const f3 = (v, what) => { if (!Array.isArray(v) || v.length < 3 || v.some((x) => !Number.isFinite(x))) throw new Error(`${what} must be [x, y, z] numbers`); return new Float32Array(v); };
  const flat = (pts) => { const a = new Float32Array(pts.length * 3); pts.forEach((p, i) => { a[i * 3] = p[0]; a[i * 3 + 1] = p[1]; a[i * 3 + 2] = p[2]; }); return a; };
  const perm = Array.from({ length: 512 }, () => rnd());
  const hash = (x, y, z) => perm[((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 511];
  const fade = (t) => t * t * (3 - 2 * t);
  const noise = (x, y = 0, z = 0) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = fade(x - xi), fy = fade(y - yi), fz = fade(z - zi);
    const L = (a, b, t) => a + (b - a) * t;
    const c = (dx, dy, dz) => hash(xi + dx, yi + dy, zi + dz);
    return L(L(L(c(0, 0, 0), c(1, 0, 0), fx), L(c(0, 1, 0), c(1, 1, 0), fx), fy), L(L(c(0, 0, 1), c(1, 0, 1), fx), L(c(0, 1, 1), c(1, 1, 1), fx), fy), fz);
  };
  const api = {
    vec: V, PI: Math.PI, TAU: Math.PI * 2,
    deg: (d) => d * Math.PI / 180,
    random: rnd,
    range: (a, b) => a + (b - a) * rnd(),
    int: (a, b) => Math.floor(a + (b - a + 1) * rnd()),
    chance: (p) => rnd() < p,
    pick: (arr) => arr[Math.floor(rnd() * arr.length)],
    unit: () => V.norm([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]),
    noise,
    /** Swept tube. points: [[x,y,z]...], radii: number | number[] */
    tube(points, radii = 0.05, o = {}) {
      if (!Array.isArray(points) || points.length < 2) throw new Error('tube(points) needs at least 2 points');
      // radii: a number, one value per point, or any list resampled along the path (e.g. [base, tip])
      let r = Array.isArray(radii) ? radii : [radii];
      if (r.length > 1 && r.length !== points.length) {
        const src = r;
        r = points.map((_, i) => { const f = (i / (points.length - 1)) * (src.length - 1), k = Math.min(src.length - 2, Math.floor(f)); return src[k] + (src[k + 1] - src[k]) * (f - k); });
      }
      b.tube(flat(points), new Float32Array(r), o.slot || 'bark', o.segments ?? 8, o.tiling ?? 1, o.ribs ?? 0, o.ribAmp ?? 0, !!o.cap);
    },
    /** Leaf card from base along dir. o: {length, width, droop (relative), fold, roll, slot} */
    leaf(base, dir, o = {}) {
      const len = o.length ?? 0.3;
      b.leaf(f3(base, 'leaf base'), f3(dir, 'leaf dir'), len, o.width ?? len * 0.5, (o.droop ?? 0) * len, o.fold ?? 0.1, o.roll ?? 0, o.slot || 'leaf');
    },
    /** Surface of revolution. profile: [[radius, height]...] */
    lathe(origin, axis, profile, o = {}) {
      const a = new Float32Array(profile.length * 2); profile.forEach((p, i) => { a[i * 2] = p[0]; a[i * 2 + 1] = p[1]; });
      b.lathe(f3(origin, 'lathe origin'), f3(axis, 'lathe axis'), a, o.segments ?? 16, o.slot || 'petal', !!o.flip);
    },
    /** Embed a built-in generator. params: plant params incl. kind. o: {position, yaw (deg), scale} */
    plant(params, o = {}) {
      const p = o.position || [0, 0, 0];
      b.plant(JSON.stringify(params), p[0], p[1], p[2], o.yaw || 0, o.scale ?? 1);
    },
    /** Grow a polyline from start along dir; steer(dir, t, i) may return a new direction. */
    path(start, dir, length, steps = 10, steer) {
      const pts = [start]; let d = V.norm(dir), p = start;
      for (let i = 1; i <= steps; i++) { const t = i / steps; if (steer) d = V.norm(steer(d, t, i) || d); p = V.add(p, V.scale(d, length / steps)); pts.push(p); }
      return pts;
    },
    /** Raw geometry. Returns vertex index. */
    vertex(p, n = [0, 1, 0], uv = [0, 0]) { return b.vertex(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1]); },
    triangle(a, c, d, slot = 'bark') { b.triangle(slot, a, c, d); },
    log: (...args) => { if (logs.length < 50) logs.push(args.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); },
  };
  return api;
}

function errorInfo(err) {
  const msg = String(err && err.message || err);
  const m = /<anonymous>:(\d+):(\d+)/.exec(err && err.stack || '');
  return { error: msg, line: m ? Math.max(1, +m[1] - HEADER_LINES) : null };
}

self.onmessage = async (e) => {
  const { id, op, source, params, seed } = e.data;
  try {
    await ready;
    const mod = compile(source);
    const declared = cleanParams(mod.params);
    if (op === 'describe') { self.postMessage({ id, ok: true, result: { params: declared, description: mod.description } }); return; }
    const p = { seed: seed ?? 1 };
    for (const [k, d] of Object.entries(declared)) p[k] = d.value;
    Object.assign(p, params || {});
    const logs = [];
    const b = new W.ScriptMesh();
    const t0 = performance.now();
    try { mod.generate(p, makeApi(b, p.seed, logs)); } catch (err) { b.free(); throw err; }
    const md = b.finish();
    const slots = [];
    for (let i = 0; i < md.slot_count; i++) slots.push({ name: md.slot_name(i), indices: md.indices(i) });
    const r = { positions: md.positions, normals: md.normals, uvs: md.uvs, slots, ms: performance.now() - t0, logs, params: declared, description: mod.description, triangles: md.triangle_count, vertices: md.vertex_count };
    md.free();
    self.postMessage({ id, ok: true, result: r }, [r.positions.buffer, r.normals.buffer, r.uvs.buffer, ...slots.map((s) => s.indices.buffer)]);
  } catch (err) {
    self.postMessage({ id, ok: false, ...errorInfo(err) });
  }
};
