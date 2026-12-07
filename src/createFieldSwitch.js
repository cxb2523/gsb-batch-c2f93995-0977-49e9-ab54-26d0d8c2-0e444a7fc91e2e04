/**
 * Serializes field updates so that only the most recent request can take effect.
 *
 * `updateField()` starts compilation immediately but keeps the currently
 * committed pipeline (and everything rendered with it) untouched. The switch is
 * committed only when `compileField` resolves *and* this request is still the
 * latest one. Any result belonging to a superseded request — success or failure
 * — is discarded without side effects, so a slow earlier compilation can never
 * overwrite the state produced by a later save.
 */
export default function createFieldSwitch({ compileField, commitPipeline, resetLines, onCommitted }) {
  let latestRequestId = 0;

  return function updateField(newField, done) {
    const requestId = ++latestRequestId;

    return Promise.resolve()
      .then(() => compileField(newField))
      .then(
        (newPipeline) => {
          if (requestId !== latestRequestId) {
            return { committed: false, superseded: true, error: null };
          }

          commitPipeline(newPipeline);
          resetLines();
          if (onCommitted) onCommitted(newField);
          if (done) done(undefined);
          return { committed: true, superseded: false, error: null };
        },
        (err) => {
          const message = err && err.message ? err.message : String(err);

          if (requestId !== latestRequestId) {
            return { committed: false, superseded: true, error: null };
          }

          // The old pipeline, the visible lines and their colors are untouched.
          if (done) done(message);
          return { committed: false, superseded: false, error: message };
        }
      );
  };
}
