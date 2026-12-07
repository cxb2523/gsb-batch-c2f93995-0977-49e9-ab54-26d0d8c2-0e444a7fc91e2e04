//! Built-in starter library: Rune Block materials and plant prefabs.
use serde_json::{json, Value};

fn b(rune: &str, extra: Value) -> Value {
    let mut v = json!({"rune": rune});
    if let (Some(o), Some(e)) = (v.as_object_mut(), extra.as_object()) {
        for (k, x) in e {
            o.insert(k.clone(), x.clone());
        }
    }
    v
}

fn mat(id: &str, name: &str, extra: Value, blocks: Vec<Value>) -> Value {
    let mut v = json!({"id": id, "name": name, "size": 512, "roughness": 0.85, "metallic": 0.0,
        "normal_strength": 1.0, "cutout": 0.0, "double_sided": false, "blocks": blocks});
    if let (Some(o), Some(e)) = (v.as_object_mut(), extra.as_object()) {
        for (k, x) in e {
            o.insert(k.clone(), x.clone());
        }
    }
    v
}

fn leafmat(id: &str, name: &str, blocks: Vec<Value>) -> Value {
    mat(
        id,
        name,
        json!({"cutout": 0.5, "double_sided": true, "roughness": 0.6, "size": 256}),
        blocks,
    )
}

pub fn materials() -> Vec<Value> {
    vec![
        mat(
            "mat_oak_bark",
            "Oak Bark",
            json!({}),
            vec![
                b("fill", json!({"color_a": [0.33, 0.25, 0.18]})),
                b(
                    "noise",
                    json!({"scale": 6, "stretch": 0.5, "octaves": 5, "color_a": [0.22, 0.16, 0.11], "color_b": [0.45, 0.36, 0.27], "opacity": 0.8, "height": 0.3}),
                ),
                b(
                    "bark",
                    json!({"scale": 8, "stretch": 0.25, "octaves": 4, "seed": 3, "threshold": 0.55, "contrast": 1.2, "blend": "multiply", "color_a": [1.0, 1.0, 1.0], "color_b": [0.25, 0.2, 0.17], "height": -0.8, "roughness": 0.95}),
                ),
            ],
        ),
        mat(
            "mat_birch_bark",
            "Birch Bark",
            json!({"roughness": 0.7}),
            vec![
                b("fill", json!({"color_a": [0.86, 0.84, 0.79]})),
                b(
                    "noise",
                    json!({"scale": 4, "stretch": 1, "octaves": 4, "blend": "multiply", "color_a": [0.82, 0.8, 0.76], "color_b": [1.0, 1.0, 1.0], "height": 0.1}),
                ),
                b(
                    "spots",
                    json!({"scale": 6, "stretch": 4, "seed": 9, "contrast": 0.55, "threshold": 0.7, "color_a": [0.12, 0.11, 0.1], "color_b": [0.05, 0.05, 0.05], "height": -0.6, "roughness": 0.95}),
                ),
            ],
        ),
        mat(
            "mat_pine_bark",
            "Pine Bark",
            json!({}),
            vec![
                b("fill", json!({"color_a": [0.45, 0.27, 0.17]})),
                b(
                    "voronoi",
                    json!({"shape": "edges", "scale": 5, "stretch": 2.4, "seed": 4, "blend": "multiply", "color_a": [1.0, 1.0, 1.0], "color_b": [0.2, 0.13, 0.1], "height": -0.7}),
                ),
                b(
                    "noise",
                    json!({"scale": 10, "octaves": 4, "blend": "overlay", "opacity": 0.5, "color_a": [0.3, 0.3, 0.3], "color_b": [0.7, 0.7, 0.7], "height": 0.2}),
                ),
            ],
        ),
        mat(
            "mat_palm_bark",
            "Palm Trunk",
            json!({}),
            vec![
                b("fill", json!({"color_a": [0.52, 0.43, 0.31]})),
                b(
                    "stripes",
                    json!({"shape": "horizontal", "count": 10, "scale": 3, "seed": 2, "contrast": 2.0, "blend": "multiply", "color_a": [0.45, 0.36, 0.28], "color_b": [1.0, 1.0, 1.0], "height": 0.6}),
                ),
                b(
                    "noise",
                    json!({"scale": 12, "stretch": 0.3, "octaves": 3, "blend": "multiply", "color_a": [0.75, 0.72, 0.68], "color_b": [1.0, 1.0, 1.0], "height": 0.15}),
                ),
            ],
        ),
        mat(
            "mat_stem_green",
            "Green Stem",
            json!({"roughness": 0.55, "size": 128}),
            vec![
                b("fill", json!({"color_a": [0.27, 0.45, 0.17]})),
                b(
                    "stripes",
                    json!({"shape": "vertical", "count": 8, "scale": 2, "blend": "multiply", "opacity": 0.5, "color_a": [0.75, 0.85, 0.7], "color_b": [1.0, 1.0, 1.0], "height": 0.2}),
                ),
            ],
        ),
        leafmat(
            "mat_oak_leaf",
            "Oak Leaf",
            vec![
                b("fill", json!({"color_a": [0.2, 0.38, 0.12]})),
                b(
                    "leaf",
                    json!({"shape": "maple", "count": 4, "color_a": [0.22, 0.42, 0.13], "color_b": [0.38, 0.56, 0.2], "height": 0.3}),
                ),
                b(
                    "noise",
                    json!({"scale": 5, "octaves": 3, "blend": "multiply", "color_a": [0.72, 0.82, 0.68], "color_b": [1.0, 1.0, 1.0]}),
                ),
            ],
        ),
        leafmat(
            "mat_birch_leaf",
            "Birch Leaf",
            vec![
                b("fill", json!({"color_a": [0.36, 0.55, 0.16]})),
                b(
                    "leaf",
                    json!({"shape": "heart", "count": 7, "color_a": [0.38, 0.58, 0.17], "color_b": [0.55, 0.7, 0.3], "height": 0.3}),
                ),
                b(
                    "gradient",
                    json!({"blend": "multiply", "color_a": [0.8, 0.85, 0.75], "color_b": [1.0, 1.0, 0.9]}),
                ),
            ],
        ),
        leafmat(
            "mat_bush_leaf",
            "Bush Leaf",
            vec![
                b("fill", json!({"color_a": [0.16, 0.34, 0.12]})),
                b(
                    "leaf",
                    json!({"shape": "oval", "count": 6, "color_a": [0.17, 0.36, 0.13], "color_b": [0.3, 0.5, 0.2], "height": 0.3, "roughness": 0.45}),
                ),
            ],
        ),
        leafmat(
            "mat_pine_needles",
            "Pine Needles",
            vec![
                b("fill", json!({"color_a": [0.12, 0.27, 0.12]})),
                b(
                    "leaf",
                    json!({"shape": "needle", "count": 11, "color_a": [0.11, 0.26, 0.12], "color_b": [0.22, 0.4, 0.17], "height": 0.4}),
                ),
            ],
        ),
        leafmat(
            "mat_palm_frond",
            "Palm Leaflet",
            vec![
                b("fill", json!({"color_a": [0.25, 0.45, 0.15]})),
                b(
                    "leaf",
                    json!({"shape": "lanceolate", "count": 0, "color_a": [0.27, 0.48, 0.16], "color_b": [0.4, 0.58, 0.2]}),
                ),
                b(
                    "gradient",
                    json!({"blend": "multiply", "color_a": [0.85, 0.9, 0.8], "color_b": [1.0, 1.0, 0.8]}),
                ),
            ],
        ),
        leafmat(
            "mat_grass_blade",
            "Grass Blade",
            vec![
                b("fill", json!({"color_a": [0.3, 0.52, 0.18]})),
                b(
                    "leaf",
                    json!({"shape": "blade", "count": 0, "color_a": [0.3, 0.52, 0.18], "color_b": [0.42, 0.62, 0.24]}),
                ),
                b(
                    "gradient",
                    json!({"blend": "multiply", "color_a": [0.45, 0.55, 0.4], "color_b": [1.0, 1.0, 0.75]}),
                ),
            ],
        ),
        leafmat(
            "mat_fern_leaf",
            "Fern Leaflet",
            vec![
                b("fill", json!({"color_a": [0.2, 0.42, 0.14]})),
                b(
                    "leaf",
                    json!({"shape": "frond", "count": 12, "color_a": [0.2, 0.42, 0.14], "color_b": [0.35, 0.55, 0.2], "height": 0.3}),
                ),
            ],
        ),
        leafmat(
            "mat_rose_petal",
            "Rose Petal",
            vec![
                b("fill", json!({"color_a": [0.75, 0.08, 0.12]})),
                b(
                    "petal",
                    json!({"count": 10, "color_a": [0.78, 0.1, 0.14], "color_b": [0.5, 0.03, 0.07], "height": 0.2}),
                ),
                b(
                    "gradient",
                    json!({"blend": "multiply", "color_a": [0.55, 0.45, 0.45], "color_b": [1.0, 1.0, 1.0], "contrast": 2.0, "threshold": 0.3}),
                ),
            ],
        ),
        leafmat(
            "mat_daisy_petal",
            "Daisy Petal",
            vec![
                b("fill", json!({"color_a": [0.95, 0.95, 0.92]})),
                b(
                    "petal",
                    json!({"count": 6, "color_a": [0.97, 0.97, 0.95], "color_b": [0.82, 0.82, 0.86], "height": 0.2}),
                ),
            ],
        ),
        mat(
            "mat_flower_center",
            "Flower Center",
            json!({"size": 128, "roughness": 0.9}),
            vec![
                b("fill", json!({"color_a": [0.9, 0.62, 0.08]})),
                b(
                    "spots",
                    json!({"scale": 16, "contrast": 1.0, "threshold": 0.7, "color_a": [0.55, 0.32, 0.05], "color_b": [0.85, 0.55, 0.1], "height": 0.5}),
                ),
            ],
        ),
        mat(
            "mat_cactus_skin",
            "Cactus Skin",
            json!({"roughness": 0.5}),
            vec![
                b("fill", json!({"color_a": [0.2, 0.42, 0.21]})),
                b(
                    "noise",
                    json!({"scale": 6, "stretch": 2, "octaves": 4, "blend": "multiply", "color_a": [0.7, 0.8, 0.72], "color_b": [1.0, 1.0, 1.0]}),
                ),
                b(
                    "spots",
                    json!({"scale": 12, "stretch": 1.5, "seed": 5, "contrast": 0.7, "threshold": 0.35, "color_a": [0.9, 0.88, 0.78], "color_b": [1.0, 1.0, 0.95], "height": 0.6, "roughness": 0.8}),
                ),
            ],
        ),
        mat(
            "mat_mushroom_cap",
            "Toadstool Cap",
            json!({"roughness": 0.4}),
            vec![
                b("fill", json!({"color_a": [0.78, 0.1, 0.07]})),
                b(
                    "gradient",
                    json!({"blend": "multiply", "color_a": [0.75, 0.65, 0.6], "color_b": [1.0, 1.0, 1.0]}),
                ),
                b(
                    "spots",
                    json!({"scale": 5, "seed": 2, "contrast": 0.6, "threshold": 0.55, "color_a": [0.95, 0.93, 0.88], "color_b": [1.0, 1.0, 0.97], "height": 0.6, "roughness": 0.8}),
                ),
            ],
        ),
        mat(
            "mat_mushroom_stem",
            "Toadstool Stem",
            json!({"size": 128}),
            vec![
                b("fill", json!({"color_a": [0.92, 0.89, 0.82]})),
                b(
                    "noise",
                    json!({"scale": 4, "stretch": 0.3, "octaves": 3, "blend": "multiply", "color_a": [0.85, 0.82, 0.78], "color_b": [1.0, 1.0, 1.0], "height": 0.2}),
                ),
            ],
        ),
        mat(
            "mat_gills",
            "Gills",
            json!({"size": 128, "double_sided": true}),
            vec![
                b("fill", json!({"color_a": [0.88, 0.82, 0.72]})),
                b(
                    "stripes",
                    json!({"shape": "vertical", "count": 48, "scale": 1, "blend": "multiply", "contrast": 2.0, "color_a": [0.6, 0.55, 0.5], "color_b": [1.0, 1.0, 1.0], "height": 0.5}),
                ),
            ],
        ),
        mat(
            "mat_runebark",
            "Runebark",
            json!({"roughness": 0.7}),
            vec![
                b("fill", json!({"color_a": [0.16, 0.14, 0.18]})),
                b(
                    "bark",
                    json!({"scale": 6, "stretch": 0.34, "octaves": 4, "seed": 11, "threshold": 0.6, "blend": "multiply", "color_a": [1.0, 1.0, 1.0], "color_b": [0.3, 0.3, 0.35], "height": -0.6}),
                ),
                b(
                    "glyph",
                    json!({"count": 4, "seed": 7, "threshold": 0.6, "scale": 0.8, "contrast": 0.6, "color_a": [0.4, 0.95, 1.0], "color_b": [0.1, 0.4, 0.8], "emission": 2.5, "height": -0.5, "roughness": 0.3}),
                ),
            ],
        ),
        leafmat(
            "mat_glow_leaf",
            "Glowleaf",
            vec![
                b("fill", json!({"color_a": [0.18, 0.2, 0.45]})),
                b(
                    "leaf",
                    json!({"shape": "lanceolate", "count": 5, "color_a": [0.2, 0.22, 0.5], "color_b": [0.45, 0.9, 1.0], "height": 0.3, "emission": 0.0}),
                ),
                b(
                    "glyph",
                    json!({"count": 2, "seed": 3, "threshold": 0.9, "scale": 0.6, "contrast": 0.0, "color_a": [0.5, 1.0, 1.0], "color_b": [0.5, 1.0, 1.0], "emission": 1.5}),
                ),
            ],
        ),
    ]
}

fn prefab(id: &str, name: &str, params: Value, mats: Value) -> Value {
    json!({"id": id, "name": name, "params": params, "materials": mats})
}

pub fn prefabs() -> Vec<Value> {
    vec![
        prefab(
            "pf_oak",
            "Oak Tree",
            json!({"kind": "tree", "seed": 7, "height": 4.5, "trunk_radius": 0.3, "levels": 3, "branches": 7, "sub_branches": 4, "branch_angle": 48, "branch_start": 0.4, "length_ratio": 0.6, "radius_ratio": 0.5, "gravity": 0.5, "wander": 0.4, "crown_shape": -0.1, "leaf_density": 2.2, "leaf_size": 0.38, "leaf_aspect": 0.85, "leaf_droop": 0.2}),
            json!({"bark": "mat_oak_bark", "leaf": "mat_oak_leaf"}),
        ),
        prefab(
            "pf_birch",
            "Silver Birch",
            json!({"kind": "tree", "seed": 3, "height": 7.0, "trunk_radius": 0.16, "trunk_bend": 0.2, "levels": 3, "branches": 9, "sub_branches": 3, "branch_angle": 38, "branch_start": 0.35, "length_ratio": 0.45, "radius_ratio": 0.45, "gravity": 1.6, "wander": 0.3, "crown_shape": 0.6, "leaf_density": 3.0, "leaf_size": 0.22, "leaf_aspect": 0.9, "leaf_droop": 0.3, "bark_tiling": 1.5}),
            json!({"bark": "mat_birch_bark", "leaf": "mat_birch_leaf"}),
        ),
        prefab(
            "pf_pine",
            "Scots Pine",
            json!({"kind": "conifer", "seed": 5, "height": 9.0, "trunk_radius": 0.24, "trunk_taper": 0.05, "levels": 2, "branches": 15, "sub_branches": 4, "branch_angle": 100, "branch_start": 0.25, "length_ratio": 0.32, "radius_ratio": 0.4, "gravity": 0.8, "wander": 0.3, "crown_shape": 1.0, "leaf_density": 2.6, "leaf_size": 0.4, "leaf_aspect": 0.9, "leaf_droop": 0.05}),
            json!({"bark": "mat_pine_bark", "leaf": "mat_pine_needles"}),
        ),
        prefab(
            "pf_palm",
            "Coconut Palm",
            json!({"kind": "palm", "seed": 2, "height": 6.5, "trunk_radius": 0.17, "trunk_taper": 0.6, "trunk_bend": 0.6, "blade_count": 13, "branch_angle": 70, "length_ratio": 0.42, "gravity": 1.6, "leaf_density": 1.0, "leaf_size": 0.75, "leaf_aspect": 0.13, "leaf_droop": 0.35, "radial_segments": 12, "length_segments": 10, "bark_tiling": 2.0}),
            json!({"bark": "mat_palm_bark", "leaf": "mat_palm_frond"}),
        ),
        prefab(
            "pf_bush",
            "Leafy Bush",
            json!({"kind": "bush", "seed": 4, "height": 1.1, "trunk_radius": 0.03, "levels": 2, "branches": 8, "sub_branches": 4, "branch_angle": 40, "length_ratio": 0.6, "radius_ratio": 0.6, "gravity": 0.6, "wander": 0.5, "spread": 0.3, "leaf_density": 5.0, "leaf_size": 0.16, "leaf_aspect": 0.65, "leaf_droop": 0.2}),
            json!({"bark": "mat_oak_bark", "leaf": "mat_bush_leaf"}),
        ),
        prefab(
            "pf_grass",
            "Grass Tuft",
            json!({"kind": "grass", "seed": 1, "height": 0.55, "blade_count": 45, "spread": 0.16, "leaf_size": 0.035, "branch_angle": 28, "gravity": 0.9, "length_segments": 5}),
            json!({"leaf": "mat_grass_blade"}),
        ),
        prefab(
            "pf_fern",
            "Forest Fern",
            json!({"kind": "fern", "seed": 6, "height": 1.0, "trunk_radius": 0.006, "blade_count": 9, "branch_angle": 45, "length_ratio": 1.0, "gravity": 1.1, "leaf_density": 1.0, "leaf_size": 0.2, "leaf_aspect": 0.3, "leaf_droop": 0.1}),
            json!({"bark": "mat_stem_green", "leaf": "mat_fern_leaf"}),
        ),
        prefab(
            "pf_rose",
            "Wild Rose",
            json!({"kind": "flower", "seed": 8, "height": 0.55, "trunk_radius": 0.006, "branches": 3, "branch_angle": 55, "wander": 0.4, "leaf_size": 0.08, "leaf_aspect": 0.55, "leaf_droop": 0.3, "blade_count": 9, "flower_size": 0.055, "petal_angle": 55}),
            json!({"bark": "mat_stem_green", "leaf": "mat_bush_leaf", "petal": "mat_rose_petal", "detail": "mat_flower_center"}),
        ),
        prefab(
            "pf_daisy",
            "Daisy",
            json!({"kind": "flower", "seed": 12, "height": 0.4, "trunk_radius": 0.004, "branches": 2, "branch_angle": 60, "wander": 0.5, "leaf_size": 0.06, "leaf_aspect": 0.4, "leaf_droop": 0.4, "blade_count": 18, "flower_size": 0.04, "petal_angle": 85}),
            json!({"bark": "mat_stem_green", "leaf": "mat_grass_blade", "petal": "mat_daisy_petal", "detail": "mat_flower_center"}),
        ),
        prefab(
            "pf_cactus",
            "Saguaro Cactus",
            json!({"kind": "cactus", "seed": 3, "height": 3.2, "trunk_radius": 0.3, "ribs": 12, "arms": 3, "wander": 0.3, "radial_segments": 24, "length_segments": 14, "blade_count": 8, "flower_size": 0.07, "petal_angle": 60, "bark_tiling": 1.0}),
            json!({"bark": "mat_cactus_skin", "petal": "mat_daisy_petal", "detail": "mat_flower_center"}),
        ),
        prefab(
            "pf_toadstool",
            "Toadstool Cluster",
            json!({"kind": "mushroom", "seed": 4, "height": 0.22, "trunk_radius": 0.025, "branches": 3, "spread": 0.18, "wander": 0.5, "flower_size": 0.11, "radial_segments": 16}),
            json!({"bark": "mat_mushroom_stem", "petal": "mat_mushroom_cap", "detail": "mat_gills"}),
        ),
        prefab(
            "pf_runewood",
            "Runewood Tree",
            json!({"kind": "tree", "seed": 21, "height": 5.0, "trunk_radius": 0.32, "trunk_bend": 0.5, "levels": 3, "branches": 5, "sub_branches": 4, "branch_angle": 55, "branch_start": 0.45, "length_ratio": 0.65, "radius_ratio": 0.5, "gravity": -0.3, "wander": 0.7, "crown_shape": -0.4, "leaf_density": 1.6, "leaf_size": 0.32, "leaf_aspect": 0.45, "leaf_droop": 0.4}),
            json!({"bark": "mat_runebark", "leaf": "mat_glow_leaf"}),
        ),
    ]
}

pub fn all() -> Value {
    json!({"materials": materials(), "prefabs": prefabs()})
}
