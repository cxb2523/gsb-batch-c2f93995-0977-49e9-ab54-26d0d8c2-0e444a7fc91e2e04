// Unity-style editor chrome: menus, toolbar, Hierarchy, Inspector, Project, Console, MCP panel, dialogs.
import { clone, download, fmtBytes } from './editor.js';
import { isTyping } from './viewport.js';
import { SCRIPT_API_DOC } from './examples.js';

// ---------------------------------------------------------------- tiny DOM helper
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list' && k !== 'type') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const svg = (d, extra = '') => `<svg class="i" viewBox="0 0 24 24" ${extra}>${d}</svg>`;
export const ICON = {
  hand: svg('<path d="M7 11V6a1.5 1.5 0 0 1 3 0v4m0-1V4.5a1.5 1.5 0 0 1 3 0V10m0-4a1.5 1.5 0 0 1 3 0v5m0-3a1.5 1.5 0 0 1 3 0v6a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L4 14.5a1.6 1.6 0 0 1 2.6-1.8L7 13"/>'),
  move: svg('<path d="M12 3v18M3 12h18M12 3l-3 3m3-3 3 3M12 21l-3-3m3 3 3-3M3 12l3-3m-3 3 3 3M21 12l-3-3m3 3-3 3"/>'),
  rotate: svg('<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/>'),
  scale: svg('<path d="M4 20h7v-7H4zM11 13l9-9m0 0h-6m6 0v6"/>'),
  play: svg('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),
  pause: svg('<path d="M7 4h3v16H7zM14 4h3v16h-3z" fill="currentColor"/>'),
  step: svg('<path d="M5 4l10 8-10 8z" fill="currentColor"/><path d="M18 4v16" />'),
  cube: svg('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>'),
  prefab: svg('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill="#4a8ad8" stroke="#9cc6ff"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" stroke="#cfe3ff"/>'),
  camera: svg('<path d="M3 7h12v10H3zM15 10l6-3v10l-6-3"/>'),
  light: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>'),
  wind: svg('<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>'),
  folder: svg('<path d="M3 6h7l2 2h9v11H3z" fill="#c8a85a" stroke="#8a7232"/>'),
  folderOpen: svg('<path d="M3 6h7l2 2h9v3H3z" fill="#c8a85a" stroke="#8a7232"/><path d="M3 11h18l-2 8H3z" fill="#dcc07a" stroke="#8a7232"/>'),
  scene: svg('<path d="M4 4h16v16H4z"/><path d="M4 15l5-5 4 4 3-3 4 4"/>'),
  material: svg('<circle cx="12" cy="12" r="8" fill="#888"/><circle cx="9.5" cy="9.5" r="2.5" fill="#ddd" stroke="none"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  kebab: svg('<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>'),
  dice: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.2" fill="currentColor"/><circle cx="15" cy="15" r="1.2" fill="currentColor"/><circle cx="15" cy="9" r="1.2" fill="currentColor"/><circle cx="9" cy="15" r="1.2" fill="currentColor"/>'),
  export: svg('<path d="M12 3v12m0-12-4 4m4-4 4 4M4 15v5h16v-5"/>'),
  grid: svg('<path d="M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2"/>'),
  shadow: svg('<circle cx="10" cy="10" r="6"/><path d="M8 20h12" />'),
  fog: svg('<path d="M3 9h18M5 13h14M3 17h18"/>'),
  ai: svg('<path d="M12 2l2.5 6.5L21 11l-6.5 2.5L12 20l-2.5-6.5L3 11l6.5-2.5z"/>'),
  console: svg('<path d="M4 5h16v14H4z"/><path d="M7 9l3 3-3 3M12 15h5"/>'),
  script: svg('<path d="M5 3h10l4 4v14H5z" fill="#3d4f6b" stroke="#8fb0e0"/><path d="M9 11l-2 2 2 2M15 11l2 2-2 2" stroke="#cfe3ff"/>'),
  info: '<span style="color:#ccc">ⓘ</span>', warn: '<span style="color:#f4bc02">⚠</span>', error: '<span style="color:#ff534a">⛔</span>',
};
const TYPE_ICON = { camera: ICON.camera, light: ICON.light, wind: ICON.wind, empty: ICON.cube, plant: ICON.prefab };
const KIND_LABEL = { script: 'Script', tree: 'Tree', conifer: 'Conifer', palm: 'Palm', bush: 'Bush', grass: 'Grass', fern: 'Fern', flower: 'Flower', cactus: 'Cactus', mushroom: 'Mushroom' };
export const KIND_SLOTS = {
  tree: ['bark', 'leaf'], conifer: ['bark', 'leaf'], palm: ['bark', 'leaf'], bush: ['bark', 'leaf'], fern: ['bark', 'leaf'],
  script: ['bark', 'leaf', 'petal', 'detail'], grass: ['leaf'], flower: ['bark', 'leaf', 'petal', 'detail'], cactus: ['bark', 'petal', 'detail'], mushroom: ['bark', 'petal', 'detail'],
};
const SLOT_LABEL = { bark: 'Bark / Stem', leaf: 'Leaves', petal: 'Petals / Cap', detail: 'Detail (Center / Gills)' };
const RANGES = {
  scale: [1, 48, 1], stretch: [0.05, 8, 0.05], octaves: [1, 8, 1, true], seed: [0, 9999, 1, true], contrast: [0, 6, 0.05], threshold: [0, 1, 0.01],
  height: [-2, 2, 0.05], roughness: [-1, 1, 0.01], emission: [0, 8, 0.05], opacity: [0, 1, 0.01], count: [0, 96, 1, true],
};
const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const unhex = (s) => [1, 3, 5].map((i) => Math.round(parseInt(s.slice(i, i + 2), 16) / 255 * 1000) / 1000);

export class UI {
  constructor(editor, viewportFactory) {
    this.ed = editor; this.makeViewport = viewportFactory;
    this.projectFolder = 'all'; this.projectSearch = ''; this.hierSearch = ''; this.collapsed = new Set(); this.foldState = {};
    this.consoleFilter = { info: true, warn: true, error: true, mcp: true }; this.collapse = false; this.bottomTab = 'project';
    this.previewMap = 'albedo'; this.tile = 78;
  }

  init() {
    this.buildMenubar(); this.buildToolbar(); this.buildHierarchy(); this.buildView(); this.buildInspector(); this.buildBottom(); this.buildSplitters(); this.bindKeys();
    const ed = this.ed;
    ed.on('scene', () => this.renderHierarchy());
    ed.on('selection', () => { this.renderHierarchy(); this.renderProjectGrid(); });
    ed.on('assets', () => { this.renderProjectGrid(); });
    ed.on('inspector', () => this.renderInspector());
    ed.on('transform', (id) => this.syncTransform(id));
    ed.on('console', () => { this.renderConsole(); this.renderStatus(); });
    ed.on('history', () => this.renderStatus());
    ed.on('thumb', (id) => this.updateThumb(id));
    ed.on('mesh', (id) => this.refreshMeshInfo(id));
    ed.on('script-info', (id) => {
      const t = ed.selectionTarget(); const s = ed.selection;
      const pf = s?.kind === 'prefab' ? t : s?.kind === 'object' && t?.prefab ? ed.prefab(t.prefab) : null;
      if ((s?.kind === 'script' && s.id === id) || pf?.script === id) this.renderInspector();
      if (this.onScriptInfo) this.onScriptInfo(id);
    });
    ed.on('baked', (id) => { if (ed.selection?.id === id) this.drawMapPreview(); });
    ed.on('busy', (msg) => { this.busy = msg; this.renderStatus(); });
    ed.on('mcp', () => { if (this.bottomTab === 'mcp') this.renderMCPActivity(); this.pulseMCP(); });
    this.renderHierarchy(); this.renderInspector(); this.renderProjectGrid(); this.renderConsole(); this.renderStatus();
  }

  // ================================================================ menus
  openMenu(items, x, y, parentMenu) {
    if (!parentMenu) this.closeMenus();
    const root = document.getElementById('menu-root');
    const m = h('div', { class: 'menu' });
    for (const it of items) {
      if (it === '-') { m.append(h('div', { class: 'sep' })); continue; }
      if (it.header) { m.append(h('div', { class: 'hdr' }, it.header)); continue; }
      const row = h('div', { class: 'it' + (it.disabled ? ' dis' : '') + (it.sub ? ' sub' : '') }, it.checked ? h('span', { class: 'chk' }, '✓') : null, h('span', {}, it.label), it.key ? h('span', { class: 'k' }, it.key) : null);
      if (it.sub) row.addEventListener('mouseenter', () => { m.querySelectorAll(':scope ~ .menu').forEach((e) => e.remove()); [...root.children].slice([...root.children].indexOf(m) + 1).forEach((e) => e.remove()); const r = row.getBoundingClientRect(); this.openMenu(it.sub, r.right - 2, r.top - 4, m); });
      else row.addEventListener('mouseenter', () => [...root.children].slice([...root.children].indexOf(m) + 1).forEach((e) => e.remove()));
      if (!it.disabled && it.action) row.addEventListener('click', (e) => { e.stopPropagation(); this.closeMenus(); try { const r = it.action(); if (r?.catch) r.catch((err) => this.ed.log('error', err.message)); } catch (err) { this.ed.log('error', err.message); } });
      m.append(row);
    }
    root.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, innerWidth - r.width - 4) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 4) + 'px';
    if (!parentMenu) setTimeout(() => window.addEventListener('mousedown', this._closer = (e) => { if (!e.target.closest('.menu')) this.closeMenus(); }), 0);
    return m;
  }
  closeMenus() {
    document.getElementById('menu-root').innerHTML = '';
    if (this._closer) window.removeEventListener('mousedown', this._closer);
    document.querySelectorAll('#menubar .mi.open').forEach((e) => e.classList.remove('open'));
  }

  createPlantMenu(cb) {
    return this.ed.prefabs.map((p) => ({ label: p.name, action: () => cb(p) }));
  }

  menus() {
    const ed = this.ed, vp = () => this.vp;
    const sel = () => ed.selection;
    return {
      File: () => [
        { label: 'New Project (Empty)', action: () => { if (confirm('Start a new empty project? The current project is replaced (save it first with Save Project As…).')) ed.newProject(); } },
        { label: 'New Scene', action: () => { ed.project.scene = ed.defaultScene(false); ed.selection = null; ed.commit('New Scene'); ['scene', 'selection', 'inspector'].forEach((e) => ed.emit(e)); } },
        { label: 'Load Sample Garden (imports Starter Pack)', action: () => ed.importStarterPack({ sampleScene: true }) },
        '-',
        { label: 'Open Project…', key: 'Ctrl+O', action: () => this.openFile('.json', (txt) => { ed.loadProject(JSON.parse(txt)); ed.log('info', 'Project opened.'); }) },
        { label: 'Save', key: 'Ctrl+S', action: () => this.saveLocal() },
        { label: 'Save Project As…', key: 'Ctrl+Shift+S', action: () => this.saveProjectFile() },
        '-',
        { label: 'Export…', key: 'Ctrl+E', action: () => this.exportDialog() },
        { label: 'Quick Export', sub: [
          { label: 'Scene → GLB', action: () => this.quickExport('glb', 'scene') },
          { label: 'Scene → OBJ (zip)', action: () => this.quickExport('obj', 'scene') },
          { label: 'Selection → GLB', disabled: !sel(), action: () => this.quickExport('glb', 'selection') },
          { label: 'Materials → Unity URP pack', action: () => this.quickMat('unity') },
          { label: 'Materials → Godot pack', action: () => this.quickMat('godot') },
          { label: 'Materials → Generic PBR pack', action: () => this.quickMat('generic') },
        ] },
        '-',
        { label: 'Import Starter Pack', action: () => ed.importStarterPack() },
      ],
      Edit: () => [
        { label: `Undo ${ed.undoStack[ed.undoIndex]?.label || ''}`, key: 'Ctrl+Z', disabled: ed.undoIndex <= 0, action: () => ed.undo() },
        { label: 'Redo', key: 'Ctrl+Y', disabled: ed.undoIndex >= ed.undoStack.length - 1, action: () => ed.redo() },
        '-',
        { label: 'Duplicate', key: 'Ctrl+D', disabled: !sel(), action: () => this.duplicateSel() },
        { label: 'Delete', key: 'Del', disabled: !sel(), action: () => this.deleteSel() },
        { label: 'Rename', key: 'F2', disabled: sel()?.kind !== 'object', action: () => this.startRename(sel().id) },
        '-',
        { label: 'Frame Selected', key: 'F', action: () => vp().frameSelected() },
        { label: 'Frame All', key: 'Shift+F', action: () => vp().frameAll() },
        '-',
        { label: 'Play', key: 'Ctrl+P', checked: ed.playing, action: () => this.togglePlay() },
      ],
      Assets: () => [
        { label: 'Create', sub: [
          { label: 'Rune Material', action: () => this.newMaterial() },
          { label: 'Plant Script', action: () => { const sc = this.ed.createScript({}); this.pingAsset(sc.id); this.scriptEditor(sc.id); } },
          { label: 'Plant Prefab', sub: this.ed.schema.plant_kinds.map((k) => ({ label: KIND_LABEL[k], action: () => this.newPrefab(k) })) },
        ] },
        { label: 'Import Starter Pack', action: () => this.ed.importStarterPack() },
        { label: 'Import Rune Recipe / Pack JSON…', action: () => this.importRecipe() },
        '-',
        { label: 'Duplicate Selected Asset', disabled: !['prefab', 'material'].includes(sel()?.kind), action: () => this.duplicateSel() },
        { label: 'Export Selected Material…', disabled: sel()?.kind !== 'material', action: () => this.exportDialog() },
      ],
      GameObject: () => [
        { label: 'Create Empty', action: () => { const o = ed.createObject({ name: ed.uniqueName('GameObject', ed.objects), position: this.vp.cam.target.map((v) => Math.round(v * 100) / 100) }); ed.commit('Create Empty'); ed.emit('scene'); ed.select('object', o.id); } },
        { label: 'Vegetation', sub: this.createPlantMenu((p) => this.placePrefab(p.id)) },
        { label: 'Scatter Vegetation…', action: () => this.scatterDialog() },
        '-',
        { label: 'Light', sub: [{ label: 'Directional Light', action: () => this.createSystem('light', 'Directional Light', { rotation: [50, -30, 0] }) }] },
        { label: 'Camera', action: () => this.createSystem('camera', 'Camera', { position: this.vp.eye() }) },
        { label: 'Wind Zone', action: () => this.createSystem('wind', 'Wind Zone', {}) },
        '-',
        { label: 'Align With View', key: 'Ctrl+Shift+F', disabled: sel()?.kind !== 'object', action: () => this.alignWithView() },
        { label: 'Clear Scene', action: () => ed.clearScene(true) },
      ],
      Window: () => [
        { label: 'Scene', checked: ed.settings.view === 'scene', action: () => this.setView('scene') },
        { label: 'Game', checked: ed.settings.view === 'game', action: () => this.setView('game') },
        { label: 'Project', action: () => this.setBottomTab('project') },
        { label: 'Console', action: () => this.setBottomTab('console') },
        { label: 'AI Assistant (MCP)', action: () => this.setBottomTab('mcp') },
        '-',
        { label: 'Statistics Overlay', checked: ed.settings.stats, action: () => { ed.settings.stats = !ed.settings.stats; ed.dirty = true; } },
      ],
      Help: () => [
        { label: 'Controls & Shortcuts', action: () => this.helpDialog() },
        { label: 'MCP / AI Guide', action: () => this.setBottomTab('mcp') },
        '-',
        { label: 'About RuneFlora', action: () => this.aboutDialog() },
      ],
    };
  }

  buildMenubar() {
    const bar = document.getElementById('menubar');
    const menus = this.menus();
    for (const name of Object.keys(menus)) {
      const mi = h('div', { class: 'mi' }, name);
      const open = () => { this.closeMenus(); mi.classList.add('open'); const r = mi.getBoundingClientRect(); this.openMenu(menus[name](), r.left, r.bottom); mi.classList.add('open'); };
      mi.addEventListener('mousedown', (e) => { e.stopPropagation(); if (mi.classList.contains('open')) this.closeMenus(); else open(); });
      mi.addEventListener('mouseenter', () => { if (document.querySelector('#menubar .mi.open') && !mi.classList.contains('open')) open(); });
      bar.append(mi);
    }
    this.mcpDot = h('span', { class: 'mcp-dot', title: 'MCP tools' });
    bar.append(h('div', { class: 'brand' }, this.mcpDot, h('span', {}, 'MCP'), h('span', {}, '·'), h('b', {}, 'ᚱ RuneFlora'), h('span', {}, 'Rust/WASM')));
  }

  // ================================================================ toolbar
  buildToolbar() {
    const tb = document.getElementById('toolbar'); const ed = this.ed;
    const toolBtn = (tool, icon, key) => h('button', { class: 'tbtn' + (ed.settings.tool === tool ? ' on' : ''), title: `${tool[0].toUpperCase() + tool.slice(1)} Tool (${key})`, 'data-tool': tool, html: icon, onclick: () => this.setTool(tool) });
    this.toolGroup = h('div', { class: 'tgroup' }, toolBtn('hand', ICON.hand, 'Q'), toolBtn('move', ICON.move, 'W'), toolBtn('rotate', ICON.rotate, 'E'), toolBtn('scale', ICON.scale, 'R'));
    const pivot = h('div', { class: 'tgroup' }, h('button', { class: 'tbtn', title: 'Pivot (tool handle position)' }, 'Pivot'), h('button', { class: 'tbtn', title: 'Global handle rotation' }, 'Global'));
    this.playBtn = h('button', { class: 'tbtn play', title: 'Play (Ctrl+P) — animates wind', html: ICON.play, onclick: () => this.togglePlay() });
    this.pauseBtn = h('button', { class: 'tbtn', title: 'Pause', html: ICON.pause, onclick: () => { ed.paused = !ed.paused; this.pauseBtn.classList.toggle('on', ed.paused); ed.dirty = true; } });
    const stepBtn = h('button', { class: 'tbtn', title: 'Step', html: ICON.step, onclick: () => { ed.time += 1 / 30; ed.dirty = true; } });
    const center = h('div', { class: 'tgroup tcenter' }, this.playBtn, this.pauseBtn, stepBtn);
    const right = h('div', { class: 'right' },
      h('button', { class: 'btn', title: 'Scatter vegetation', onclick: () => this.scatterDialog() }, 'Scatter…'),
      h('button', { class: 'btn primary', html: ICON.export + ' Export', onclick: () => this.exportDialog() }),
      h('span', { class: 'dd', onclick: (e) => this.openMenu(['Default', 'Tall', '2 by 3'].map((l) => ({ label: l, checked: l === 'Default', action: () => {} })), e.clientX, e.clientY + 10) }, 'Layout ', h('span', { class: 'car' }, '▾')));
    tb.style.position = 'relative';
    tb.append(this.toolGroup, pivot, center, right);
  }
  setTool(t) { this.ed.settings.tool = t; this.toolGroup.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t)); this.ed.dirty = true; }
  togglePlay() {
    const ed = this.ed; ed.playing = !ed.playing; ed.paused = false; this.pauseBtn.classList.remove('on');
    this.playBtn.classList.toggle('on', ed.playing); document.getElementById('app').classList.toggle('play-tint', ed.playing);
    if (ed.playing) this.setView('game'); else { ed.time = 0; this.setView('scene'); }
    ed.dirty = true;
  }

  // ================================================================ hierarchy
  buildHierarchy() {
    const p = document.getElementById('p-hierarchy');
    const plus = h('span', { class: 'dd', title: 'Create', onclick: (e) => this.openMenu(this.menus().GameObject(), e.clientX, e.clientY + 10) }, '+', h('span', { class: 'car' }, '▾'));
    const search = h('input', { class: 'search', placeholder: 'All', oninput: (e) => { this.hierSearch = e.target.value.toLowerCase(); this.renderHierarchy(); } });
    this.hierBody = h('div', { class: 'body tree' });
    this.hierBody.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/runeflora-object')) e.preventDefault(); });
    this.hierBody.addEventListener('drop', (e) => { const id = e.dataTransfer.getData('text/runeflora-object'); if (id && e.target === this.hierBody) { e.preventDefault(); this.ed.setParent(id, null); } });
    this.hierBody.addEventListener('mousedown', (e) => { if (e.target === this.hierBody) this.ed.select(null); });
    p.append(h('div', { class: 'tabs' }, h('div', { class: 'tab on', html: '☰ Hierarchy' }), h('div', { class: 'spacer' }), h('div', { class: 'kebab', html: ICON.kebab })), h('div', { class: 'ptool' }, plus, search), this.hierBody);
  }

  renderHierarchy() {
    const ed = this.ed, body = this.hierBody; if (!body) return;
    const scroll = body.scrollTop; body.innerHTML = '';
    const sceneRow = h('div', { class: 'row scene' }, h('span', { class: 'arrow' }, '▼'), h('span', { html: ICON.scene }), h('span', { class: 'name' }, ed.project.scene.name), h('span', { class: 'pf-arrow', html: ICON.kebab }));
    sceneRow.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/runeflora-object')) { e.preventDefault(); } });
    sceneRow.addEventListener('drop', (e) => { const id = e.dataTransfer.getData('text/runeflora-object'); if (id) { e.preventDefault(); ed.setParent(id, null); } });
    body.append(sceneRow);
    const q = this.hierSearch;
    const walk = (parent, depth) => {
      for (const o of ed.children(parent)) {
        const kids = ed.children(o.id);
        if (q && !o.name.toLowerCase().includes(q)) { walk(o.id, depth); continue; }
        const open = !this.collapsed.has(o.id);
        const sel = ed.selection?.kind === 'object' && ed.selection.id === o.id;
        const row = h('div', {
          class: 'row' + (sel ? ' sel' : '') + (o.type === 'plant' ? ' prefab' : '') + (ed.isActive(o) ? '' : ' inactive'),
          style: { paddingLeft: (8 + (q ? 0 : depth) * 14) + 'px' }, draggable: true, 'data-id': o.id,
        },
        h('span', { class: 'arrow', onclick: (e) => { e.stopPropagation(); open ? this.collapsed.add(o.id) : this.collapsed.delete(o.id); this.renderHierarchy(); } }, kids.length && !q ? (open ? '▼' : '▶') : ''),
        h('span', { html: TYPE_ICON[o.type] || ICON.cube }),
        h('span', { class: 'name' }, o.name),
        o.type === 'plant' ? h('span', { class: 'pf-arrow' }, '›') : null);
        row.addEventListener('mousedown', (e) => { if (e.button === 0) ed.select('object', o.id); });
        row.addEventListener('dblclick', () => this.vp.frameSelected());
        row.addEventListener('contextmenu', (e) => { e.preventDefault(); ed.select('object', o.id); this.objectContext(o, e.clientX, e.clientY); });
        row.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/runeflora-object', o.id); e.dataTransfer.effectAllowed = 'move'; });
        row.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/runeflora-object') || e.dataTransfer.types.includes('text/runeflora-prefab')) { e.preventDefault(); row.classList.add('drop-into'); } });
        row.addEventListener('dragleave', () => row.classList.remove('drop-into'));
        row.addEventListener('drop', (e) => {
          row.classList.remove('drop-into'); e.preventDefault(); e.stopPropagation();
          const id = e.dataTransfer.getData('text/runeflora-object');
          if (id) { ed.setParent(id, o.id); return; }
          const pf = e.dataTransfer.getData('text/runeflora-prefab');
          if (pf) { const n = ed.instantiate(pf, { parent: o.id }); ed.select('object', n.id); }
        });
        body.append(row);
        if (open || q) walk(o.id, depth + 1);
      }
    };
    walk(null, 1);
    body.scrollTop = scroll;
  }

  objectContext(o, x, y) {
    const ed = this.ed;
    const items = [
      { label: 'Rename', key: 'F2', action: () => this.startRename(o.id) },
      { label: 'Duplicate', key: 'Ctrl+D', action: () => ed.duplicateObject(o.id) },
      { label: 'Delete', key: 'Del', action: () => ed.deleteObject(o.id) },
      '-',
      { label: 'Create Empty Child', action: () => { const c = ed.createObject({ name: 'GameObject', parent: o.id }); ed.commit('Create Empty Child'); ed.emit('scene'); ed.select('object', c.id); } },
      { label: 'Add Vegetation Child', sub: this.createPlantMenu((p) => { const c = ed.instantiate(p.id, { parent: o.id }); ed.select('object', c.id); }) },
      { label: 'Scatter Around This…', action: () => this.scatterDialog(o) },
      '-',
      { label: o.active ? 'Deactivate' : 'Activate', action: () => ed.updateObject(o.id, { active: !o.active }) },
      { label: 'Frame', key: 'F', action: () => this.vp.frameSelected() },
      { label: 'Export Model…', action: () => this.exportDialog() },
    ];
    if (o.type === 'plant') items.splice(4, 0, '-', { label: 'Prefab', sub: [
      { label: 'Select Asset', action: () => this.pingAsset(o.prefab) },
      { label: 'Unpack (make unique copy)', action: () => this.unpackPrefab(o) },
    ] });
    this.openMenu(items, x, y);
  }

  startRename(id) {
    const row = this.hierBody.querySelector(`[data-id="${id}"]`); const o = this.ed.object(id); if (!row || !o) return;
    const nm = row.querySelector('.name');
    const inp = h('input', { class: 'rename', value: o.name });
    nm.replaceWith(inp); inp.focus(); inp.select();
    const done = (ok) => { if (ok && inp.value.trim() && inp.value !== o.name) this.ed.updateObject(id, { name: inp.value.trim() }); else this.renderHierarchy(); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); e.stopPropagation(); });
    inp.addEventListener('blur', () => done(true));
  }

  unpackPrefab(o) {
    const ed = this.ed; const p = ed.prefab(o.prefab); if (!p) return;
    const c = ed.createPrefab({ name: `${p.name} Variant`, kind: p.params.kind, params: p.params, materials: p.materials });
    ed.updateObject(o.id, { prefab: c.id });
    ed.log('info', `Unpacked "${o.name}" into new prefab "${c.name}"`);
  }

  // ================================================================ scene / game view
  buildView() {
    const p = document.getElementById('p-view'); const ed = this.ed;
    this.sceneTab = h('div', { class: 'tab on', html: '# Scene', onclick: () => this.setView('scene') });
    this.gameTab = h('div', { class: 'tab', html: '◉ Game', onclick: () => this.setView('game') });
    const tog = (key, icon, title) => { const b = h('span', { class: 'dd' + (ed.settings[key] ? ' on' : ''), title, html: icon, onclick: () => { ed.settings[key] = !ed.settings[key]; b.classList.toggle('on', ed.settings[key]); ed.dirty = true; } }); return b; };
    const drawMode = h('span', { class: 'dd', onclick: (e) => this.openMenu([
      { header: 'Shading Mode' },
      ...['Shaded', 'Albedo', 'Normals'].map((l, i) => ({ label: l, checked: ed.settings.debug === i, action: () => { ed.settings.debug = i; drawMode.firstChild.textContent = l + ' '; ed.dirty = true; } })),
    ], e.clientX, e.clientY + 10) }, 'Shaded ', h('span', { class: 'car' }, '▾'));
    this.sceneTools = h('div', { class: 'ptool' }, drawMode, h('span', { class: 'dd' }, '2D'), tog('shadows', ICON.shadow, 'Shadows'), tog('fog', ICON.fog, 'Fog'), tog('grid', ICON.grid, 'Grid'),
      h('div', { class: 'grow' }), tog('gizmos', 'Gizmos', 'Gizmos'), tog('stats', 'Stats', 'Statistics overlay'),
      h('span', { class: 'dd', title: 'Frame all (Shift+F)', onclick: () => this.vp.frameAll() }, 'Frame All'));
    this.gameTools = h('div', { class: 'ptool', style: { display: 'none' } }, h('span', { class: 'dd' }, 'Display 1 ', h('span', { class: 'car' }, '▾')), h('span', { class: 'dd' }, 'Free Aspect ', h('span', { class: 'car' }, '▾')),
      h('span', { class: 'dd' }, 'Scale ● 1x'), h('div', { class: 'grow' }), tog('shadows', ICON.shadow, 'Shadows'), tog('stats', 'Stats', 'Statistics overlay'),
      h('span', { class: 'dd', title: 'Snap Main Camera to the Scene view', onclick: () => this.cameraToView() }, 'Align Camera To Scene View'));
    this.viewWrap = h('div', { id: 'viewwrap' }, h('canvas', { id: 'gl' }), h('canvas', { id: 'overlay' }), h('div', { class: 'stats', style: { display: 'none' } }), h('div', { class: 'vlabel' }, 'RMB: look + WASD fly · Alt+LMB: orbit · MMB: pan · Wheel: zoom · F: frame'));
    p.append(h('div', { class: 'tabs' }, this.sceneTab, this.gameTab, h('div', { class: 'spacer' }), h('div', { class: 'kebab', html: ICON.kebab })), this.sceneTools, this.gameTools, this.viewWrap);
    this.vp = this.makeViewport(this.viewWrap);
  }
  setView(v) {
    this.ed.settings.view = v;
    this.sceneTab.classList.toggle('on', v === 'scene'); this.gameTab.classList.toggle('on', v === 'game');
    this.sceneTools.style.display = v === 'scene' ? '' : 'none'; this.gameTools.style.display = v === 'game' ? '' : 'none';
    this.viewWrap.querySelector('.vlabel').style.display = v === 'scene' ? '' : 'none';
    this.ed.dirty = true;
  }
  cameraToView() {
    const cam = this.ed.objects.find((o) => o.type === 'camera'); if (!cam) return;
    this.alignObjectToView(cam);
  }
  alignWithView() { const o = this.ed.object(this.ed.selection?.id); if (o) this.alignObjectToView(o); }
  alignObjectToView(o) {
    const c = this.vp.cam; const eye = this.vp.eye();
    o.position = eye.map((v) => Math.round(v * 100) / 100);
    o.rotation = [Math.round(c.pitch * 180 / Math.PI * 10) / 10, Math.round(((c.yaw * 180 / Math.PI) + 180) % 360 * 10) / 10, 0];
    this.ed.commit(`Align ${o.name} With View`); this.ed.emit('inspector'); this.ed.emit('scene');
  }
  placePrefab(id) {
    const vp = this.vp; const w = vp.canvas.width, ht = vp.canvas.height;
    const hit = vp.camInfo && vp.groundHit(w / 2, ht / 2);
    const pos = hit && Math.hypot(hit[0] - vp.cam.target[0], hit[2] - vp.cam.target[2]) < 60 ? hit : [vp.cam.target[0], 0, vp.cam.target[2]];
    const o = this.ed.instantiate(id, { position: pos.map((v) => Math.round(v * 100) / 100) }); this.ed.select('object', o.id);
  }
  createSystem(type, name, extra) {
    const o = this.ed.createObject(Object.assign({ name: this.ed.uniqueName(name, this.ed.objects), type }, extra));
    this.ed.commit(`Create ${name}`); this.ed.emit('scene'); this.ed.select('object', o.id);
  }

  // ================================================================ inspector
  buildInspector() {
    const p = document.getElementById('p-inspector');
    this.lockBtn = h('div', { class: 'kebab', title: 'Lock', html: '🔓' });
    this.inspBody = h('div', { class: 'body insp' });
    p.append(h('div', { class: 'tabs' }, h('div', { class: 'tab on', html: 'ⓘ Inspector' }), h('div', { class: 'tab', onclick: () => this.setBottomTab('mcp') }, '✦ AI'), h('div', { class: 'spacer' }), this.lockBtn, h('div', { class: 'kebab', html: ICON.kebab })), this.inspBody);
  }

  comp(key, title, opts, ...body) {
    const closed = this.foldState[key] ?? !!opts.closed;
    const c = h('div', { class: 'comp' + (closed ? ' closed' : '') + (opts.disabled ? ' disabled' : '') });
    const head = h('div', { class: 'comp-h' },
      h('span', { class: 'fold' }, closed ? '▶' : '▼'),
      opts.check !== undefined ? h('input', { type: 'checkbox', checked: opts.check, onclick: (e) => e.stopPropagation(), onchange: (e) => opts.onCheck(e.target.checked) }) : null,
      opts.icon ? h('span', { class: 'runeic', html: opts.icon }) : null,
      h('span', { class: 'title' }, title, opts.tag ? h('span', { class: 'tag' }, '  ' + opts.tag) : null),
      ...(opts.extra || []),
      opts.menu ? h('span', { class: 'icn', html: ICON.kebab, onclick: (e) => { e.stopPropagation(); this.openMenu(opts.menu(), e.clientX, e.clientY + 8); } }) : null);
    head.addEventListener('click', () => { const now = !c.classList.contains('closed'); c.classList.toggle('closed', now); head.querySelector('.fold').textContent = now ? '▶' : '▼'; this.foldState[key] = now; });
    c.append(head, h('div', { class: 'comp-b' }, ...body));
    return c;
  }

  row(label, control, tip, dragCfg) {
    const lab = h('label', { title: tip || label, class: dragCfg ? 'drag' : '' }, label);
    if (dragCfg) this.dragLabel(lab, dragCfg);
    return h('div', { class: 'f' }, lab, h('div', { class: 'c' }, control));
  }

  dragLabel(el, { get, set, step = 0.01, min = -Infinity, max = Infinity, int, commit }) {
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return; e.preventDefault();
      const x0 = e.clientX, v0 = get(); let moved = false;
      const mv = (ev) => { moved = true; let v = v0 + (ev.clientX - x0) * step * (ev.shiftKey ? 0.1 : 1) * (int ? 0.2 : 1) * (Math.abs(v0) > 10 ? Math.abs(v0) * 0.02 / step * step : 1); v = Math.max(min, Math.min(max, v)); set(int ? Math.round(v) : Math.round(v * 1000) / 1000); };
      const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); if (moved) commit?.(); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
  }

  numberInput(value, { min, max, step = 0.01, int, onInput, onCommit, cls = '' }) {
    const inp = h('input', { class: 'inp ' + cls, type: 'text', value: fmtNum(value, int) });
    const read = () => { let v = parseFloat(inp.value); if (Number.isNaN(v)) return null; if (min !== undefined) v = Math.max(min, v); if (max !== undefined) v = Math.min(max, v); return int ? Math.round(v) : v; };
    inp.addEventListener('input', () => { const v = read(); if (v !== null) onInput?.(v); });
    inp.addEventListener('change', () => { const v = read(); if (v !== null) { inp.value = fmtNum(v, int); onInput?.(v); onCommit?.(v); } });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); e.stopPropagation(); });
    inp.setValue = (v) => { if (document.activeElement !== inp) inp.value = fmtNum(v, int); };
    return inp;
  }

  sliderField(label, value, { min, max, step, int, tip, onInput, onCommit }) {
    const range = h('input', { type: 'range', min, max, step: step || 0.01, value });
    const num = this.numberInput(value, { min, max, step, int, cls: 'num', onInput: (v) => { range.value = v; onInput(v); }, onCommit });
    range.addEventListener('input', () => { const v = int ? Math.round(+range.value) : +range.value; num.setValue(v); onInput(v); });
    range.addEventListener('change', () => onCommit?.());
    const set = (v) => { range.value = v; num.setValue(v); onInput(v); };
    return this.row(label, [range, num], tip, { get: () => +range.value, set, step: (step || 0.01) * (int ? 5 : 1), min, max, int, commit: onCommit });
  }

  vec3Field(label, arr, { onInput, onCommit, step = 0.1 }) {
    const box = h('div', { class: 'vec' }); const inputs = [];
    ['X', 'Y', 'Z'].forEach((ax, i) => {
      const b = h('b', {}, ax);
      const inp = this.numberInput(arr[i], { onInput: (v) => { arr[i] = v; onInput(); }, onCommit });
      this.dragLabel(b, { get: () => arr[i], set: (v) => { arr[i] = v; inp.setValue(v); onInput(); }, step, commit: onCommit });
      inputs.push(inp); box.append(h('div', { class: 'ax' }, b, inp));
    });
    const r = this.row(label, box); r.inputs = inputs; return r;
  }

  colorField(label, arr, { onInput, onCommit }) {
    const inp = h('input', { type: 'color', value: hex(arr) });
    inp.addEventListener('input', () => { const c = unhex(inp.value); arr[0] = c[0]; arr[1] = c[1]; arr[2] = c[2]; onInput(); });
    inp.addEventListener('change', () => onCommit());
    return this.row(label, inp);
  }

  selectField(label, value, options, onChange, tip) {
    const s = h('select', { class: 'inp' }, ...options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: String(v) === String(value) }, l); }));
    s.addEventListener('change', () => onChange(s.value));
    return this.row(label, s, tip);
  }

  checkField(label, value, onChange) { return this.row(label, h('input', { type: 'checkbox', checked: !!value, onchange: (e) => onChange(e.target.checked) })); }

  materialField(label, matId, onPick) {
    const m = this.ed.material(matId);
    const thumb = m && this.ed.thumbs[m.id]?.url;
    const f = h('div', { class: 'objfield', title: m ? `${m.name} (click to select)` : 'None (Rune Material)' },
      thumb ? h('img', { src: thumb, 'data-thumb': m.id }) : h('span', { class: 'sw', style: { background: '#555' } }),
      h('span', { class: 'nm' }, m ? `${m.name} (Rune Material)` : 'None (Rune Material)'),
      h('span', { class: 'pick', title: 'Pick material', html: '◉', onclick: (e) => { e.stopPropagation(); this.materialPicker(matId, onPick); } }));
    f.addEventListener('click', () => m && this.pingAsset(m.id));
    f.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/runeflora-material')) e.preventDefault(); });
    f.addEventListener('drop', (e) => { const id = e.dataTransfer.getData('text/runeflora-material'); if (id) { e.preventDefault(); onPick(id); } });
    return this.row(label, f);
  }

  renderInspector() {
    const ed = this.ed, body = this.inspBody; if (!body) return;
    const scroll = body.scrollTop; body.innerHTML = '';
    const s = ed.selection, t = ed.selectionTarget();
    if (!t) {
      body.append(h('div', { class: 'empty-insp' }, h('p', {}, 'Nothing selected.'), h('p', {}, 'Select a GameObject in the Hierarchy, or a Prefab / Rune Material in the Project window.'),
        h('p', {}, h('button', { class: 'btn', onclick: () => this.scatterDialog() }, 'Scatter Vegetation…'), ' ', h('button', { class: 'btn', onclick: () => this.newMaterial() }, 'New Rune Material'))));
      return;
    }
    if (s.kind === 'object') this.inspectObject(t);
    else if (s.kind === 'prefab') this.inspectPrefab(t);
    else if (s.kind === 'script') this.inspectScript(t);
    else this.inspectMaterial(t);
    body.scrollTop = scroll;
  }

  inspectObject(o) {
    const ed = this.ed, body = this.inspBody;
    const name = h('input', { class: 'inp', value: o.name, onchange: (e) => ed.updateObject(o.id, { name: e.target.value }), onkeydown: (e) => e.stopPropagation() });
    body.append(h('div', { class: 'ihead' },
      h('div', { class: 'big', html: TYPE_ICON[o.type] || ICON.cube }),
      h('div', { class: 'col' },
        h('div', { class: 'line' }, h('input', { type: 'checkbox', checked: o.active, title: 'Active', onchange: (e) => ed.updateObject(o.id, { active: e.target.checked }) }), name, h('label', { class: 'sub' }, h('input', { type: 'checkbox' }), 'Static')),
        h('div', { class: 'sub' }, h('span', {}, 'Tag ', h('span', { class: 'dd' }, 'Untagged ▾')), h('span', {}, 'Layer ', h('span', { class: 'dd' }, 'Default ▾'))))));
    const pf = o.type === 'plant' && ed.prefab(o.prefab);
    if (pf) {
      const count = ed.objects.filter((x) => x.prefab === pf.id).length;
      body.append(h('div', { class: 'prefab-bar' }, h('span', { html: ICON.prefab }), h('span', {}, 'Prefab'), h('b', {}, pf.name), h('span', { class: 'grow' }),
        h('span', { class: 'muted' }, `${count} instance${count > 1 ? 's' : ''}`), h('button', { class: 'btn small', onclick: () => this.pingAsset(pf.id) }, 'Select'), h('button', { class: 'btn small', title: 'Make this instance a unique prefab copy', onclick: () => this.unpackPrefab(o) }, 'Unpack')));
    }
    // Transform
    const live = () => { ed.dirty = true; };
    const commit = () => ed.commit(`Transform ${o.name}`);
    this.tf = {
      p: this.vec3Field('Position', o.position, { onInput: live, onCommit: commit, step: 0.05 }),
      r: this.vec3Field('Rotation', o.rotation, { onInput: live, onCommit: commit, step: 1 }),
      s: this.vec3Field('Scale', o.scale, { onInput: live, onCommit: commit, step: 0.01 }),
      id: o.id,
    };
    body.append(this.comp('transform', 'Transform', { icon: '⤧', menu: () => [{ label: 'Reset', action: () => ed.updateObject(o.id, { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }) }, { label: 'Align With View', action: () => this.alignObjectToView(o) }] }, this.tf.p, this.tf.r, this.tf.s));

    const objCommit = (label) => () => ed.commit(label);
    if (o.type === 'camera') {
      o.camera ||= { fov: 55 };
      body.append(this.comp('camera', 'Camera', { icon: '🎥' },
        this.sliderField('Field of View', o.camera.fov, { min: 10, max: 120, step: 1, onInput: (v) => { o.camera.fov = v; live(); }, onCommit: objCommit('Camera FOV') }),
        h('div', { class: 'f' }, h('label'), h('div', { class: 'c' }, h('button', { class: 'btn', onclick: () => this.alignObjectToView(o) }, 'Align With Scene View'), h('button', { class: 'btn', onclick: () => this.setView('game') }, 'Preview')))));
    }
    if (o.type === 'light') {
      o.light ||= { color: [1, 1, 1], intensity: 1 };
      body.append(this.comp('light', 'Light', { icon: '☀' },
        this.selectField('Type', 'Directional', ['Directional'], () => {}),
        this.colorField('Color', o.light.color, { onInput: live, onCommit: objCommit('Light Color') }),
        this.sliderField('Intensity', o.light.intensity, { min: 0, max: 3, step: 0.01, onInput: (v) => { o.light.intensity = v; live(); }, onCommit: objCommit('Light Intensity') }),
        this.selectField('Shadow Type', ed.settings.shadows ? 'Soft' : 'None', ['Soft', 'None'], (v) => { ed.settings.shadows = v !== 'None'; live(); }),
        h('div', { class: 'f note' }, 'Rotate the light (E) to change the sun direction.')));
    }
    if (o.type === 'wind') {
      o.wind ||= { main: 0.6, turbulence: 0.4 };
      body.append(this.comp('wind', 'Wind Zone', { icon: '≋' },
        this.selectField('Mode', 'Directional', ['Directional'], () => {}),
        this.sliderField('Main', o.wind.main, { min: 0, max: 3, step: 0.01, onInput: (v) => { o.wind.main = v; live(); }, onCommit: objCommit('Wind Main') }),
        this.sliderField('Turbulence', o.wind.turbulence, { min: 0, max: 2, step: 0.01, onInput: (v) => { o.wind.turbulence = v; live(); }, onCommit: objCommit('Wind Turbulence') }),
        h('div', { class: 'f note' }, 'Press Play to animate wind sway on all vegetation.')));
    }
    if (pf) {
      body.append(this.plantGenerator(pf, true), this.meshRenderer(pf), this.meshInfo(pf));
    }
    body.append(h('div', { class: 'addcomp' }, h('button', { class: 'btn', onclick: (e) => this.openMenu([
      { header: 'Add Component' },
      { label: 'Plant Generator (from Prefab)', sub: this.createPlantMenu((p) => ed.updateObject(o.id, { prefab: p.id })) },
      { label: 'Light', disabled: true }, { label: 'Wind Zone', disabled: true },
    ], e.clientX, e.clientY) }, 'Add Component')));
  }

  syncTransform(id) {
    const tf = this.tf; const o = this.ed.object(id); if (!tf || tf.id !== id || !o) return;
    tf.p.inputs.forEach((inp, i) => inp.setValue(o.position[i]));
    tf.r.inputs.forEach((inp, i) => inp.setValue(o.rotation[i]));
    tf.s.inputs.forEach((inp, i) => inp.setValue(o.scale[i]));
  }

  plantGenerator(pf, fromObject) {
    const ed = this.ed; const P = pf.params; const kind = P.kind;
    const live = () => ed.touch(pf.id);
    const commit = () => { ed.commit(`Edit ${pf.name}`); this.refreshThumbLater(); };
    const kinds = h('div', { class: 'kindgrid' }, ...[...ed.schema.plant_kinds, 'script'].map((k) => h('button', {
      class: 'btn' + (k === kind ? ' on' : ''), title: k === 'script' ? 'Custom procedural Plant Script (JavaScript)' : '',
      onclick: () => {
        if (k === kind) return;
        if (k === 'script') {
          const sc = ed.scriptAssets[0] || ed.createScript({});
          pf.params.kind = 'script'; pf.script = sc.id; pf.script_params = {};
          ed.commit('Change kind → script'); ed.emit('inspector'); ed.emit('assets'); return;
        }
        const tpl = ed.presets.prefabs.find((x) => x.params.kind === k);
        pf.params = Object.assign(clone(tpl ? tpl.params : {}), { kind: k, seed: P.seed });
        if (tpl) for (const [slot, id] of Object.entries(tpl.materials)) if (!pf.materials[slot] || !KIND_SLOTS[k].includes(slot) || !ed.material(pf.materials[slot])) if (ed.material(id)) pf.materials[slot] = id;
        ed.commit(`Change kind → ${k}`); ed.emit('inspector'); ed.emit('assets');
      },
    }, KIND_LABEL[k])));
    const fields = [];
    if (kind === 'script') fields.push(...this.scriptFields(pf, live, commit));
    else for (const f of ed.schema.plant_fields) {
      if (!(f.kinds.includes('*') || f.kinds.includes(kind))) continue;
      const int = f.type === 'int';
      const row = this.sliderField(f.label, P[f.key] ?? 0, { min: f.min, max: f.max, step: f.step, int, tip: f.tip, onInput: (v) => { P[f.key] = v; live(); }, onCommit: commit });
      if (f.key === 'seed') row.querySelector('.c').append(h('button', { class: 'btn small', title: 'Randomize seed', html: ICON.dice, onclick: () => { P.seed = Math.floor(Math.random() * 99999); commit(); ed.emit('inspector'); } }));
      fields.push(row);
    }
    const count = ed.objects.filter((x) => x.prefab === pf.id).length;
    return this.comp('plantgen', 'Plant Generator', { icon: '🌿', tag: kind === 'script' ? `(${ed.script(pf.script)?.name || 'missing script'}.js)` : '(Built-in)', menu: () => [
      { label: 'Randomize Seed', action: () => { P.seed = Math.floor(Math.random() * 99999); commit(); ed.emit('inspector'); } },
      { label: 'Reset To Kind Defaults', action: () => { const tpl = ed.presets.prefabs.find((x) => x.params.kind === kind); if (tpl) { pf.params = clone(tpl.params); commit(); ed.emit('inspector'); } } },
      { label: 'Copy Params JSON', action: () => navigator.clipboard?.writeText(JSON.stringify(P, null, 2)) },
    ] },
    fromObject ? h('div', { class: 'f note' }, `Edits apply to prefab "${pf.name}" (${count} instance${count === 1 ? '' : 's'}).`) : null,
    this.row('Kind', kinds), ...fields);
  }

  scriptFields(pf, live, commit) {
    const ed = this.ed; const sc = ed.script(pf.script);
    const rows = [];
    const sel = h('select', { class: 'inp' }, ...ed.scriptAssets.map((x) => h('option', { value: x.id, selected: x.id === pf.script }, x.name + '.js')));
    sel.addEventListener('change', () => { pf.script = sel.value; pf.script_params = {}; ed.commit('Assign script'); ed.emit('inspector'); });
    rows.push(this.row('Script', [sel, h('button', { class: 'btn small', onclick: () => sc && this.scriptEditor(sc.id) }, 'Edit'), h('button', { class: 'btn small', title: 'Select script asset', onclick: () => sc && this.pingAsset(sc.id) }, '◎')]));
    if (!sc) { rows.push(h('div', { class: 'f note', style: { color: 'var(--err)' } }, 'Script asset missing.')); return rows; }
    const info = ed.scriptParams(sc.id);
    if (info?.description) rows.push(h('div', { class: 'f note' }, info.description));
    const err = ed.meshCache[pf.id]?.error || info?.error;
    if (err) rows.push(h('div', { class: 'f note', style: { color: 'var(--err)' } }, '⛔ ' + err));
    const P = pf.params; pf.script_params ||= {};
    const seed = this.sliderField('Seed', P.seed, { min: 0, max: 99999, step: 1, int: true, onInput: (v) => { P.seed = v; live(); }, onCommit: commit });
    seed.querySelector('.c').append(h('button', { class: 'btn small', title: 'Randomize seed', html: ICON.dice, onclick: () => { P.seed = Math.floor(Math.random() * 99999); commit(); ed.emit('inspector'); } }));
    rows.push(seed);
    if (!info) { rows.push(h('div', { class: 'f note' }, 'Reading script parameters…')); return rows; }
    for (const [key, d] of Object.entries(info.params || {})) {
      const v = pf.script_params[key] ?? d.value;
      if (typeof d.value === 'boolean') { rows.push(this.checkField(d.label, v, (nv) => { pf.script_params[key] = nv; commit(); })); continue; }
      const int = Number.isInteger(d.step ?? 1) && Number.isInteger(d.value);
      rows.push(this.sliderField(d.label, v, { min: d.min ?? 0, max: d.max ?? Math.max(1, d.value * 4), step: d.step ?? 0.01, int, tip: d.tip, onInput: (nv) => { pf.script_params[key] = nv; live(); }, onCommit: commit }));
    }
    return rows;
  }

  meshRenderer(pf) {
    const ed = this.ed; const slots = KIND_SLOTS[pf.params.kind] || ['bark', 'leaf'];
    return this.comp('meshrenderer', 'Mesh Renderer', { icon: '▦' },
      h('div', { class: 'f note' }, 'Materials'),
      ...slots.map((slot) => this.materialField(SLOT_LABEL[slot], pf.materials[slot], (id) => { if (id) pf.materials[slot] = id; else delete pf.materials[slot]; ed.commit(`Assign ${slot} material`); ed.emit('inspector'); ed.emit('assets'); })),
      this.selectField('Cast Shadows', 'On', ['On', 'Off', 'Two Sided'], () => {}), this.checkField('Receive Shadows', true, () => {}));
  }

  meshInfo(pf) {
    const g = this.ed.meshFor(pf);
    const c = this.ed.meshCache[pf.id];
    const isScript = pf.params.kind === 'script';
    const el = this.comp('meshinfo', 'Mesh Filter', { icon: '◭', closed: false },
      this.row('Mesh', h('span', {}, `${pf.name} (generated)`)),
      this.row('Vertices', h('span', {}, g ? g.verts.toLocaleString() : '—')),
      this.row('Triangles', h('span', {}, g ? g.tris.toLocaleString() : '—')),
      this.row('Generation', h('span', {}, c?.ms !== undefined ? `${c.ms.toFixed(1)} ms (${isScript ? 'script → Rust/WASM' : 'Rust/WASM'})` : (c?.busy ? 'running…' : '—'))));
    el.dataset.prefab = pf.id; this.meshInfoEl = el;
    return el;
  }
  refreshMeshInfo(id) {
    const el = this.meshInfoEl; if (!el || !el.isConnected || el.dataset.prefab !== id) return;
    el.replaceWith(this.meshInfo(this.ed.prefab(id)));
  }

  inspectPrefab(pf) {
    const ed = this.ed, body = this.inspBody;
    const thumb = ed.thumbs[pf.id]?.url;
    body.append(h('div', { class: 'ihead' },
      h('div', { class: 'big' }, thumb ? h('img', { src: thumb, 'data-thumb': pf.id }) : h('span', { html: ICON.prefab })),
      h('div', { class: 'col' }, h('div', { class: 'line' }, h('input', { class: 'inp', value: pf.name, onkeydown: (e) => e.stopPropagation(), onchange: (e) => ed.updatePrefab(pf.id, { name: e.target.value }) })),
        h('div', { class: 'sub' }, `Plant Prefab · ${KIND_LABEL[pf.params.kind]}`, h('button', { class: 'btn small', onclick: () => this.placePrefab(pf.id) }, 'Instantiate'), h('button', { class: 'btn small', onclick: () => this.exportDialog(pf.id) }, 'Export…')))));
    body.append(this.plantGenerator(pf, false), this.meshRenderer(pf), this.meshInfo(pf));
    body.append(h('div', { class: 'preview' }, h('div', { class: 'ph' }, pf.name, h('span', { class: 'grow' }), h('span', { class: 'muted' }, 'Preview')),
      h('div', { class: 'pv' }, thumb ? h('img', { src: thumb, 'data-thumb': pf.id }) : h('div', { class: 'muted' }, 'Rendering preview…'))));
  }

  inspectMaterial(m) {
    const ed = this.ed, body = this.inspBody;
    const live = () => ed.touch(m.id);
    const commit = (label = `Edit ${m.name}`) => () => { ed.commit(label); this.refreshThumbLater(); };
    const thumb = ed.thumbs[m.id]?.url;
    const users = ed.prefabs.filter((p) => Object.values(p.materials).includes(m.id));
    body.append(h('div', { class: 'ihead' },
      h('div', { class: 'big' }, thumb ? h('img', { src: thumb, 'data-thumb': m.id }) : h('span', { html: ICON.material })),
      h('div', { class: 'col' }, h('div', { class: 'line' }, h('input', { class: 'inp', value: m.name, onkeydown: (e) => e.stopPropagation(), onchange: (e) => ed.updateMaterial(m.id, { name: e.target.value }) })),
        h('div', { class: 'sub' }, 'Shader ', h('span', { class: 'dd' }, 'RuneFlora/Rune Lit ▾'), h('button', { class: 'btn small', onclick: () => this.exportDialog(null, m.id) }, 'Export…')))));
    if (users.length) body.append(h('div', { class: 'prefab-bar' }, h('span', {}, 'Used by: '), ...users.slice(0, 4).map((p) => h('button', { class: 'btn small', onclick: () => this.pingAsset(p.id) }, p.name)), users.length > 4 ? h('span', {}, `+${users.length - 4}`) : null));
    const sizes = ed.schema.material_fields.find((f) => f.key === 'size').options;
    body.append(this.comp('surface', 'Surface Options', { icon: '◐' },
      this.selectField('Texture Size', m.size, sizes.map((s) => [s, `${s} × ${s}`]), (v) => { m.size = +v; commit('Texture Size')(); }),
      this.sliderField('Roughness', m.roughness, { min: 0, max: 1, step: 0.01, onInput: (v) => { m.roughness = v; live(); }, onCommit: commit() }),
      this.sliderField('Metallic', m.metallic, { min: 0, max: 1, step: 0.01, onInput: (v) => { m.metallic = v; live(); }, onCommit: commit() }),
      this.sliderField('Normal Strength', m.normal_strength, { min: 0, max: 5, step: 0.05, onInput: (v) => { m.normal_strength = v; live(); }, onCommit: commit() }),
      this.sliderField('Alpha Cutout', m.cutout, { min: 0, max: 1, step: 0.01, tip: '0 = opaque. Leaves/petals use ~0.5', onInput: (v) => { m.cutout = v; live(); }, onCommit: commit() }),
      this.checkField('Double Sided', m.double_sided, (v) => { m.double_sided = v; commit()(); })));

    // rune stack
    const stackHead = h('div', { class: 'f note', style: { padding: '6px 8px 2px' } }, `Rune Stack — ${m.blocks.length} block${m.blocks.length === 1 ? '' : 's'}, evaluated top → bottom`);
    body.append(stackHead);
    m.blocks.forEach((b, i) => body.append(this.runeBlock(m, b, i)));
    const runes = ed.schema.runes;
    body.append(h('div', { class: 'addcomp' }, h('button', { class: 'btn', onclick: (e) => this.openMenu([
      { header: 'Add Rune Block' },
      ...Object.entries(runes).map(([k, r]) => ({ label: `${r.icon}  ${r.label}`, action: () => {
        const b = Object.assign(clone(ed.schema.rune_defaults), { rune: k });
        if (k === 'leaf') Object.assign(b, { shape: 'oval', color_a: [0.22, 0.42, 0.13], color_b: [0.35, 0.55, 0.2] });
        if (k === 'glyph') Object.assign(b, { count: 4, threshold: 0.6, scale: 0.8, contrast: 0.6, color_a: [0.4, 0.95, 1], color_b: [0.1, 0.4, 0.8], emission: 2 });
        if (k === 'bark') Object.assign(b, { scale: 8, stretch: 0.25, threshold: 0.55, blend: 'multiply', color_a: [1, 1, 1], color_b: [0.25, 0.2, 0.17], height: -0.8 });
        m.blocks.push(b); ed.commit(`Add ${r.label} rune`); ed.emit('inspector');
      } })),
    ], e.clientX, e.clientY) }, '+ Add Rune Block')));

    // map preview
    this.mapCanvas = h('canvas', { width: 256, height: 256 });
    const tabs = h('span', { class: 'maptabs' }, ...['albedo', 'normal', 'orm', 'height', 'emission'].map((k) => h('span', { class: this.previewMap === k ? 'on' : '', onclick: (e) => { this.previewMap = k; tabs.querySelectorAll('span').forEach((s) => s.classList.toggle('on', s === e.target)); this.drawMapPreview(); } }, k)));
    body.append(h('div', { class: 'preview' }, h('div', { class: 'ph' }, 'Baked Maps', h('span', { class: 'grow' }), tabs), h('div', { class: 'pv' }, this.mapCanvas)));
    this.drawMapPreview();
    ed.gpuMat(m.id);
  }

  inspectScript(sc) {
    const ed = this.ed, body = this.inspBody;
    const info = ed.scriptParams(sc.id);
    const users = ed.prefabs.filter((p) => p.params.kind === 'script' && p.script === sc.id);
    body.append(h('div', { class: 'ihead' },
      h('div', { class: 'big', html: ICON.script }),
      h('div', { class: 'col' }, h('div', { class: 'line' }, h('input', { class: 'inp', value: sc.name, onkeydown: (e) => e.stopPropagation(), onchange: (e) => ed.updateScript(sc.id, { name: e.target.value }) })),
        h('div', { class: 'sub' }, 'Plant Script (JavaScript)', h('button', { class: 'btn small', onclick: () => this.scriptEditor(sc.id) }, 'Open Editor'),
          h('button', { class: 'btn small', onclick: () => { const p = ed.createPrefab({ kind: 'script', name: sc.name.replace(/([a-z])([A-Z])/g, '$1 $2'), script: sc.id }); this.placePrefab(p.id); } }, 'New Prefab')))));
    if (users.length) body.append(h('div', { class: 'prefab-bar' }, h('span', {}, 'Used by: '), ...users.slice(0, 4).map((p) => h('button', { class: 'btn small', onclick: () => this.pingAsset(p.id) }, p.name))));
    const params = info?.params || {};
    body.append(this.comp('scriptinfo', 'Script', { icon: '{ }' },
      info?.error ? h('div', { class: 'f note', style: { color: 'var(--err)' } }, '⛔ ' + info.error) : null,
      info?.description ? h('div', { class: 'f note' }, info.description) : null,
      h('div', { class: 'f note' }, `${Object.keys(params).length} exposed parameter(s)`),
      ...Object.entries(params).map(([k, d]) => this.row(d.label, h('span', { class: 'muted' }, `${k} = ${d.value}${d.min !== undefined ? `  [${d.min} … ${d.max}]` : ''}`)))));
    const lines = sc.source.split('\n');
    body.append(h('div', { class: 'preview' }, h('div', { class: 'ph' }, 'Source', h('span', { class: 'grow' }), h('span', { class: 'muted' }, `${lines.length} lines`)),
      h('pre', { style: { margin: 0, padding: '8px', font: '11px/1.45 ui-monospace, Consolas, monospace', color: '#d4d4d4', whiteSpace: 'pre', overflow: 'auto', maxHeight: '420px', userSelect: 'text', background: '#1e1e1e' } }, lines.slice(0, 200).join('\n'))));
  }

  scriptEditor(id) {
    const ed = this.ed; const sc = ed.script(id); if (!sc) return;
    const ta = h('textarea', { spellcheck: false, style: { width: '100%', height: '58vh', background: '#1e1e1e', color: '#d4d4d4', border: '1px solid #111', font: '12px/1.5 ui-monospace, Consolas, monospace', padding: '8px', resize: 'vertical', tabSize: 2, userSelect: 'text', outline: 'none', whiteSpace: 'pre' } });
    ta.value = sc.source;
    const status = h('div', { class: 'muted', style: { minHeight: '18px', marginTop: '6px', whiteSpace: 'pre-wrap' } }, 'Ctrl+S compiles & applies. Every prefab using this script regenerates.');
    const run = async (apply) => {
      status.textContent = 'Running in sandbox…'; status.style.color = '';
      try {
        const r = await ed.testScript(ta.value, {}, 1);
        status.textContent = `✔ ${r.triangles.toLocaleString()} triangles, ${r.vertices.toLocaleString()} vertices in ${r.ms} ms · params: ${Object.keys(r.params).join(', ') || 'none'}${r.logs.length ? '\nlog: ' + r.logs.join(' | ') : ''}`;
        if (apply) { ed.updateScript(sc.id, { source: ta.value }); status.textContent += '\nApplied.'; }
      } catch (e) {
        status.style.color = 'var(--err)'; status.textContent = `⛔ ${e.message}${e.line ? ` (line ${e.line})` : ''}`;
        if (e.line) { const pos = ta.value.split('\n').slice(0, e.line - 1).join('\n').length + 1; ta.focus(); ta.setSelectionRange(pos, pos); }
      }
    };
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Tab') { e.preventDefault(); const a = ta.selectionStart; ta.setRangeText('  ', a, ta.selectionEnd, 'end'); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); run(true); }
    });
    const doc = h('pre', { style: { margin: 0, font: '11px/1.5 ui-monospace, Consolas, monospace', color: '#cfe0f5', background: '#262a30', padding: '8px', border: '1px solid #111', overflow: 'auto', height: '58vh', userSelect: 'text', whiteSpace: 'pre-wrap' } }, SCRIPT_API_DOC);
    this.modal(`${sc.name}.js — Plant Script`, [h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 330px', gap: '8px' } }, ta, doc), status],
      [{ label: 'Test Run', keepOpen: true, action: () => { run(false); return false; } }, { label: 'Apply', primary: true, keepOpen: true, action: () => { run(true); return false; } }, { label: 'Close' }], { width: 'min(1200px, 94vw)' });
    setTimeout(() => ta.focus(), 30);
  }

  runeBlock(m, b, i) {
    const ed = this.ed; const def = ed.schema.runes[b.rune] || { label: b.rune, icon: '?', fields: [] };
    const live = () => ed.touch(m.id);
    const commit = () => { ed.commit(`Edit ${def.label} rune`); this.refreshThumbLater(); };
    const rows = [];
    rows.push(this.selectField('Blend', b.blend, ed.schema.blend_modes, (v) => { b.blend = v; commit(); }));
    rows.push(this.sliderField('Opacity', b.opacity, { min: 0, max: 1, step: 0.01, onInput: (v) => { b.opacity = v; live(); }, onCommit: commit }));
    for (const [key, label] of def.fields) {
      if (key === 'color_a' || key === 'color_b') rows.push(this.colorField(label, b[key], { onInput: live, onCommit: commit }));
      else if (key === 'shape') rows.push(this.selectField(label, b.shape || def.shapes?.[0], def.shapes || [], (v) => { b.shape = v; commit(); }));
      else {
        const [min, max, step, int] = RANGES[key] || [0, 1, 0.01];
        rows.push(this.sliderField(label, b[key], { min, max, step, int, onInput: (v) => { b[key] = v; live(); }, onCommit: commit }));
      }
    }
    if (def.desc) rows.unshift(h('div', { class: 'f note' }, def.desc));
    const move = (d) => { const j = i + d; if (j < 0 || j >= m.blocks.length) return; [m.blocks[i], m.blocks[j]] = [m.blocks[j], m.blocks[i]]; ed.commit('Reorder rune'); ed.emit('inspector'); };
    return this.comp(`rune:${m.id}:${i}`, `${def.label}`, {
      icon: def.icon, tag: b.blend !== 'normal' ? b.blend : '', check: b.enabled, disabled: !b.enabled,
      onCheck: (v) => { b.enabled = v; ed.commit(`${v ? 'Enable' : 'Disable'} rune`); ed.emit('inspector'); },
      menu: () => [
        { label: 'Move Up', disabled: i === 0, action: () => move(-1) },
        { label: 'Move Down', disabled: i === m.blocks.length - 1, action: () => move(1) },
        { label: 'Duplicate', action: () => { m.blocks.splice(i + 1, 0, clone(b)); ed.commit('Duplicate rune'); ed.emit('inspector'); } },
        { label: 'Reset', action: () => { m.blocks[i] = Object.assign(clone(ed.schema.rune_defaults), { rune: b.rune }); ed.commit('Reset rune'); ed.emit('inspector'); } },
        '-',
        { label: 'Remove Rune', action: () => { m.blocks.splice(i, 1); ed.commit('Remove rune'); ed.emit('inspector'); } },
      ],
    }, ...rows);
  }

  drawMapPreview() {
    const s = this.ed.selection; if (!this.mapCanvas || s?.kind !== 'material') return;
    const c = this.ed.matCache[s.id]; const b = c?.baked; const g = this.mapCanvas.getContext('2d');
    if (!b) { g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#888'; g.fillText('Baking…', 105, 128); return; }
    const data = b[this.previewMap] || b.albedo;
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = b.size;
    const img = new ImageData(new Uint8ClampedArray(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)), b.size, b.size);
    if (this.previewMap !== 'albedo') for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    tmp.getContext('2d').putImageData(img, 0, 0);
    g.clearRect(0, 0, 256, 256); g.imageSmoothingQuality = 'high'; g.drawImage(tmp, 0, 0, 256, 256);
  }

  refreshThumbLater() { /* thumbnails refresh automatically when content keys change */ }

  updateThumb(id) {
    const url = this.ed.thumbs[id]?.url; if (!url) return;
    document.querySelectorAll(`img[data-thumb="${id}"]`).forEach((i) => { i.src = url; });
    const tile = this.gridEl?.querySelector(`[data-asset="${id}"] .th`);
    if (tile && !tile.querySelector('img')) { tile.innerHTML = ''; tile.append(h('img', { src: url, 'data-thumb': id })); }
    const s = this.ed.selection;
    if (s?.id === id && !this.inspBody.querySelector('img[data-thumb]')) this.renderInspector();
  }

  materialPicker(current, onPick) {
    const ed = this.ed; let q = '';
    const list = h('div', { class: 'picklist' });
    const render = () => {
      list.innerHTML = '';
      list.append(h('div', { class: 'pi' + (!current ? ' sel' : ''), onclick: () => { close(); onPick(null); } }, h('span', { style: { width: '28px' } }), 'None'));
      for (const m of ed.materials.filter((m) => m.name.toLowerCase().includes(q))) {
        list.append(h('div', { class: 'pi' + (m.id === current ? ' sel' : ''), onclick: () => { close(); onPick(m.id); } }, ed.thumbs[m.id] ? h('img', { src: ed.thumbs[m.id].url }) : h('span', { style: { width: '28px' }, html: ICON.material }), m.name));
      }
    };
    const search = h('input', { class: 'search', style: { maxWidth: 'none', marginBottom: '6px' }, placeholder: 'Search materials', oninput: (e) => { q = e.target.value.toLowerCase(); render(); } });
    const close = this.modal('Select Rune Material', [search, list], []);
    render(); search.focus();
  }

  // ================================================================ bottom: project / console / mcp
  buildBottom() {
    const p = document.getElementById('p-bottom');
    this.bTabs = {
      project: h('div', { class: 'tab on', html: '▤ Project', onclick: () => this.setBottomTab('project') }),
      console: h('div', { class: 'tab', html: '▭ Console', onclick: () => this.setBottomTab('console') }),
      mcp: h('div', { class: 'tab', html: '✦ AI Assistant (MCP)', onclick: () => this.setBottomTab('mcp') }),
    };
    this.bBodies = { project: this.buildProject(), console: this.buildConsole(), mcp: this.buildMCP() };
    p.append(h('div', { class: 'tabs' }, ...Object.values(this.bTabs), h('div', { class: 'spacer' }), h('div', { class: 'kebab', html: ICON.kebab })), ...Object.values(this.bBodies));
    this.setBottomTab('project');
  }
  setBottomTab(t) {
    this.bottomTab = t;
    for (const [k, el] of Object.entries(this.bTabs)) el.classList.toggle('on', k === t);
    for (const [k, el] of Object.entries(this.bBodies)) el.style.display = k === t ? 'flex' : 'none';
    if (t === 'console') this.renderConsole();
    if (t === 'mcp') this.renderMCPActivity();
  }

  buildProject() {
    const wrap = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: '0' } });
    const plus = h('span', { class: 'dd', onclick: (e) => this.openMenu(this.menus().Assets()[0].sub, e.clientX, e.clientY + 10) }, '+', h('span', { class: 'car' }, '▾'));
    const search = h('input', { class: 'search', placeholder: 'Search', oninput: (e) => { this.projectSearch = e.target.value.toLowerCase(); this.renderProjectGrid(); } });
    this.ptree = h('div', { class: 'ptree' });
    this.crumbs = h('div', { class: 'crumbs' });
    this.gridEl = h('div', { class: 'pgrid' });
    this.gridEl.addEventListener('mousedown', (e) => { if (e.target === this.gridEl) this.ed.select(null); });
    this.gridEl.addEventListener('contextmenu', (e) => { if (e.target === this.gridEl) { e.preventDefault(); this.openMenu(this.menus().Assets()[0].sub, e.clientX, e.clientY); } });
    this.pcount = h('span', {});
    const slider = h('input', { type: 'range', min: 56, max: 150, value: this.tile, oninput: (e) => { this.tile = +e.target.value; this.gridEl.style.setProperty('--tile', this.tile + 'px'); } });
    wrap.append(h('div', { class: 'ptool' }, plus, h('div', { class: 'grow' }), search, h('span', { class: 'dd', title: 'Import recipe', onclick: () => this.importRecipe() }, 'Import')),
      h('div', { class: 'proj' }, this.ptree, h('div', { class: 'pgrid-wrap' }, this.crumbs, this.gridEl, h('div', { class: 'pfoot' }, this.pcount, slider))));
    return wrap;
  }

  renderProjectGrid() {
    const ed = this.ed; if (!this.gridEl) return;
    const folders = [['all', 'Assets', 0], ['materials', 'Materials', 1], ['prefabs', 'Prefabs', 1], ['scripts', 'Scripts', 1], ['scenes', 'Scenes', 1]];
    this.ptree.innerHTML = '';
    this.ptree.append(h('div', { class: 'row', style: { paddingLeft: '8px', color: '#999' } }, '★ Favorites'));
    for (const [id, label, depth] of folders) {
      const r = h('div', { class: 'row' + (this.projectFolder === id ? ' sel' : ''), style: { paddingLeft: (8 + depth * 14) + 'px' }, onclick: () => { this.projectFolder = id; this.renderProjectGrid(); } },
        h('span', { class: 'arrow' }, depth ? '' : '▼'), h('span', { html: this.projectFolder === id ? ICON.folderOpen : ICON.folder }), h('span', { class: 'name' }, label));
      this.ptree.append(r);
    }
    const f = this.projectFolder;
    this.crumbs.innerHTML = '';
    this.crumbs.append(h('span', {}, 'Assets'));
    if (f !== 'all') this.crumbs.append(h('span', { class: 'sep' }, '›'), h('span', {}, folders.find((x) => x[0] === f)[1]));
    const q = this.projectSearch;
    const items = [];
    if (f === 'all' && !q) items.push(...['Materials', 'Prefabs', 'Scripts', 'Scenes'].map((n) => ({ folder: n.toLowerCase(), name: n })));
    if (f === 'all' || f === 'scripts') items.push(...ed.scriptAssets.map((sc) => ({ type: 'script', a: sc })));
    if (f === 'all' || f === 'prefabs') items.push(...ed.prefabs.map((p) => ({ type: 'prefab', a: p })));
    if (f === 'all' || f === 'materials') items.push(...ed.materials.map((m) => ({ type: 'material', a: m })));
    if (f === 'scenes' || (f === 'all' && q)) items.push({ type: 'scene', name: ed.project.scene.name });
    const filtered = items.filter((it) => !q || (it.a?.name || it.name).toLowerCase().includes(q));
    this.gridEl.innerHTML = '';
    for (const it of filtered) {
      if (it.folder) { this.gridEl.append(h('div', { class: 'tile', ondblclick: () => { this.projectFolder = it.folder; this.renderProjectGrid(); } }, h('div', { class: 'th', html: ICON.folder }), h('div', { class: 'lb' }, it.name))); continue; }
      if (it.type === 'scene') { this.gridEl.append(h('div', { class: 'tile' }, h('div', { class: 'th', html: ICON.scene }), h('div', { class: 'lb' }, it.name))); continue; }
      const a = it.a; const sel = ed.selection?.id === a.id; const th = ed.thumbs[a.id]?.url;
      const tile = h('div', { class: 'tile' + (sel ? ' sel' : ''), 'data-asset': a.id, draggable: true, title: `${a.name} (${it.type === 'prefab' ? 'Plant Prefab · ' + KIND_LABEL[a.params.kind] : it.type === 'script' ? 'Plant Script' : 'Rune Material · ' + a.blocks.length + ' runes'})` },
        h('div', { class: 'th' }, th ? h('img', { src: th, 'data-thumb': a.id }) : h('span', { html: it.type === 'prefab' ? ICON.prefab : it.type === 'script' ? ICON.script : ICON.material }), h('span', { class: 'badge' }, it.type === 'prefab' ? KIND_LABEL[a.params.kind] : it.type === 'script' ? 'JS' : 'ᚱ')),
        h('div', { class: 'lb' }, a.name));
      tile.addEventListener('mousedown', (e) => { if (e.button === 0) ed.select(it.type, a.id); });
      tile.addEventListener('dblclick', () => { if (it.type === 'prefab') this.placePrefab(a.id); else if (it.type === 'script') this.scriptEditor(a.id); });
      tile.addEventListener('dragstart', (e) => { e.dataTransfer.setData(it.type === 'prefab' ? 'text/runeflora-prefab' : 'text/runeflora-material', a.id); e.dataTransfer.effectAllowed = 'copy'; });
      tile.addEventListener('contextmenu', (e) => { e.preventDefault(); ed.select(it.type, a.id); this.assetContext(it.type, a, e.clientX, e.clientY); });
      this.gridEl.append(tile);
    }
    if (!q && !ed.prefabs.length && !ed.materials.length && !ed.scriptAssets.length && ['all', 'prefabs', 'materials', 'scripts'].includes(f)) {
      this.gridEl.append(h('div', { style: { gridColumn: '1 / -1', color: 'var(--text-dim)', padding: '10px 4px', lineHeight: '1.7' } },
        'This project is empty. Create assets with ', h('b', {}, '+'), ' (Rune Material, Plant Prefab, Plant Script) or let an AI build them over MCP. ',
        h('button', { class: 'btn small', onclick: () => ed.importStarterPack() }, 'Import Starter Pack'), ' ',
        h('button', { class: 'btn small', onclick: () => ed.importStarterPack({ sampleScene: true }) }, 'Load Sample Garden')));
    }
    this.pcount.textContent = `${ed.prefabs.length} prefabs · ${ed.materials.length} rune materials · ${ed.scriptAssets.length} scripts`;
  }

  assetContext(type, a, x, y) {
    const ed = this.ed;
    const items = [
      { label: 'Rename', action: () => { const n = prompt('Rename', a.name); if (n) type === 'prefab' ? ed.updatePrefab(a.id, { name: n }) : type === 'script' ? ed.updateScript(a.id, { name: n }) : ed.updateMaterial(a.id, { name: n }); } },
      { label: 'Duplicate', key: 'Ctrl+D', action: () => { const c = ed.duplicateAsset(a.id); if (c) ed.select(type, c.id); } },
      { label: 'Delete', key: 'Del', action: () => { if (confirm(`Delete ${a.name}?`)) ed.deleteAsset(a.id); } },
      '-',
    ];
    if (type === 'script') items.push({ label: 'Open Script Editor', action: () => this.scriptEditor(a.id) }, { label: 'New Prefab From Script', action: () => { const p = ed.createPrefab({ kind: 'script', name: a.name, script: a.id }); this.placePrefab(p.id); } }, { label: 'Copy Source', action: () => navigator.clipboard?.writeText(a.source) });
    else if (type === 'prefab') items.push({ label: 'Instantiate In Scene', action: () => this.placePrefab(a.id) }, { label: 'Scatter…', action: () => this.scatterDialog(null, [a.id]) }, { label: 'Export Model…', action: () => this.exportDialog(a.id) });
    else items.push({ label: 'Export Material…', action: () => this.exportDialog(null, a.id) }, { label: 'Copy Recipe JSON', action: () => navigator.clipboard?.writeText(JSON.stringify(a, null, 2)) });
    this.openMenu(items, x, y);
  }

  pingAsset(id) {
    const a = this.ed.asset(id); if (!a) return;
    const kind = this.ed.assetKind(id);
    this.setBottomTab('project'); this.projectFolder = kind + 's';
    this.ed.select(kind, id); this.renderProjectGrid();
    this.gridEl.querySelector(`[data-asset="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  buildConsole() {
    const wrap = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: '0' } });
    this.ccounts = {};
    const tog = (k, icon) => { const b = h('span', { class: 'dd ccount' + (this.consoleFilter[k] ? ' on' : ''), html: icon, onclick: () => { this.consoleFilter[k] = !this.consoleFilter[k]; b.classList.toggle('on', this.consoleFilter[k]); this.renderConsole(); } }); const n = h('span', {}, '0'); b.append(n); this.ccounts[k] = n; return b; };
    this.clog = h('div', { class: 'body clog' });
    wrap.append(h('div', { class: 'ptool' }, h('span', { class: 'dd', onclick: () => { this.ed.logs.length = 0; this.renderConsole(); } }, 'Clear'),
      h('span', { class: 'dd' + (this.collapse ? ' on' : ''), onclick: (e) => { this.collapse = !this.collapse; e.currentTarget.classList.toggle('on', this.collapse); this.renderConsole(); } }, 'Collapse'),
      h('div', { class: 'grow' }), tog('info', ICON.info), tog('warn', ICON.warn), tog('error', ICON.error), tog('mcp', '<span style="color:#5fd6e0">✦</span>')), this.clog);
    return wrap;
  }

  renderConsole() {
    if (!this.clog) return;
    const logs = this.ed.logs; const counts = { info: 0, warn: 0, error: 0, mcp: 0 };
    logs.forEach((l) => counts[l.type] = (counts[l.type] || 0) + l.count);
    for (const k in this.ccounts) this.ccounts[k].textContent = counts[k] > 999 ? '999+' : counts[k];
    if (this.bottomTab !== 'console') return;
    const atBottom = this.clog.scrollTop + this.clog.clientHeight >= this.clog.scrollHeight - 4;
    this.clog.innerHTML = '';
    for (const l of logs) {
      if (!this.consoleFilter[l.type]) continue;
      this.clog.append(h('div', { class: 'cl' }, h('span', { class: 'ic ' + l.type, html: l.type === 'mcp' ? '✦' : ICON[l.type] || '' }), h('span', { class: 'tx' }, l.msg), l.count > 1 && this.collapse ? h('span', { class: 'cnt' }, l.count) : null, h('span', { class: 'tm' }, l.time.toLocaleTimeString())));
    }
    if (atBottom) this.clog.scrollTop = this.clog.scrollHeight;
  }

  buildMCP() {
    const wrap = h('div', { class: 'body', style: { display: 'flex' } });
    this.mcpWrap = h('div', { class: 'mcp', style: { width: '100%' } });
    wrap.append(this.mcpWrap);
    return wrap;
  }

  renderMCP() {
    const mcp = this.mcp; if (!mcp || !this.mcpWrap) return;
    const webmcp = mcp.webmcpStatus;
    this.mcpActivity = h('div', {});
    this.mcpWrap.innerHTML = '';
    this.mcpWrap.append(
      h('div', {},
        h('div', { class: 'card' },
          h('h3', { html: ICON.ai + ` In-browser MCP server · ${mcp.serverInfo.name} v${mcp.serverInfo.version}` }),
          h('p', {}, `The MCP server runs inside this page (protocol ${mcp.protocol}); nothing to install. It answers initialize, tools/*, resources/* and prompts/* over these transports:`),
          h('pre', {}, `// 1. direct (browser-automation MCP, devtools)
await RuneFlora.mcp.call('create_plant_prefab', { kind: 'tree', name: 'Willow',
  params: { gravity: 2.2, leaf_aspect: 0.25 }, instantiate: true })
// 2. JSON-RPC
await RuneFlora.mcp.request('tools/list')
// 3. window.postMessage (same origin, or ?mcp_origin=https://your.app)
editorWindow.postMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, origin)
// 4. BroadcastChannel from any same-origin tab
new BroadcastChannel('runeflora-mcp').postMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })`),
          h('p', {}, h('b', {}, 'WebMCP: '), h('span', { class: webmcp === 'registered' ? '' : 'muted' }, webmcp === 'registered' ? 'tools registered with navigator.modelContext' : 'navigator.modelContext not available in this browser (the other transports work)')),
          h('p', { class: 'muted' }, 'capture_view returns MCP image content, so the agent can see what it built.'),
          h('div', { style: { display: 'flex', gap: '6px', marginTop: '6px' } },
            h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(mcp.guide()); this.ed.log('info', 'AI guide copied to clipboard.'); } }, 'Copy AI Guide'),
            h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(JSON.stringify(mcp.list(), null, 2)); this.ed.log('info', 'Tool manifest copied to clipboard.'); } }, 'Copy Tool Manifest'))),
        this.rpcConsole(mcp),
        h('div', { class: 'card' }, h('h3', {}, 'Live activity'), this.mcpActivity)),
      h('div', { class: 'card' }, h('h3', {}, `Tools (${mcp.tools.length})`),
        ...mcp.tools.map((t) => h('div', { class: 'tool' }, h('b', {}, t.name), h('div', {}, t.description)))));
    this.renderMCPActivity();
  }
  rpcConsole(mcp) {
    const presets = {
      'tools/list': { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      'list_assets': { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_assets', arguments: {} } },
      'scatter grass': { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'scatter', arguments: { prefabs: ['Grass Tuft'], count: 20, radius: 6 } } },
      'resources/list': { jsonrpc: '2.0', id: 4, method: 'resources/list' },
    };
    const input = h('textarea', { class: 'inp', style: { height: '84px', width: '100%', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '11px', padding: '4px', userSelect: 'text' }, onkeydown: (e) => e.stopPropagation() });
    input.value = JSON.stringify(presets['tools/list'], null, 1);
    const out = h('pre', { style: { maxHeight: '160px', overflow: 'auto' } }, '// response appears here');
    const send = async () => {
      try {
        const res = await mcp.handle(JSON.parse(input.value));
        const s = JSON.stringify(res, (k, v) => (k === 'data' && typeof v === 'string' && v.length > 200 ? v.slice(0, 60) + '…' : v), 1);
        out.textContent = s.length > 6000 ? s.slice(0, 6000) + '\n…' : s;
      } catch (e) { out.textContent = 'Parse error: ' + e.message; }
    };
    return h('div', { class: 'card' }, h('h3', {}, 'JSON-RPC console'),
      h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '6px' } }, ...Object.keys(presets).map((k) => h('span', { class: 'dd', onclick: () => { input.value = JSON.stringify(presets[k], null, 1); } }, k))),
      input, h('div', { style: { margin: '6px 0' } }, h('button', { class: 'btn primary', onclick: send }, 'Send')), out);
  }

  renderMCPActivity() {
    if (!this.mcpActivity || !this.mcp) return;
    this.mcpActivity.innerHTML = '';
    const acts = this.mcp.activity.slice(-40).reverse();
    if (!acts.length) this.mcpActivity.append(h('div', { class: 'muted' }, 'No tool calls yet.'));
    for (const a of acts) this.mcpActivity.append(h('div', { class: 'act' }, h('span', { class: a.ok ? 'ok' : 'bad' }, a.ok ? '✔ ' : '✖ '), `${a.time.toLocaleTimeString()}  ${a.name}`, h('span', { class: 'muted' }, `  ${a.ms} ms ${a.ok ? '' : '— ' + a.error}`)));
  }
  pulseMCP() { if (!this.mcpDot) return; this.mcpDot.classList.add('busy'); clearTimeout(this._pulse); this._pulse = setTimeout(() => this.mcpDot.classList.remove('busy'), 700); }

  renderStatus() {
    const el = document.getElementById('status-msg'); const right = document.getElementById('status-right'); if (!el) return;
    const last = this.ed.logs[this.ed.logs.length - 1];
    el.innerHTML = '';
    if (this.busy) el.append(h('span', { class: 'spin' }), this.busy);
    else if (last) el.append(h('span', { html: last.type === 'mcp' ? '<span style="color:#5fd6e0">✦</span>' : ICON[last.type] || '' }), ' ', last.msg.split('\n')[0]);
    right.textContent = `${this.ed.objects.length} objects · Undo: ${this.ed.undoStack[this.ed.undoIndex]?.label || '—'}`;
  }

  // ================================================================ dialogs
  modal(title, body, buttons, opts = {}) {
    const root = document.getElementById('modal-root');
    const back = h('div', { class: 'modal-back' });
    const close = () => back.remove();
    const win = h('div', { class: 'win', style: { width: opts.width || '' } },
      h('div', { class: 'wt' }, title, h('span', { class: 'x', onclick: close }, '✕')),
      h('div', { class: 'wb' }, ...body),
      buttons.length ? h('div', { class: 'wf' }, ...buttons.map((b) => h('button', { class: 'btn' + (b.primary ? ' primary' : ''), onclick: () => { if (b.action?.(close) !== false && !b.keepOpen) close(); } }, b.label))) : null);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    win.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    back.append(win); root.append(back);
    return close;
  }

  exportDialog(prefabId, materialId) {
    const ed = this.ed; const S = ed.schema.export_formats;
    const st = { target: prefabId || (ed.selection?.kind === 'object' ? 'selection' : ed.selection?.kind === 'prefab' ? ed.selection.id : 'scene'), format: 'glb', scale: 1, tex: 0, mformat: 'unity', which: materialId ? 'one' : 'used', msize: 0 };
    const radio = (name, opts, key) => h('div', { class: 'radios' }, ...opts.map(([v, l]) => h('label', {}, h('input', { type: 'radio', name, checked: st[key] === v, onchange: () => { st[key] = v; } }), l)));
    const targets = [['scene', `Entire scene (${ed.objects.filter((o) => o.type === 'plant').length} plants)`]];
    if (ed.selection?.kind === 'object') targets.push(['selection', `Selected object: ${ed.object(ed.selection.id)?.name} (+children)`]);
    const pfSel = prefabId || (ed.selection?.kind === 'prefab' ? ed.selection.id : null);
    if (pfSel) targets.push([pfSel, `Prefab: ${ed.prefab(pfSel)?.name}`]);
    targets.push(['prefabs', `All prefabs in a row (${ed.prefabs.length})`]);
    const texSizes = [[0, 'Material setting'], [256, '256'], [512, '512'], [1024, '1024'], [2048, '2048']];
    const sizeSel = (key) => h('select', { class: 'inp', style: { width: '160px' }, onchange: (e) => { st[key] = +e.target.value; } }, ...texSizes.map(([v, l]) => h('option', { value: v }, l)));
    const status = h('div', { class: 'muted', style: { marginTop: '8px', minHeight: '16px' } });
    const run = async (fn) => { status.textContent = 'Working… (baking textures in Rust/WASM workers)'; try { const r = await fn(); download(r.filename, r.bytes, r.mime); status.textContent = `✔ Downloaded ${r.filename} (${fmtBytes(r.bytes.length)})`; } catch (e) { status.textContent = '✖ ' + e.message; ed.log('error', e.message); } };
    const matWhich = [['used', 'Materials used in the scene'], ['all', `All rune materials (${ed.materials.length})`]];
    if (materialId || ed.selection?.kind === 'material') matWhich.unshift(['one', `Selected: ${ed.material(materialId || ed.selection.id)?.name}`]);
    this.modal('Export', [
      h('h4', {}, 'Model'),
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' } },
        h('div', {}, h('div', { class: 'muted' }, 'What'), radio('tg', targets, 'target')),
        h('div', {}, h('div', { class: 'muted' }, 'Format'), radio('fm', Object.entries(S.models), 'format'))),
      h('div', { class: 'f', style: { marginTop: '8px' } }, h('label', {}, 'Scale (1 unit = 1 m)'), h('div', { class: 'c' }, this.numberInput(1, { min: 0.001, max: 1000, onInput: (v) => { st.scale = v; } }))),
      h('div', { class: 'f' }, h('label', {}, 'Texture size'), h('div', { class: 'c' }, sizeSel('tex'))),
      h('div', { style: { marginTop: '6px' } }, h('button', { class: 'btn primary', onclick: () => run(() => ed.exportModel({ format: st.format, target: st.target, scale: st.scale, texture_size: st.tex })) }, 'Export Model')),
      h('h4', {}, 'Material Pack'),
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' } },
        h('div', {}, h('div', { class: 'muted' }, 'Which'), radio('mw', matWhich, 'which')),
        h('div', {}, h('div', { class: 'muted' }, 'Engine / format'), radio('mf', Object.entries(S.materials), 'mformat'))),
      h('div', { class: 'f', style: { marginTop: '8px' } }, h('label', {}, 'Texture size'), h('div', { class: 'c' }, sizeSel('msize'))),
      h('div', { style: { marginTop: '6px' } }, h('button', { class: 'btn primary', onclick: () => run(() => ed.exportMaterials({ format: st.mformat, materials: st.which === 'one' ? [materialId || ed.selection.id] : st.which, size: st.msize })) }, 'Export Material Pack')),
      status,
    ], [{ label: 'Close' }], { width: '560px' });
  }

  async quickExport(format, target) { try { const r = await this.ed.exportModel({ format, target }); download(r.filename, r.bytes, r.mime); } catch (e) { this.ed.log('error', e.message); } }
  async quickMat(format) { try { const r = await this.ed.exportMaterials({ format, materials: 'used' }); download(r.filename, r.bytes, r.mime); } catch (e) { this.ed.log('error', e.message); } }

  scatterDialog(centerObj, preselect) {
    const ed = this.ed;
    const sel = new Set(preselect || (ed.selection?.kind === 'prefab' ? [ed.selection.id] : ['pf_grass', 'pf_daisy', 'pf_fern'].filter((id) => ed.prefab(id))));
    const st = { count: 40, radius: 8, min_distance: 0.6, scale_min: 0.8, scale_max: 1.2, seed: Math.floor(Math.random() * 9999), random_rotation: true };
    const center = centerObj ? ed.worldPos(centerObj) : [Math.round(this.vp.cam.target[0] * 10) / 10, 0, Math.round(this.vp.cam.target[2] * 10) / 10];
    const list = h('div', { class: 'picklist', style: { maxHeight: '220px' } }, ...ed.prefabs.map((p) => {
      const row = h('label', { class: 'pi' + (sel.has(p.id) ? ' sel' : '') }, h('input', { type: 'checkbox', checked: sel.has(p.id), onchange: (e) => { e.target.checked ? sel.add(p.id) : sel.delete(p.id); row.classList.toggle('sel', e.target.checked); } }),
        ed.thumbs[p.id] ? h('img', { src: ed.thumbs[p.id].url }) : h('span', { html: ICON.prefab }), p.name);
      return row;
    }));
    const num = (label, key, o) => h('div', { class: 'f' }, h('label', {}, label), h('div', { class: 'c' }, this.numberInput(st[key], Object.assign({ onInput: (v) => { st[key] = v; } }, o))));
    this.modal('Scatter Vegetation', [
      h('div', { class: 'muted', style: { marginBottom: '6px' } }, `Center: ${center.map((v) => v.toFixed(1)).join(', ')} ${centerObj ? `(${centerObj.name})` : '(scene view pivot)'}`),
      list,
      h('div', { style: { marginTop: '8px' } }, num('Count', 'count', { min: 1, max: 2000, int: true }), num('Radius (m)', 'radius', { min: 0.1, max: 500 }), num('Min spacing (m)', 'min_distance', { min: 0, max: 50 }),
        num('Scale min', 'scale_min', { min: 0.01, max: 10 }), num('Scale max', 'scale_max', { min: 0.01, max: 10 }), num('Seed', 'seed', { min: 0, max: 999999, int: true }),
        h('div', { class: 'f' }, h('label', {}, 'Random Y rotation'), h('div', { class: 'c' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { st.random_rotation = e.target.checked; } })))),
    ], [{ label: 'Cancel' }, { label: 'Scatter', primary: true, action: () => {
      if (!sel.size) { alert('Pick at least one prefab'); return false; }
      const r = ed.scatter(Object.assign({}, st, { prefabs: [...sel], center }));
      ed.select('object', r.group.id);
    } }], { width: '440px' });
  }

  helpDialog() {
    const k = (s) => h('span', {}, ...s.split(' ').map((x) => h('span', { class: 'kbd' }, x)));
    const rows = [['RMB drag', 'Look around (hold + W A S D Q E to fly, Shift = fast)'], ['Alt + LMB', 'Orbit'], ['MMB / Q-tool LMB', 'Pan'], ['Wheel', 'Zoom'], ['F / Shift+F', 'Frame selected / all'],
      ['Q W E R', 'Hand / Move / Rotate / Scale tools'], ['Ctrl (while dragging)', 'Snap'], ['Ctrl+Z / Ctrl+Y', 'Undo / Redo'], ['Ctrl+D', 'Duplicate'], ['Del', 'Delete'], ['F2', 'Rename'], ['Ctrl+P', 'Play (wind)'], ['Ctrl+E', 'Export'], ['Ctrl+S', 'Save (browser storage)']];
    this.modal('Controls & Shortcuts', [h('div', { class: 'help-grid' }, ...rows.flatMap(([a, b]) => [k(a), h('span', {}, b)])),
      h('p', { class: 'muted' }, 'Drag prefabs from the Project window into the Scene view or onto Hierarchy rows. Drag materials onto Mesh Renderer slots.')], [{ label: 'OK', primary: true }]);
  }
  aboutDialog() {
    this.modal('About RuneFlora', [h('p', {}, h('b', {}, 'RuneFlora '), `v${this.ed.wasm.version()} — procedural vegetation editor.`),
      h('p', {}, 'Geometry, Rune Block texture baking and every exporter (GLB, glTF, OBJ, PLY, STL, Unity / Godot / PBR material packs) run in Rust compiled to WebAssembly. Rendering is WebGL2.'),
      h('p', {}, 'Built AI-first: all editor operations are MCP tools (see the AI Assistant tab).')], [{ label: 'OK', primary: true }]);
  }

  // ================================================================ misc actions
  newMaterial() {
    const ed = this.ed;
    const m = ed.createMaterial({ name: 'New Rune Material', blocks: [{ rune: 'fill', color_a: [0.45, 0.4, 0.35] }, { rune: 'noise', scale: 6, blend: 'multiply', color_a: [0.7, 0.7, 0.7], color_b: [1, 1, 1], height: 0.3 }] });
    ed.select('material', m.id); this.pingAsset(m.id);
  }
  newPrefab(kind) { const p = this.ed.createPrefab({ kind }); this.ed.select('prefab', p.id); this.pingAsset(p.id); }
  duplicateSel() {
    const s = this.ed.selection; if (!s) return;
    if (s.kind === 'object') this.ed.duplicateObject(s.id);
    else { const c = this.ed.duplicateAsset(s.id); if (c) this.ed.select(s.kind, c.id); }
  }
  deleteSel() {
    const s = this.ed.selection; if (!s) return;
    if (s.kind === 'object') this.ed.deleteObject(s.id);
    else if (confirm(`Delete asset "${this.ed.asset(s.id)?.name}"?`)) this.ed.deleteAsset(s.id);
  }
  saveLocal() { this.ed.scheduleSave(); this.ed.log('info', 'Saved project to browser storage. Use File › Save Project As… to download a file.'); }
  saveProjectFile() { download('project.runeflora.json', new TextEncoder().encode(JSON.stringify(this.ed.project, null, 1)), 'application/json'); }
  openFile(accept, cb) {
    const inp = h('input', { type: 'file', accept });
    inp.onchange = () => { const f = inp.files[0]; if (!f) return; f.text().then((t) => { try { cb(t, f); } catch (e) { this.ed.log('error', e.message); } }); };
    inp.click();
  }
  importRecipe() {
    this.openFile('.json', (txt) => {
      const j = JSON.parse(txt); const ed = this.ed; let n = 0;
      const mats = Array.isArray(j) ? j : j.blocks ? [j] : j.materials || [];
      for (const m of mats) if (m.blocks) { const c = clone(m); delete c.id; ed.createMaterial(c); n++; }
      for (const p of j.prefabs || []) { ed.createPrefab({ name: p.name, kind: p.params?.kind, params: p.params, materials: p.materials }); n++; }
      ed.log(n ? 'info' : 'warn', n ? `Imported ${n} asset(s).` : 'No Rune materials or prefabs found in that file.');
    });
  }

  // ================================================================ splitters + keys
  buildSplitters() {
    const root = document.documentElement;
    document.querySelectorAll('.split').forEach((s) => s.addEventListener('mousedown', (e) => {
      e.preventDefault(); s.classList.add('drag');
      const kind = s.dataset.split; const start = { x: e.clientX, y: e.clientY };
      const cs = getComputedStyle(root); const v0 = { left: parseInt(cs.getPropertyValue('--left-w')), right: parseInt(cs.getPropertyValue('--right-w')), bottom: parseInt(cs.getPropertyValue('--bottom-h')) };
      const mv = (ev) => {
        if (kind === 'left') root.style.setProperty('--left-w', Math.max(140, Math.min(600, v0.left + ev.clientX - start.x)) + 'px');
        if (kind === 'right') root.style.setProperty('--right-w', Math.max(240, Math.min(800, v0.right - (ev.clientX - start.x))) + 'px');
        if (kind === 'bottom') root.style.setProperty('--bottom-h', Math.max(90, Math.min(innerHeight - 200, v0.bottom - (ev.clientY - start.y))) + 'px');
      };
      const up = () => { s.classList.remove('drag'); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    }));
  }

  bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      const ed = this.ed, ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); ed.undo(); }
      else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); ed.redo(); }
      else if (ctrl && k === 'd') { e.preventDefault(); this.duplicateSel(); }
      else if (ctrl && k === 's' && e.shiftKey) { e.preventDefault(); this.saveProjectFile(); }
      else if (ctrl && k === 's') { e.preventDefault(); this.saveLocal(); }
      else if (ctrl && k === 'e') { e.preventDefault(); this.exportDialog(); }
      else if (ctrl && k === 'p') { e.preventDefault(); this.togglePlay(); }
      else if (ctrl && k === 'o') { e.preventDefault(); this.menus().File()[3].action(); }
      else if (ctrl && e.shiftKey && k === 'f') { e.preventDefault(); this.alignWithView(); }
      else if (ctrl) return;
      else if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) this.deleteSel();
      else if (e.key === 'F2' && ed.selection?.kind === 'object') this.startRename(ed.selection.id);
      else if (this.vp.drag?.mode === 'look') return;
      else if (k === 'f' && e.shiftKey) this.vp.frameAll();
      else if (k === 'f') this.vp.frameSelected();
      else if (k === 'q') this.setTool('hand');
      else if (k === 'w') this.setTool('move');
      else if (k === 'e') this.setTool('rotate');
      else if (k === 'r') this.setTool('scale');
      else if (e.key === 'Escape') this.closeMenus();
    });
  }
}

function fmtNum(v, int) { if (v === undefined || v === null || Number.isNaN(v)) return '0'; return int ? String(Math.round(v)) : String(Math.round(v * 1000) / 1000); }
