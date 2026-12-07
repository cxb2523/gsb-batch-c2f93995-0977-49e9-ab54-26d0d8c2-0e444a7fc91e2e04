//! Writes one of every export format to target/samples/ for validation in external tools.
use runeflora::{export, presets};

fn main() {
    let v = presets::all();
    let materials: Vec<runeflora::runes::RuneMaterial> =
        serde_json::from_value(v["materials"].clone()).unwrap();
    let prefabs: Vec<export::PrefabIn> = serde_json::from_value(v["prefabs"].clone()).unwrap();
    let scene = export::SceneIn {
        objects: vec![],
        prefabs,
        materials: materials.clone(),
        options: export::ExportOptions {
            texture_size: 128,
            name: "samples".into(),
            ..Default::default()
        },
    };
    std::fs::create_dir_all("target/samples").unwrap();
    let w = |n: &str, b: Vec<u8>| {
        println!("{n}: {} bytes", b.len());
        std::fs::write(format!("target/samples/{n}"), b).unwrap();
    };
    w("all.glb", export::export_glb(&scene));
    w("all.gltf.zip", export::export_gltf_zip(&scene));
    w("all.obj.zip", export::export_obj_zip(&scene));
    w("all.ply", export::export_ply(&scene));
    w("all.stl", export::export_stl(&scene));
    for f in ["generic", "unity", "godot"] {
        w(
            &format!("mats_{f}.zip"),
            export::export_material_pack(&materials, f, 64),
        );
    }
}
