// Editor core: project state, undo, asset/scene operations, bake + mesh caches, exports.
import init, * as W from '../pkg/runeflora.js';
import { Renderer, M4, previewSphere, previewQuad } from './renderer.js';
import { EXAMPLE_SCRIPTS, EXAMPLE_MATERIALS, EXAMPLE_PREFABS, SCRIPT_TEMPLATE } from './examples.js';

export const clone = (o) => JSON.parse(JSON.stringify(o));
// v2: projects start empty (the starter library is an opt-in Starter Pack).
const STORE = 'runeflora.project.v2';

class WorkerPool {
  constructor(n) {
    this.workers = []; this.seq = 0; this.pending = new Map();
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.busy = 0;
      w.onmessage = (e) => {
        const p = this.pending.get(e.data.id); if (!p) return;
        this.pending.delete(e.data.id); w.busy--;
        e.data.ok ? p.resolve(e.data.result) : p.reject(new Error(e.data.error));
      };
      w.onerror = (e) => console.error('worker error', e);
      this.workers.push(w);
    }
  }
  get busy() { return this.pending.size; }
  run(op, args) {
    const w = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
    const id = ++this.seq; w.busy++;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); w.postMessage({ id, op, args }); });
  }
}

/** Runs Plant Scripts one at a time in a sandboxed worker; restarts it on timeout. */
class ScriptRunner {
  constructor() { this.seq = 0; this.chain = Promise.resolve(); this.waiting = 0; this.spawn(); }
  spawn() {
    this.pending = new Map();
    this.w = new Worker(new URL('./script-worker.js', import.meta.url), { type: 'module' });
    this.w.onmessage = (e) => {
      const p = this.pending.get(e.data.id); if (!p) return;
      this.pending.delete(e.data.id); clearTimeout(p.timer);
      if (e.data.ok) p.resolve(e.data.result); else { const err = new Error(e.data.error); err.line = e.data.line; p.reject(err); }
    };
  }
  get busy() { return this.waiting; }
  send(msg, timeout = 4000) {
    this.waiting++;
    const job = this.chain.then(() => new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id); this.w.terminate(); this.spawn();
        reject(new Error(`Script timed out after ${timeout / 1000}s (infinite loop?) — worker restarted`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.w.postMessage({ id, ...msg });
    }));
    const done = job.finally(() => { this.waiting--; });
    this.chain = done.catch(() => {});
    return done;
  }
  run(source, params, seed) { return this.send({ op: 'run', source, params, seed }); }
  describe(source) { return this.send({ op: 'describe', source }, 2000); }
}

export class Editor {
  constructor() {
    this.listeners = {};
    this.logs = [];
    this.undoStack = []; this.undoIndex = -1;
    this.selection = null; // {kind:'object'|'prefab'|'material', id}
    this.matCache = {}; this.meshCache = {}; this.thumbs = {}; this.lastEdit = {}; this.scriptInfo = {};
    this.playing = false; this.paused = false; this.time = 0;
    this.dirty = true;
    this.settings = { grid: true, shadows: true, fog: true, debug: 0, gizmos: true, stats: false, view: 'scene', tool: 'move' };
  }

  attachRenderer(canvas) {
    this.renderer = new Renderer(canvas);
    this.previewMeshes = { sphere: this.renderer.createMesh(previewSphere()), quad: this.renderer.createMesh(previewQuad()) };
  }

  async boot() {
    await init();
    this.wasm = W;
    this.schema = JSON.parse(W.schema());
    const pre = JSON.parse(W.presets());
    pre.scripts = clone(EXAMPLE_SCRIPTS); pre.materials.push(...clone(EXAMPLE_MATERIALS)); pre.prefabs.push(...clone(EXAMPLE_PREFABS));
    this.presets = this.normalizeProject(pre);
    this.scripts = new ScriptRunner();
    this.pool = new WorkerPool(Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)));
    let restored = false;
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) { const p = JSON.parse(raw); if (p.materials && p.prefabs && p.scene) { this.project = p; restored = true; } }
    } catch { /* storage unavailable */ }
    if (!restored) this.project = this.defaultProject();
    this.normalizeProject(this.project);
    this.commit('Open Project', { silent: true });
    this.log('info', `RuneFlora ${W.version()} ready — Rust/WASM core loaded. ${restored ? 'Restored last session.' : 'New empty project — Assets › Import Starter Pack adds example plants, materials and scripts.'}`);
  }

  // ---------------------------------------------------------------- events
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, data) { (this.listeners[ev] || []).forEach((f) => f(data)); if (ev !== 'console') this.dirty = true; }

  log(type, msg) {
    const last = this.logs[this.logs.length - 1];
    if (last && last.msg === msg && last.type === type) last.count++;
    else this.logs.push({ type, msg, time: new Date(), count: 1 });
    if (this.logs.length > 500) this.logs.shift();
    this.emit('console');
  }

  // ---------------------------------------------------------------- defaults
  uid(prefix) { return prefix + '_' + Math.random().toString(36).slice(2, 9); }

  defaultProject() {
    return { name: 'RuneFlora Project', materials: [], prefabs: [], scripts: [], scene: this.defaultScene(false) };
  }

  /** Add the built-in example library (materials, prefabs, scripts); optionally the sample garden scene. */
  importStarterPack({ sampleScene = false } = {}) {
    const n = { materials: 0, prefabs: 0, scripts: 0 };
    for (const m of this.presets.materials) if (!this.material(m.id)) { this.materials.push(clone(m)); n.materials++; }
    for (const p of this.presets.prefabs) if (!this.prefab(p.id)) { this.prefabs.push(clone(p)); n.prefabs++; }
    for (const sc of this.presets.scripts) if (!this.script(sc.id)) { this.scriptAssets.push(clone(sc)); n.scripts++; }
    if (sampleScene) { this.project.scene = this.defaultScene(true); this.selection = null; }
    this.commit(sampleScene ? 'Load Sample Garden' : 'Import Starter Pack');
    ['assets', 'scene', 'selection', 'inspector'].forEach((e) => this.emit(e));
    this.log('info', `Starter Pack: +${n.prefabs} prefabs, +${n.materials} materials, +${n.scripts} scripts${sampleScene ? ', sample garden scene' : ''}.`);
    return n;
  }

  newProject() {
    this.project = this.normalizeProject(this.defaultProject()); this.selection = null;
    this.commit('New Project'); ['assets', 'scene', 'selection', 'inspector'].forEach((e) => this.emit(e));
  }

  defaultScene(sample) {
    const objs = [
      { id: 'obj_camera', name: 'Main Camera', type: 'camera', parent: null, active: true, position: [0, 2.2, 15], rotation: [6, 180, 0], scale: [1, 1, 1], camera: { fov: 55 } },
      { id: 'obj_light', name: 'Directional Light', type: 'light', parent: null, active: true, position: [0, 6, 0], rotation: [50, -30, 0], scale: [1, 1, 1], light: { color: [1, 0.96, 0.88], intensity: 1 } },
    ];
    if (!sample) return { name: 'SampleScene', objects: objs };
    objs.push({ id: 'obj_wind', name: 'Wind Zone', type: 'wind', parent: null, active: true, position: [3, 4, 3], rotation: [0, 0, 0], scale: [1, 1, 1], wind: { main: 0.6, turbulence: 0.4 } });
    const P = (prefab, name, pos, rotY = 0, s = 1, parent = null) => ({ id: this.uid('obj'), name, type: 'plant', prefab, parent, active: true, position: pos, rotation: [0, rotY, 0], scale: [s, s, s] });
    objs.push(
      P('pf_oak', 'Oak Tree', [0, 0, 0], 20),
      P('pf_pine', 'Scots Pine', [-7.5, 0, -5], 0),
      P('pf_birch', 'Silver Birch', [6.5, 0, -6], 40),
      P('pf_runewood', 'Runewood Tree', [11, 0, 1.5], -30, 0.9),
      P('pf_bush', 'Leafy Bush', [-3.2, 0, 3], 0),
      P('pf_bush', 'Leafy Bush (1)', [3.6, 0, 2.4], 70, 0.8),
      P('pf_fern', 'Forest Fern', [-1.6, 0, 4.6], 10),
      P('pf_rose', 'Wild Rose', [1.3, 0, 5.0], 0),
      P('pf_daisy', 'Daisy', [2.1, 0, 5.6], 30),
      P('pf_daisy', 'Daisy (1)', [0.6, 0, 6.0], 120, 0.9),
      P('pf_toadstool', 'Toadstool Cluster', [-2.6, 0, 6.0], 0),
    );
    const desert = { id: 'obj_desert', name: 'Desert Corner', type: 'empty', parent: null, active: true, position: [-15, 0, 1], rotation: [0, 0, 0], scale: [1, 1, 1] };
    objs.push(desert, P('pf_cactus', 'Saguaro Cactus', [0, 0, 0], 0, 1, desert.id), P('pf_palm', 'Coconut Palm', [-2.5, 0, -4], 0, 1, desert.id));
    const field = { id: 'obj_grass', name: 'Grass Field', type: 'empty', parent: null, active: true, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
    objs.push(field);
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 28; i++) {
      const a = rnd() * Math.PI * 2, r = 2 + rnd() * 7;
      objs.push(P('pf_grass', `Grass Tuft (${i})`, [Math.cos(a) * r, 0, Math.sin(a) * r + 1], rnd() * 360, 0.8 + rnd() * 0.5, field.id));
    }
    return { name: 'SampleScene', objects: objs };
  }

  // ---------------------------------------------------------------- lookup
  get materials() { return this.project.materials; }
  get prefabs() { return this.project.prefabs; }
  get objects() { return this.project.scene.objects; }
  get scriptAssets() { return this.project.scripts; }
  script(id) { return this.scriptAssets.find((s) => s.id === id); }
  material(id) { return this.materials.find((m) => m.id === id); }
  prefab(id) { return this.prefabs.find((p) => p.id === id); }
  object(id) { return this.objects.find((o) => o.id === id); }
  asset(id) { return this.material(id) || this.prefab(id) || this.script(id); }
  assetKind(id) { return this.material(id) ? 'material' : this.prefab(id) ? 'prefab' : this.script(id) ? 'script' : null; }
  children(id) { return this.objects.filter((o) => (o.parent || null) === id); }
  descendants(id) { const out = []; const walk = (p) => this.children(p).forEach((c) => { out.push(c); walk(c.id); }); walk(id); return out; }
  findByName(name, list) { const n = String(name).toLowerCase(); return list.find((x) => x.name.toLowerCase() === n); }
  resolveAsset(ref, kind) {
    if (!ref) return null;
    const list = kind === 'material' ? this.materials : kind === 'prefab' ? this.prefabs : kind === 'script' ? this.scriptAssets : [...this.prefabs, ...this.materials, ...this.scriptAssets];
    return list.find((x) => x.id === ref) || this.findByName(ref, list) || null;
  }
  resolveObject(ref) { return this.object(ref) || this.findByName(ref, this.objects) || null; }

  isActive(o) { while (o) { if (!o.active) return false; o = o.parent ? this.object(o.parent) : null; } return true; }

  world(o) {
    const local = M4.trs(o.position, o.rotation, o.scale);
    const p = o.parent && this.object(o.parent);
    return p ? M4.mul(this.world(p), local) : local;
  }
  worldPos(o) { const m = this.world(o); return [m[12], m[13], m[14]]; }

  // ---------------------------------------------------------------- undo / persistence
  snapshot() { return JSON.stringify(this.project); }
  commit(label, opts = {}) {
    const snap = this.snapshot();
    if (this.undoStack[this.undoIndex]?.snap === snap) return;
    this.undoStack.length = this.undoIndex + 1;
    this.undoStack.push({ label, snap });
    if (this.undoStack.length > 120) this.undoStack.shift();
    this.undoIndex = this.undoStack.length - 1;
    this.scheduleSave();
    if (!opts.silent) this.emit('history', label);
  }
  restore(i) {
    this.undoIndex = i;
    this.project = JSON.parse(this.undoStack[i].snap);
    if (this.selection && !this.selectionTarget()) this.selection = null;
    this.scheduleSave();
    this.emit('scene'); this.emit('assets'); this.emit('selection'); this.emit('inspector');
  }
  undo() { if (this.undoIndex > 0) { const l = this.undoStack[this.undoIndex].label; this.restore(this.undoIndex - 1); this.log('info', `Undo ${l}`); return true; } return false; }
  redo() { if (this.undoIndex < this.undoStack.length - 1) { this.restore(this.undoIndex + 1); this.log('info', `Redo ${this.undoStack[this.undoIndex].label}`); return true; } return false; }
  scheduleSave() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => { try { localStorage.setItem(STORE, this.snapshot()); } catch { /* quota or disabled */ } }, 600);
  }
  /** Fill every field the Rust side would default, so the Inspector shows true values. */
  normalizeProject(p) {
    const S = this.schema;
    for (const m of p.materials) {
      for (const [k, v] of Object.entries(S.material_defaults)) if (k !== 'blocks' && m[k] === undefined) m[k] = clone(v);
      m.blocks = (m.blocks || []).map((b) => this.normBlock(b));
    }
    if (!Array.isArray(p.scripts)) p.scripts = [];
    for (const pf of p.prefabs) {
      pf.params = Object.assign(clone(S.plant_defaults), pf.params || {}); pf.materials ||= {};
      if (pf.params.kind === 'script') pf.script_params ||= {};
    }
    return p;
  }

  loadProject(p, label = 'Open Project') {
    if (!p || !Array.isArray(p.materials) || !Array.isArray(p.prefabs) || !p.scene) throw new Error('Not a RuneFlora project file');
    this.project = this.normalizeProject(p); this.selection = null;
    this.commit(label); this.emit('scene'); this.emit('assets'); this.emit('selection'); this.emit('inspector');
  }

  /** Mark live (uncommitted) edit; drives low-res preview bakes. */
  touch(id) {
    if (id) this.lastEdit[id] = performance.now();
    this.dirty = true;
    clearTimeout(this._touchT);
    this._touchT = setTimeout(() => { this.dirty = true; this.emit('assets-light'); }, 450);
  }

  // ---------------------------------------------------------------- selection
  select(kind, id) {
    this.selection = id ? { kind, id } : null;
    this.emit('selection'); this.emit('inspector');
  }
  selectionTarget() {
    const s = this.selection; if (!s) return null;
    return s.kind === 'object' ? this.object(s.id) : s.kind === 'prefab' ? this.prefab(s.id) : s.kind === 'script' ? this.script(s.id) : this.material(s.id);
  }

  // ---------------------------------------------------------------- assets
  uniqueName(name, list) {
    if (!list.some((x) => x.name === name)) return name;
    const base = name.replace(/ \(\d+\)$/, ''); let i = 1;
    while (list.some((x) => x.name === `${base} (${i})`)) i++;
    return `${base} (${i})`;
  }

  createMaterial(data = {}) {
    const def = { name: 'New Rune Material', size: 512, roughness: 0.8, metallic: 0, normal_strength: 1, cutout: 0, double_sided: false, blocks: [{ rune: 'fill', color_a: [0.5, 0.5, 0.5] }] };
    const m = Object.assign(def, clone(data));
    m.id = data.id && !this.material(data.id) ? data.id : this.uid('mat');
    m.name = this.uniqueName(m.name, this.materials);
    m.blocks = (m.blocks || []).map((b) => this.normBlock(b));
    this.materials.push(m);
    this.commit(`Create ${m.name}`); this.emit('assets');
    return m;
  }
  normBlock(b) { return Object.assign(clone(this.schema.rune_defaults), b || {}); }

  updateMaterial(id, patch) {
    const m = this.material(id); if (!m) throw new Error(`No material '${id}'`);
    for (const [k, v] of Object.entries(patch || {})) {
      if (k === 'id') continue;
      if (k === 'blocks') m.blocks = v.map((b) => this.normBlock(b));
      else m[k] = clone(v);
    }
    this.commit(`Edit ${m.name}`); this.emit('assets'); this.emit('inspector');
    return m;
  }

  createPrefab(data = {}) {
    const kind = data.kind || data.params?.kind || 'tree';
    const base = data.base ? this.resolveAsset(data.base, 'prefab') : (this.prefabs.find((p) => p.params.kind === kind) || this.presets.prefabs.find((p) => p.params.kind === kind));
    const p = {
      id: this.uid('pf'),
      name: this.uniqueName(data.name || `New ${kind[0].toUpperCase() + kind.slice(1)}`, this.prefabs),
      params: Object.assign(clone(this.schema.plant_defaults), base ? clone(base.params) : {}, { kind }, clone(data.params || {})),
      materials: Object.assign({}, base ? Object.fromEntries(Object.entries(base.materials).filter(([, id]) => this.material(id))) : {}, clone(data.materials || {})),
    };
    if (kind === 'script') {
      const sc = this.resolveAsset(data.script || base?.script, 'script') || this.scriptAssets[0];
      if (!sc) throw new Error('No Plant Script to use — create one with create_script first');
      p.script = sc.id;
      p.script_params = Object.assign({}, sc.id === base?.script ? clone(base.script_params || {}) : {}, clone(data.script_params || {}));

    }
    this.prefabs.push(p);
    this.commit(`Create ${p.name}`); this.emit('assets');
    return p;
  }

  updatePrefab(id, patch) {
    const p = this.prefab(id); if (!p) throw new Error(`No prefab '${id}'`);
    if (patch.name) p.name = patch.name;
    if (patch.params) Object.assign(p.params, clone(patch.params));
    if (patch.materials) Object.assign(p.materials, clone(patch.materials));
    if (patch.script) { const sc = this.resolveAsset(patch.script, 'script'); if (!sc) throw new Error(`No script '${patch.script}'`); p.script = sc.id; p.params.kind = 'script'; p.script_params ||= {}; }
    if (patch.script_params) p.script_params = Object.assign(p.script_params || {}, clone(patch.script_params));
    this.commit(`Edit ${p.name}`); this.emit('assets'); this.emit('inspector');
    return p;
  }

  duplicateAsset(id) {
    const m = this.material(id); if (m) { const c = clone(m); delete c.id; return this.createMaterial(c); }
    const p = this.prefab(id); if (p) { const c = this.createPrefab({ name: p.name, kind: p.params.kind, params: p.params, materials: p.materials, script: p.script, script_params: p.script_params }); return c; }
    const sc = this.script(id); if (sc) return this.createScript({ name: sc.name, source: sc.source });
    return null;
  }

  // ---------------------------------------------------------------- plant scripts
  createScript(data = {}) {
    const sc = { id: this.uid('scr'), name: this.uniqueName((data.name || 'NewPlantScript').replace(/\s+/g, ''), this.scriptAssets), source: data.source || SCRIPT_TEMPLATE };
    this.scriptAssets.push(sc);
    this.commit(`Create script ${sc.name}`); this.emit('assets');
    return sc;
  }
  updateScript(id, patch) {
    const sc = this.resolveAsset(id, 'script'); if (!sc) throw new Error(`No script '${id}'`);
    if (patch.name) sc.name = patch.name.replace(/\s+/g, '');
    if (typeof patch.source === 'string') sc.source = patch.source;
    this.commit(`Edit script ${sc.name}`); this.emit('assets'); this.emit('inspector');
    return sc;
  }
  /** Declared params of a script (cached; describes in the worker on first use). */
  scriptParams(id) {
    const sc = this.script(id); if (!sc) return null;
    const info = this.scriptInfo[id];
    if (info && info.key === sc.source) return info;
    if (!info?.pending || info.pendingKey !== sc.source) {
      const pendingKey = sc.source;
      this.scriptInfo[id] = Object.assign({}, info || {}, { pending: true, pendingKey });
      this.scripts.describe(sc.source).then((r) => {
        this.scriptInfo[id] = { key: pendingKey, params: r.params, description: r.description, error: null };
        this.emit('script-info', id);
      }).catch((e) => {
        this.scriptInfo[id] = { key: pendingKey, params: info?.params || {}, description: '', error: e.message + (e.line ? ` (line ${e.line})` : '') };
        this.emit('script-info', id);
      });
    }
    return info || null;
  }
  /** Run a script without touching the project (used by test_script). */
  async testScript(source, params = {}, seed = 1) {
    const r = await this.scripts.run(source, params, seed);
    return { vertices: r.vertices, triangles: r.triangles, ms: Math.round(r.ms * 10) / 10, params: r.params, description: r.description, logs: r.logs,
      slots: Object.fromEntries(r.slots.filter((s) => s.indices.length).map((s) => [s.name, s.indices.length / 3])) };
  }
  scriptKey(pf) { const sc = this.script(pf.script); return sc ? JSON.stringify([sc.source, pf.script_params || {}, pf.params.seed]) : null; }
  scriptMesh(pf) {
    const sc = this.script(pf.script); if (!sc) return null;
    const key = this.scriptKey(pf);
    const c = (this.meshCache[pf.id] ||= {});
    if (c.key === key) return c.gpu;
    if (!c.busy && c.errorKey !== key) {
      c.busy = true;
      this.scripts.run(sc.source, pf.script_params || {}, pf.params.seed).then((r) => {
        c.busy = false;
        this.scriptInfo[sc.id] = { key: sc.source, params: r.params, description: r.description, error: null };
        const mesh = { positions: r.positions, normals: r.normals, uvs: r.uvs, slots: r.slots };
        if (c.gpu) this.renderer.deleteMesh(c.gpu);
        c.gpu = this.renderer.createMesh(mesh); c.raw = mesh; c.key = key; c.ms = r.ms; c.error = null; c.errorKey = null;
        r.logs.forEach((l) => this.log('info', `[${sc.name}] ${l}`));
        this.dirty = true; this.emit('mesh', pf.id);
      }).catch((e) => {
        c.busy = false; c.errorKey = key; c.error = e.message + (e.line ? ` (line ${e.line})` : '');
        this.log('error', `Script ${sc.name}: ${c.error}`); this.emit('mesh', pf.id);
      });
    }
    return c.gpu || null;
  }

  /** Prefab JSON for the Rust exporter; script prefabs carry their generated mesh. */
  exportPrefab(id) {
    const p = clone(this.prefab(id));
    if (p.params.kind === 'script') {
      const c = this.meshCache[id];
      if (!c || c.key !== this.scriptKey(this.prefab(id)) || !c.raw) throw new Error(`"${p.name}" is still generating (or its script has an error) — try again in a moment`);
      p.mesh = { positions: Array.from(c.raw.positions), normals: Array.from(c.raw.normals), uvs: Array.from(c.raw.uvs), slots: Object.fromEntries(c.raw.slots.map((s) => [s.name, Array.from(s.indices)])) };
    }
    return p;
  }

  deleteAsset(id) {
    const mi = this.materials.findIndex((m) => m.id === id);
    if (mi >= 0) {
      const m = this.materials[mi]; this.materials.splice(mi, 1);
      for (const p of this.prefabs) for (const k of Object.keys(p.materials)) if (p.materials[k] === id) delete p.materials[k];
      this.renderer.deleteMaterial(this.matCache[id]?.gpu); delete this.matCache[id];
      if (this.selection?.id === id) this.selection = null;
      this.commit(`Delete ${m.name}`); this.emit('assets'); this.emit('inspector'); return true;
    }
    const si = this.scriptAssets.findIndex((x) => x.id === id);
    if (si >= 0) {
      const sc = this.scriptAssets[si]; this.scriptAssets.splice(si, 1);
      if (this.selection?.id === id) this.selection = null;
      this.commit(`Delete script ${sc.name}`); this.emit('assets'); this.emit('inspector'); return true;
    }
    const pi = this.prefabs.findIndex((p) => p.id === id);
    if (pi >= 0) {
      const p = this.prefabs[pi]; this.prefabs.splice(pi, 1);
      const inst = this.objects.filter((o) => o.prefab === id);
      for (const o of inst) { o.type = 'empty'; delete o.prefab; }
      this.renderer.deleteMesh(this.meshCache[id]?.gpu); delete this.meshCache[id];
      if (this.selection?.id === id) this.selection = null;
      this.commit(`Delete ${p.name}`); this.emit('assets'); this.emit('scene'); this.emit('inspector'); return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- scene
  createObject(data = {}) {
    const o = Object.assign({ name: 'GameObject', type: 'empty', parent: null, active: true, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, clone(data));
    o.id = this.uid('obj');
    if (o.type === 'light') o.light ||= { color: [1, 0.96, 0.88], intensity: 1 };
    if (o.type === 'camera') o.camera ||= { fov: 55 };
    if (o.type === 'wind') o.wind ||= { main: 0.6, turbulence: 0.4 };
    this.objects.push(o);
    return o;
  }

  instantiate(prefabRef, opts = {}) {
    const p = this.resolveAsset(prefabRef, 'prefab'); if (!p) throw new Error(`No prefab '${prefabRef}'`);
    const parent = opts.parent ? this.resolveObject(opts.parent) : null;
    const o = this.createObject({
      name: this.uniqueName(opts.name || p.name, this.objects), type: 'plant', prefab: p.id, parent: parent ? parent.id : null,
      position: opts.position || [0, 0, 0], rotation: opts.rotation || [0, 0, 0], scale: opts.scale || [1, 1, 1],
    });
    if (!opts.noCommit) { this.commit(`Instantiate ${p.name}`); this.emit('scene'); }
    return o;
  }

  updateObject(id, patch) {
    const o = this.resolveObject(id); if (!o) throw new Error(`No object '${id}'`);
    for (const k of ['name', 'position', 'rotation', 'scale', 'active', 'light', 'camera', 'wind']) if (patch[k] !== undefined) o[k] = clone(patch[k]);
    if (patch.prefab) { const p = this.resolveAsset(patch.prefab, 'prefab'); if (!p) throw new Error(`No prefab '${patch.prefab}'`); o.prefab = p.id; o.type = 'plant'; }
    if (patch.parent !== undefined) this.setParent(o.id, patch.parent, true);
    this.commit(`Modify ${o.name}`); this.emit('scene'); this.emit('inspector');
    return o;
  }

  setParent(id, parentRef, noCommit) {
    const o = this.object(id); if (!o) return;
    const p = parentRef ? this.resolveObject(parentRef) : null;
    if (p && (p.id === o.id || this.descendants(o.id).some((d) => d.id === p.id))) return;
    o.parent = p ? p.id : null;
    if (!noCommit) { this.commit(`Parent ${o.name}`); this.emit('scene'); }
  }

  deleteObject(id) {
    const o = this.resolveObject(id); if (!o) return false;
    const kill = new Set([o.id, ...this.descendants(o.id).map((d) => d.id)]);
    this.project.scene.objects = this.objects.filter((x) => !kill.has(x.id));
    if (this.selection && kill.has(this.selection.id)) this.selection = null;
    this.commit(`Delete ${o.name}`); this.emit('scene'); this.emit('selection'); this.emit('inspector');
    return true;
  }

  duplicateObject(id) {
    const o = this.object(id); if (!o) return null;
    const map = {};
    const copy = (src, parent) => {
      const c = clone(src); c.id = this.uid('obj'); c.parent = parent; map[src.id] = c.id;
      if (parent === src.parent) c.name = this.uniqueName(src.name, this.objects);
      this.objects.push(c);
      this.children(src.id).filter((x) => !Object.values(map).includes(x.id)).forEach((ch) => copy(ch, c.id));
      return c;
    };
    const c = copy(o, o.parent);
    this.commit(`Duplicate ${o.name}`); this.emit('scene'); this.select('object', c.id);
    return c;
  }

  clearScene(keepSystem = true) {
    this.project.scene.objects = keepSystem ? this.objects.filter((o) => ['camera', 'light', 'wind'].includes(o.type)) : [];
    this.selection = null;
    this.commit('Clear Scene'); this.emit('scene'); this.emit('selection'); this.emit('inspector');
  }

  scatter(opts) {
    const refs = Array.isArray(opts.prefabs) ? opts.prefabs : [opts.prefabs || opts.prefab];
    const prefabs = refs.map((r) => this.resolveAsset(r, 'prefab')).filter(Boolean);
    if (!prefabs.length) throw new Error('scatter: no valid prefabs');
    const count = Math.max(1, Math.min(2000, opts.count | 0 || 20));
    const radius = opts.radius ?? 8, c = opts.center || [0, 0, 0];
    const smin = opts.scale_min ?? 0.8, smax = opts.scale_max ?? 1.2, minDist = opts.min_distance ?? 0;
    let s = (opts.seed ?? Math.floor(Math.random() * 99999)) + 1;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const group = this.createObject({ name: this.uniqueName(opts.name || `Scatter: ${prefabs.map((p) => p.name).join(', ')}`, this.objects), type: 'empty', position: c });
    const placed = [];
    for (let i = 0, tries = 0; i < count && tries < count * 30; tries++) {
      const a = rnd() * Math.PI * 2, r = opts.shape === 'square' ? 0 : Math.sqrt(rnd()) * radius;
      let x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (opts.shape === 'square') { x = (rnd() * 2 - 1) * radius; z = (rnd() * 2 - 1) * radius; }
      if (minDist > 0 && placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < minDist)) continue;
      placed.push([x, z]);
      const p = prefabs[Math.floor(rnd() * prefabs.length)];
      const sc = smin + (smax - smin) * rnd();
      this.instantiate(p.id, { name: `${p.name} (${i})`, parent: group.id, position: [x, 0, z], rotation: [0, opts.random_rotation === false ? 0 : rnd() * 360, 0], scale: [sc, sc, sc], noCommit: true });
      i++;
    }
    this.commit(`Scatter ${placed.length} plants`); this.emit('scene');
    this.log('info', `Scattered ${placed.length} instances into "${group.name}"`);
    return { group, count: placed.length };
  }

  // ---------------------------------------------------------------- caches
  meshFor(prefab) {
    if (prefab.params.kind === 'script') return this.scriptMesh(prefab);
    const key = JSON.stringify(prefab.params);
    let c = this.meshCache[prefab.id];
    if (c && c.key === key) return c.gpu;
    const t0 = performance.now();
    let md;
    try { md = W.generate_plant(key); } catch (e) { this.log('error', `Generate ${prefab.name}: ${e.message}`); return c?.gpu; }
    const mesh = { positions: md.positions, normals: md.normals, uvs: md.uvs, slots: [] };
    for (let i = 0; i < md.slot_count; i++) mesh.slots.push({ name: md.slot_name(i), indices: md.indices(i) });
    md.free();
    if (c) this.renderer.deleteMesh(c.gpu);
    c = this.meshCache[prefab.id] = { key, gpu: this.renderer.createMesh(mesh), ms: performance.now() - t0 };
    return c.gpu;
  }

  /** Returns current GPU material (possibly stale) and schedules a worker bake if needed. */
  gpuMat(id, cap = 0) {
    const m = this.material(id); if (!m) return undefined;
    const key = JSON.stringify(m);
    const c = (this.matCache[id] ||= { key: null, size: 0 });
    const live = performance.now() - (this.lastEdit[id] || 0) < 400;
    let want = live ? Math.min(128, m.size) : m.size;
    if (cap) want = Math.min(want, cap);
    const have = c.key === key ? c.size : 0;
    if (have < want && !c.busy) {
      c.busy = true;
      this.pool.run('bake', { json: key, size: want }).then((res) => {
        c.busy = false;
        const cur = this.material(id); if (!cur) return;
        this.renderer.deleteMaterial(c.gpu);
        c.gpu = this.renderer.createMaterial(res, JSON.parse(key));
        c.key = key; c.size = want; c.baked = res;
        this.dirty = true; this.emit('baked', id);
      }).catch((e) => { c.busy = false; c.key = key; c.size = want; this.log('error', `Bake ${m.name}: ${e.message}`); });
    }
    return c.gpu;
  }

  /** Build draw items for the scene. */
  sceneItems() {
    const items = [];
    for (const o of this.objects) {
      if (o.type !== 'plant' || !this.isActive(o)) continue;
      const pf = this.prefab(o.prefab); if (!pf) continue;
      const mesh = this.meshFor(pf); if (!mesh) continue;
      const materials = {};
      for (const [slot, mid] of Object.entries(pf.materials || {})) { const g = this.gpuMat(mid); if (g) materials[slot] = g; }
      items.push({ mesh, model: this.world(o), materials, pickId: items.length + 1, obj: o });
    }
    return items;
  }

  /** Render one pending thumbnail per call. */
  processThumbs() {
    if (!this.renderer) return false;
    for (const m of this.materials) {
      const key = JSON.stringify(m);
      if (this.thumbs[m.id]?.key === key) continue;
      const g = this.gpuMat(m.id, 256);
      const c = this.matCache[m.id];
      if (!g || c.key !== key) continue;
      const leafy = m.cutout > 0;
      const mesh = leafy ? this.previewMeshes.quad : this.previewMeshes.sphere;
      const url = this.renderer.thumbnail([{ mesh, model: M4.ident(), materials: { bark: g } }], mesh.bounds, 96, leafy ? { yaw: 0, pitch: 0, distMul: 1.9 } : { yaw: 0.5, pitch: 0.35, distMul: 2.6 });
      this.thumbs[m.id] = { key, url }; this.emit('thumb', m.id); return true;
    }
    for (const p of this.prefabs) {
      const mats = Object.values(p.materials).map((id) => this.material(id)).filter(Boolean);
      const key = JSON.stringify(p) + mats.map((m) => JSON.stringify(m)).join('') + (p.params.kind === 'script' ? this.scriptKey(p) : '');
      if (this.thumbs[p.id]?.key === key) continue;
      const mesh = this.meshFor(p);
      if (!mesh || (p.params.kind === 'script' && this.meshCache[p.id]?.key !== this.scriptKey(p))) continue;
      const materials = {}; let ready = true;
      for (const [slot, id] of Object.entries(p.materials)) {
        const m = this.material(id); if (!m) continue;
        const g = this.gpuMat(id, 256);
        if (!g || this.matCache[id].key !== JSON.stringify(m)) ready = false; else materials[slot] = g;
      }
      if (!ready) continue;
      const url = this.renderer.thumbnail([{ mesh, model: M4.ident(), materials }], mesh.bounds, 128, { yaw: 0.7, pitch: 0.18, distMul: 1.75 });
      this.thumbs[p.id] = { key, url }; this.emit('thumb', p.id); return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- export
  usedMaterialIds(prefabIds) {
    const ids = new Set();
    for (const pid of prefabIds) { const p = this.prefab(pid); if (p) Object.values(p.materials).forEach((m) => this.material(m) && ids.add(m)); }
    return [...ids];
  }

  /** target: 'scene' | 'selection' | prefab ref | object ref */
  exportPayload(target = 'scene', options = {}) {
    let objects = [];
    const sceneObjs = (list) => list.filter((o) => o.type === 'plant' && this.isActive(o) && this.prefab(o.prefab));
    let name = this.project.scene.name;
    if (target === 'scene') objects = sceneObjs(this.objects);
    else if (target === 'selection') {
      const s = this.selection;
      if (!s) throw new Error('Nothing selected');
      if (s.kind === 'object') { const o = this.object(s.id); name = o.name; objects = sceneObjs([o, ...this.descendants(o.id)]); }
      else if (s.kind === 'prefab') return this.exportPayload(s.id, options);
      else throw new Error('Select a scene object or prefab to export a model');
    } else if (target === 'prefabs') {
      return { name: 'Prefabs', payload: { objects: [], prefabs: this.prefabs.map((p) => this.exportPrefab(p.id)), materials: clone(this.materials), options: Object.assign({ name: 'Prefabs' }, options) }, prefabIds: this.prefabs.map((p) => p.id) };
    } else {
      const p = this.resolveAsset(target, 'prefab');
      if (p) {
        return { name: p.name, payload: { objects: [{ name: p.name, prefab: p.id }], prefabs: [this.exportPrefab(p.id)], materials: this.usedMaterialIds([p.id]).map((id) => clone(this.material(id))), options: Object.assign({ name: p.name }, options) }, prefabIds: [p.id] };
      }
      const o = this.resolveObject(target);
      if (!o) throw new Error(`Unknown export target '${target}'`);
      name = o.name; objects = sceneObjs([o, ...this.descendants(o.id)]);
    }
    if (!objects.length) throw new Error('No plants to export in that target');
    const prefabIds = [...new Set(objects.map((o) => o.prefab))];
    return {
      name,
      prefabIds,
      payload: {
        objects: objects.map((o) => ({ name: o.name, prefab: o.prefab, matrix: Array.from(this.world(o)) })),
        prefabs: prefabIds.map((id) => this.exportPrefab(id)),
        materials: this.usedMaterialIds(prefabIds).map((id) => clone(this.material(id))),
        options: Object.assign({ name }, options),
      },
    };
  }

  /** Wait until a script prefab's mesh is generated for its current source/params. */
  async ensureMesh(pf) {
    if (pf.params.kind !== 'script') return;
    for (let i = 0; i < 300; i++) {
      this.scriptMesh(pf);
      const c = this.meshCache[pf.id], key = this.scriptKey(pf);
      if (c?.key === key) return;
      if (c?.errorKey === key) throw new Error(`Script for "${pf.name}" failed: ${c.error}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`Timed out generating "${pf.name}"`);
  }

  async exportModel({ format = 'glb', target = 'scene', scale = 1, texture_size = 0 } = {}) {
    await Promise.all(this.prefabs.filter((p) => p.params.kind === 'script').map((p) => this.ensureMesh(p)));
    const { name, payload } = this.exportPayload(target, { scale, texture_size });
    const t0 = performance.now();
    this.emit('busy', `Exporting ${format.toUpperCase()}…`);
    try {
      const bytes = await this.pool.run('export_scene', { json: JSON.stringify(payload), format });
      const ext = { glb: 'glb', gltf: 'gltf.zip', obj: 'obj.zip', ply: 'ply', stl: 'stl' }[format] || format;
      const filename = `${slugify(name)}.${ext}`;
      this.log('info', `Exported ${filename} (${fmtBytes(bytes.length)}, ${payload.objects.length || payload.prefabs.length} objects) in ${Math.round(performance.now() - t0)} ms`);
      return { filename, bytes, mime: format === 'glb' ? 'model/gltf-binary' : 'application/octet-stream' };
    } finally { this.emit('busy', null); }
  }

  async exportMaterials({ format = 'generic', materials = 'used', size = 0 } = {}) {
    let ids;
    if (materials === 'all') ids = this.materials.map((m) => m.id);
    else if (materials === 'used') ids = this.usedMaterialIds([...new Set(this.objects.filter((o) => o.type === 'plant').map((o) => o.prefab))]);
    else if (Array.isArray(materials)) ids = materials.map((r) => this.resolveAsset(r, 'material')?.id).filter(Boolean);
    else ids = [this.resolveAsset(materials, 'material')?.id].filter(Boolean);
    if (!ids.length) throw new Error('No materials to export');
    const mats = ids.map((id) => clone(this.material(id)));
    this.emit('busy', `Baking ${mats.length} materials…`);
    const t0 = performance.now();
    try {
      const bytes = await this.pool.run('export_materials', { json: JSON.stringify(mats), format, size });
      const filename = `runeflora_materials_${format}.zip`;
      this.log('info', `Exported material pack ${filename} (${mats.length} materials, ${fmtBytes(bytes.length)}) in ${Math.round(performance.now() - t0)} ms`);
      return { filename, bytes, mime: 'application/zip' };
    } finally { this.emit('busy', null); }
  }
}

export function slugify(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'export'; }
export function fmtBytes(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? (n / 1024).toFixed(0) + ' KB' : n + ' B'; }
export function download(filename, bytes, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
