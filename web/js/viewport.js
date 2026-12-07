// Scene / Game view: Unity-style camera navigation, transform gizmos, icons, picking, drop-to-place.
import { M4, forwardFromEuler, norm } from './renderer.js';

const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const AXC = ['#e1563e', '#8bc34a', '#3d8ef5'];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export class Viewport {
  constructor(editor, wrap) {
    this.ed = editor; this.wrap = wrap;
    this.canvas = wrap.querySelector('#gl'); this.overlay = wrap.querySelector('#overlay');
    this.octx = this.overlay.getContext('2d');
    this.cam = { target: [0, 2, 1], yaw: 0.55, pitch: 0.3, dist: 24, fov: 60 };
    this.keys = new Set(); this.drag = null; this.hover = null; this.mouse = [0, 0];
    this.fps = 0; this._frames = 0; this._fpsT = performance.now(); this.lastT = performance.now();
    this.statsEl = wrap.querySelector('.stats');
    new ResizeObserver(() => this.resize()).observe(wrap);
    this.resize();
    this.bindInput();
    requestAnimationFrame((t) => this.loop(t));
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.wrap.clientWidth * dpr)), h = Math.max(1, Math.floor(this.wrap.clientHeight * dpr));
    for (const c of [this.canvas, this.overlay]) { c.width = w; c.height = h; }
    this.dpr = dpr; this.ed.dirty = true;
  }

  get isGame() { return this.ed.settings.view === 'game'; }

  eye() {
    const c = this.cam;
    const d = [Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch)];
    return add(c.target, mul(d, c.dist));
  }

  viewParams() {
    const aspect = this.canvas.width / this.canvas.height;
    if (this.isGame) {
      const camObj = this.ed.objects.find((o) => o.type === 'camera' && this.ed.isActive(o));
      if (camObj) {
        const p = this.ed.worldPos(camObj);
        let f = forwardFromEuler(camObj.rotation);
        if (this.ed.playing && camObj.orbit) f = f; // reserved
        return { eye: p, target: add(p, f), fov: camObj.camera?.fov || 55, aspect, near: 0.05, far: 800 };
      }
    }
    return { eye: this.eye(), target: this.cam.target, fov: this.cam.fov, aspect, near: Math.max(0.02, this.cam.dist * 0.002), far: 1000 };
  }

  lighting() {
    const L = this.ed.objects.find((o) => o.type === 'light' && this.ed.isActive(o));
    if (!L) return { dir: norm([0.4, 0.8, 0.3]), col: [1.2, 1.2, 1.2] };
    const f = forwardFromEuler(L.rotation);
    const k = (L.light?.intensity ?? 1) * 2.8, c = L.light?.color || [1, 1, 1];
    return { dir: norm(mul(f, -1)), col: [c[0] * k, c[1] * k, c[2] * k] };
  }

  /**
   * Current Wind Zone amplitude for this frame, driven by the zone's Main and
   * Turbulence (turbulence modulates the envelope with the wind clock).
   * Returns 0 whenever displacement must be exactly off: edit mode (not
   * playing), Play paused, or no active Wind Zone / Main = 0. The renderer
   * multiplies every sway term by this value, so 0 makes the vertex
   * deformation — and therefore shadow, pick and outline — the rest pose.
   */
  wind() {
    const ed = this.ed;
    if (!ed.playing || ed.paused) return 0;
    const w = ed.objects.find((o) => o.type === 'wind' && ed.isActive(o));
    return w ? (w.wind?.main ?? 0.5) * (1 + (w.wind?.turbulence ?? 0) * 0.5 * Math.sin(ed.time * 0.7)) : 0;
  }

  frameData(items) {
    const ed = this.ed, s = ed.settings, light = this.lighting();
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const it of items) {
      const b = it.mesh.bounds;
      for (let i = 0; i < 8; i++) {
        const p = M4.point(it.model, [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
        for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); }
      }
    }
    if (!items.length) { mn = [-5, 0, -5]; mx = [5, 5, 5]; }
    const center = mul(add(mn, mx), 0.5), radius = Math.min(120, Math.hypot(...sub(mx, mn)) / 2 + 1);
    return {
      view: this.viewParams(), items, time: ed.time, wind: this.wind(),
      lightDir: light.dir, lightCol: light.col, sceneCenter: center, sceneRadius: radius,
      game: this.isGame, grid: s.grid && !this.isGame, shadows: s.shadows, debug: this.isGame ? 0 : s.debug,
      fog: s.fog ? 0.006 : 0, width: this.canvas.width, height: this.canvas.height, bounds: { min: mn, max: mx },
    };
  }

  loop(t) {
    requestAnimationFrame((tt) => this.loop(tt));
    const ed = this.ed; if (!ed.renderer) return;
    const dt = Math.min(0.1, (t - this.lastT) / 1000); this.lastT = t;
    if (ed.playing && !ed.paused) { ed.time += dt; ed.dirty = true; }
    // A pause/resume toggle changes the wind gate in frameData(); force a
    // repaint so pausing immediately renders the zero-displacement rest pose
    // on the lit, shadow, pick and outline paths.
    if (ed.paused !== this._pauseState) { this._pauseState = ed.paused; ed.dirty = true; }
    if (this.fly(dt)) ed.dirty = true;
    if (ed.processThumbs()) ed.dirty = ed.dirty || false;
    if (!ed.dirty) return;
    ed.dirty = false;
    const items = ed.sceneItems();
    this.items = items;
    const frame = this.frameData(items);
    const sel = ed.selection?.kind === 'object' ? this.selectedItems(items) : [];
    frame.selected = this.isGame ? [] : sel;
    this.lastFrame = frame;
    this.camInfo = ed.renderer.render(frame);
    this.drawOverlay(frame);
    this._frames++;
    if (t - this._fpsT > 500) { this.fps = Math.round(this._frames * 1000 / (t - this._fpsT)); this._frames = 0; this._fpsT = t; }
    if (this.statsEl) {
      const show = ed.settings.stats;
      this.statsEl.style.display = show ? 'block' : 'none';
      if (show) {
        const tris = items.reduce((a, it) => a + it.mesh.tris, 0);
        this.statsEl.textContent = `Statistics\nFPS        ${this.fps}\nDraw calls ${ed.renderer.stats.draws}\nTris       ${fmtK(tris)}\nObjects    ${items.length}\nMaterials  ${Object.keys(ed.matCache).length}\nBake jobs  ${ed.pool.busy}`;
      }
    }
    if (ed.playing) this._frames;
  }

  selectedItems(items) {
    const id = this.ed.selection.id;
    const ids = new Set([id, ...this.ed.descendants(id).map((d) => d.id)]);
    return items.filter((it) => ids.has(it.obj.id));
  }

  // ---------------------------------------------------------------- projection helpers
  project(p) {
    if (!this.camInfo) return null;
    const vp = this.camInfo.vp;
    const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    if (w <= 0.001) return null;
    return [(x / w * 0.5 + 0.5) * this.canvas.width, (1 - (y / w * 0.5 + 0.5)) * this.canvas.height, w];
  }
  ray(px, py) {
    const inv = this.camInfo.inv;
    const nx = px / this.canvas.width * 2 - 1, ny = 1 - py / this.canvas.height * 2;
    const a = M4.point(inv, [nx, ny, -1]), b = M4.point(inv, [nx, ny, 1]);
    return { o: a, d: norm(sub(b, a)) };
  }
  groundHit(px, py, y = 0) {
    const r = this.ray(px, py); if (Math.abs(r.d[1]) < 1e-5) return null;
    const t = (y - r.o[1]) / r.d[1]; if (t < 0) return null;
    return add(r.o, mul(r.d, t));
  }

  // ---------------------------------------------------------------- overlay
  drawOverlay(frame) {
    const g = this.octx, W = this.overlay.width, H = this.overlay.height, d = this.dpr;
    g.clearRect(0, 0, W, H);
    if (this.isGame || !this.ed.settings.gizmos) { if (!this.isGame) this.drawOrientation(g, W, d); return; }
    // icons
    this.icons = [];
    for (const o of this.ed.objects) {
      if (!['camera', 'light', 'wind'].includes(o.type)) continue;
      const p = this.project(this.ed.worldPos(o)); if (!p) continue;
      this.icons.push({ id: o.id, x: p[0], y: p[1] });
      const sel = this.ed.selection?.id === o.id;
      g.save(); g.translate(p[0], p[1]); g.scale(d, d);
      g.strokeStyle = sel ? '#ffb347' : '#f0e6c8'; g.fillStyle = sel ? '#ffb347' : '#f0e6c8'; g.lineWidth = 1.6;
      if (o.type === 'light') {
        g.beginPath(); g.arc(0, 0, 5, 0, Math.PI * 2); g.fill();
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.beginPath(); g.moveTo(Math.cos(a) * 8, Math.sin(a) * 8); g.lineTo(Math.cos(a) * 12, Math.sin(a) * 12); g.stroke(); }
        const f = forwardFromEuler(o.rotation); const wp = this.ed.worldPos(o);
        const q = this.project(add(wp, mul(f, 2))); g.restore();
        if (q && sel) { g.strokeStyle = '#ffe08a'; g.setLineDash([4 * d, 4 * d]); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); g.setLineDash([]); }
        continue;
      } else if (o.type === 'camera') {
        g.fillRect(-9, -5, 12, 10); g.beginPath(); g.moveTo(3, -1); g.lineTo(9, -5); g.lineTo(9, 5); g.lineTo(3, 1); g.fill();
      } else {
        g.font = '16px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('≋', 0, 0);
        g.beginPath(); g.arc(0, 0, 11, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    }
    if (this.ed.selection?.kind === 'object') this.drawGizmo(g, d);
    this.drawOrientation(g, W, d);
  }

  gizmoInfo() {
    const o = this.ed.object(this.ed.selection?.id); if (!o) return null;
    const p = this.ed.worldPos(o); const c = this.project(p); if (!c) return null;
    const len = c[2] * 0.14 * (this.cam.fov / 60);
    const axes = AX.map((a, i) => { const e = this.project(add(p, mul(a, len))); return e ? { i, s: c, e } : null; });
    return { o, p, c, len, axes };
  }

  drawGizmo(g, d) {
    const gi = this.gizmoInfo(); if (!gi) return;
    const tool = this.ed.settings.tool; const hv = this.hover;
    g.lineWidth = 2.5 * d;
    if (tool === 'rotate') {
      for (let i = 0; i < 3; i++) {
        g.strokeStyle = hv?.axis === i ? '#ffe600' : AXC[i]; g.beginPath(); let first = true;
        for (let k = 0; k <= 48; k++) {
          const a = k / 48 * Math.PI * 2; const v = i === 0 ? [0, Math.cos(a), Math.sin(a)] : i === 1 ? [Math.cos(a), 0, Math.sin(a)] : [Math.cos(a), Math.sin(a), 0];
          const q = this.project(add(gi.p, mul(v, gi.len * 0.9))); if (!q) { first = true; continue; }
          first ? g.moveTo(q[0], q[1]) : g.lineTo(q[0], q[1]); first = false;
        }
        g.stroke();
      }
      return;
    }
    for (const a of gi.axes) {
      if (!a) continue;
      g.strokeStyle = g.fillStyle = hv?.axis === a.i ? '#ffe600' : AXC[a.i];
      g.beginPath(); g.moveTo(a.s[0], a.s[1]); g.lineTo(a.e[0], a.e[1]); g.stroke();
      const dx = a.e[0] - a.s[0], dy = a.e[1] - a.s[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      if (tool === 'scale') { const r = 5 * d; g.fillRect(a.e[0] - r, a.e[1] - r, r * 2, r * 2); }
      else { const h = 13 * d, w = 5 * d; g.beginPath(); g.moveTo(a.e[0] + ux * h, a.e[1] + uy * h); g.lineTo(a.e[0] - uy * w, a.e[1] + ux * w); g.lineTo(a.e[0] + uy * w, a.e[1] - ux * w); g.fill(); }
    }
    const r = 6 * d;
    g.fillStyle = hv?.axis === 3 ? '#ffe600' : tool === 'scale' ? '#cccccc' : 'rgba(255,255,255,0.55)';
    g.fillRect(gi.c[0] - r, gi.c[1] - r, r * 2, r * 2);
  }

  drawOrientation(g, W, d) {
    const size = 46 * d, cx = W - size - 14 * d, cy = size + 12 * d;
    const vp = this.viewParams(); const v = M4.lookAt(vp.eye, vp.target, [0, 1, 0]);
    this.orient = [];
    const list = [];
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) {
      const a = mul(AX[i], s);
      const x = v[0] * a[0] + v[4] * a[1] + v[8] * a[2], y = v[1] * a[0] + v[5] * a[1] + v[9] * a[2], z = v[2] * a[0] + v[6] * a[1] + v[10] * a[2];
      list.push({ i, s, x: cx + x * size * 0.6, y: cy - y * size * 0.6, z });
    }
    list.sort((a, b) => a.z - b.z);
    g.save();
    for (const e of list) {
      g.strokeStyle = e.s > 0 ? AXC[e.i] : '#888'; g.fillStyle = e.s > 0 ? AXC[e.i] : '#9a9a9a'; g.lineWidth = 2 * d;
      if (e.s > 0) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(e.x, e.y); g.stroke(); }
      g.beginPath(); g.arc(e.x, e.y, (e.s > 0 ? 7 : 5) * d, 0, Math.PI * 2); g.fill();
      if (e.s > 0) { g.fillStyle = '#111'; g.font = `bold ${9 * d}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('xyz'[e.i], e.x, e.y + 0.5); }
      this.orient.push(e);
    }
    g.fillStyle = '#cfcfcf'; g.beginPath(); g.arc(cx, cy, 5 * d, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ddd'; g.font = `${11 * d}px Inter, sans-serif`; g.textAlign = 'center';
    g.fillText('< Persp', cx, cy + size * 0.95);
    g.restore();
  }

  // ---------------------------------------------------------------- input
  bindInput() {
    const cv = this.canvas;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('mousedown', (e) => this.onDown(e));
    window.addEventListener('mousemove', (e) => this.onMove(e));
    window.addEventListener('mouseup', (e) => this.onUp(e));
    cv.addEventListener('wheel', (e) => { e.preventDefault(); if (this.isGame) return; this.cam.dist = Math.max(0.2, Math.min(800, this.cam.dist * Math.pow(1.0015, e.deltaY))); this.ed.dirty = true; }, { passive: false });
    cv.addEventListener('dblclick', () => this.frameSelected());
    window.addEventListener('keydown', (e) => { if (!isTyping(e)) this.keys.add(e.code); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    this.wrap.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/runeflora-prefab')) { e.preventDefault(); this.wrap.classList.add('drop'); } });
    this.wrap.addEventListener('dragleave', () => this.wrap.classList.remove('drop'));
    this.wrap.addEventListener('drop', (e) => {
      this.wrap.classList.remove('drop');
      const id = e.dataTransfer.getData('text/runeflora-prefab'); if (!id) return;
      e.preventDefault();
      const [x, y] = this.local(e); const hit = this.camInfo && this.groundHit(x, y) || [0, 0, 0];
      const o = this.ed.instantiate(id, { position: hit.map((v) => Math.round(v * 100) / 100) });
      this.ed.select('object', o.id);
    });
  }

  local(e) { const r = this.canvas.getBoundingClientRect(); return [(e.clientX - r.left) * this.dpr, (e.clientY - r.top) * this.dpr]; }

  hitGizmo(x, y) {
    if (this.isGame || !this.ed.settings.gizmos || this.ed.selection?.kind !== 'object') return null;
    const gi = this.gizmoInfo(); if (!gi) return null;
    const tool = this.ed.settings.tool, d = this.dpr;
    if (tool === 'rotate') {
      let best = null;
      for (let i = 0; i < 3; i++) for (let k = 0; k < 48; k++) {
        const a = k / 48 * Math.PI * 2; const v = i === 0 ? [0, Math.cos(a), Math.sin(a)] : i === 1 ? [Math.cos(a), 0, Math.sin(a)] : [Math.cos(a), Math.sin(a), 0];
        const q = this.project(add(gi.p, mul(v, gi.len * 0.9))); if (!q) continue;
        const dd = Math.hypot(q[0] - x, q[1] - y); if (dd < 9 * d && (!best || dd < best.dd)) best = { axis: i, dd };
      }
      return best ? { axis: best.axis, gi } : null;
    }
    if (Math.abs(x - gi.c[0]) < 8 * d && Math.abs(y - gi.c[1]) < 8 * d) return { axis: 3, gi };
    for (const a of gi.axes) {
      if (!a) continue;
      if (segDist(x, y, a.s, a.e) < 7 * d) return { axis: a.i, gi };
    }
    return null;
  }

  onDown(e) {
    if (!this.camInfo) return;
    const [x, y] = this.local(e); this.mouse = [x, y];
    const alt = e.altKey, tool = this.ed.settings.tool;
    if (e.button === 0 && !this.isGame) {
      const o = this.orient?.find((p) => Math.hypot(p.x - x, p.y - y) < 9 * this.dpr);
      if (o) { this.snapView(o.i, o.s); return; }
    }
    if (e.button === 0 && !alt && tool !== 'hand') {
      const h = this.hitGizmo(x, y);
      if (h) {
        const o = h.gi.o;
        this.drag = { mode: 'gizmo', axis: h.axis, start: [x, y], o, pos0: [...o.position], rot0: [...o.rotation], scale0: [...o.scale], wpos0: h.gi.p, gi: h.gi, ground0: this.groundHit(x, y, h.gi.p[1]) };
        return;
      }
    }
    let mode = null;
    if (e.button === 2) mode = 'look';
    else if (e.button === 1 || (e.button === 0 && tool === 'hand' && !alt)) mode = 'pan';
    else if (e.button === 0 && alt) mode = 'orbit';
    else if (e.button === 0) mode = 'click';
    if (this.isGame && mode !== 'click') return;
    this.drag = { mode, start: [x, y], last: [x, y], moved: false };
    if (mode === 'look') this.canvas.style.cursor = 'none';
  }

  onMove(e) {
    if (!this.camInfo) return;
    const [x, y] = this.local(e);
    const dr = this.drag;
    if (!dr) {
      if (e.target === this.canvas) {
        const h = this.hitGizmo(x, y); const ha = h ? h.axis : null;
        if ((this.hover?.axis ?? null) !== ha) { this.hover = h ? { axis: ha } : null; this.ed.dirty = true; }
      }
      return;
    }
    const dx = (x - (dr.last || dr.start)[0]) / this.dpr, dy = (y - (dr.last || dr.start)[1]) / this.dpr;
    dr.last = [x, y];
    if (Math.hypot(x - dr.start[0], y - dr.start[1]) > 3 * this.dpr) dr.moved = true;
    const c = this.cam;
    if (dr.mode === 'orbit') { c.yaw -= dx * 0.008; c.pitch = clamp(c.pitch + dy * 0.008, -1.55, 1.55); }
    else if (dr.mode === 'look') {
      const eye = this.eye(); c.yaw -= dx * 0.005; c.pitch = clamp(c.pitch + dy * 0.005, -1.55, 1.55);
      const dir = [Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch)];
      c.target = sub(eye, mul(dir, c.dist));
    } else if (dr.mode === 'pan') {
      const s = c.dist * 0.0018 * (c.fov / 60);
      const right = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)];
      const fwd = [Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch)];
      const up = cross(fwd, right);
      c.target = add(c.target, add(mul(right, -dx * s), mul(up, -dy * s)));
    } else if (dr.mode === 'gizmo') this.gizmoDrag(dr, x, y);
    this.ed.dirty = true;
  }

  gizmoDrag(dr, x, y) {
    const o = dr.o, tool = this.ed.settings.tool, gi = dr.gi;
    const parentInv = o.parent ? M4.invert(this.ed.world(this.ed.object(o.parent))) : null;
    const toLocalDir = (v) => parentInv ? [parentInv[0] * v[0] + parentInv[4] * v[1] + parentInv[8] * v[2], parentInv[1] * v[0] + parentInv[5] * v[1] + parentInv[9] * v[2], parentInv[2] * v[0] + parentInv[6] * v[1] + parentInv[10] * v[2]] : v;
    const mdx = x - dr.start[0], mdy = y - dr.start[1];
    const snap = (v, s) => (this.keys.has('ControlLeft') || this.keys.has('ControlRight') ? Math.round(v / s) * s : v);
    if (tool === 'rotate') {
      const ang = Math.atan2(y - gi.c[1], x - gi.c[0]) - Math.atan2(dr.start[1] - gi.c[1], dr.start[0] - gi.c[0]);
      const view = sub(this.camInfo.eye, gi.p); const sign = dot(view, AX[dr.axis]) > 0 ? -1 : 1;
      const r = [...dr.rot0]; r[dr.axis] = round2(snap(dr.rot0[dr.axis] + sign * ang * 180 / Math.PI, 15)); o.rotation = r;
    } else if (tool === 'scale') {
      if (dr.axis === 3) { const f = Math.max(0.01, 1 + (mdx - mdy) / (120 * this.dpr)); o.scale = dr.scale0.map((s) => round2(s * f)); }
      else {
        const a = gi.axes[dr.axis]; const sx = a.e[0] - a.s[0], sy = a.e[1] - a.s[1]; const l2 = sx * sx + sy * sy || 1;
        const t = (mdx * sx + mdy * sy) / l2; const s = [...dr.scale0]; s[dr.axis] = round2(Math.max(0.01, dr.scale0[dr.axis] * (1 + t))); o.scale = s;
      }
    } else {
      let wdelta;
      if (dr.axis === 3) {
        const h = this.groundHit(x, y, dr.wpos0[1]); if (!h || !dr.ground0) return;
        wdelta = sub(h, dr.ground0);
      } else {
        const a = gi.axes[dr.axis]; const sx = a.e[0] - a.s[0], sy = a.e[1] - a.s[1]; const l2 = sx * sx + sy * sy || 1;
        const t = (mdx * sx + mdy * sy) / l2 * gi.len; wdelta = mul(AX[dr.axis], t);
      }
      const ld = toLocalDir(wdelta);
      o.position = dr.pos0.map((p, i) => round3(snap(p + ld[i], 0.25)));
    }
    this.ed.emit('transform', o.id);
  }

  onUp(e) {
    const dr = this.drag; if (!dr) return; this.drag = null; this.canvas.style.cursor = '';
    if (dr.mode === 'gizmo') { this.ed.commit(`${{ move: 'Move', rotate: 'Rotate', scale: 'Scale' }[this.ed.settings.tool] || 'Transform'} ${dr.o.name}`); this.ed.emit('inspector'); return; }
    if (dr.mode === 'click' && !dr.moved && e.target === this.canvas) {
      const [x, y] = dr.start;
      const ic = !this.isGame && this.icons?.find((i) => Math.hypot(i.x - x, i.y - y) < 14 * this.dpr);
      if (ic) { this.ed.select('object', ic.id); return; }
      const id = this.ed.renderer.pick(this.lastFrame, x, y);
      const it = id && this.items[id - 1];
      if (it) {
        // Unity: first click selects the top-level prefab root; clicking again selects the child.
        let target = it.obj; const sel = this.ed.selection?.id;
        let root = target; while (root.parent) { const p = this.ed.object(root.parent); if (!p || p.type !== 'empty' || p.id === sel) break; root = p; }
        if (root !== target && sel !== root.id && !this.ed.descendants(root.id).some((d) => d.id === sel)) target = root;
        this.ed.select('object', target.id);
      } else this.ed.select(null);
    }
  }

  fly(dt) {
    if (this.drag?.mode !== 'look' || this.isGame) return false;
    const k = this.keys; const c = this.cam;
    const sp = (k.has('ShiftLeft') ? 3 : 1) * Math.max(2, c.dist * 0.6) * dt;
    const fwd = [-Math.sin(c.yaw) * Math.cos(c.pitch), -Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch)];
    const right = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)];
    let mv = [0, 0, 0];
    if (k.has('KeyW')) mv = add(mv, fwd); if (k.has('KeyS')) mv = sub(mv, fwd);
    if (k.has('KeyD')) mv = add(mv, right); if (k.has('KeyA')) mv = sub(mv, right);
    if (k.has('KeyE')) mv[1] += 1; if (k.has('KeyQ')) mv[1] -= 1;
    if (!mv[0] && !mv[1] && !mv[2]) return false;
    c.target = add(c.target, mul(mv, sp)); return true;
  }

  snapView(i, s) {
    const c = this.cam;
    if (i === 1) { c.pitch = s > 0 ? 1.55 : -1.55; }
    else { c.pitch = 0; c.yaw = i === 0 ? (s > 0 ? Math.PI / 2 : -Math.PI / 2) : (s > 0 ? 0 : Math.PI); }
    this.ed.dirty = true;
  }

  frameSelected() {
    const s = this.ed.selection; let b = null;
    const items = this.items || [];
    const pick = s?.kind === 'object' ? this.selectedItems(items) : items;
    if (s?.kind === 'object' && !pick.length) { const o = this.ed.object(s.id); if (o) { this.cam.target = this.ed.worldPos(o); this.cam.dist = 6; this.ed.dirty = true; } return; }
    if (pick.length) b = this.frameData(pick).bounds;
    if (!b) return;
    this.cam.target = mul(add(b.min, b.max), 0.5);
    this.cam.dist = Math.max(1, Math.hypot(...sub(b.max, b.min)) * 0.9);
    this.ed.dirty = true;
  }

  frameAll() { const keep = this.ed.selection; this.ed.selection = null; this.frameSelected(); this.ed.selection = keep; }

  capture(width = 0) {
    this.ed.dirty = true; this.loopOnce();
    if (!width || width >= this.canvas.width) return this.canvas.toDataURL('image/png');
    const h = Math.round(this.canvas.height * width / this.canvas.width);
    const c = document.createElement('canvas'); c.width = width; c.height = h;
    c.getContext('2d').drawImage(this.canvas, 0, 0, width, h);
    return c.toDataURL('image/png');
  }
  loopOnce() {
    const ed = this.ed; const items = ed.sceneItems(); this.items = items;
    const frame = this.frameData(items); frame.selected = []; this.lastFrame = frame;
    this.camInfo = ed.renderer.render(frame); this.drawOverlay(frame); ed.dirty = true;
  }
}

function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function round2(v) { return Math.round(v * 100) / 100; }
function round3(v) { return Math.round(v * 1000) / 1000; }
function fmtK(n) { return n > 1e6 ? (n / 1e6).toFixed(2) + 'M' : n > 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n); }
function segDist(px, py, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1], wx = px - a[0], wy = py - a[1];
  const l2 = vx * vx + vy * vy; const t = l2 ? clamp((wx * vx + wy * vy) / l2, 0, 1) : 0;
  return Math.hypot(wx - vx * t, wy - vy * t);
}
export function isTyping(e) { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
