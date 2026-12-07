import {CRTRenderer} from '../renderer.js';
import {createRuntime} from '../runtime.js';
import {PRESETS} from '../presets.js';

// Shared by the runtime lifecycle browser suite. Every scenario returns a
// structured report so one browser run exercises all contracts.
const report = [];
async function scenario(name, fn) {
  try {
    const details = await fn() ?? {};
    report.push({name, ok: true, ...details});
  } catch (error) {
    report.push({name, ok: false, message: `${error?.name ?? 'Error'}: ${error?.message ?? error}`,
      stack: String(error?.stack ?? '').split('\n').slice(0, 4).join('\n')});
  }
}
function check(condition, message) {
  if (!condition) throw new Error(message);
}
const frames = (count = 2) => new Promise(resolve => {
  let seen = 0;
  const tick = () => { if (++seen >= count) resolve(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
function makeSource(kind = 'red', width = 32, height = 24) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, width, height);
  if (kind === 'red') {
    ctx.fillStyle = '#ff2010'; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(2, 2, 3, 18);
    ctx.fillStyle = '#00e893'; ctx.fillRect(18, 14, 12, 8);
    ctx.fillStyle = '#1234fd'; ctx.fillRect(18, 4, 8, 3);
  } else if (kind === 'blue') {
    ctx.fillStyle = '#1020ff'; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#ffe000'; ctx.fillRect(1, 1, 10, 6);
    ctx.fillStyle = '#ff40d0'; ctx.fillRect(14, 12, 16, 10);
    ctx.fillStyle = '#00ffc0'; ctx.fillRect(6, 18, 18, 4);
  } else {
    ctx.fillStyle = '#101010'; ctx.fillRect(0, 0, width, height);
    for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
      ctx.fillStyle = `rgb(${20 + x * 7},${20 + y * 9},${20 + ((x + y) % 5) * 40})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  return canvas;
}
const pixelsOf = canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
const samePixels = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
const nonBlackPixels = data => { let count = 0; for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 24) count++; return count; };
// Independent one-shot renderer used as the pixel oracle. cacheBytes:0 keeps
// the control path free of the output cache under test.
function controlPixels(source, {width = 160, height = 120, sourceVersion = 1, settings = {...PRESETS.reference}, view = null} = {}) {
  const renderer = new CRTRenderer({cacheBytes: 0});
  const output = document.createElement('canvas');
  renderer.render(source, output, settings, {width, height, sourceVersion, view});
  const pixels = pixelsOf(output);
  renderer.dispose();
  return pixels;
}
async function rejectionOf(promise, predicate) {
  try {
    await promise;
    return {rejected: false};
  } catch (error) {
    return {rejected: true, name: error?.name, message: String(error?.message ?? error), matches: predicate?.(error) !== false};
  }
}
// Records every real CRTRenderer.render entry with its output canvas and source.
const renderCalls = [];
const originalRender = CRTRenderer.prototype.render;
CRTRenderer.prototype.render = function (source, output, state, options) {
  renderCalls.push({output, source});
  return originalRender.call(this, source, output, state, options);
};
// Captures every WebGL2 context created while installed and counts the exact
// stage draw calls and 6-argument source uploads per context.
function installGlSpy() {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const contexts = [];
  HTMLCanvasElement.prototype.getContext = function (type, ...args) {
    const gl = originalGetContext.call(this, type, ...args);
    if (type === 'webgl2' && gl && !gl.__lifecycleSpy) {
      gl.__lifecycleSpy = true;
      const spy = {drawArrays: 0, sourceUploads: 0};
      gl.__lifecycleSpyStats = spy;
      contexts.push(gl);
      const originalDrawArrays = gl.drawArrays;
      gl.drawArrays = function (...callArgs) {
        spy.drawArrays++;
        return originalDrawArrays.apply(this, callArgs);
      };
      const originalTexImage2D = gl.texImage2D;
      gl.texImage2D = function (...callArgs) {
        if (callArgs.length === 6) spy.sourceUploads++;
        return originalTexImage2D.apply(this, callArgs);
      };
    }
    return gl;
  };
  return {
    contexts,
    restore() { HTMLCanvasElement.prototype.getContext = originalGetContext; },
  };
}

window.lifecycle = {
  async run() {
    const red = makeSource('red');
    const blue = makeSource('blue');
    const pattern = makeSource('pattern');

    await scenario('superseding request rejects the older one with AbortError and never draws it', async () => {
      const output = document.createElement('canvas');
      const runtime = createRuntime();
      renderCalls.length = 0;
      const older = runtime.render({source: red, output, width: 160, height: 120, sourceVersion: 1});
      const newer = runtime.render({source: blue, output, width: 160, height: 120, sourceVersion: 1});
      const outcome = await rejectionOf(older, error => error.name === 'AbortError' && /cancel/i.test(error.message));
      check(outcome.rejected && outcome.matches && outcome.name === 'AbortError',
        `older request must reject with AbortError, got ${JSON.stringify(outcome)}`);
      const result = await newer;
      check(result.width === 160 && result.height === 120, 'newer request resolves with dimensions');
      const callsForOutput = renderCalls.filter(call => call.output === output);
      check(callsForOutput.length === 1, `only the newest request may enter render, got ${callsForOutput.length}`);
      check(callsForOutput[0]?.source === blue, 'the rendered source must be the newest one');
      const actual = pixelsOf(output);
      check(samePixels(actual, controlPixels(blue)), 'canvas shows the newest source frame');
      check(!samePixels(actual, controlPixels(red)), 'superseded red frame must not be painted');
      check(runtime.stats.queued === 0, 'queue drains after supersession');
      runtime.dispose();
      return {older: outcome.name, renderEntries: callsForOutput.length};
    });

    await scenario('an aborted signal never enters rendering and the runtime keeps working', async () => {
      const output = document.createElement('canvas');
      const controller = new AbortController();
      const runtime = createRuntime();
      renderCalls.length = 0;
      const pending = runtime.render({source: red, output, width: 160, height: 120, signal: controller.signal, sourceVersion: 1});
      controller.abort();
      const outcome = await rejectionOf(pending, error => error.name === 'AbortError');
      check(outcome.rejected && outcome.name === 'AbortError', `aborted request rejects AbortError, got ${JSON.stringify(outcome)}`);
      check(runtime.stats.queued === 0, 'aborted job is removed from the queue');
      await frames(2); // let the already-scheduled empty frame flush run
      check(renderCalls.filter(call => call.output === output).length === 0, 'aborted job must not call renderer.render');
      const later = document.createElement('canvas');
      await runtime.render({source: blue, output: later, width: 160, height: 120, sourceVersion: 1});
      check(renderCalls.filter(call => call.output === later).length === 1, 'runtime still renders after abort');
      check(samePixels(pixelsOf(later), controlPixels(blue)), 'post-abort render paints correctly');
      runtime.dispose();
    });

    await scenario('a job aborted while queued behind the frame budget is skipped without starving later jobs', async () => {
      const outputA = document.createElement('canvas');
      const outputB = document.createElement('canvas');
      const outputC = document.createElement('canvas');
      const runtime = createRuntime({frameBudget: 0.000001});
      renderCalls.length = 0;
      const first = runtime.render({source: red, output: outputA, width: 160, height: 120, sourceVersion: 1});
      const controllerB = new AbortController();
      const middle = runtime.render({source: red, output: outputB, width: 160, height: 120, signal: controllerB.signal, sourceVersion: 1});
      const last = runtime.render({source: red, output: outputC, width: 160, height: 120, sourceVersion: 1});
      await first; // first frame renders A and breaks on the exhausted budget
      check(renderCalls.some(call => call.output === outputA), 'budget-leading job rendered');
      controllerB.abort();
      const outcome = await rejectionOf(middle, error => error.name === 'AbortError');
      check(outcome.rejected && outcome.name === 'AbortError', `queued abort rejects AbortError, got ${JSON.stringify(outcome)}`);
      await last;
      await frames(2);
      const count = output => renderCalls.filter(call => call.output === output).length;
      check(count(outputA) === 1, `A renders once, got ${count(outputA)}`);
      check(count(outputB) === 0, `aborted B never renders, got ${count(outputB)}`);
      check(count(outputC) === 1, `C is not starved by the aborted B, got ${count(outputC)}`);
      check(runtime.stats.queued === 0, 'queue is empty after the batch');
      runtime.dispose();
    });

    await scenario('context loss rebuilds a fresh context whose first frame re-uploads and reruns all stages', async () => {
      const expectedExposure = controlPixels(pattern, {settings: {...PRESETS.reference, exposure: 1.1}});
      const expectedBase = controlPixels(pattern);
      const spy = installGlSpy();
      const runtime = createRuntime();
      const output = document.createElement('canvas');
      await runtime.render({source: pattern, output, preset: 'reference', settings: {}, width: 160, height: 120, sourceVersion: 1});
      const glBefore = spy.contexts[0];
      check(glBefore, 'runtime created one WebGL2 context');
      const before = runtime.stats;
      check(before.contexts === 1, `contexts=1 before loss, got ${before.contexts}`);
      check(before.queued === 0 && before.disposed === false, 'queue idle before loss');
      check(before.cacheBytes === 160 * 120 * 4, `output cache bytes reflect the frame, got ${before.cacheBytes}`);
      check(before.drawCalls === 3 && before.sourceUploads === 1, 'first frame runs three stages with one upload');
      const lose = glBefore.getExtension('WEBGL_lose_context');
      const lost = new Promise(resolve => glBefore.canvas.addEventListener('webglcontextlost', resolve, {once: true}));
      lose.loseContext();
      await lost;
      await frames(1);
      const lostStats = runtime.stats;
      check(lostStats.contexts === 0, `contexts=0 after loss, got ${lostStats.contexts}`);
      check(lostStats.queued === 0, 'queued=0 after loss');
      check(lostStats.cacheBytes === 0 && lostStats.targetBytes === 0 && lostStats.sourceBytes === 0,
        `old caches are dropped on loss (cache=${lostStats.cacheBytes},target=${lostStats.targetBytes},source=${lostStats.sourceBytes})`);
      await runtime.render({source: pattern, output, preset: 'reference', settings: {exposure: 1.1}, width: 160, height: 120, sourceVersion: 1});
      const glAfter = spy.contexts[1];
      check(glAfter && glAfter !== glBefore, 'runtime rebuilt with a new WebGL2 context');
      check(glAfter.__lifecycleSpyStats.drawArrays === 3,
        `rebuild first frame reruns all three stages, got ${glAfter.__lifecycleSpyStats.drawArrays}`);
      check(glAfter.__lifecycleSpyStats.sourceUploads === 1,
        `rebuild first frame re-uploads the source once, got ${glAfter.__lifecycleSpyStats.sourceUploads}`);
      const rebuilt = runtime.stats;
      check(rebuilt.contexts === 1, `contexts=1 after rebuild, got ${rebuilt.contexts}`);
      check(rebuilt.queued === 0, 'queue idle after rebuild');
      check(rebuilt.cacheBytes === 160 * 120 * 4, `new output cache sized truthfully, got ${rebuilt.cacheBytes}`);
      check(rebuilt.drawCalls === 3 && rebuilt.sourceUploads === 1,
        `fresh counters start at the rebuilt frame (draws=${rebuilt.drawCalls},uploads=${rebuilt.sourceUploads})`);
      const rebuiltPixels = pixelsOf(output);
      check(samePixels(rebuiltPixels, expectedExposure), 'rebuilt first frame matches the full three-stage oracle');
      check(nonBlackPixels(rebuiltPixels) > 1000, 'rebuilt frame is not blank');
      await runtime.render({source: pattern, output, preset: 'reference', settings: {}, width: 160, height: 120, sourceVersion: 1});
      check(glAfter.__lifecycleSpyStats.drawArrays === 4, 'post-rebuild unchanged-source update reuses stages');
      check(glAfter.__lifecycleSpyStats.sourceUploads === 1, 'source is not re-uploaded after rebuild');
      check(runtime.stats.drawCalls === 4 && runtime.stats.sourceUploads === 1, 'runtime stats track the new renderer');
      check(samePixels(pixelsOf(output), expectedBase), 'reuse frame matches the reference oracle');
      spy.restore();
      runtime.dispose();
    });

    await scenario('loss during a frame rejects without caching a blank frame and the next request rebuilds', async () => {
      const expectedBase = controlPixels(pattern);
      const spy = installGlSpy();
      const runtime = createRuntime();
      const output = document.createElement('canvas');
      await runtime.render({source: pattern, output, preset: 'reference', settings: {}, width: 160, height: 120, sourceVersion: 1});
      const glLost = spy.contexts[0];
      check(samePixels(pixelsOf(output), expectedBase), 'initial frame is correct');
      const preserved = pixelsOf(output);
      const loseExtension = glLost.getExtension('WEBGL_lose_context');
      let armLoss = true;
      const spiedDraw = glLost.drawArrays;
      glLost.drawArrays = function (...args) {
        spiedDraw.apply(this, args);
        if (armLoss) { armLoss = false; loseExtension.loseContext(); }
      };
      let failure = null;
      try {
        await runtime.render({source: pattern, output, preset: 'reference', settings: {exposure: 0.7}, width: 160, height: 120, sourceVersion: 1});
      } catch (error) { failure = error; }
      check(failure && /lost|recreate/i.test(failure.message), `interrupted frame rejects with a context error, got ${failure?.message}`);
      check(samePixels(pixelsOf(output), preserved), 'the previously displayed frame is preserved');
      check(runtime.stats.contexts === 0, 'dead context reported as contexts=0');
      check(runtime.stats.queued === 0, 'failed job leaves no queue entry');
      check(runtime.stats.cacheBytes === 0, 'no blank/interrupted frame is written to the output cache');
      await runtime.render({source: pattern, output, preset: 'reference', settings: {}, width: 160, height: 120, sourceVersion: 1});
      const glNew = spy.contexts[1];
      check(glNew && glNew !== glLost, 'next request builds a replacement context');
      check(glNew.__lifecycleSpyStats.drawArrays === 3, 'recovery frame runs all three stages');
      check(glNew.__lifecycleSpyStats.sourceUploads === 1, 'recovery re-uploads the source');
      check(samePixels(pixelsOf(output), expectedBase), 'recovery frame paints the correct image');
      check(runtime.stats.contexts === 1 && runtime.stats.cacheBytes === 160 * 120 * 4, 'stats reflect the rebuilt cache');
      spy.restore();
      runtime.dispose();
    });

    await scenario('CRTRenderer.invalidate removes every output of the source and later renders miss the old frame', async () => {
      const sourceA = makeSource('pattern');
      const sourceB = makeSource('blue');
      const outA1 = document.createElement('canvas');
      const outA2 = document.createElement('canvas');
      const outB = document.createElement('canvas');
      const renderer = new CRTRenderer(); // default output cache, unlike the parity fixture
      const state = {...PRESETS.reference};
      renderer.render(sourceA, outA1, state, {width: 160, height: 120, sourceVersion: 1});
      renderer.render(sourceA, outA2, state, {width: 97, height: 83, view: {origin: [3, 2], size: [19, 17]}, sourceVersion: 1});
      renderer.render(sourceB, outB, state, {width: 160, height: 120, sourceVersion: 1});
      const expectedA1 = pixelsOf(outA1);
      const expectedA2 = pixelsOf(outA2);
      const expectedB = pixelsOf(outB);
      check(renderer.stats.cacheBytes === 160 * 120 * 4 + 97 * 83 * 4 + 160 * 120 * 4,
        `three output frames cached, got ${renderer.stats.cacheBytes}`);
      const hitsBefore = renderer.stats.cacheHits;
      const drawsBefore = renderer.stats.drawCalls;
      const outBRepeat = document.createElement('canvas');
      renderer.render(sourceB, outBRepeat, state, {width: 160, height: 120, sourceVersion: 1});
      check(renderer.stats.cacheHits === hitsBefore + 1, 'unrelated source still hits its output cache');
      check(renderer.stats.drawCalls === drawsBefore, 'cache hit performs no draws');
      check(samePixels(pixelsOf(outBRepeat), expectedB), 'cached B frame is exact');
      renderer.invalidate(sourceA);
      check(renderer.stats.cacheBytes === 160 * 120 * 4,
        `all A outputs invalidated, only B remains (cacheBytes=${renderer.stats.cacheBytes})`);
      check(renderer.stats.sourceBytes === 32 * 24 * 4,
        `A source texture released, B source retained (sourceBytes=${renderer.stats.sourceBytes})`);
      const hitsAfterInvalidate = renderer.stats.cacheHits;
      const drawsAfterInvalidate = renderer.stats.drawCalls;
      const uploadsAfterInvalidate = renderer.stats.sourceUploads;
      const outA1Fresh = document.createElement('canvas');
      renderer.render(sourceA, outA1Fresh, state, {width: 160, height: 120, sourceVersion: 1});
      check(renderer.stats.cacheHits === hitsAfterInvalidate, 'invalidated A key must not hit an old output frame');
      check(renderer.stats.drawCalls === drawsAfterInvalidate + 3, 'invalidated A reruns all three stages');
      check(renderer.stats.sourceUploads === uploadsAfterInvalidate + 1, 'invalidated A re-uploads its source texture');
      check(samePixels(pixelsOf(outA1Fresh), expectedA1), 'rerendered A1 matches the original frame');
      const outA2Fresh = document.createElement('canvas');
      renderer.render(sourceA, outA2Fresh, state, {width: 97, height: 83, view: {origin: [3, 2], size: [19, 17]}, sourceVersion: 1});
      check(renderer.stats.cacheHits === hitsAfterInvalidate, 'invalidated A2 key also misses the old frame');
      check(samePixels(pixelsOf(outA2Fresh), expectedA2), 'rerendered A2 matches the original cropped frame');
      const outBRepeat2 = document.createElement('canvas');
      renderer.render(sourceB, outBRepeat2, state, {width: 160, height: 120, sourceVersion: 1});
      check(renderer.stats.cacheHits === hitsAfterInvalidate + 1, 'B remains cacheable after invalidating A');
      check(samePixels(pixelsOf(outBRepeat2), expectedB), 'B frame still served from cache');
      renderer.dispose();
    });

    await scenario('an already-aborted replacement still supersedes the pending request on the same canvas', async () => {
      const output = document.createElement('canvas');
      const runtime = createRuntime({frameBudget: 0.000001});
      renderCalls.length = 0;
      // Old request is queued in the first frame batch and blocks the budget.
      const old = runtime.render({source: red, output, width: 160, height: 120, sourceVersion: 1});
      const deadController = new AbortController();
      deadController.abort();
      // New request arrives carrying an already-aborted signal.
      const replacement = runtime.render({source: blue, output, width: 160, height: 120, signal: deadController.signal, sourceVersion: 1});
      const oldCheck = rejectionOf(old, error => error.name === 'AbortError');
      const newCheck = rejectionOf(replacement, error => error.name === 'AbortError');
      const oldOutcome = await oldCheck;
      const newOutcome = await newCheck;
      check(oldOutcome.rejected && oldOutcome.name === 'AbortError',
        `pending old request must be superseded with AbortError, got ${JSON.stringify(oldOutcome)}`);
      check(newOutcome.rejected && newOutcome.name === 'AbortError', 'aborted replacement rejects AbortError');
      await frames(3);
      check(renderCalls.filter(call => call.output === output).length === 0,
        'neither the superseded old job nor the aborted replacement may draw');
      check(runtime.stats.queued === 0, 'queue drains after aborted supersession');
      runtime.dispose();
    });

    await scenario('stats expose truthful zero-valued fields before any render and disposal cancels pending jobs', async () => {
      const runtime = createRuntime();
      const initial = runtime.stats;
      for (const key of ['renders', 'cacheHits', 'drawCalls', 'sourceUploads', 'targetAllocations',
        'cacheBytes', 'targetBytes', 'sourceBytes', 'queued', 'contexts', 'imageBytes']) {
        check(typeof initial[key] === 'number' && Number.isFinite(initial[key]), `stats.${key} is a finite number before render`);
      }
      check(initial.contexts === 0 && initial.queued === 0 && initial.cacheBytes === 0 && initial.disposed === false,
        'idle runtime reports no context, queue or cache');
      const output = document.createElement('canvas');
      const pending = runtime.render({source: red, output, width: 160, height: 120, sourceVersion: 1});
      runtime.dispose();
      const outcome = await rejectionOf(pending, error => error.name === 'AbortError');
      check(outcome.rejected && outcome.name === 'AbortError', 'disposal rejects queued jobs with AbortError');
      check(runtime.stats.disposed === true && runtime.stats.contexts === 0 && runtime.stats.queued === 0,
        'stats reflect the disposed runtime');
    });

    await scenario('runtime.invalidate clears the shared renderer output cache and forces a fresh render', async () => {
      const source = makeSource('pattern');
      const runtime = createRuntime();
      const out1 = document.createElement('canvas');
      const out2 = document.createElement('canvas');
      const out3 = document.createElement('canvas');
      const options = {source, preset: 'reference', settings: {}, width: 160, height: 120, sourceVersion: 1};
      await runtime.render({...options, output: out1});
      await runtime.render({...options, output: out2});
      check(runtime.stats.cacheHits === 1, 'second identical runtime request hits the output cache');
      check(runtime.stats.cacheBytes === 160 * 120 * 4, 'output cache populated through the runtime');
      runtime.invalidate(source);
      check(runtime.stats.cacheBytes === 0, 'runtime.invalidate drops the source outputs');
      const hits = runtime.stats.cacheHits;
      const draws = runtime.stats.drawCalls;
      const uploads = runtime.stats.sourceUploads;
      await runtime.render({...options, output: out3});
      check(runtime.stats.cacheHits === hits, 'post-invalidate runtime render does not hit the old frame');
      check(runtime.stats.drawCalls === draws + 3, 'post-invalidate runtime render reruns the pipeline');
      check(runtime.stats.sourceUploads === uploads + 1, 'post-invalidate runtime render re-uploads');
      check(samePixels(pixelsOf(out3), pixelsOf(out1)), 'post-invalidate frame matches before invalidation');
      runtime.dispose();
    });

    await scenario('disposed renderers and runtimes reject rendering with a clear error', async () => {
      const renderer = new CRTRenderer();
      renderer.dispose();
      renderer.dispose(); // idempotent
      let rendererError = null;
      try {
        renderer.render(makeSource('red'), document.createElement('canvas'), {...PRESETS.reference},
          {width: 16, height: 12, sourceVersion: 1});
      } catch (error) { rendererError = error; }
      check(rendererError instanceof Error && /disposed|context was lost|recreate/i.test(rendererError.message),
        `CRTRenderer.render after dispose must throw a clear Error, got ${rendererError?.name}: ${rendererError?.message}`);
      const runtime = createRuntime();
      runtime.dispose();
      let runtimeError = null;
      try {
        await runtime.render({source: makeSource('red'), output: document.createElement('canvas')});
      } catch (error) { runtimeError = error; }
      check(runtimeError instanceof Error && /disposed/i.test(runtimeError.message),
        `runtime.render after dispose must reject clearly, got ${runtimeError?.name}: ${runtimeError?.message}`);
    });

    return {report};
  },
};
