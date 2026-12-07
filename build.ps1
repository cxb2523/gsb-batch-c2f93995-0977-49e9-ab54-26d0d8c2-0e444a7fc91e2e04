# Build the Rust core to WebAssembly and (optionally) start the editor.
#   .\build.ps1          build only
#   .\build.ps1 -Serve   build, then serve on http://localhost:8765
param([switch]$Serve)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
cargo test --release
wasm-pack build --target web --out-dir web/pkg --release
if ($Serve) { python serve.py 8765 }
