---
"crt-shader": patch
---

Harden `createRuntime` scheduling so cancellation and context reconstruction
are fully connected: superseding a request on the same output canvas always
settles the older job with `AbortError` without rendering it (including an
already-aborted replacement signal), settlement is idempotent, and context-loss
recovery always builds a fresh WebGL2 renderer whose first frame re-uploads the
source and reruns all three stages with truthful `contexts`/`queued`/`cacheBytes`
stats. `CRTRenderer.invalidate(source)` now has dedicated browser coverage for
removing every cached output of the source, and rendering after `dispose()`
keeps throwing a clear error. Adds the runtime lifecycle browser suite and
cross-platform path fixes for the browser test runners.
