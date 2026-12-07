# Acceptance harness

Two layers of verification, both runnable without extra npm dependencies.

## 1. Unit tests (no GPU required)

```
node --test test/createFieldSwitch.test.mjs
```

Covers atomic commit / rollback and out-of-order completion of concurrent saves
using a controllable fake compiler.

## 2. Real WebGPU integration test

Drives the real scene with real WGSL compilation and real compute pipelines,
using a good field, a deliberately invalid field, and rapid consecutive saves.
It also checks custom emitter independence, emitter removal, and buffer cleanup.

### Start the harness server (adds a `/__acceptance-report` endpoint)

```
node acceptance/server.mjs 5201
```

### Run the browser against it

Headless Chrome with SwiftShader WebGPU (no GPU required):

```
chrome --headless=new --no-sandbox \
  --enable-unsafe-webgpu --use-webgpu-adapter=swiftshader \
  --user-data-dir=/tmp/acceptance-profile --disable-gpu-watchdog \
  http://localhost:5201/acceptance/
```

The page POSTs a JSON report to `/__acceptance-report`, which is written to
`acceptance/last-report.json`. It contains `ok`, `tests[]` (name/passed/details)
and `uncapturedErrors[]`. `ok: true` means every assertion passed and the GPU
reported no uncaptured validation errors.

The page also sets `document.title` to `ACCEPTANCE-OK` / `ACCEPTANCE-FAIL`.
