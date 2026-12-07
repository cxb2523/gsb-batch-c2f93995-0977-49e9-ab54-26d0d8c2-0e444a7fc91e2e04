import '../style.css';
import createScene from '../src/createScene.js';
import createFieldSaver from '../src/createFieldSaver.js';
import sharedState from '../src/sharedState.js';

/**
 * In-page acceptance harness. It drives the *real* scene (WebGPU compute
 * pipelines, real WGSL compilation) with controllable good/bad field programs
 * and prints a machine-readable report into #results.
 *
 * Run headless:
 *   chrome --headless=new --enable-unsafe-webgpu --use-webgpu-adapter=swiftshader \
 *          --dump-dom http://localhost:5199/acceptance.html
 */

const GOOD_FIELD_A = `const dt = 0.01;
fn getVelocityAtPoint(pos: vec4f) -> vec4f {
    let x = pos.x; let y = pos.y; let z = pos.z;
    return vec4f(10.0 * (y - x), x * (28.0 - z) - y, x * y - 1.5 * z, 0.0);
}`;

const GOOD_FIELD_B = `const dt = 0.01;
fn getVelocityAtPoint(pos: vec4f) -> vec4f {
    let x = pos.x; let y = pos.y; let z = pos.z;
    return vec4f(y * 0.5 - x * 0.1, x * 0.2 - z * 0.3, z * 0.25, 0.0);
}`;

// Deliberately invalid WGSL (unterminated parameter list / unknown token).
const BAD_FIELD = `const dt = 0.01;
fn getVelocityAtPoint(pos: vec4f) -> vec4f {
    let x = pos.x;
    return vec4f(x, 0.0, 0.0, 0.
}`;

const results = {
  webgpu: false,
  tests: [],
  ok: false,
  uncapturedErrors: [],
};

const resultsEl = document.querySelector('#results');
const errorsEl = document.querySelector('.field-errors');

function record(name, passed, details) {
  results.tests.push({ name, passed: !!passed, details });
  render();
}

function render() {
  results.ok = results.webgpu && results.tests.every((t) => t.passed);
  resultsEl.textContent = JSON.stringify(results, null, 2);
  // Also publish to the DOM title so `--dump-dom` can grep a compact marker.
  document.title = results.ok ? 'ACCEPTANCE-OK' : 'ACCEPTANCE-FAIL';
}

async function publish() {
  render();
  try {
    await fetch('/__acceptance-report', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(results),
    });
  } catch (err) {
    console.error('Could not publish acceptance report', err);
  }
}

async function init() {
  if (!navigator.gpu) {
    record('webgpu-available', false, 'navigator.gpu missing');
    await publish();
    return;
  }

  let scene;
  try {
    scene = await createScene(document.querySelector('#scene'));
  } catch (err) {
    record('scene-init', false, String(err));
    await publish();
    return;
  }

  results.webgpu = true;
  const device = scene.getDevice();
  device.addEventListener('uncapturederror', (event) => {
    results.uncapturedErrors.push(String(event.error && event.error.message || event.error));
    render();
  });

  const saver = createFieldSaver({
    getScene: () => scene,
    errorsElement: errorsEl,
    onSuccess: (field) => { sharedState.field = field; },
  });

  try {
    await runSuite(scene, saver);
  } catch (err) {
    record('suite-crash', false, String(err && err.stack || err));
  }
  // Give any uncaptured GPU validation error a chance to surface, then judge.
  await waitFrames(3);
  record('no-uncaptured-gpu-errors', results.uncapturedErrors.length === 0, {
    errors: results.uncapturedErrors,
  });
  await publish();
}

async function runSuite(scene, saver) {
  // ---- 1. Initial composite pipeline works and can commit a good field.
  await waitFrames(3);
  const initialField = scene.getCommittedField();
  record('initial-field-committed', initialField === sharedState.field, { initialField });

  // Seed some visible lines so we can prove a failed save does not clear them.
  scene.emitLine([1, 2, 3, 0]);
  scene.emitLine([-1, 0.5, 0.25, 0]);
  scene.emitLine([0, 0, 0, 0]);
  await waitFrames(3);
  const linesBefore = scene.getVisibleLineCount();
  record('lines-emitted', linesBefore === 3, { linesBefore });

  // ---- 2. Saving a good field commits it and resets lines.
  const saveGood = saver(GOOD_FIELD_A);
  const goodResult = await saveGood;
  record('good-save-committed', goodResult && goodResult.committed === true, goodResult);
  record('good-save-field-shipped', scene.getCommittedField() === GOOD_FIELD_A, {
    committed: scene.getCommittedField() === GOOD_FIELD_A,
  });
  record('good-save-reset-lines', scene.getVisibleLineCount() === 0, {
    visibleLines: scene.getVisibleLineCount(),
  });
  record('good-save-no-error-text', errorsEl.textContent === '', { text: errorsEl.textContent });
  record('good-save-persisted-shared-state', sharedState.field === GOOD_FIELD_A, {
    sharedField: sharedState.field === GOOD_FIELD_A,
  });

  // ---- 3. A failing save keeps the previous pipeline, lines and colors.
  // Re-seed lines and remember the pixel color of the previous state.
  scene.emitLine([2, 1, 0, 0]);
  scene.emitLine([-2, -1, 0, 0]);
  await waitFrames(3);
  const linesBeforeBad = scene.getVisibleLineCount();
  const fieldBeforeBad = scene.getCommittedField();
  const colorBeforeBad = sharedState.rgba;

  const badResult = await saver(BAD_FIELD);
  record('bad-save-not-committed', badResult && badResult.committed === false, badResult);
  record('bad-save-keeps-old-field', scene.getCommittedField() === fieldBeforeBad, {
    before: fieldBeforeBad === GOOD_FIELD_A,
    after: scene.getCommittedField() === GOOD_FIELD_A,
  });
  record('bad-save-keeps-visible-lines', scene.getVisibleLineCount() === linesBeforeBad, {
    before: linesBeforeBad,
    after: scene.getVisibleLineCount(),
  });
  record('bad-save-keeps-colors', sharedState.rgba === colorBeforeBad, {
    before: colorBeforeBad,
    after: sharedState.rgba,
  });
  record('bad-save-reports-error', errorsEl.textContent.length > 0 && badResult.error.length > 0, {
    domError: errorsEl.textContent.slice(0, 120),
  });
  record('bad-save-does-not-persist-field', sharedState.field === GOOD_FIELD_A, {
    sharedFieldIsGood: sharedState.field === GOOD_FIELD_A,
  });

  // ---- 4. Rapid consecutive saves: last request wins even if it finishes later.
  // Start [bad, good]; resolve them out of order (the bad one finishes first,
  // the good one later) and confirm only the latest (good) state is applied.
  const rapidErrorsEl = errorsEl;
  rapidErrorsEl.textContent = '';

  const first = saver(BAD_FIELD); // older request
  const second = saver(GOOD_FIELD_B); // newest request

  const firstOutcome = await first; // older finishes (fails) - should be ignored
  const secondOutcome = await second; // newest finishes (succeeds)
  record('rapid-older-result-ignored', firstOutcome && firstOutcome.superseded === true, firstOutcome);
  record('rapid-newest-commit-wins', secondOutcome && secondOutcome.committed === true, secondOutcome);
  record('rapid-newest-field-shipped', scene.getCommittedField() === GOOD_FIELD_B, {
    field: scene.getCommittedField() === GOOD_FIELD_B,
  });
  record('rapid-newest-no-error-text', rapidErrorsEl.textContent === '', {
    text: rapidErrorsEl.textContent,
  });

  // ---- 5. Rapid saves where the newest fails: its error must win, and a
  // slower older success must not commit.
  rapidErrorsEl.textContent = '';
  const olderGood = saver(GOOD_FIELD_A); // older request, would succeed
  const newestBad = saver(BAD_FIELD); // newest request, fails
  const olderOutcome = await olderGood;
  const newestOutcome = await newestBad;
  record('rapid-newest-failure-committed-false', newestOutcome && newestOutcome.committed === false, newestOutcome);
  record('rapid-newest-failure-error-text', rapidErrorsEl.textContent.length > 0, {
    text: rapidErrorsEl.textContent.slice(0, 120),
  });
  record('rapid-older-success-ignored', olderOutcome && olderOutcome.superseded === true, olderOutcome);
  record('rapid-older-success-did-not-commit', scene.getCommittedField() === GOOD_FIELD_B, {
    field: scene.getCommittedField() === GOOD_FIELD_B,
  });

  // ---- 6. Custom emitters are independent of the main-field switch.
  const emitterOwnField = GOOD_FIELD_B;
  const emitter = scene.addEmitter({ id: 'e1', field: emitterOwnField, lineCount: 64, segmentCount: 16 });
  const lineEmitter = scene.addEmitter({ id: 'e2', lineCount: 64, segmentCount: 16, color: 0x00ff00ff });
  await waitFrames(3);

  record('emitters-added', scene.getEmitterCount() === 2, { count: scene.getEmitterCount() });

  const emitterFieldBefore = scene.getEmitter('e1').getField();
  // Switch the main field; emitters must keep their own pipelines/colors.
  const switchResult = await saver(GOOD_FIELD_A);
  record('main-switch-after-emitters', switchResult && switchResult.committed === true, switchResult);
  record('emitter-keeps-own-field', scene.getEmitter('e1').getField() === emitterFieldBefore, {
    before: emitterFieldBefore === GOOD_FIELD_B,
    after: scene.getEmitter('e1').getField() === GOOD_FIELD_B,
  });
  record('emitter-own-field-is-not-main-field', scene.getEmitter('e1').getField() !== scene.getCommittedField(), {
    ownIsGoodB: scene.getEmitter('e1').getField() === GOOD_FIELD_B,
    mainIsGoodA: scene.getCommittedField() === GOOD_FIELD_A,
  });

  // A field-less emitter should adopt the currently committed field.
  const defaultEmitter = scene.addEmitter({ id: 'e3', lineCount: 32, segmentCount: 8 });
  await waitFrames(2);
  record('new-emitter-uses-committed-field', defaultEmitter.getField() === scene.getCommittedField(), {
    emitterFieldMatchesCommitted: defaultEmitter.getField() === scene.getCommittedField(),
    committedIsGoodA: scene.getCommittedField() === GOOD_FIELD_A,
  });

  // Framebuffer still renders without validation errors after all of this.
  const rendered = await drawAndReadPixel(scene);
  record('frames-render-clean', rendered && rendered.ok === true, rendered);

  // ---- 7. Emitter removal frees buffers and is idempotent.
  const countBeforeRemove = scene.getEmitterCount();
  emitter.remove();
  record('emitter-remove-decrements-count', scene.getEmitterCount() === countBeforeRemove - 1, {
    before: countBeforeRemove,
    after: scene.getEmitterCount(),
  });
  let doubleRemoveError = null;
  try {
    emitter.remove();
  } catch (err) {
    doubleRemoveError = String(err);
  }
  record('emitter-double-remove-no-throw', doubleRemoveError === null, { doubleRemoveError });
  record('emitter-double-remove-count-stable', scene.getEmitterCount() === countBeforeRemove - 1, {
    after: scene.getEmitterCount(),
  });

  // The removed emitter must no longer be reachable.
  record('removed-emitter-not-in-registry', scene.getEmitter('e1') === null, {
    emitter: scene.getEmitter('e1'),
  });

  // Remaining emitters still render after one was removed.
  const afterRemoval = await drawAndReadPixel(scene);
  record('frames-render-after-removal', afterRemoval && afterRemoval.ok === true, afterRemoval);
}

/**
 * Waits for N animation frames and, on the last one, reads back a pixel from
 * the canvas to prove the command encoders (including the new compute pipeline)
 * submit without validation errors.
 */
function drawAndReadPixel(scene) {
  const canvas = document.querySelector('#scene');
  const device = scene.getDevice();
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          // `scene.device`/canvas are only available after createScene resolved.
          // Read one pixel from the WebGPU canvas via a texture copy.
          const context = canvas.getContext('webgpu');
          const texture = context.getCurrentTexture();
          const buffer = device.createBuffer({
            size: 4,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const encoder = device.createCommandEncoder();
          encoder.copyTextureToBuffer(
            { texture, origin: { x: 0, y: 0 } },
            { buffer, bytesPerRow: 256 },
            { width: 1, height: 1, depthOrArrayLayers: 1 }
          );
          device.queue.submit([encoder.finish()]);
          buffer.mapAsync(GPUMapMode.READ).then(() => {
            const data = new Uint8Array(buffer.getMappedRange().slice(0));
            buffer.unmap();
            buffer.destroy();
            resolve({ ok: true, firstPixel: Array.from(data.slice(0, 4)) });
          }).catch((err) => resolve({ ok: false, error: String(err) }));
        } catch (err) {
          resolve({ ok: false, error: String(err) });
        }
      });
    });
  });
}

function waitFrames(n) {
  return new Promise((resolve) => {
    let left = n;
    function step() {
      if (left-- <= 0) return resolve();
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}

init();
