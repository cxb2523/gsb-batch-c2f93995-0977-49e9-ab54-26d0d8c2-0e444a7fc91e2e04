// Background worker: runs the Rust/WASM bake + export functions off the UI thread.
import init, * as W from '../pkg/runeflora.js';

const ready = init();

self.onmessage = async (e) => {
  const { id, op, args } = e.data;
  try {
    await ready;
    if (op === 'bake') {
      const b = W.bake_material(args.json, args.size);
      const r = { size: b.size, albedo: b.albedo, normal: b.normal, orm: b.orm, height: b.height, emission: b.emission, has_emission: b.has_emission };
      b.free();
      self.postMessage({ id, ok: true, result: r }, [r.albedo.buffer, r.normal.buffer, r.orm.buffer, r.height.buffer, r.emission.buffer]);
    } else if (op === 'export_scene') {
      const bytes = W.export_scene(args.json, args.format);
      self.postMessage({ id, ok: true, result: bytes }, [bytes.buffer]);
    } else if (op === 'export_materials') {
      const bytes = W.export_materials(args.json, args.format, args.size || 0);
      self.postMessage({ id, ok: true, result: bytes }, [bytes.buffer]);
    } else {
      throw new Error('unknown op ' + op);
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
