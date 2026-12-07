// MCP tool surface. Every editor capability is a tool with a JSON Schema so an AI agent
// can drive RuneFlora through a browser MCP (window.RuneFlora.mcp) or WebMCP (navigator.modelContext).
import { clone } from './editor.js';
import { SCRIPT_API_DOC, SCRIPT_TEMPLATE } from './examples.js';

const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };

export function createMCP(ed, ui) {
  const S = ed.schema;
  const plantProps = {};
  for (const f of S.plant_fields) plantProps[f.key] = { type: f.type === 'int' ? 'integer' : 'number', minimum: f.min, maximum: f.max, description: `${f.label}. ${f.tip} (kinds: ${f.kinds.join(', ')})` };
  plantProps.kind = { type: 'string', enum: S.plant_kinds };
  const runeNames = Object.keys(S.runes);
  const blockSchema = {
    type: 'object', required: ['rune'],
    description: 'A Rune Block. Fields not used by a rune are ignored. Colours are linear-ish sRGB triples 0..1.',
    properties: {
      rune: { type: 'string', enum: runeNames, description: runeNames.map((r) => `${r}: ${S.runes[r].desc}`).join(' | ') },
      enabled: { type: 'boolean' }, blend: { type: 'string', enum: S.blend_modes }, opacity: { type: 'number', minimum: 0, maximum: 1 },
      color_a: vec3, color_b: vec3, scale: { type: 'number' }, stretch: { type: 'number' }, octaves: { type: 'integer' }, seed: { type: 'integer' },
      contrast: { type: 'number' }, threshold: { type: 'number' }, height: { type: 'number' }, roughness: { type: 'number', description: '-1 = leave unchanged' },
      emission: { type: 'number' }, shape: { type: 'string' }, count: { type: 'integer' },
    },
  };
  const matProps = {
    name: { type: 'string' }, size: { type: 'integer', enum: [64, 128, 256, 512, 1024, 2048] }, roughness: { type: 'number' }, metallic: { type: 'number' },
    normal_strength: { type: 'number' }, cutout: { type: 'number', description: 'Alpha cutoff, 0 = opaque; use ~0.5 for leaves/petals' }, double_sided: { type: 'boolean' },
    blocks: { type: 'array', items: blockSchema, description: 'Rune stack evaluated top to bottom' },
  };
  const slotMap = { type: 'object', description: 'slot → material id or name. Slots: bark, leaf, petal, detail', properties: { bark: { type: 'string' }, leaf: { type: 'string' }, petal: { type: 'string' }, detail: { type: 'string' } } };

  const summary = (o) => ({ id: o.id, name: o.name, type: o.type, prefab: o.prefab, parent: o.parent, active: o.active, position: o.position, rotation: o.rotation, scale: o.scale });
  const matRef = (map) => { const out = {}; for (const [k, v] of Object.entries(map || {})) { const m = ed.resolveAsset(v, 'material'); if (!m) throw new Error(`Unknown material '${v}' for slot ${k}`); out[k] = m.id; } return out; };
  const view = () => ui.vp;

  const tools = [
    { name: 'runeflora_guide', description: 'Read first. How RuneFlora works (prefabs, rune materials, scene, export) and recommended workflows for an AI agent.', inputSchema: { type: 'object', properties: {} },
      run: () => ({ guide: guide() }) },
    { name: 'get_schema', description: 'Full field schema: plant kinds + parameters (with ranges and which kinds use them), rune block types and their fields, blend modes, export formats.', inputSchema: { type: 'object', properties: {} },
      run: () => S },
    { name: 'list_assets', description: 'List all plant prefabs and rune materials in the project (ids, names, kinds, slot materials).', inputSchema: { type: 'object', properties: {} },
      run: () => ({
        prefabs: ed.prefabs.map((p) => ({ id: p.id, name: p.name, kind: p.params.kind, materials: p.materials, instances: ed.objects.filter((o) => o.prefab === p.id).length })),
        materials: ed.materials.map((m) => ({ id: m.id, name: m.name, runes: m.blocks.map((b) => b.rune), cutout: m.cutout, size: m.size })),
        scripts: ed.scriptAssets.map((sc) => ({ id: sc.id, name: sc.name, lines: sc.source.split('\n').length, used_by: ed.prefabs.filter((p) => p.script === sc.id).map((p) => p.id) })),
      }) },
    { name: 'get_script_api', description: 'Reference for the Plant Script API (what generate(p, api) can call) plus a working template script.', inputSchema: { type: 'object', properties: {} },
      run: () => ({ api: SCRIPT_API_DOC, template: SCRIPT_TEMPLATE, examples: ed.scriptAssets.slice(0, 3).map((sc) => ({ name: sc.name, source: sc.source })) }) },
    { name: 'test_script', description: 'Compile and run Plant Script source in the sandbox WITHOUT saving it. Returns triangle/vertex counts, declared params, logs, or the error with line number. Use before create_script/update_script.', inputSchema: { type: 'object', required: ['source'], properties: { source: { type: 'string' }, params: { type: 'object' }, seed: { type: 'integer' } } },
      run: (a) => ed.testScript(a.source, a.params || {}, a.seed ?? 1).catch((e) => { throw new Error(`${e.message}${e.line ? ` (line ${e.line})` : ''}`); }) },
    { name: 'create_script', description: 'Create a Plant Script asset: JavaScript defining `const params = {...}` and `function generate(p, api)` (see get_script_api). Validated in the sandbox first. Optionally creates a prefab using it and places it in the scene.', inputSchema: { type: 'object', required: ['name', 'source'], properties: { name: { type: 'string' }, source: { type: 'string' }, create_prefab: { type: 'boolean' }, materials: slotMap, script_params: { type: 'object' }, position: vec3 } },
      run: async (a) => {
        const test = await ed.testScript(a.source).catch((e) => { throw new Error(`Script failed: ${e.message}${e.line ? ` (line ${e.line})` : ''}`); });
        const sc = ed.createScript({ name: a.name, source: a.source });
        let prefab = null, object = null;
        if (a.create_prefab) {
          const p = ed.createPrefab({ kind: 'script', name: a.name.replace(/([a-z])([A-Z])/g, '$1 $2'), script: sc.id, script_params: a.script_params, materials: a.materials ? matRef(a.materials) : undefined });
          prefab = p.id; object = ed.instantiate(p.id, { position: a.position || [0, 0, 0] }).id; ed.select('object', object);
        } else ed.select('script', sc.id);
        return { id: sc.id, name: sc.name, prefab, object, test };
      } },
    { name: 'update_script', description: 'Replace a Plant Script\'s source (validated first). Every prefab using it regenerates.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, source: { type: 'string' }, name: { type: 'string' } } },
      run: async (a) => {
        const sc = ed.resolveAsset(a.id, 'script'); if (!sc) throw new Error(`No script '${a.id}'`);
        let test = null;
        if (a.source !== undefined) test = await ed.testScript(a.source).catch((e) => { throw new Error(`Script failed: ${e.message}${e.line ? ` (line ${e.line})` : ''}`); });
        ed.updateScript(sc.id, { source: a.source, name: a.name });
        return { id: sc.id, test };
      } },
    { name: 'get_asset', description: 'Get the full JSON of a prefab or rune material by id or name.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      run: ({ id }) => { const a = ed.resolveAsset(id); if (!a) throw new Error(`No asset '${id}'`); return a; } },
    { name: 'create_rune_material', description: 'Create a Rune Block material. Leaves/petals need a "leaf"/"petal" rune plus cutout≈0.5 and double_sided=true. Returns the new material id.', inputSchema: { type: 'object', required: ['name', 'blocks'], properties: matProps },
      run: (a) => { const m = ed.createMaterial(a); ed.select('material', m.id); return { id: m.id, name: m.name }; } },
    { name: 'update_rune_material', description: 'Patch a rune material. Passing "blocks" replaces the whole stack; use set_rune_block to edit one block.', inputSchema: { type: 'object', required: ['id'], properties: Object.assign({ id: { type: 'string' } }, matProps) },
      run: (a) => { const m = ed.resolveAsset(a.id, 'material'); if (!m) throw new Error(`No material '${a.id}'`); const p = clone(a); delete p.id; ed.updateMaterial(m.id, p); return { id: m.id }; } },
    { name: 'set_rune_block', description: 'Edit, insert or remove one block in a material\'s rune stack. action: "update" (merge fields into blocks[index]), "insert" (insert block at index, default end), "remove".', inputSchema: { type: 'object', required: ['material', 'action'], properties: { material: { type: 'string' }, action: { type: 'string', enum: ['update', 'insert', 'remove'] }, index: { type: 'integer' }, block: blockSchema } },
      run: ({ material, action, index, block }) => {
        const m = ed.resolveAsset(material, 'material'); if (!m) throw new Error(`No material '${material}'`);
        const blocks = clone(m.blocks);
        if (action === 'insert') blocks.splice(index ?? blocks.length, 0, block);
        else if (action === 'remove') blocks.splice(index, 1);
        else { if (!blocks[index]) throw new Error(`No block at index ${index}`); Object.assign(blocks[index], block); }
        ed.updateMaterial(m.id, { blocks }); return { id: m.id, blocks: m.blocks.length };
      } },
    { name: 'create_plant_prefab', description: 'Create a plant prefab. kind is a built-in generator, or "script" with `script` (a Plant Script id/name) and `script_params`. Unspecified params come from "base" (a prefab id/name) or the first built-in of that kind.', inputSchema: { type: 'object', required: ['kind'], properties: { name: { type: 'string' }, kind: { type: 'string', enum: [...S.plant_kinds, 'script'] }, base: { type: 'string' }, script: { type: 'string' }, script_params: { type: 'object' }, params: { type: 'object', properties: plantProps }, materials: slotMap, instantiate: { type: 'boolean', description: 'Also place one in the scene' }, position: vec3 } },
      run: (a) => {
        const p = ed.createPrefab({ name: a.name, kind: a.kind, base: a.base, params: a.params, materials: a.materials ? matRef(a.materials) : undefined, script: a.script, script_params: a.script_params });
        let obj; if (a.instantiate) { obj = ed.instantiate(p.id, { position: a.position || [0, 0, 0] }); ed.select('object', obj.id); } else ed.select('prefab', p.id);
        return { id: p.id, name: p.name, object: obj?.id };
      } },
    { name: 'update_plant_prefab', description: 'Merge params / slot materials / name / script / script_params into an existing prefab. All instances in the scene update.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, name: { type: 'string' }, params: { type: 'object', properties: plantProps }, materials: slotMap, script: { type: 'string' }, script_params: { type: 'object' } } },
      run: (a) => { const p = ed.resolveAsset(a.id, 'prefab'); if (!p) throw new Error(`No prefab '${a.id}'`); ed.updatePrefab(p.id, { name: a.name, params: a.params, materials: matRef(a.materials), script: a.script, script_params: a.script_params }); return { id: p.id, params: p.params, script: p.script, script_params: p.script_params }; } },
    { name: 'delete_asset', description: 'Delete a prefab or material (by id or name).', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      run: ({ id }) => { const a = ed.resolveAsset(id); if (!a) throw new Error(`No asset '${id}'`); ed.deleteAsset(a.id); return { deleted: a.id }; } },
    { name: 'list_scene', description: 'List scene GameObjects (camera, light, wind zone, empties, plant instances) with transforms and hierarchy.', inputSchema: { type: 'object', properties: {} },
      run: () => ({ scene: ed.project.scene.name, objects: ed.objects.map(summary) }) },
    { name: 'instantiate', description: 'Place a prefab in the scene. Rotation is Euler degrees (Unity order). Returns object id.', inputSchema: { type: 'object', required: ['prefab'], properties: { prefab: { type: 'string' }, name: { type: 'string' }, position: vec3, rotation: vec3, scale: vec3, parent: { type: 'string' } } },
      run: (a) => { const o = ed.instantiate(a.prefab, a); ed.select('object', o.id); return summary(o); } },
    { name: 'scatter', description: 'Populate an area with random instances of one or more prefabs (grouped under a new parent).', inputSchema: { type: 'object', required: ['prefabs'], properties: { prefabs: { type: 'array', items: { type: 'string' } }, count: { type: 'integer' }, radius: { type: 'number' }, center: vec3, shape: { type: 'string', enum: ['circle', 'square'] }, min_distance: { type: 'number' }, scale_min: { type: 'number' }, scale_max: { type: 'number' }, seed: { type: 'integer' }, random_rotation: { type: 'boolean' }, name: { type: 'string' } } },
      run: (a) => { const r = ed.scatter(a); return { group: r.group.id, count: r.count }; } },
    { name: 'update_object', description: 'Modify a scene object: name, position, rotation, scale, active, parent (id or null), prefab, light {color,intensity}, camera {fov}, wind {main,turbulence}.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, name: { type: 'string' }, position: vec3, rotation: vec3, scale: vec3, active: { type: 'boolean' }, parent: { type: ['string', 'null'] }, prefab: { type: 'string' }, light: { type: 'object' }, camera: { type: 'object' }, wind: { type: 'object' } } },
      run: (a) => summary(ed.updateObject(a.id, a)) },
    { name: 'delete_object', description: 'Delete a scene object and its children.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      run: ({ id }) => { if (!ed.deleteObject(id)) throw new Error(`No object '${id}'`); return { deleted: id }; } },
    { name: 'clear_scene', description: 'Remove all plants/empties from the scene (keeps camera, light and wind zone).', inputSchema: { type: 'object', properties: {} },
      run: () => { ed.clearScene(true); return { objects: ed.objects.length }; } },
    { name: 'select', description: 'Select an object, prefab, material or script so it shows in the Inspector.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, kind: { type: 'string', enum: ['object', 'prefab', 'material', 'script'] } } },
      run: ({ id, kind }) => {
        const o = (!kind || kind === 'object') && ed.resolveObject(id);
        if (o) { ed.select('object', o.id); return { selected: o.id, kind: 'object' }; }
        const a = ed.resolveAsset(id, kind); if (!a) throw new Error(`Nothing named '${id}'`);
        const k = ed.assetKind(a.id); ui.pingAsset(a.id); return { selected: a.id, kind: k };
      } },
    { name: 'set_view', description: 'Control the editor view: which tab (scene|game), scene camera orbit (target, yaw/pitch in degrees, distance), frame an object or everything, toggle play (wind animation).', inputSchema: { type: 'object', properties: { view: { type: 'string', enum: ['scene', 'game'] }, target: vec3, yaw: { type: 'number' }, pitch: { type: 'number' }, distance: { type: 'number' }, frame: { type: 'string', description: 'object id/name, or "all"' }, play: { type: 'boolean' }, shadows: { type: 'boolean' }, grid: { type: 'boolean' } } },
      run: (a) => {
        const v = view();
        if (a.view) ui.setView(a.view);
        if (a.frame === 'all') v.frameAll(); else if (a.frame) { const o = ed.resolveObject(a.frame); if (o) { ed.select('object', o.id); v.frameSelected(); } }
        if (a.target) v.cam.target = a.target; if (a.yaw !== undefined) v.cam.yaw = a.yaw * Math.PI / 180; if (a.pitch !== undefined) v.cam.pitch = a.pitch * Math.PI / 180; if (a.distance) v.cam.dist = a.distance;
        if (a.play !== undefined && a.play !== ed.playing) ui.togglePlay();
        if (a.shadows !== undefined) ed.settings.shadows = a.shadows; if (a.grid !== undefined) ed.settings.grid = a.grid;
        ed.dirty = true;
        return { view: ed.settings.view, camera: { target: v.cam.target, yaw: v.cam.yaw * 180 / Math.PI, pitch: v.cam.pitch * 180 / Math.PI, distance: v.cam.dist }, playing: ed.playing };
      } },
    { name: 'capture_view', description: 'Render the current Scene/Game view and return it as a PNG data URL so you can inspect your work. Optionally waits for pending texture bakes first.', inputSchema: { type: 'object', properties: { width: { type: 'integer', description: 'Downscale to this width (default 768)' }, wait_for_bakes: { type: 'boolean' } } },
      run: async ({ width = 768, wait_for_bakes = true }) => {
        if (wait_for_bakes) await settle(ed);
        const url = view().capture(width);
        return { image: url, width, view: ed.settings.view };
      } },
    { name: 'render_asset_preview', description: 'Return the thumbnail (PNG data URL) of a prefab or material after it finishes baking.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      run: async ({ id }) => {
        const a = ed.resolveAsset(id); if (!a) throw new Error(`No asset '${id}'`);
        for (let i = 0; i < 120; i++) { const t = ed.thumbs[a.id]; if (t && t.key && ed.processThumbs() === false && ed.thumbs[a.id] === t) break; await sleep(100); ed.dirty = true; }
        return { id: a.id, image: ed.thumbs[a.id]?.url || null };
      } },
    { name: 'export_model', description: 'Export geometry + baked textures. format: glb | gltf (zip) | obj (zip) | ply | stl. target: "scene", "selection", "prefabs" or a prefab/object id or name. By default triggers a browser download; set return_base64 to get the bytes back instead.', inputSchema: { type: 'object', properties: { format: { type: 'string', enum: Object.keys(S.export_formats.models) }, target: { type: 'string' }, scale: { type: 'number' }, texture_size: { type: 'integer' }, download: { type: 'boolean' }, return_base64: { type: 'boolean' } } },
      run: async (a) => {
        const r = await ed.exportModel({ format: a.format || 'glb', target: a.target || 'scene', scale: a.scale || 1, texture_size: a.texture_size || 0 });
        return deliver(r, a);
      } },
    { name: 'export_material_pack', description: 'Bake rune materials into an engine-ready pack (zip). format: unity (URP .mat + .meta) | godot (.tres) | generic (PNG maps + JSON). materials: "used", "all", or an array of ids/names.', inputSchema: { type: 'object', properties: { format: { type: 'string', enum: Object.keys(S.export_formats.materials) }, materials: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }, size: { type: 'integer' }, download: { type: 'boolean' }, return_base64: { type: 'boolean' } } },
      run: async (a) => deliver(await ed.exportMaterials({ format: a.format || 'generic', materials: a.materials || 'used', size: a.size || 0 }), a) },
    { name: 'import_starter_pack', description: 'Projects start empty. This adds the built-in example library (12 plant prefabs, 22 Rune Materials, 3 Plant Scripts) — useful as bases/templates. sample_scene:true also loads the sample garden scene.', inputSchema: { type: 'object', properties: { sample_scene: { type: 'boolean' } } },
      run: (a) => ed.importStarterPack({ sampleScene: !!a.sample_scene }) },
    { name: 'undo', description: 'Undo the last change.', inputSchema: { type: 'object', properties: {} }, run: () => ({ undone: ed.undo(), now: ed.undoStack[ed.undoIndex]?.label }) },
    { name: 'redo', description: 'Redo.', inputSchema: { type: 'object', properties: {} }, run: () => ({ redone: ed.redo(), now: ed.undoStack[ed.undoIndex]?.label }) },
    { name: 'get_console', description: 'Read recent editor console messages (info/warn/error/mcp).', inputSchema: { type: 'object', properties: { limit: { type: 'integer' } } },
      run: ({ limit = 30 }) => ed.logs.slice(-limit).map((l) => ({ type: l.type, msg: l.msg, count: l.count, time: l.time.toISOString() })) },
    { name: 'get_project', description: 'Return the whole project JSON (materials, prefabs, scene) — useful for saving or diffing.', inputSchema: { type: 'object', properties: {} }, run: () => ed.project },
    { name: 'load_project', description: 'Replace the whole project with the given JSON ({materials, prefabs, scene}). Undoable.', inputSchema: { type: 'object', required: ['project'], properties: { project: { type: 'object' } } },
      run: ({ project }) => { ed.loadProject(clone(project), 'MCP Load Project'); return { materials: ed.materials.length, prefabs: ed.prefabs.length, objects: ed.objects.length }; } },
  ];

  const activity = [];
  async function call(name, args = {}) {
    const t = tools.find((x) => x.name === name);
    const t0 = performance.now();
    const rec = { name, time: new Date(), ok: true, ms: 0 };
    try {
      if (!t) throw new Error(`Unknown tool '${name}'. Call RuneFlora.mcp.list() for the tool list.`);
      const res = await t.run(args || {});
      rec.ms = Math.round(performance.now() - t0);
      ed.log('mcp', `MCP ${name}(${short(args)}) → ok`);
      return res;
    } catch (e) {
      rec.ok = false; rec.error = e.message; rec.ms = Math.round(performance.now() - t0);
      ed.log('mcp', `MCP ${name}(${short(args)}) → ${e.message}`);
      throw e;
    } finally { activity.push(rec); if (activity.length > 200) activity.shift(); ed.emit('mcp'); }
  }

  function guide() {
    return `RuneFlora — procedural vegetation editor (Rust/WASM core, Unity-style UI).

CONCEPTS
- Plant Prefab = {kind, params, materials{slot: materialId}}. Kinds: ${S.plant_kinds.join(', ')}.
  Material slots: bark (trunk/stem), leaf, petal (petals / mushroom cap), detail (flower centre / gills).
- Rune Material = a stack of Rune Blocks evaluated top→bottom per pixel, baked to albedo/normal/ORM/height/emission.
  Runes: ${Object.entries(S.runes).map(([k, r]) => `${k} (${r.desc})`).join('; ')}.
  Leaf/petal textures: base of leaf is v=0 (top of image). Set cutout≈0.5 and double_sided=true.
- Scene = GameObjects (camera, light, wind, empty, plant instances). Editing a prefab updates every instance.
- Plant Script = JavaScript you write that defines NEW procedural generators: \`const params = {...}\` + \`function generate(p, api)\`.
  api.tube / leaf / lathe / plant (embed built-ins) / path / vertex+triangle (raw) / seeded random / noise / vec math.
  Runs in a sandboxed worker (4 s, 3M verts). Prefab kind "script" uses it; its params become Inspector sliders.
  Workflow: get_script_api → test_script → create_script {create_prefab:true} → capture_view → update_script.

WORKFLOW
0. New projects are EMPTY (only Main Camera + Directional Light). Build assets from scratch, or call import_starter_pack for ready-made bases.
1. list_assets / get_schema to see what exists and valid ranges.
2. create_rune_material for bark + leaf (start from get_asset on a similar built-in, tweak colours/runes).
3. create_plant_prefab {kind, base, params, materials, instantiate:true}.
4. capture_view (wait_for_bakes) to look at the result; set_view {frame: id} to zoom in. Iterate with update_plant_prefab / set_rune_block.
5. scatter to populate; export_model (glb/gltf/obj/ply/stl) and export_material_pack (unity/godot/generic).

TIPS
- Branch shape: levels, branches, sub_branches, branch_angle, length_ratio, gravity (+droop / −reach up), crown_shape (-1..1).
- Willow: high gravity + small leaf_aspect. Conifer: kind conifer, branch_angle ~100, crown_shape 1.
- Glowing runes: add a "glyph" block with emission > 0.
- When no built-in kind fits (bamboo, succulents, vines, coral, crystals…) WRITE A SCRIPT.
- All tools accept ids or exact names. Everything is undoable (undo/redo).

ACCESS (the MCP server runs inside the page — no install)
- Direct:        await RuneFlora.mcp.call(name, args)
- JSON-RPC:      await RuneFlora.mcp.request('tools/call', {name, arguments})
- postMessage:   window.postMessage({jsonrpc:'2.0', id:1, method:'tools/list'}, origin)
- BroadcastChannel('runeflora-mcp') from any same-origin tab
- WebMCP (navigator.modelContext) when the browser supports it`;
  }

  // ------------------------------------------------------------------ MCP JSON-RPC server (in-browser)
  /** Convert a tool result into MCP content blocks (images become real image content). */
  function toContent(res) {
    const content = [];
    if (res && typeof res.image === 'string' && res.image.startsWith('data:image/')) {
      const [head, data] = res.image.split(',');
      content.push({ type: 'image', data, mimeType: head.slice(5, head.indexOf(';')) });
      const meta = Object.assign({}, res); delete meta.image;
      content.push({ type: 'text', text: JSON.stringify(meta) });
    } else content.push({ type: 'text', text: typeof res === 'string' ? res : JSON.stringify(res, null, 1) });
    return content;
  }

  const resources = [
    { uri: 'runeflora://guide', name: 'RuneFlora guide', description: 'Concepts and recommended workflow for agents', mimeType: 'text/plain', read: () => guide() },
    { uri: 'runeflora://schema', name: 'Field schema', description: 'Plant parameters, rune blocks, export formats', mimeType: 'application/json', read: () => JSON.stringify(S) },
    { uri: 'runeflora://project', name: 'Current project', description: 'Materials, prefabs and scene as JSON', mimeType: 'application/json', read: () => JSON.stringify(ed.project) },
  ];
  const prompts = [
    { name: 'design_plant', description: 'Design a new plant species (materials + prefab), place it and review a capture.', arguments: [{ name: 'description', description: 'What the plant should look like', required: true }],
      text: (a) => `Using the RuneFlora tools, design this plant: "${a.description}". Read runeflora://guide first. Create bark and leaf Rune Materials, create a plant prefab with instantiate:true, then call capture_view and iterate until it matches. Finish by reporting the prefab id.` },
    { name: 'populate_biome', description: 'Populate the scene with a themed biome using scatter.', arguments: [{ name: 'biome', description: 'e.g. temperate forest, desert, meadow', required: true }],
      text: (a) => `Populate the RuneFlora scene as a "${a.biome}" biome: pick or create suitable prefabs, use scatter with sensible spacing, frame the result with set_view and capture_view.` },
  ];
  const PROTOCOL = '2025-06-18';
  const serverInfo = { name: 'runeflora', title: 'RuneFlora (in-browser)', version: ed.wasm.version() };
  const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

  /** Handle one MCP JSON-RPC message. Returns the response, or null for notifications. */
  async function handle(msg) {
    if (Array.isArray(msg)) { const out = (await Promise.all(msg.map(handle))).filter(Boolean); return out.length ? out : null; }
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcErr(msg?.id ?? null, -32600, 'Invalid Request');
    const { id, method, params = {} } = msg;
    const isNote = id === undefined || id === null;
    const ok = (result) => (isNote ? null : { jsonrpc: '2.0', id, result });
    try {
      switch (method) {
        case 'initialize':
          return ok({ protocolVersion: params.protocolVersion || PROTOCOL, capabilities: { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false }, logging: {} }, serverInfo, instructions: guide() });
        case 'notifications/initialized': case 'notifications/cancelled': return null;
        case 'ping': return ok({});
        case 'tools/list': return ok({ tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
        case 'tools/call': {
          if (!tools.some((t) => t.name === params.name)) return rpcErr(id, -32602, `Unknown tool: ${params.name}`);
          try { return ok({ content: toContent(await call(params.name, params.arguments || {})), isError: false }); }
          catch (e) { return ok({ content: [{ type: 'text', text: e.message }], isError: true }); }
        }
        case 'resources/list': return ok({ resources: resources.map(({ read, ...r }) => r) });
        case 'resources/read': {
          const r = resources.find((x) => x.uri === params.uri); if (!r) return rpcErr(id, -32002, `Resource not found: ${params.uri}`);
          return ok({ contents: [{ uri: r.uri, mimeType: r.mimeType, text: r.read() }] });
        }
        case 'prompts/list': return ok({ prompts: prompts.map(({ text, ...p }) => p) });
        case 'prompts/get': {
          const p = prompts.find((x) => x.name === params.name); if (!p) return rpcErr(id, -32602, `Unknown prompt: ${params.name}`);
          return ok({ description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(params.arguments || {}) } }] });
        }
        case 'logging/setLevel': return ok({});
        default: return isNote ? null : rpcErr(id, -32601, `Method not found: ${method}`);
      }
    } catch (e) { return isNote ? null : rpcErr(id, -32603, e.message); }
  }

  // Transport 1: window.postMessage — same origin, or origins allowed via ?mcp_origin=https://a,https://b
  const allowed = new Set([location.origin, ...(new URLSearchParams(location.search).get('mcp_origin') || '').split(',').filter(Boolean)]);
  window.addEventListener('message', async (ev) => {
    const d = ev.data; if (!d || d.jsonrpc !== '2.0' || !d.method) return;
    if (!allowed.has(ev.origin)) return;
    const res = await handle(d);
    if (res && ev.source) ev.source.postMessage(res, ev.origin === 'null' ? '*' : ev.origin);
  });
  // Transport 2: BroadcastChannel — any same-origin tab/worker can be an MCP client.
  let channel = null;
  try {
    channel = new BroadcastChannel('runeflora-mcp');
    channel.onmessage = async (ev) => { const d = ev.data; if (!d || d.jsonrpc !== '2.0' || !d.method) return; const res = await handle(d); if (res) channel.postMessage(res); };
  } catch { /* BroadcastChannel unsupported */ }

  // Transport 3: WebMCP (navigator.modelContext) when the browser exposes it.
  let webmcpStatus = 'absent';
  try {
    const mc = navigator.modelContext;
    if (mc) {
      const defs = tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema,
        execute: async (args) => ({ content: toContent(await call(t.name, args)) }) }));
      if (typeof mc.provideContext === 'function') mc.provideContext({ tools: defs });
      else if (typeof mc.registerTool === 'function') defs.forEach((d) => mc.registerTool(d));
      webmcpStatus = 'registered';
    }
  } catch (e) { webmcpStatus = 'error: ' + e.message; }

  let rpcSeq = 0;
  return {
    tools, call, activity, guide, webmcpStatus, handle, serverInfo, protocol: PROTOCOL,
    transports: { direct: true, postMessage: [...allowed], broadcastChannel: !!channel, webmcp: webmcpStatus === 'registered' },
    list: () => tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    /** Convenience: send a JSON-RPC request object, or (method, params). */
    request: (m, p) => handle(typeof m === 'string' ? { jsonrpc: '2.0', id: ++rpcSeq, method: m, params: p } : m),
  };
}

function short(a) { const s = JSON.stringify(a || {}); return s.length > 120 ? s.slice(0, 117) + '…' : s; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function settle(ed) {
  for (let i = 0; i < 100; i++) { ed.dirty = true; await sleep(60); if (ed.pool.busy === 0 && ed.scripts.busy === 0) { await sleep(60); if (ed.pool.busy === 0 && ed.scripts.busy === 0) break; } }
  await new Promise((r) => requestAnimationFrame(() => r()));
}
function deliver(r, a) {
  const out = { filename: r.filename, bytes: r.bytes.length };
  if (a.return_base64) {
    let s = ''; const b = r.bytes; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    out.base64 = btoa(s);
  }
  if (a.download !== false && !a.return_base64) {
    const url = URL.createObjectURL(new Blob([r.bytes], { type: r.mime }));
    const el = document.createElement('a'); el.href = url; el.download = r.filename; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000); out.downloaded = true;
  }
  return out;
}
