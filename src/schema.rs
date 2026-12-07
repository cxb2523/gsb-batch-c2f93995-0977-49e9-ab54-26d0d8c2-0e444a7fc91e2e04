//! Single source of truth describing every editable field. The editor's Inspector and the
//! MCP tool descriptions are both generated from this.
use serde_json::{json, Value};

fn f(
    key: &str,
    label: &str,
    ty: &str,
    min: f32,
    max: f32,
    step: f32,
    kinds: &[&str],
    tip: &str,
) -> Value {
    json!({"key": key, "label": label, "type": ty, "min": min, "max": max, "step": step, "kinds": kinds, "tip": tip})
}

const ALL: &[&str] = &["*"];
const TREES: &[&str] = &["tree", "bush", "conifer"];

pub fn plant_fields() -> Vec<Value> {
    vec![
        f("seed", "Seed", "int", 0.0, 99999.0, 1.0, ALL, "Random seed. Same seed + params = same plant."),
        f("height", "Height", "float", 0.05, 30.0, 0.05, ALL, "Main trunk / stem / blade height in metres."),
        f("trunk_radius", "Trunk Radius", "float", 0.002, 2.0, 0.002, &["tree", "conifer", "palm", "bush", "flower", "cactus", "mushroom", "fern"], "Base radius of trunk or stem."),
        f("trunk_taper", "Trunk Taper", "float", 0.0, 1.0, 0.01, &["tree", "conifer", "palm"], "Radius at the top as a fraction of the base."),
        f("trunk_bend", "Trunk Lean", "float", 0.0, 1.5, 0.01, &["tree", "palm"], "How far the trunk leans."),
        f("levels", "Branch Levels", "int", 0.0, 5.0, 1.0, TREES, "Recursion depth of branching."),
        f("branches", "Branches / Stems / Whorls", "int", 0.0, 40.0, 1.0, &["tree", "bush", "conifer", "flower", "mushroom"], "Tree: branches on trunk. Bush: stems. Conifer: whorls. Flower: stem leaves. Mushroom: caps in cluster."),
        f("sub_branches", "Sub Branches", "int", 0.0, 12.0, 1.0, TREES, "Children per branch beyond the first level."),
        f("branch_angle", "Branch Angle", "float", 0.0, 150.0, 1.0, &["tree", "bush", "conifer", "palm", "fern", "grass", "flower"], "Degrees away from the parent axis."),
        f("branch_start", "Branch Start", "float", 0.0, 0.95, 0.01, &["tree", "conifer"], "Fraction of trunk height where branching begins."),
        f("length_ratio", "Length Ratio", "float", 0.05, 1.5, 0.01, &["tree", "bush", "conifer", "palm", "fern"], "Child length relative to parent (palm/fern: frond length relative to height)."),
        f("radius_ratio", "Radius Ratio", "float", 0.1, 1.0, 0.01, TREES, "Child radius relative to parent."),
        f("gravity", "Gravity / Droop", "float", -1.0, 3.0, 0.01, &["tree", "bush", "conifer", "palm", "fern", "grass"], "Positive bends down, negative reaches up."),
        f("wander", "Wander", "float", 0.0, 1.5, 0.01, &["tree", "bush", "conifer", "flower", "mushroom", "cactus"], "Random curvature."),
        f("crown_shape", "Crown Shape", "float", -1.0, 1.0, 0.01, TREES, "-1 inverted, 0 round, 1 conical."),
        f("radial_segments", "Radial Segments", "int", 3.0, 32.0, 1.0, &["tree", "bush", "conifer", "palm", "flower", "cactus", "mushroom"], "Tube resolution around."),
        f("length_segments", "Length Segments", "int", 2.0, 32.0, 1.0, ALL, "Tube / blade resolution along length."),
        f("leaf_density", "Leaf Density", "float", 0.0, 20.0, 0.1, &["tree", "bush", "conifer", "palm", "fern"], "Leaves per metre of twig (palm/fern: leaflets per frond)."),
        f("leaf_size", "Leaf Size", "float", 0.005, 3.0, 0.005, &["tree", "bush", "conifer", "palm", "fern", "grass", "flower"], "Leaf card length (grass: blade width)."),
        f("leaf_aspect", "Leaf Aspect", "float", 0.05, 2.0, 0.01, &["tree", "bush", "conifer", "palm", "fern", "flower"], "Leaf width / length."),
        f("leaf_droop", "Leaf Droop", "float", -1.0, 2.0, 0.01, &["tree", "bush", "conifer", "palm", "fern", "flower"], "Bend of each leaf card."),
        f("blade_count", "Blades / Fronds / Petals", "int", 0.0, 400.0, 1.0, &["grass", "palm", "fern", "flower", "cactus"], "Grass: blades. Palm/Fern: fronds. Flower/Cactus: petals."),
        f("spread", "Spread", "float", 0.0, 5.0, 0.01, &["grass", "bush", "mushroom"], "Clump radius."),
        f("flower_size", "Flower / Cap Size", "float", 0.005, 2.0, 0.005, &["flower", "mushroom", "cactus"], "Petal length or mushroom cap radius."),
        f("petal_angle", "Petal Opening", "float", 0.0, 180.0, 1.0, &["flower", "cactus"], "0 closed bud, 90 flat, >90 reflexed."),
        f("ribs", "Ribs", "int", 0.0, 40.0, 1.0, &["cactus"], "Vertical ridges."),
        f("arms", "Arms", "int", 0.0, 8.0, 1.0, &["cactus"], "Side arms."),
        f("bark_tiling", "Bark Tiling", "float", 0.1, 8.0, 0.05, &["tree", "bush", "conifer", "palm", "flower", "cactus", "mushroom", "fern"], "Texture repeats along the trunk."),
    ]
}

fn rf(key: &str, label: &str) -> Value {
    json!([key, label])
}

pub fn runes() -> Value {
    json!({
        "fill": {"label": "Fill", "icon": "ᚠ", "desc": "Solid base colour.", "fields": [rf("color_a", "Color"), rf("height", "Height"), rf("roughness", "Roughness"), rf("emission", "Emission")]},
        "gradient": {"label": "Gradient", "icon": "ᚷ", "desc": "Linear or radial ramp between two colours.", "shapes": ["vertical", "horizontal", "radial"],
            "fields": [rf("shape", "Direction"), rf("color_a", "Start"), rf("color_b", "End"), rf("contrast", "Contrast"), rf("threshold", "Midpoint"), rf("height", "Height"), rf("roughness", "Roughness")]},
        "noise": {"label": "Noise", "icon": "ᚾ", "desc": "Tileable fractal noise.", "fields": [rf("scale", "Scale"), rf("stretch", "Stretch Y"), rf("octaves", "Octaves"), rf("seed", "Seed"), rf("color_a", "Low"), rf("color_b", "High"), rf("contrast", "Contrast"), rf("threshold", "Bias"), rf("height", "Height"), rf("roughness", "Roughness"), rf("emission", "Emission")]},
        "voronoi": {"label": "Voronoi", "icon": "ᛟ", "desc": "Cellular pattern: distance, edges or flat cells.", "shapes": ["distance", "edges", "cells"],
            "fields": [rf("shape", "Mode"), rf("scale", "Scale"), rf("stretch", "Stretch Y"), rf("seed", "Seed"), rf("color_a", "Color A"), rf("color_b", "Color B"), rf("contrast", "Contrast"), rf("threshold", "Bias"), rf("height", "Height"), rf("roughness", "Roughness")]},
        "bark": {"label": "Bark", "icon": "ᛒ", "desc": "Ridged fissures for tree bark. Stretch < 1 makes vertical grain.", "fields": [rf("scale", "Scale"), rf("stretch", "Grain Stretch"), rf("octaves", "Octaves"), rf("seed", "Seed"), rf("threshold", "Crack Width (low = wide)"), rf("contrast", "Sharpness"), rf("color_a", "Surface"), rf("color_b", "Crack"), rf("height", "Height"), rf("roughness", "Roughness")]},
        "stripes": {"label": "Stripes", "icon": "ᛁ", "desc": "Noise-warped stripes (rings, grain, ribs).", "shapes": ["vertical", "horizontal"],
            "fields": [rf("shape", "Direction"), rf("count", "Stripes"), rf("scale", "Warp Freq"), rf("seed", "Seed"), rf("contrast", "Contrast"), rf("color_a", "Color A"), rf("color_b", "Color B"), rf("height", "Height"), rf("roughness", "Roughness")]},
        "spots": {"label": "Spots", "icon": "ᛜ", "desc": "Scattered round dots (areoles, toadstool spots, lenticels).", "fields": [rf("scale", "Scale"), rf("stretch", "Stretch Y"), rf("seed", "Seed"), rf("contrast", "Density 0-1"), rf("threshold", "Spot Size"), rf("color_a", "Rim"), rf("color_b", "Center"), rf("height", "Height"), rf("roughness", "Roughness"), rf("emission", "Emission")]},
        "leaf": {"label": "Leaf Shape", "icon": "ᛚ", "desc": "Cuts a leaf silhouette into alpha and draws veins. Base at top of texture (v=0).", "shapes": ["oval", "lanceolate", "heart", "maple", "round", "blade", "needle", "frond"],
            "fields": [rf("shape", "Shape"), rf("count", "Veins / Lobes / Needles"), rf("color_a", "Blade"), rf("color_b", "Veins / Edge"), rf("height", "Vein Height"), rf("roughness", "Roughness"), rf("emission", "Emission")]},
        "petal": {"label": "Petal Shape", "icon": "ᛈ", "desc": "Petal silhouette with streaks.", "fields": [rf("count", "Streaks"), rf("color_a", "Petal"), rf("color_b", "Streak"), rf("height", "Height"), rf("roughness", "Roughness"), rf("emission", "Emission")]},
        "glyph": {"label": "Rune Glyphs", "icon": "ᚱ", "desc": "Carved runic glyph grid, optionally glowing.", "fields": [rf("count", "Grid Size"), rf("seed", "Seed"), rf("threshold", "Fill Chance"), rf("scale", "Stroke Width"), rf("contrast", "Glow Halo"), rf("color_a", "Core"), rf("color_b", "Halo"), rf("emission", "Emission"), rf("height", "Carve Depth"), rf("roughness", "Roughness")]},
        "warp": {"label": "Warp", "icon": "ᛇ", "desc": "Distorts the UVs of every block below it.", "fields": [rf("scale", "Scale"), rf("stretch", "Stretch Y"), rf("octaves", "Octaves"), rf("seed", "Seed")]},
        "tint": {"label": "Tint / HSV", "icon": "ᛏ", "desc": "Hue shift (0.5 = none), saturation multiplier and colour multiply.", "fields": [rf("threshold", "Hue Shift"), rf("contrast", "Saturation"), rf("color_a", "Multiply")]}
    })
}

pub fn all() -> Value {
    json!({
        "plant_kinds": crate::plant::KINDS,
        "plant_fields": plant_fields(),
        "material_slots": crate::plant::SLOTS,
        "material_fields": [
            {"key": "size", "label": "Texture Size", "type": "enum", "options": [64, 128, 256, 512, 1024, 2048]},
            {"key": "roughness", "label": "Roughness", "type": "float", "min": 0.0, "max": 1.0, "step": 0.01},
            {"key": "metallic", "label": "Metallic", "type": "float", "min": 0.0, "max": 1.0, "step": 0.01},
            {"key": "normal_strength", "label": "Normal Strength", "type": "float", "min": 0.0, "max": 5.0, "step": 0.05},
            {"key": "cutout", "label": "Alpha Cutout", "type": "float", "min": 0.0, "max": 1.0, "step": 0.01},
            {"key": "double_sided", "label": "Double Sided", "type": "bool"}
        ],
        "rune_common_fields": [["enabled", "Enabled"], ["blend", "Blend"], ["opacity", "Opacity"]],
        "blend_modes": ["normal", "multiply", "add", "screen", "overlay"],
        "runes": runes(),
        "rune_defaults": serde_json::to_value(crate::runes::RuneBlock::default()).unwrap(),
        "plant_defaults": serde_json::to_value(crate::plant::PlantParams::default()).unwrap(),
        "material_defaults": serde_json::to_value(crate::runes::RuneMaterial { blocks: vec![], ..Default::default() }).unwrap(),
        "export_formats": {
            "models": {"glb": "glTF Binary (.glb, textures embedded)", "gltf": "glTF + .bin + PNGs (.zip)", "obj": "Wavefront OBJ + MTL + PNGs (.zip)", "ply": "Stanford PLY, vertex colours (.ply)", "stl": "STL, Z-up, for 3D printing (.stl)"},
            "materials": {"generic": "PBR PNG maps + JSON recipe (.zip)", "unity": "Unity URP .mat + textures + .meta (.zip)", "godot": "Godot 4 StandardMaterial3D .tres (.zip)"}
        }
    })
}
