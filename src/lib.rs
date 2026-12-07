//! RuneFlora — procedural vegetation & Rune Block materials (Rust → WASM).
// Geometry/texture kernels favour explicit index loops and wide argument lists for speed and clarity.
#![allow(
    clippy::too_many_arguments,
    clippy::needless_range_loop,
    clippy::type_complexity,
    clippy::should_implement_trait,
    unknown_lints,
    clippy::manual_is_multiple_of
)]
pub mod export;
pub mod math;
pub mod noise;
pub mod plant;
pub mod presets;
pub mod runes;
pub mod schema;

use wasm_bindgen::prelude::*;

fn jerr<E: std::fmt::Display>(e: E) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// JSON schema of every editable field (plant params, materials, rune blocks, export formats).
#[wasm_bindgen]
pub fn schema() -> String {
    schema::all().to_string()
}

/// JSON of the built-in material + prefab library.
#[wasm_bindgen]
pub fn presets() -> String {
    presets::all().to_string()
}

#[wasm_bindgen]
pub struct MeshData {
    mesh: plant::Mesh,
}

#[wasm_bindgen]
impl MeshData {
    #[wasm_bindgen(getter)]
    pub fn positions(&self) -> Vec<f32> {
        self.mesh.pos.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn normals(&self) -> Vec<f32> {
        self.mesh.nrm.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn uvs(&self) -> Vec<f32> {
        self.mesh.uv.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn slot_count(&self) -> usize {
        self.mesh.subs.len()
    }
    pub fn slot_name(&self, i: usize) -> String {
        self.mesh
            .subs
            .get(i)
            .map(|s| s.0.clone())
            .unwrap_or_default()
    }
    pub fn indices(&self, i: usize) -> Vec<u32> {
        self.mesh
            .subs
            .get(i)
            .map(|s| s.1.clone())
            .unwrap_or_default()
    }
    #[wasm_bindgen(getter)]
    pub fn vertex_count(&self) -> u32 {
        self.mesh.vcount()
    }
    #[wasm_bindgen(getter)]
    pub fn triangle_count(&self) -> usize {
        self.mesh.tri_count()
    }
}

#[wasm_bindgen]
pub fn generate_plant(params_json: &str) -> Result<MeshData, JsError> {
    let p: plant::PlantParams = serde_json::from_str(params_json).map_err(jerr)?;
    Ok(MeshData {
        mesh: plant::generate(&p),
    })
}

/// Geometry builder exposed to Plant Scripts. All heavy lifting stays in Rust.
#[wasm_bindgen]
pub struct ScriptMesh {
    mesh: plant::Mesh,
}

const SCRIPT_MAX_VERTS: u32 = 3_000_000;

fn v3s(a: &[f32]) -> Result<math::V3, JsError> {
    if a.len() < 3 {
        return Err(JsError::new("expected a 3-component vector [x, y, z]"));
    }
    Ok(math::v3(a[0], a[1], a[2]))
}

#[wasm_bindgen]
impl ScriptMesh {
    #[wasm_bindgen(constructor)]
    pub fn new() -> ScriptMesh {
        ScriptMesh {
            mesh: plant::Mesh::new(),
        }
    }

    fn budget(&self) -> Result<(), JsError> {
        if self.mesh.vcount() > SCRIPT_MAX_VERTS {
            return Err(JsError::new("script exceeded the 3M vertex budget"));
        }
        Ok(())
    }

    /// Swept tube through `points` (flat xyz). `radii` has one value per point, or a single value.
    pub fn tube(
        &mut self,
        points: &[f32],
        radii: &[f32],
        slot: &str,
        segments: u32,
        tiling: f32,
        ribs: u32,
        rib_amp: f32,
        cap: bool,
    ) -> Result<(), JsError> {
        self.budget()?;
        let pts: Vec<math::V3> = points
            .as_chunks::<3>()
            .0
            .iter()
            .map(|c| math::v3(c[0], c[1], c[2]))
            .collect();
        if pts.len() < 2 {
            return Err(JsError::new("tube needs at least 2 points"));
        }
        let r: Vec<f32> = match radii.len() {
            0 => vec![0.05; pts.len()],
            1 => vec![radii[0]; pts.len()],
            n if n == pts.len() => radii.to_vec(),
            _ => {
                return Err(JsError::new(
                    "tube radii must have 1 value or one per point",
                ))
            }
        };
        plant::tube(
            &mut self.mesh,
            plant::Mesh::slot_index(slot),
            &pts,
            &r,
            segments.clamp(3, 64),
            tiling,
            ribs.min(64),
            rib_amp,
            cap,
        );
        Ok(())
    }

    /// Bent leaf card. UV: u across, v base→tip.
    pub fn leaf(
        &mut self,
        base: &[f32],
        dir: &[f32],
        length: f32,
        width: f32,
        droop: f32,
        fold: f32,
        roll: f32,
        slot: &str,
    ) -> Result<(), JsError> {
        self.budget()?;
        plant::leaf_card(
            &mut self.mesh,
            plant::Mesh::slot_index(slot),
            v3s(base)?,
            v3s(dir)?,
            length,
            width,
            droop,
            fold,
            None,
            roll,
        );
        Ok(())
    }

    /// Surface of revolution. `profile` is flat (radius, height) pairs.
    pub fn lathe(
        &mut self,
        origin: &[f32],
        axis: &[f32],
        profile: &[f32],
        segments: u32,
        slot: &str,
        flip: bool,
    ) -> Result<(), JsError> {
        self.budget()?;
        let prof: Vec<(f32, f32)> = profile
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| (c[0], c[1]))
            .collect();
        if prof.len() < 2 {
            return Err(JsError::new("lathe needs at least 2 profile points"));
        }
        plant::lathe(
            &mut self.mesh,
            plant::Mesh::slot_index(slot),
            v3s(origin)?,
            v3s(axis)?,
            &prof,
            segments.clamp(3, 128),
            flip,
        );
        Ok(())
    }

    /// Embed a built-in generator (params JSON) at a position, yaw (degrees) and uniform scale.
    pub fn plant(
        &mut self,
        params_json: &str,
        x: f32,
        y: f32,
        z: f32,
        yaw: f32,
        scale: f32,
    ) -> Result<(), JsError> {
        self.budget()?;
        let p: plant::PlantParams = serde_json::from_str(params_json).map_err(jerr)?;
        let m = plant::generate(&p);
        self.mesh
            .append_transformed(&m, math::v3(x, y, z), yaw, scale);
        Ok(())
    }

    /// Raw geometry: add a vertex, returns its index.
    pub fn vertex(
        &mut self,
        px: f32,
        py: f32,
        pz: f32,
        nx: f32,
        ny: f32,
        nz: f32,
        u: f32,
        v: f32,
    ) -> Result<u32, JsError> {
        self.budget()?;
        Ok(self
            .mesh
            .v(math::v3(px, py, pz), math::v3(nx, ny, nz).norm(), u, v))
    }

    /// Raw geometry: add a triangle by vertex indices.
    pub fn triangle(&mut self, slot: &str, a: u32, b: u32, c: u32) -> Result<(), JsError> {
        let n = self.mesh.vcount();
        if a >= n || b >= n || c >= n {
            return Err(JsError::new("triangle index out of range"));
        }
        self.mesh.t(plant::Mesh::slot_index(slot), a, b, c);
        Ok(())
    }

    #[wasm_bindgen(getter)]
    pub fn vertex_count(&self) -> u32 {
        self.mesh.vcount()
    }

    /// Consume the builder and return the finished mesh.
    pub fn finish(self) -> MeshData {
        MeshData { mesh: self.mesh }
    }
}

impl Default for ScriptMesh {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
pub struct BakedTextures {
    b: runes::Baked,
}

#[wasm_bindgen]
impl BakedTextures {
    #[wasm_bindgen(getter)]
    pub fn size(&self) -> u32 {
        self.b.size
    }
    #[wasm_bindgen(getter)]
    pub fn albedo(&self) -> Vec<u8> {
        self.b.albedo.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn normal(&self) -> Vec<u8> {
        self.b.normal.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn orm(&self) -> Vec<u8> {
        self.b.orm.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn height(&self) -> Vec<u8> {
        self.b.height.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn emission(&self) -> Vec<u8> {
        self.b.emission.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn has_emission(&self) -> bool {
        self.b.has_emission
    }
}

/// Bake a Rune Block material. `size` 0 = use the material's own size.
#[wasm_bindgen]
pub fn bake_material(material_json: &str, size: u32) -> Result<BakedTextures, JsError> {
    let m: runes::RuneMaterial = serde_json::from_str(material_json).map_err(jerr)?;
    Ok(BakedTextures {
        b: runes::bake(&m, size),
    })
}

/// Export a scene ({objects, prefabs, materials, options}) to glb | gltf | obj | ply | stl.
#[wasm_bindgen]
pub fn export_scene(scene_json: &str, format: &str) -> Result<Vec<u8>, JsError> {
    let s: export::SceneIn = serde_json::from_str(scene_json).map_err(jerr)?;
    Ok(match format {
        "glb" => export::export_glb(&s),
        "gltf" => export::export_gltf_zip(&s),
        "obj" => export::export_obj_zip(&s),
        "ply" => export::export_ply(&s),
        "stl" => export::export_stl(&s),
        other => return Err(JsError::new(&format!("unknown model format '{}'", other))),
    })
}

/// Export a material pack (array of materials) to generic | unity | godot.
#[wasm_bindgen]
pub fn export_materials(materials_json: &str, format: &str, size: u32) -> Result<Vec<u8>, JsError> {
    let m: Vec<runes::RuneMaterial> = serde_json::from_str(materials_json).map_err(jerr)?;
    Ok(export::export_material_pack(&m, format, size))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lib() -> (Vec<runes::RuneMaterial>, Vec<export::PrefabIn>) {
        let v = presets::all();
        let m = serde_json::from_value(v["materials"].clone()).unwrap();
        let p = serde_json::from_value(v["prefabs"].clone()).unwrap();
        (m, p)
    }

    #[test]
    fn every_prefab_generates() {
        let (_, prefabs) = lib();
        for p in &prefabs {
            let m = plant::generate(&p.params);
            assert!(
                m.tri_count() > 10,
                "{} produced {} tris",
                p.name,
                m.tri_count()
            );
            assert!(m.pos.iter().all(|f| f.is_finite()), "{} has NaN", p.name);
            let n = m.vcount();
            for s in &m.subs {
                assert!(s.1.iter().all(|&i| i < n));
            }
        }
    }

    #[test]
    fn every_material_bakes() {
        let (mats, _) = lib();
        for m in &mats {
            let b = runes::bake(m, 32);
            assert_eq!(b.albedo.len(), 32 * 32 * 4);
        }
    }

    #[test]
    fn exports_are_well_formed() {
        let (materials, prefabs) = lib();
        let scene = export::SceneIn {
            objects: vec![],
            prefabs: prefabs[..3].to_vec(),
            materials: materials.clone(),
            options: export::ExportOptions {
                texture_size: 32,
                ..Default::default()
            },
        };
        let glb = export::export_glb(&scene);
        assert_eq!(&glb[0..4], b"glTF");
        assert_eq!(
            u32::from_le_bytes(glb[8..12].try_into().unwrap()) as usize,
            glb.len()
        );
        for f in [
            export::export_gltf_zip(&scene),
            export::export_obj_zip(&scene),
            export::export_material_pack(&materials[..2], "unity", 32),
        ] {
            assert_eq!(&f[0..4], &[0x50, 0x4b, 0x03, 0x04]);
        }
        assert!(export::export_ply(&scene).starts_with(b"ply"));
        assert!(export::export_stl(&scene).len() > 84);
    }
}
