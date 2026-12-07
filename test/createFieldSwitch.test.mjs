import { test } from 'node:test';
import assert from 'node:assert/strict';
import createFieldSwitch from '../src/createFieldSwitch.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Builds a switch over a controllable fake compiler. Each call to
 * `compileField` returns a pending deferred so tests can decide exactly which
 * compilation finishes first, and whether it succeeds or fails.
 */
function createHarness() {
  const compilations = [];
  const state = {
    pipeline: 'pipeline-0',
    visibleLines: 5,
    committedField: 'field-0',
    commitCount: 0,
    resetCount: 0,
  };

  const updateField = createFieldSwitch({
    compileField(field) {
      const d = deferred();
      compilations.push({ field, ...d });
      return d.promise;
    },
    commitPipeline(pipeline) {
      state.pipeline = pipeline;
      state.commitCount++;
    },
    resetLines() {
      state.visibleLines = 0;
      state.resetCount++;
    },
    onCommitted(field) {
      state.committedField = field;
    },
  });

  return { updateField, compilations, state };
}

async function flush() {
  // Let already-resolved promises settle.
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

test('successful compile commits the new pipeline and resets lines', async () => {
  const h = createHarness();
  const done = [];
  h.updateField('field-1', (err) => done.push(err));
  await flush();

  h.compilations[0].resolve('pipeline-1');
  await flush();

  assert.equal(h.state.pipeline, 'pipeline-1');
  assert.equal(h.state.committedField, 'field-1');
  assert.equal(h.state.visibleLines, 0);
  assert.deepEqual(done, [undefined]);
});

test('failed compile keeps pipeline, visible lines and colors untouched', async () => {
  const h = createHarness();
  const done = [];
  h.updateField('broken-field', (err) => done.push(err));
  await flush();

  h.compilations[0].reject(new Error('shader compilation failed'));
  await flush();

  assert.equal(h.state.pipeline, 'pipeline-0');
  assert.equal(h.state.visibleLines, 5);
  assert.equal(h.state.committedField, 'field-0');
  assert.equal(h.state.commitCount, 0);
  assert.equal(h.state.resetCount, 0);
  assert.deepEqual(done, ['shader compilation failed']);
});

test('a late older failure cannot overwrite a newer success', async () => {
  const h = createHarness();
  const done = [];
  h.updateField('old-field', (err) => done.push(['old', err]));
  h.updateField('new-field', (err) => done.push(['new', err]));
  await flush();

  // The newer request succeeds first...
  h.compilations[1].resolve('pipeline-new');
  await flush();

  assert.equal(h.state.pipeline, 'pipeline-new');
  assert.equal(h.state.committedField, 'new-field');
  assert.equal(h.state.visibleLines, 0);

  // ...then the older one fails late. It must be ignored completely.
  h.compilations[0].reject(new Error('late failure'));
  await flush();

  assert.equal(h.state.pipeline, 'pipeline-new');
  assert.equal(h.state.committedField, 'new-field');
  assert.equal(h.state.commitCount, 1);
  assert.deepEqual(done, [['new', undefined]]);

  // The error callback for the superseded request is never invoked.
  assert.equal(done.some(([tag]) => tag === 'old'), false);
});

test('a late older success cannot replace the newer committed pipeline', async () => {
  const h = createHarness();
  const done = [];
  h.updateField('old-field', (err) => done.push(['old', err]));
  h.updateField('new-field', (err) => done.push(['new', err]));
  await flush();

  h.compilations[1].reject(new Error('new failed'));
  await flush();

  assert.equal(h.state.pipeline, 'pipeline-0');
  assert.deepEqual(done, [['new', 'new failed']]);

  // Older compilation finishes successfully afterwards; it belongs to a
  // superseded request, so it must not commit.
  h.compilations[0].resolve('pipeline-old');
  await flush();

  assert.equal(h.state.pipeline, 'pipeline-0');
  assert.equal(h.state.committedField, 'field-0');
  assert.equal(h.state.commitCount, 0);
  assert.equal(done.some(([tag]) => tag === 'old'), false);
});

test('a late older error cannot overwrite a newer error message', async () => {
  const h = createHarness();
  const done = [];
  h.updateField('old-field', (err) => done.push(['old', err]));
  h.updateField('new-field', (err) => done.push(['new', err]));
  await flush();

  h.compilations[1].reject(new Error('new failure'));
  await flush();
  h.compilations[0].reject(new Error('old failure'));
  await flush();

  assert.deepEqual(done, [['new', 'new failure']]);
  assert.equal(h.state.visibleLines, 5);
});

test('a compiler that throws synchronously is reported as a normal failure', async () => {
  const commits = [];
  let visibleLines = 4;
  const updateField = createFieldSwitch({
    compileField() {
      throw new Error('sync boom');
    },
    commitPipeline(p) { commits.push(p); },
    resetLines() { visibleLines = 0; },
    onCommitted() {},
  });

  const done = [];
  await updateField('field-1', (err) => done.push(err));

  assert.deepEqual(done, ['sync boom']);
  assert.deepEqual(commits, []);
  assert.equal(visibleLines, 4);
});
