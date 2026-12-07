//! Model + material-pack exporters: GLB, glTF (zip), OBJ (zip), PLY, STL,
//! material packs for generic PBR, Unity (URP) and Godot 4.
pub mod png;
pub mod zip;

use crate::math::*;
use crate::plant::{generate, Mesh, PlantParams};
use crate::runes::{bake, Baked, RuneMaterial};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use zip::Zip;

#[derive(Deserialize, Clone)]
#[serde(default)]
pub struct ObjIn {
    pub name: String,
    pub prefab: String,
    pub position: [f32; 3],
    pub rotation: [f32; 3],
    pub scale: [f32; 3],
    /// Optional column-major world matrix; overrides position/rotation/scale.
    pub matrix: Option<[f32; 16]>,
}
impl Default for ObjIn {
    fn default() -> Self {
        ObjIn {
            name: "Plant".into(),
            prefab: String::new(),
            position: [0.0; 3],
            rotation: [0.0; 3],
            scale: [1.0; 3],
            matrix: None,
        }
    }
}

impl ObjIn {
    /// Column-major world matrix.
    pub fn world(&self) -> [f32; 16] {
        if let Some(m) = self.matrix {
            return m;
        }
        let q = quat_from_euler_deg(self.rotation);
        let c = [
            qrot(q, v3(1.0, 0.0, 0.0)),
            qrot(q, v3(0.0, 1.0, 0.0)),
            qrot(q, v3(0.0, 0.0, 1.0)),
        ];
        let s = self.scale;
        let p = self.position;
        [
            c[0].x * s[0],
            c[0].y * s[0],
            c[0].z * s[0],
            0.0,
            c[1].x * s[1],
            c[1].y * s[1],
            c[1].z * s[1],
            0.0,
            c[2].x * s[2],
            c[2].y * s[2],
            c[2].z * s[2],
            0.0,
            p[0],
            p[1],
            p[2],
            1.0,
        ]
    }
}

fn xf_point(m: &[f32; 16], v: V3) -> V3 {
    v3(
        m[0] * v.x + m[4] * v.y + m[8] * v.z + m[12],
        m[1] * v.x + m[5] * v.y + m[9] * v.z + m[13],
        m[2] * v.x + m[6] * v.y + m[10] * v.z + m[14],
    )
}
fn xf_dir(m: &[f32; 16], v: V3) -> V3 {
    v3(
        m[0] * v.x + m[4] * v.y + m[8] * v.z,
        m[1] * v.x + m[5] * v.y + m[9] * v.z,
        m[2] * v.x + m[6] * v.y + m[10] * v.z,
    )
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
pub struct PrefabIn {
    pub id: String,
    pub name: String,
    pub params: PlantParams,
    pub materials: HashMap<String, String>,
    /// Pre-built geometry (e.g. from a Plant Script). Overrides `params` when present.
    pub mesh: Option<MeshIn>,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
pub struct MeshIn {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub slots: HashMap<String, Vec<u32>>,
}

#[derive(Deserialize, Clone)]
#[serde(default)]
pub struct ExportOptions {
    pub scale: f32,
    pub texture_size: u32,
    pub name: String,
}
impl Default for ExportOptions {
    fn default() -> Self {
        ExportOptions {
            scale: 1.0,
            texture_size: 0,
            name: "RuneFlora".into(),
        }
    }
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
pub struct SceneIn {
    pub objects: Vec<ObjIn>,
    pub prefabs: Vec<PrefabIn>,
    pub materials: Vec<RuneMaterial>,
    pub options: ExportOptions,
}

pub fn slug(s: &str) -> String {
    let mut o = String::new();
    for c in s.chars() {
        if c.is_ascii_alphanumeric() {
            o.push(c.to_ascii_lowercase());
        } else if !o.ends_with('_') {
            o.push('_');
        }
    }
    let o = o.trim_matches('_').to_string();
    if o.is_empty() {
        "item".into()
    } else {
        o
    }
}

struct Prepared {
    /// (prefab index, mesh)
    meshes: Vec<(usize, Mesh)>,
    prefab_mesh: HashMap<String, usize>,
    /// used materials, with baked textures
    mats: Vec<(RuneMaterial, Baked)>,
    mat_index: HashMap<String, usize>,
    objects: Vec<ObjIn>,
}

impl Prepared {
    fn slot_material(&self, scene: &SceneIn, prefab_i: usize, slot: &str) -> Option<usize> {
        scene.prefabs[prefab_i]
            .materials
            .get(slot)
            .and_then(|id| self.mat_index.get(id))
            .copied()
    }
}

fn prepare(scene: &SceneIn, bake_size: u32) -> Prepared {
    let mut objects = scene.objects.clone();
    if objects.is_empty() {
        // Export every prefab, laid out in a row.
        let mut x = 0.0;
        for p in &scene.prefabs {
            objects.push(ObjIn {
                name: p.name.clone(),
                prefab: p.id.clone(),
                position: [x, 0.0, 0.0],
                ..Default::default()
            });
            x += (p.params.height * 0.8).max(1.0);
        }
    }
    let mut meshes = vec![];
    let mut prefab_mesh = HashMap::new();
    for o in &objects {
        if prefab_mesh.contains_key(&o.prefab) {
            continue;
        }
        if let Some(pi) = scene.prefabs.iter().position(|p| p.id == o.prefab) {
            prefab_mesh.insert(o.prefab.clone(), meshes.len());
            let pf = &scene.prefabs[pi];
            let mesh = match &pf.mesh {
                Some(m) => Mesh::from_raw(
                    m.positions.clone(),
                    m.normals.clone(),
                    m.uvs.clone(),
                    &m.slots,
                ),
                None => generate(&pf.params),
            };
            meshes.push((pi, mesh));
        }
    }
    let mut mats = vec![];
    let mut mat_index = HashMap::new();
    for (pi, mesh) in &meshes {
        for (slot, idx) in &mesh.subs {
            if idx.is_empty() {
                continue;
            }
            if let Some(mid) = scene.prefabs[*pi].materials.get(slot) {
                if mat_index.contains_key(mid) {
                    continue;
                }
                if let Some(m) = scene.materials.iter().find(|m| &m.id == mid) {
                    mat_index.insert(mid.clone(), mats.len());
                    let b = bake(m, bake_size);
                    mats.push((m.clone(), b));
                }
            }
        }
    }
    objects.retain(|o| prefab_mesh.contains_key(&o.prefab));
    Prepared {
        meshes,
        prefab_mesh,
        mats,
        mat_index,
        objects,
    }
}

// ---------------------------------------------------------------- glTF

struct Bin {
    data: Vec<u8>,
    views: Vec<Value>,
    accessors: Vec<Value>,
}

impl Bin {
    fn view(&mut self, bytes: &[u8], target: Option<u32>) -> usize {
        while self.data.len() % 4 != 0 {
            self.data.push(0);
        }
        let off = self.data.len();
        self.data.extend_from_slice(bytes);
        let mut v = json!({"buffer": 0, "byteOffset": off, "byteLength": bytes.len()});
        if let Some(t) = target {
            v["target"] = json!(t);
        }
        self.views.push(v);
        self.views.len() - 1
    }
    fn acc_f32(&mut self, vals: &[f32], comps: usize, minmax: bool) -> usize {
        let bytes: Vec<u8> = vals.iter().flat_map(|f| f.to_le_bytes()).collect();
        let bv = self.view(&bytes, Some(34962));
        let ty = match comps {
            2 => "VEC2",
            3 => "VEC3",
            _ => "SCALAR",
        };
        let mut a = json!({"bufferView": bv, "componentType": 5126, "count": vals.len() / comps, "type": ty});
        if minmax {
            let mut mn = vec![f32::MAX; comps];
            let mut mx = vec![f32::MIN; comps];
            for (i, v) in vals.iter().enumerate() {
                mn[i % comps] = mn[i % comps].min(*v);
                mx[i % comps] = mx[i % comps].max(*v);
            }
            a["min"] = json!(mn);
            a["max"] = json!(mx);
        }
        self.accessors.push(a);
        self.accessors.len() - 1
    }
    fn acc_u32(&mut self, idx: &[u32]) -> usize {
        let bytes: Vec<u8> = idx.iter().flat_map(|f| f.to_le_bytes()).collect();
        let bv = self.view(&bytes, Some(34963));
        self.accessors.push(
            json!({"bufferView": bv, "componentType": 5125, "count": idx.len(), "type": "SCALAR"}),
        );
        self.accessors.len() - 1
    }
}

/// Returns (gltf json, bin, external image files) — images embedded when `embed`.
fn build_gltf(scene: &SceneIn, embed: bool) -> (Value, Vec<u8>, Vec<(String, Vec<u8>)>) {
    let prep = prepare(scene, scene.options.texture_size);
    let mut bin = Bin {
        data: vec![],
        views: vec![],
        accessors: vec![],
    };
    let mut images = vec![];
    let mut textures = vec![];
    let mut materials = vec![];
    let mut files = vec![];

    let mut add_image = |bin: &mut Bin, name: String, png_bytes: Vec<u8>| -> usize {
        if embed {
            let bv = bin.view(&png_bytes, None);
            images.push(json!({"name": name, "bufferView": bv, "mimeType": "image/png"}));
        } else {
            let uri = format!("textures/{}.png", name);
            images.push(json!({"name": name, "uri": uri}));
            files.push((uri, png_bytes));
        }
        textures.push(json!({"sampler": 0, "source": images.len() - 1}));
        textures.len() - 1
    };

    for (m, b) in &prep.mats {
        let s = slug(&m.name);
        let sz = b.size;
        let t_alb = add_image(
            &mut bin,
            format!("{}_albedo", s),
            png::encode(sz, sz, &b.albedo, 4),
        );
        let t_nrm = add_image(
            &mut bin,
            format!("{}_normal", s),
            png::encode(sz, sz, &b.normal, 3),
        );
        let t_orm = add_image(
            &mut bin,
            format!("{}_orm", s),
            png::encode(sz, sz, &b.orm, 3),
        );
        let mut mj = json!({
            "name": m.name,
            "pbrMetallicRoughness": {
                "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
                "baseColorTexture": {"index": t_alb},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
                "metallicRoughnessTexture": {"index": t_orm}
            },
            "normalTexture": {"index": t_nrm, "scale": 1.0},
            "occlusionTexture": {"index": t_orm},
            "doubleSided": m.double_sided
        });
        if m.cutout > 0.0 {
            mj["alphaMode"] = json!("MASK");
            mj["alphaCutoff"] = json!(m.cutout);
        }
        if b.has_emission {
            let t_em = add_image(
                &mut bin,
                format!("{}_emission", s),
                png::encode(sz, sz, &b.emission, 3),
            );
            mj["emissiveTexture"] = json!({"index": t_em});
            mj["emissiveFactor"] = json!([1.0, 1.0, 1.0]);
        }
        materials.push(mj);
    }
    let default_mat = materials.len();
    materials.push(json!({"name": "Default", "pbrMetallicRoughness": {"baseColorFactor": [0.6, 0.6, 0.6, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.8}}));

    let mut meshes = vec![];
    for (pi, mesh) in &prep.meshes {
        let pos = bin.acc_f32(&mesh.pos, 3, true);
        let nrm = bin.acc_f32(&mesh.nrm, 3, false);
        let uv = bin.acc_f32(&mesh.uv, 2, false);
        let mut prims = vec![];
        for (slot, idx) in &mesh.subs {
            if idx.is_empty() {
                continue;
            }
            let ia = bin.acc_u32(idx);
            let mi = prep.slot_material(scene, *pi, slot).unwrap_or(default_mat);
            prims.push(json!({"attributes": {"POSITION": pos, "NORMAL": nrm, "TEXCOORD_0": uv}, "indices": ia, "material": mi, "mode": 4}));
        }
        meshes.push(json!({"name": scene.prefabs[*pi].name, "primitives": prims}));
    }

    let s = scene.options.scale;
    let nodes: Vec<Value> = prep
        .objects
        .iter()
        .map(|o| {
            let mut m = o.world();
            for c in 0..4 {
                for r in 0..3 {
                    m[c * 4 + r] *= s;
                }
            }
            json!({"name": o.name, "mesh": prep.prefab_mesh[&o.prefab], "matrix": m})
        })
        .collect();
    let node_ids: Vec<usize> = (0..nodes.len()).collect();
    while bin.data.len() % 4 != 0 {
        bin.data.push(0);
    }
    let mut buffer = json!({"byteLength": bin.data.len()});
    if !embed {
        buffer["uri"] = json!(format!("{}.bin", slug(&scene.options.name)));
    }
    let mut root = json!({
        "asset": {"version": "2.0", "generator": "RuneFlora (Rust/WASM)"},
        "scene": 0,
        "scenes": [{"name": scene.options.name, "nodes": node_ids}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "buffers": [buffer],
        "bufferViews": bin.views,
        "accessors": bin.accessors,
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
    });
    if !images.is_empty() {
        root["images"] = json!(images);
        root["textures"] = json!(textures);
    }
    (root, bin.data, files)
}

pub fn export_glb(scene: &SceneIn) -> Vec<u8> {
    let (root, bin, _) = build_gltf(scene, true);
    let mut js = serde_json::to_vec(&root).unwrap();
    while js.len() % 4 != 0 {
        js.push(b' ');
    }
    let total = 12 + 8 + js.len() + 8 + bin.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(&0x4654_6C67u32.to_le_bytes());
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(js.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4E4F_534Au32.to_le_bytes());
    out.extend_from_slice(&js);
    out.extend_from_slice(&(bin.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x004E_4942u32.to_le_bytes());
    out.extend_from_slice(&bin);
    out
}

pub fn export_gltf_zip(scene: &SceneIn) -> Vec<u8> {
    let (root, bin, files) = build_gltf(scene, false);
    let name = slug(&scene.options.name);
    let mut z = Zip::new();
    z.add(
        &format!("{}.gltf", name),
        serde_json::to_string_pretty(&root).unwrap().as_bytes(),
    );
    z.add(&format!("{}.bin", name), &bin);
    for (p, d) in files {
        z.add(&p, &d);
    }
    z.finish()
}

// ---------------------------------------------------------------- flattened geometry

struct Flat {
    pos: Vec<V3>,
    nrm: Vec<V3>,
    uv: Vec<[f32; 2]>,
    /// (object index, material index or None, triangles)
    groups: Vec<(usize, Option<usize>, Vec<[u32; 3]>)>,
}

fn flatten(scene: &SceneIn, prep: &Prepared, zup: bool) -> Flat {
    let s = scene.options.scale;
    let mut f = Flat {
        pos: vec![],
        nrm: vec![],
        uv: vec![],
        groups: vec![],
    };
    for (oi, o) in prep.objects.iter().enumerate() {
        let mi = prep.prefab_mesh[&o.prefab];
        let (pi, mesh) = &prep.meshes[mi];
        let w = o.world();
        let base = f.pos.len() as u32;
        for i in 0..mesh.vcount() as usize {
            let mut p = xf_point(&w, mesh.vert(i)) * s;
            let mut n = xf_dir(&w, mesh.normal(i)).norm();
            if zup {
                p = v3(p.x, -p.z, p.y);
                n = v3(n.x, -n.z, n.y);
            }
            f.pos.push(p);
            f.nrm.push(n);
            f.uv.push([mesh.uv[i * 2], mesh.uv[i * 2 + 1]]);
        }
        for (slot, idx) in &mesh.subs {
            if idx.is_empty() {
                continue;
            }
            let tris = idx
                .chunks(3)
                .map(|c| [c[0] + base, c[1] + base, c[2] + base])
                .collect();
            f.groups
                .push((oi, prep.slot_material(scene, *pi, slot), tris));
        }
    }
    f
}

pub fn export_obj_zip(scene: &SceneIn) -> Vec<u8> {
    let prep = prepare(scene, scene.options.texture_size);
    let flat = flatten(scene, &prep, false);
    let name = slug(&scene.options.name);
    let mut z = Zip::new();
    let mut mtl = String::from("# RuneFlora material library\n");
    for (m, b) in &prep.mats {
        let s = slug(&m.name);
        let sz = b.size;
        z.add(
            &format!("textures/{}_albedo.png", s),
            &png::encode(sz, sz, &b.albedo, 4),
        );
        z.add(
            &format!("textures/{}_normal.png", s),
            &png::encode(sz, sz, &b.normal, 3),
        );
        let rough: Vec<u8> = b
            .orm
            .chunks(4)
            .flat_map(|c| [c[1], c[1], c[1], 255])
            .collect();
        z.add(
            &format!("textures/{}_roughness.png", s),
            &png::encode(sz, sz, &rough, 1),
        );
        mtl += &format!(
            "\nnewmtl {}\nKa 1 1 1\nKd 1 1 1\nKs 0.04 0.04 0.04\nNs 20\nillum 2\n",
            s
        );
        mtl += &format!("Pr {}\nPm {}\n", m.roughness, m.metallic);
        mtl += &format!("map_Kd textures/{s}_albedo.png\nmap_Bump -bm 1 textures/{s}_normal.png\nnorm textures/{s}_normal.png\nmap_Pr textures/{s}_roughness.png\n");
        if m.cutout > 0.0 {
            mtl += &format!("map_d -imfchan m textures/{s}_albedo.png\n");
        }
        if b.has_emission {
            z.add(
                &format!("textures/{}_emission.png", s),
                &png::encode(sz, sz, &b.emission, 3),
            );
            mtl += &format!("Ke 1 1 1\nmap_Ke textures/{s}_emission.png\n");
        }
    }
    let mut obj = format!("# RuneFlora export\nmtllib {}.mtl\n", name);
    use std::fmt::Write;
    for p in &flat.pos {
        let _ = writeln!(obj, "v {:.5} {:.5} {:.5}", p.x, p.y, p.z);
    }
    for t in &flat.uv {
        let _ = writeln!(obj, "vt {:.5} {:.5}", t[0], 1.0 - t[1]);
    }
    for n in &flat.nrm {
        let _ = writeln!(obj, "vn {:.4} {:.4} {:.4}", n.x, n.y, n.z);
    }
    let mut last_obj = usize::MAX;
    for (oi, mi, tris) in &flat.groups {
        if *oi != last_obj {
            let _ = writeln!(obj, "o {}", slug(&prep.objects[*oi].name));
            last_obj = *oi;
        }
        let mname = mi
            .map(|i| slug(&prep.mats[i].0.name))
            .unwrap_or_else(|| "default".into());
        let _ = writeln!(obj, "usemtl {}", mname);
        for t in tris {
            let (a, b, c) = (t[0] + 1, t[1] + 1, t[2] + 1);
            let _ = writeln!(obj, "f {a}/{a}/{a} {b}/{b}/{b} {c}/{c}/{c}");
        }
    }
    mtl += "\nnewmtl default\nKd 0.6 0.6 0.6\n";
    z.add_str(&format!("{}.obj", name), &obj);
    z.add_str(&format!("{}.mtl", name), &mtl);
    z.finish()
}

pub fn export_ply(scene: &SceneIn) -> Vec<u8> {
    let prep = prepare(scene, 32);
    let flat = flatten(scene, &prep, false);
    let mut col = vec![[150u8, 150, 150]; flat.pos.len()];
    let mut ntri = 0;
    for (_, mi, tris) in &flat.groups {
        ntri += tris.len();
        if let Some(i) = mi {
            let a = prep.mats[*i].1.avg;
            let c = [
                (a[0] * 255.0) as u8,
                (a[1] * 255.0) as u8,
                (a[2] * 255.0) as u8,
            ];
            for t in tris {
                for &v in t {
                    col[v as usize] = c;
                }
            }
        }
    }
    let header = format!(
        "ply\nformat binary_little_endian 1.0\ncomment RuneFlora export\nelement vertex {}\nproperty float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz\nproperty float s\nproperty float t\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face {}\nproperty list uchar uint vertex_indices\nend_header\n",
        flat.pos.len(),
        ntri
    );
    let mut out = header.into_bytes();
    for i in 0..flat.pos.len() {
        for f in [
            flat.pos[i].x,
            flat.pos[i].y,
            flat.pos[i].z,
            flat.nrm[i].x,
            flat.nrm[i].y,
            flat.nrm[i].z,
            flat.uv[i][0],
            1.0 - flat.uv[i][1],
        ] {
            out.extend_from_slice(&f.to_le_bytes());
        }
        out.extend_from_slice(&col[i]);
    }
    for (_, _, tris) in &flat.groups {
        for t in tris {
            out.push(3);
            for v in t {
                out.extend_from_slice(&v.to_le_bytes());
            }
        }
    }
    out
}

pub fn export_stl(scene: &SceneIn) -> Vec<u8> {
    let prep = prepare(scene, 8);
    let flat = flatten(scene, &prep, true);
    let ntri: usize = flat.groups.iter().map(|g| g.2.len()).sum();
    let mut out = vec![0u8; 80];
    let hdr = b"RuneFlora STL export (Z-up)";
    out[..hdr.len()].copy_from_slice(hdr);
    out.extend_from_slice(&(ntri as u32).to_le_bytes());
    for (_, _, tris) in &flat.groups {
        for t in tris {
            let (a, b, c) = (
                flat.pos[t[0] as usize],
                flat.pos[t[1] as usize],
                flat.pos[t[2] as usize],
            );
            let n = (b - a).cross(c - a).norm();
            for v in [n, a, b, c] {
                for f in [v.x, v.y, v.z] {
                    out.extend_from_slice(&f.to_le_bytes());
                }
            }
            out.extend_from_slice(&0u16.to_le_bytes());
        }
    }
    out
}

// ---------------------------------------------------------------- material packs

fn guid(seed: &str) -> String {
    let mut h1: u64 = 0xcbf2_9ce4_8422_2325;
    let mut h2: u64 = 0x8422_2325_cbf2_9ce4;
    for b in seed.bytes() {
        h1 = (h1 ^ b as u64).wrapping_mul(0x100_0000_01b3);
        h2 = (h2 ^ b as u64).wrapping_mul(0x100_0000_01b3).rotate_left(7);
    }
    format!("{:016x}{:016x}", h1, h2)
}

fn unity_tex_meta(g: &str, normal: bool, srgb: bool) -> String {
    format!(
        "fileFormatVersion: 2\nguid: {g}\nTextureImporter:\n  serializedVersion: 12\n  mipmaps:\n    enableMipMap: 1\n    sRGBTexture: {s}\n  bumpmap:\n    convertToNormalMap: 0\n  isReadable: 0\n  textureType: {t}\n  textureShape: 1\n  alphaUsage: 1\n  alphaIsTransparency: {a}\n  wrapU: 0\n  wrapV: 0\n  filterMode: 1\n  aniso: 4\n  maxTextureSize: 2048\n  textureCompression: 1\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n",
        g = g,
        s = if srgb { 1 } else { 0 },
        t = if normal { 1 } else { 0 },
        a = if srgb { 1 } else { 0 }
    )
}

fn unity_mat(m: &RuneMaterial, g_alb: &str, g_nrm: &str, g_ms: &str, g_em: Option<&str>) -> String {
    let cut = m.cutout > 0.0;
    let mut kw = vec!["_NORMALMAP", "_METALLICSPECGLOSSMAP"];
    if cut {
        kw.push("_ALPHATEST_ON");
    }
    if g_em.is_some() {
        kw.push("_EMISSION");
    }
    let tex = |name: &str, g: Option<&str>| {
        let t = match g {
            Some(g) => format!("{{fileID: 2800000, guid: {}, type: 3}}", g),
            None => "{fileID: 0}".into(),
        };
        format!("    - {}:\n        m_Texture: {}\n        m_Scale: {{x: 1, y: 1}}\n        m_Offset: {{x: 0, y: 0}}\n", name, t)
    };
    let mut s = String::from("%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!21 &2100000\nMaterial:\n  serializedVersion: 8\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n");
    s += &format!("  m_Name: {}\n", m.name);
    s += "  m_Shader: {fileID: 4800000, guid: 933532a4fcc9baf4fa0491de14d08ed7, type: 3}\n";
    s += "  m_ValidKeywords:\n";
    for k in &kw {
        s += &format!("  - {}\n", k);
    }
    s += "  m_InvalidKeywords: []\n  m_LightmapFlags: 2\n  m_EnableInstancingVariants: 1\n  m_DoubleSidedGI: 0\n";
    s += &format!("  m_CustomRenderQueue: {}\n", if cut { 2450 } else { -1 });
    s += &format!(
        "  stringTagMap:\n    RenderType: {}\n",
        if cut { "TransparentCutout" } else { "Opaque" }
    );
    s += "  disabledShaderPasses: []\n  m_SavedProperties:\n    serializedVersion: 3\n    m_TexEnvs:\n";
    s += &tex("_BaseMap", Some(g_alb));
    s += &tex("_MainTex", Some(g_alb));
    s += &tex("_BumpMap", Some(g_nrm));
    s += &tex("_MetallicGlossMap", Some(g_ms));
    s += &tex("_EmissionMap", g_em);
    s += "    m_Ints: []\n    m_Floats:\n";
    let floats = [
        ("_AlphaClip", if cut { 1.0 } else { 0.0 }),
        ("_Cutoff", if cut { m.cutout } else { 0.5 }),
        ("_BumpScale", 1.0),
        ("_Cull", if m.double_sided { 0.0 } else { 2.0 }),
        ("_Metallic", m.metallic),
        ("_Smoothness", 1.0),
        ("_GlossMapScale", 1.0),
        ("_SmoothnessTextureChannel", 0.0),
        ("_Surface", 0.0),
        ("_WorkflowMode", 1.0),
    ];
    for (k, v) in floats {
        s += &format!("    - {}: {}\n", k, v);
    }
    s += "    m_Colors:\n    - _BaseColor: {r: 1, g: 1, b: 1, a: 1}\n    - _Color: {r: 1, g: 1, b: 1, a: 1}\n";
    s += &format!(
        "    - _EmissionColor: {}\n",
        if g_em.is_some() {
            "{r: 1, g: 1, b: 1, a: 1}"
        } else {
            "{r: 0, g: 0, b: 0, a: 1}"
        }
    );
    s += "  m_BuildTextureStacks: []\n";
    s
}

pub fn export_material_pack(mats: &[RuneMaterial], format: &str, size: u32) -> Vec<u8> {
    let mut z = Zip::new();
    let mut manifest = vec![];
    for m in mats {
        let b = bake(m, size);
        let s = slug(&m.name);
        let sz = b.size;
        let alb = png::encode(sz, sz, &b.albedo, 4);
        let nrm = png::encode(sz, sz, &b.normal, 3);
        let em = if b.has_emission {
            Some(png::encode(sz, sz, &b.emission, 3))
        } else {
            None
        };
        let recipe = serde_json::to_string_pretty(m).unwrap();
        match format {
            "unity" => {
                let dir = format!("RuneMaterials/{}", s);
                let ms: Vec<u8> = b
                    .orm
                    .chunks(4)
                    .flat_map(|c| [c[2], 0, 0, 255 - c[1]])
                    .collect();
                let (ga, gn, gm, gmat) = (
                    guid(&format!("{}a", m.id)),
                    guid(&format!("{}n", m.id)),
                    guid(&format!("{}m", m.id)),
                    guid(&format!("{}mat", m.id)),
                );
                z.add(&format!("{}/{}_Albedo.png", dir, s), &alb);
                z.add_str(
                    &format!("{}/{}_Albedo.png.meta", dir, s),
                    &unity_tex_meta(&ga, false, true),
                );
                z.add(&format!("{}/{}_Normal.png", dir, s), &nrm);
                z.add_str(
                    &format!("{}/{}_Normal.png.meta", dir, s),
                    &unity_tex_meta(&gn, true, false),
                );
                z.add(
                    &format!("{}/{}_MetallicSmoothness.png", dir, s),
                    &png::encode(sz, sz, &ms, 4),
                );
                z.add_str(
                    &format!("{}/{}_MetallicSmoothness.png.meta", dir, s),
                    &unity_tex_meta(&gm, false, false),
                );
                let ge = em.as_ref().map(|e| {
                    let g = guid(&format!("{}e", m.id));
                    z.add(&format!("{}/{}_Emission.png", dir, s), e);
                    z.add_str(
                        &format!("{}/{}_Emission.png.meta", dir, s),
                        &unity_tex_meta(&g, false, true),
                    );
                    g
                });
                z.add_str(
                    &format!("{}/{}.mat", dir, s),
                    &unity_mat(m, &ga, &gn, &gm, ge.as_deref()),
                );
                z.add_str(
                    &format!("{}/{}.mat.meta", dir, s),
                    &format!("fileFormatVersion: 2\nguid: {}\nNativeFormatImporter:\n  externalObjects: {{}}\n  mainObjectFileID: 2100000\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n", gmat),
                );
                z.add_str(&format!("{}/{}.runeflora.json", dir, s), &recipe);
            }
            "godot" => {
                let dir = format!("rune_materials/{}", s);
                let res = format!("res://{}", dir);
                z.add(&format!("{}/albedo.png", dir), &alb);
                z.add(&format!("{}/normal.png", dir), &nrm);
                z.add(&format!("{}/orm.png", dir), &png::encode(sz, sz, &b.orm, 3));
                let mut steps = 4;
                let mut ext = format!(
                    "[ext_resource type=\"Texture2D\" path=\"{r}/albedo.png\" id=\"1\"]\n[ext_resource type=\"Texture2D\" path=\"{r}/normal.png\" id=\"2\"]\n[ext_resource type=\"Texture2D\" path=\"{r}/orm.png\" id=\"3\"]\n",
                    r = res
                );
                if let Some(e) = &em {
                    z.add(&format!("{}/emission.png", dir), e);
                    ext += &format!(
                        "[ext_resource type=\"Texture2D\" path=\"{}/emission.png\" id=\"4\"]\n",
                        res
                    );
                    steps = 5;
                }
                let mut t = format!("[gd_resource type=\"StandardMaterial3D\" load_steps={} format=3]\n\n{}\n[resource]\nresource_name = \"{}\"\n", steps, ext, m.name);
                t += "albedo_texture = ExtResource(\"1\")\nnormal_enabled = true\nnormal_texture = ExtResource(\"2\")\n";
                t += "roughness_texture = ExtResource(\"3\")\nroughness_texture_channel = 1\nroughness = 1.0\n";
                t += &format!("metallic = {}\nmetallic_texture = ExtResource(\"3\")\nmetallic_texture_channel = 2\n", m.metallic);
                t += "ao_enabled = true\nao_texture = ExtResource(\"3\")\nao_texture_channel = 0\n";
                if m.cutout > 0.0 {
                    t += &format!("transparency = 2\nalpha_scissor_threshold = {}\n", m.cutout);
                }
                if m.double_sided {
                    t += "cull_mode = 2\n";
                }
                if em.is_some() {
                    t += "emission_enabled = true\nemission_texture = ExtResource(\"4\")\n";
                }
                z.add_str(&format!("{}/{}.tres", dir, s), &t);
                z.add_str(&format!("{}/{}.runeflora.json", dir, s), &recipe);
            }
            _ => {
                let dir = s.clone();
                z.add(&format!("{}/{}_albedo.png", dir, s), &alb);
                z.add(&format!("{}/{}_normal.png", dir, s), &nrm);
                z.add(
                    &format!("{}/{}_orm.png", dir, s),
                    &png::encode(sz, sz, &b.orm, 3),
                );
                let rough: Vec<u8> = b
                    .orm
                    .chunks(4)
                    .flat_map(|c| [c[1], c[1], c[1], 255])
                    .collect();
                z.add(
                    &format!("{}/{}_roughness.png", dir, s),
                    &png::encode(sz, sz, &rough, 1),
                );
                z.add(
                    &format!("{}/{}_height.png", dir, s),
                    &png::encode(sz, sz, &b.height, 1),
                );
                if let Some(e) = &em {
                    z.add(&format!("{}/{}_emission.png", dir, s), e);
                }
                z.add_str(&format!("{}/material.json", dir), &recipe);
            }
        }
        manifest.push(json!({"id": m.id, "name": m.name, "slug": s, "size": sz, "cutout": m.cutout, "double_sided": m.double_sided, "emission": b.has_emission}));
    }
    let readme = match format {
        "unity" => "RuneFlora material pack (Unity URP).\nDrop the RuneMaterials folder into your Unity project's Assets folder.\nMaterials use Universal Render Pipeline/Lit. Normal maps are pre-flagged.\nEach .runeflora.json is the Rune Block recipe that can be re-imported into RuneFlora.\n",
        "godot" => "RuneFlora material pack (Godot 4).\nExtract into the ROOT of your Godot project so paths resolve as res://rune_materials/...\nEach .tres is a StandardMaterial3D using an ORM texture (R=AO, G=roughness, B=metallic).\n",
        _ => "RuneFlora material pack (generic PBR, metal/rough).\nalbedo (RGBA, alpha = cutout mask), normal (OpenGL / +Y), orm (R=AO G=roughness B=metallic), roughness, height, emission.\nmaterial.json is the Rune Block recipe; import it back into RuneFlora via Assets > Import.\n",
    };
    z.add_str("README.txt", readme);
    z.add_str(
        "manifest.json",
        &serde_json::to_string_pretty(
            &json!({"generator": "RuneFlora", "format": format, "materials": manifest}),
        )
        .unwrap(),
    );
    z.finish()
}
