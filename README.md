<div align="center">

# ᚱ RuneFlora

**A procedural vegetation editor in your browser: Rust + WebAssembly core, Unity-style UI, and a built-in MCP server so AI agents can design plants, write new generators and export them.**

[![CI](https://github.com/SamG-Coder/runeflora/actions/workflows/ci.yml/badge.svg)](https://github.com/SamG-Coder/runeflora/actions/workflows/ci.yml)
[![Pages](https://github.com/SamG-Coder/runeflora/actions/workflows/pages.yml/badge.svg)](https://github.com/SamG-Coder/runeflora/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Rust](https://img.shields.io/badge/Rust-WASM-orange?logo=rust)
![MCP](https://img.shields.io/badge/MCP-in--browser-5fd6e0)

### [▶ Open the editor](https://samg-coder.github.io/runeflora/)

</div>

---

## Features

| | |
|---|---|
| 🌳 **Built-in generators** | 9 parametric, seeded generators written in Rust: tree, conifer, palm, bush, grass, fern, flower, cactus, mushroom. |
| 📜 **Plant Scripts** | Write *new* generators in JavaScript (`generate(p, api)`) using Rust geometry primitives: tubes, leaves, lathes, embedded built-ins, raw triangles. The params you declare become Inspector sliders. Scripts run in a sandboxed worker with a timeout. |
| ᚱ **Rune Block materials** | Every material is a stack of blocks (`fill · gradient · noise · voronoi · bark · stripes · spots · leaf · petal · glyph · warp · tint`). The stack bakes to tileable albedo/alpha, normal, ORM, height and emission maps. |
| 🧩 **Unity-style editor** | Hierarchy, Scene/Game views, Inspector, Project, Console. Includes Q/W/E/R gizmos, RMB fly-cam, prefabs with instances, drag-and-drop, undo/redo, Play mode with a Wind Zone, PCF shadows. |
| 📦 **Export** | Models: **GLB · glTF · OBJ+MTL · PLY · STL**. Material packs: **Unity URP** (`.mat` + `.meta`) · **Godot 4** (`.tres`) · **generic PBR** (PNG + JSON recipe). |
| 🤖 **In-browser MCP server** | 32 tools, 3 resources and 2 prompts, served by the page itself with no install. Available over JSON-RPC, `postMessage`, `BroadcastChannel` and WebMCP (`navigator.modelContext`). |

## The MCP server runs in the browser

There is no Node process and no extra install. Open the editor and the MCP server is already running inside the page. It implements the MCP JSON-RPC methods `initialize`, `tools/list`, `tools/call`, `resources/list|read`, `prompts/list|get` and `ping`.

| Transport | How a client reaches it |
|---|---|
| **Direct** (browser-automation MCPs, devtools) | `await RuneFlora.mcp.call('scatter', { prefabs: ['Grass Tuft'], count: 40 })` |
| **JSON-RPC** | `await RuneFlora.mcp.request('tools/call', { name, arguments })` |
| **`window.postMessage`** | `editor.postMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, origin)`. Same origin by default; allow others with `?mcp_origin=https://your.app` |
| **`BroadcastChannel('runeflora-mcp')`** | Any same-origin tab or worker can act as an MCP client |
| **WebMCP** | Tools are registered with `navigator.modelContext` when the browser supports it |

`capture_view` returns MCP **image content**, so the agent can look at what it built. The editor's **AI Assistant (MCP)** tab has a live JSON-RPC console and an activity log.

### Example: an agent writes a brand-new plant type

```js
await RuneFlora.mcp.call('get_script_api')                     // API reference + template
await RuneFlora.mcp.call('create_script', {
  name: 'SeaFanCoral', create_prefab: true, materials: { bark: 'Rose Petal' },
  source: `
    const params = { depth: { value: 5, min: 1, max: 7, step: 1, label: 'Depth' } };
    function grow(api, start, dir, len, r, d) {
      const pts = api.path(start, dir, len, 5, v => api.vec.add(v, api.vec.scale(api.unit(), 0.15)));
      api.tube(pts, [r, r * 0.7], { cap: d === 0 });
      if (d) for (let k = 0; k < 2; k++)
        grow(api, pts.at(-1), api.vec.norm(api.vec.add(dir, [api.range(-.6, .6), .2, 0])), len * .78, r * .7, d - 1);
    }
    function generate(p, api) { grow(api, [0, 0, 0], [0, 1, 0], 0.6, 0.06, p.depth); }` })
await RuneFlora.mcp.call('capture_view', { width: 768 })        // look at it
await RuneFlora.mcp.call('export_model', { format: 'glb', target: 'Sea Fan Coral' })
```

<details>
<summary><b>All 32 tools</b></summary>

`runeflora_guide` · `get_schema` · `list_assets` · `get_asset` · `get_script_api` · `test_script` · `create_script` · `update_script` · `create_rune_material` · `update_rune_material` · `set_rune_block` · `create_plant_prefab` · `update_plant_prefab` · `delete_asset` · `list_scene` · `instantiate` · `scatter` · `update_object` · `delete_object` · `clear_scene` · `select` · `set_view` · `capture_view` · `render_asset_preview` · `export_model` · `export_material_pack` · `import_starter_pack` · `undo` · `redo` · `get_console` · `get_project` · `load_project`

</details>

## Plant Script API

```text
generate(p, api)          p = your declared params + p.seed
api.tube(points, radii, {slot, segments, tiling, ribs, ribAmp, cap})
api.leaf(base, dir, {length, width, droop, fold, roll, slot})
api.lathe(origin, axis, [[r, y]...], {segments, slot, flip})
api.plant({kind, ...params}, {position, yaw, scale})       embed a built-in generator
api.path(start, dir, length, steps, steer)                 grow a polyline
api.vertex(p, n, uv) / api.triangle(a, b, c, slot)         raw geometry
api.random/range/int/chance/pick/unit · api.noise · api.vec.* · api.log
slots: bark | leaf | petal | detail    limits: 4 s per run, 3M vertices
```

## Empty by default, with an optional Starter Pack

New projects start **empty**: no assets, and a scene containing only a Main Camera and a Directional Light, like a new Unity scene. Build everything yourself, or let an AI build it over MCP.

**Assets › Import Starter Pack** (or the MCP tool `import_starter_pack`) adds the example library: 15 prefabs, 22 Rune Materials, and 3 Plant Scripts (**BambooGrove**, **SpiralAloe**, **RuneCrystalTree**). **File › Load Sample Garden** also adds a demo scene.

## Running locally

Requirements: Rust (stable) with the `wasm32-unknown-unknown` target, [`wasm-pack`](https://github.com/drager/wasm-pack) and Python 3 (for the dev server).

```bash
rustup target add wasm32-unknown-unknown
cargo test --release
wasm-pack build --target web --out-dir web/pkg --release
python serve.py          # http://localhost:8765
```

On Windows you can run `.\build.ps1 -Serve` instead.

## Architecture

```
src/                     Rust core → WebAssembly
  plant.rs               generators + mesh primitives (tube, leaf card, lathe)
  runes.rs               Rune Block evaluator → PBR maps
  noise.rs               tileable value / Worley noise
  export/                GLB, glTF, OBJ, PLY, STL, PNG encoder, ZIP, Unity/Godot/PBR packs
  schema.rs              single source of truth for every field (Inspector + MCP schemas)
  lib.rs                 wasm-bindgen API incl. ScriptMesh for Plant Scripts
web/
  js/editor.js           state, undo, assets, caches, exports
  js/mcp.js              in-browser MCP server (tools, resources, prompts, transports)
  js/script-worker.js    sandboxed Plant Script runner
  js/worker.js           WASM worker pool: texture bakes + exports
  js/renderer.js         WebGL2 renderer (PBR-lite, shadows, outline, picking)
  js/viewport.js · ui.js Unity-style viewport and panels
examples/export_samples.rs   writes every export format (CI artifact)
```

Texture baking and exports run in Rust/WASM workers. The UI thread only renders.

## Notes

- Projects autosave to browser storage. **File › Save Project As…** downloads a `.runeflora.json`.
- Leaf/petal textures put the leaf base at the top of the texture (v = 0). Use cutout ≈ 0.5 and double-sided.
- STL is Z-up, in metres. Unity packs target URP/Lit. Godot packs expect `res://rune_materials/…`.
- Plant Scripts run in a Web Worker with no DOM, storage or network globals. Only run scripts you trust.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and ideas are welcome via [issues](https://github.com/SamG-Coder/runeflora/issues).

## License

[MIT](LICENSE) © SamG-Coder
