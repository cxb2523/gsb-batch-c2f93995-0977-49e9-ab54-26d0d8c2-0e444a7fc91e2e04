/**
 * Wires the "save field" button semantics to a scene without coupling the UI
 * to WebGPU internals. Kept separate from `main.js` so both the app and the
 * acceptance harness exercise exactly the same save path.
 *
 * Guarantees:
 *  - The error area is cleared before each save.
 *  - An error is written to `.field-errors` only when the *latest* save fails.
 *  - On success the caller's `onSuccess` runs (which persists the field).
 */
export default function createFieldSaver({ getScene, errorsElement, onSuccess }) {
  return function saveField(field) {
    if (errorsElement) errorsElement.textContent = '';

    const scene = getScene();
    if (!scene) {
      if (errorsElement) errorsElement.textContent = 'Scene is still initializing. Please try again.';
      return Promise.resolve({ committed: false, superseded: false, error: 'scene-not-ready' });
    }

    return scene.updateField(field, (errors) => {
      if (errors) {
        if (errorsElement) errorsElement.textContent = errors;
        return;
      }
      if (onSuccess) onSuccess(field);
    });
  };
}
