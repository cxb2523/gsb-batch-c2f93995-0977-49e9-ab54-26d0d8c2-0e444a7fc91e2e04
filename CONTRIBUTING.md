# Contributing to RuneFlora

Thanks for helping! A few guidelines keep the project easy to work on.

## Setup

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack        # or use your package manager
wasm-pack build --target web --out-dir web/pkg --release
python serve.py                # http://localhost:8765 (no-cache dev server)
```

## Before opening a pull request

```bash
cargo fmt --all
cargo clippy --all-targets --release -- -D warnings
cargo test --release
```

## Project rules

- **AI-first.** Every editor capability must also be an MCP tool in `web/js/mcp.js`, with a JSON Schema and a clear description.
- **One schema.** Plant parameters, Rune Block fields and export formats are described once in `src/schema.rs`. The Inspector and the MCP schemas are generated from it.
- **Heavy work in Rust.** Geometry, texture baking and file encoding live in the Rust core and run in workers. The UI thread only renders.
- **No build step for the web UI.** Plain ES modules; keep it that way.

## Adding things

- **A built-in plant kind:** add a generator in `src/plant.rs`, a preset in `src/presets.rs`, field relevance in `src/schema.rs`, and its slots in `KIND_SLOTS` (`web/js/ui.js`).
- **A Rune Block:** add the evaluator to `src/runes.rs` and its fields to `schema::runes()`.
- **An export format:** add it in `src/export/`, register it in `lib.rs` and `schema.rs`, and add a sample to `examples/export_samples.rs`.
- **A new plant without Rust:** write a Plant Script (see the README); it may make a good starter example in `web/js/examples.js`.
