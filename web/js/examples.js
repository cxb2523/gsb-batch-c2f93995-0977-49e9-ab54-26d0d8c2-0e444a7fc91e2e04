// Starter Plant Scripts (+ the assets they use). Plant Scripts are plain JavaScript:
// declare `params`, implement `generate(p, api)`. See the API reference in the script editor.

const BAMBOO = `// Bamboo Grove — segmented culms with leaf sprays at each node.
const description = 'Clump of segmented bamboo culms with leaf sprays at the nodes.';

const params = {
  culms:    { value: 7,    min: 1,    max: 30,  step: 1,     label: 'Culms' },
  height:   { value: 5,    min: 1,    max: 15,  step: 0.1,   label: 'Height' },
  radius:   { value: 0.05, min: 0.01, max: 0.2, step: 0.005, label: 'Culm Radius' },
  nodes:    { value: 9,    min: 3,    max: 30,  step: 1,     label: 'Nodes' },
  spread:   { value: 0.5,  min: 0,    max: 3,   step: 0.05,  label: 'Clump Spread' },
  lean:     { value: 10,   min: 0,    max: 40,  step: 1,     label: 'Lean (deg)' },
  leaves:   { value: 5,    min: 0,    max: 12,  step: 1,     label: 'Leaves per Node' },
  leafSize: { value: 0.3,  min: 0.05, max: 1,   step: 0.01,  label: 'Leaf Size' },
};

function generate(p, api) {
  const { vec } = api;
  const perNode = 4;
  for (let c = 0; c < p.culms; c++) {
    const a = api.range(0, api.TAU), r = Math.sqrt(api.random()) * p.spread;
    const base = [Math.cos(a) * r, 0, Math.sin(a) * r];
    const out = vec.norm([Math.cos(a) + api.range(-0.3, 0.3), 0, Math.sin(a) + api.range(-0.3, 0.3)]);
    const tilt = api.deg(p.lean * api.range(0.3, 1));
    const dir = vec.add(vec.scale([0, 1, 0], Math.cos(tilt)), vec.scale(out, Math.sin(tilt)));
    const h = p.height * api.range(0.7, 1.05);
    const steps = p.nodes * perNode;
    const pts = api.path(base, dir, h, steps, (d) => vec.add(d, [0, -0.004, 0]));
    // swell slightly at every node, taper toward the tip
    const radii = pts.map((_, i) => p.radius * (1 - (i / steps) * 0.45) * (i % perNode === 0 ? 1.12 : 1));
    api.tube(pts, radii, { slot: 'bark', segments: 8, tiling: 3, cap: true });
    for (let n = 2; n <= p.nodes; n++) {
      const node = pts[n * perNode];
      for (let k = 0; k < p.leaves; k++) {
        const az = api.range(0, api.TAU);
        const ld = vec.norm([Math.cos(az), api.range(0.1, 0.6), Math.sin(az)]);
        const len = p.leafSize * api.range(0.7, 1.2);
        api.leaf(node, ld, { length: len, width: len * 0.22, droop: 0.4, roll: api.range(-0.5, 0.5) });
      }
    }
  }
}
`;

const ALOE = `// Spiral Aloe — rosette succulent built from folded leaf cards in a golden-angle spiral.
const description = 'Rosette succulent: fleshy pointed leaves in a golden-angle spiral.';

const params = {
  leaves: { value: 30,   min: 3,    max: 120, step: 1,    label: 'Leaves' },
  size:   { value: 0.6,  min: 0.1,  max: 3,   step: 0.05, label: 'Leaf Length' },
  width:  { value: 0.13, min: 0.02, max: 0.6, step: 0.01, label: 'Leaf Width' },
  open:   { value: 60,   min: 5,    max: 110, step: 1,    label: 'Opening (deg)' },
  curl:   { value: 0.35, min: -1,   max: 1.5, step: 0.05, label: 'Curl' },
  stem:   { value: 0.08, min: 0,    max: 0.5, step: 0.01, label: 'Rosette Height' },
};

function generate(p, api) {
  const { vec } = api;
  for (let i = 0; i < p.leaves; i++) {
    const t = i / p.leaves;                 // 0 = outer (oldest) leaf
    const az = i * 2.39996 + api.range(-0.05, 0.05);
    const open = api.deg(p.open * (1 - t * 0.75));
    const out = [Math.cos(az), 0, Math.sin(az)];
    const dir = vec.add(vec.scale([0, 1, 0], Math.cos(open)), vec.scale(out, Math.sin(open)));
    const len = p.size * (1 - t * 0.6) * api.range(0.9, 1.1);
    api.leaf([0, p.stem * t, 0], dir, { length: len, width: p.width * (1 - t * 0.4), droop: p.curl, fold: 0.35 });
  }
}
`;

const CRYSTAL = `// Rune Crystal Tree — composes the built-in tree generator with hand-built glowing crystals
// made from raw vertices/triangles (slot "detail").
const description = 'Built-in tree + raw-geometry rune crystals growing in a ring around it.';

const params = {
  treeHeight:  { value: 4,    min: 1,   max: 12,  step: 0.1,  label: 'Tree Height' },
  crystals:    { value: 16,   min: 0,   max: 80,  step: 1,    label: 'Crystals' },
  crystalSize: { value: 0.45, min: 0.05,max: 2,   step: 0.01, label: 'Crystal Size' },
  ring:        { value: 2.4,  min: 0.3, max: 8,   step: 0.1,  label: 'Ring Radius' },
};

function crystal(api, c, h, r, up) {
  const { vec } = api;
  const sides = 6;
  const s1 = vec.perp(up), s2 = vec.cross(up, s1);
  const ring = (y, rr) => Array.from({ length: sides }, (_, k) => {
    const a = (k / sides) * api.TAU;
    return vec.add(vec.add(c, vec.scale(up, y)), vec.add(vec.scale(s1, Math.cos(a) * rr), vec.scale(s2, Math.sin(a) * rr)));
  });
  const lo = ring(0, r), hi = ring(h * 0.72, r * 0.9), tip = vec.add(c, vec.scale(up, h));
  for (let k = 0; k < sides; k++) {
    const k2 = (k + 1) % sides;
    const mid = vec.scale(vec.add(lo[k], lo[k2]), 0.5);
    const n = vec.norm(vec.sub(mid, vec.add(c, vec.scale(up, vec.dot(vec.sub(mid, c), up)))));
    const a = api.vertex(lo[k], n, [0, 1]), b = api.vertex(lo[k2], n, [1, 1]);
    const d = api.vertex(hi[k2], n, [1, 0.3]), e = api.vertex(hi[k], n, [0, 0.3]);
    api.triangle(a, b, d, 'detail'); api.triangle(a, d, e, 'detail');
    const nt = vec.norm(vec.add(n, up));
    api.triangle(api.vertex(hi[k], nt, [0, 0.3]), api.vertex(hi[k2], nt, [1, 0.3]), api.vertex(tip, nt, [0.5, 0]), 'detail');
  }
}

function generate(p, api) {
  api.plant({ kind: 'tree', seed: p.seed, height: p.treeHeight, trunk_radius: p.treeHeight * 0.06, levels: 3, branches: 5,
    sub_branches: 4, branch_angle: 55, branch_start: 0.45, length_ratio: 0.65, gravity: -0.3, wander: 0.7,
    crown_shape: -0.4, leaf_density: 1.6, leaf_size: 0.3, leaf_aspect: 0.45, leaf_droop: 0.4 });
  for (let i = 0; i < p.crystals; i++) {
    const a = (i / p.crystals) * api.TAU + api.range(-0.2, 0.2);
    const r = p.ring * api.range(0.75, 1.25);
    const c = [Math.cos(a) * r, -0.05, Math.sin(a) * r];
    const up = api.vec.norm([Math.cos(a) * api.range(0.1, 0.6), 1, Math.sin(a) * api.range(0.1, 0.6)]);
    const s = p.crystalSize * api.range(0.5, 1.3);
    crystal(api, c, s * 2.2, s * 0.32, up);
  }
}
`;

export const EXAMPLE_SCRIPTS = [
  { id: 'scr_bamboo', name: 'BambooGrove', source: BAMBOO },
  { id: 'scr_aloe', name: 'SpiralAloe', source: ALOE },
  { id: 'scr_crystal', name: 'RuneCrystalTree', source: CRYSTAL },
];

export const EXAMPLE_MATERIALS = [
  { id: 'mat_rune_crystal', name: 'Rune Crystal', size: 256, roughness: 0.15, metallic: 0, normal_strength: 0.6, cutout: 0, double_sided: true, blocks: [
    { rune: 'fill', color_a: [0.3, 0.75, 0.95] },
    { rune: 'gradient', blend: 'multiply', color_a: [1, 1, 1], color_b: [0.35, 0.45, 0.8] },
    { rune: 'glyph', count: 3, seed: 5, threshold: 0.8, scale: 0.7, contrast: 0.5, color_a: [0.7, 1, 1], color_b: [0.3, 0.8, 1], emission: 2.2, height: -0.3 },
  ] },
];

export const EXAMPLE_PREFABS = [
  { id: 'pf_bamboo', name: 'Bamboo Grove', params: { kind: 'script', seed: 3 }, script: 'scr_bamboo', script_params: {}, materials: { bark: 'mat_stem_green', leaf: 'mat_palm_frond' } },
  { id: 'pf_aloe', name: 'Spiral Aloe', params: { kind: 'script', seed: 5 }, script: 'scr_aloe', script_params: {}, materials: { leaf: 'mat_grass_blade' } },
  { id: 'pf_crystal_tree', name: 'Rune Crystal Tree', params: { kind: 'script', seed: 21 }, script: 'scr_crystal', script_params: {}, materials: { bark: 'mat_runebark', leaf: 'mat_glow_leaf', detail: 'mat_rune_crystal' } },
];

export const SCRIPT_TEMPLATE = `// New Plant Script
const description = 'Describe what this generates.';

// Exposed parameters appear as sliders in the Inspector (p.seed is always provided).
const params = {
  height: { value: 2, min: 0.1, max: 10, step: 0.1, label: 'Height' },
  leaves: { value: 12, min: 0, max: 100, step: 1, label: 'Leaves' },
};

function generate(p, api) {
  const { vec } = api;
  const stem = api.path([0, 0, 0], [0, 1, 0], p.height, 12, (d) => vec.add(d, vec.scale(api.unit(), 0.05)));
  api.tube(stem, [0.04, 0.01], { slot: 'bark' });
  for (let i = 0; i < p.leaves; i++) {
    const t = 0.2 + 0.8 * (i / Math.max(1, p.leaves));
    const at = stem[Math.round(t * (stem.length - 1))];
    const az = i * 2.39996;
    api.leaf(at, [Math.cos(az), 0.4, Math.sin(az)], { length: 0.3, width: 0.15, droop: 0.3 });
  }
}
`;

export const SCRIPT_API_DOC = `Plant Script API — function generate(p, api)
p            your declared params (+ p.seed)
api.tube(points, radii, {slot, segments, tiling, ribs, ribAmp, cap})  radii: number, per-point list, or [base, …, tip] (resampled)
api.leaf(base, dir, {length, width, droop, fold, roll, slot})
api.lathe(origin, axis, [[r, y]...], {segments, slot, flip})
api.plant({kind, ...plantParams}, {position, yaw, scale})   built-in generators
api.path(start, dir, length, steps, steer(d, t, i) → d)     returns points
api.vertex(p, n, uv) → index;  api.triangle(a, b, c, slot)  raw geometry
api.random() range(a,b) int(a,b) chance(p) pick(arr) unit()  seeded RNG
api.noise(x, y, z)   api.vec.{add sub scale dot cross len norm lerp rotate perp}
api.deg(d)  api.PI  api.TAU  api.log(...)
slots: 'bark' | 'leaf' | 'petal' | 'detail'   (materials assigned on the prefab)
Limits: 4 s per run, 3M vertices. Runs in a sandboxed worker (no DOM / network).`;
