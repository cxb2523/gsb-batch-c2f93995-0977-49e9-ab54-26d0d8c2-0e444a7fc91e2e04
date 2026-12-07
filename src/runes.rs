//! Rune Blocks: every material/texture is a stack of small procedural blocks evaluated
//! per pixel, top to bottom. The stack bakes into PBR maps (albedo+alpha, normal, ORM,
//! height, emission).
use crate::math::*;
use crate::noise::*;
use serde::{Deserialize, Serialize};
use std::f32::consts::{PI, TAU};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct RuneBlock {
    pub rune: String,
    pub enabled: bool,
    pub blend: String,
    pub opacity: f32,
    pub color_a: [f32; 3],
    pub color_b: [f32; 3],
    pub scale: f32,
    pub stretch: f32,
    pub octaves: u32,
    pub seed: u32,
    pub contrast: f32,
    pub threshold: f32,
    pub height: f32,
    pub roughness: f32,
    pub emission: f32,
    pub shape: String,
    pub count: u32,
}

impl Default for RuneBlock {
    fn default() -> Self {
        RuneBlock {
            rune: "noise".into(),
            enabled: true,
            blend: "normal".into(),
            opacity: 1.0,
            color_a: [0.5, 0.5, 0.5],
            color_b: [0.2, 0.2, 0.2],
            scale: 4.0,
            stretch: 1.0,
            octaves: 4,
            seed: 1,
            contrast: 1.0,
            threshold: 0.5,
            height: 0.0,
            roughness: -1.0,
            emission: 0.0,
            shape: String::new(),
            count: 6,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct RuneMaterial {
    pub id: String,
    pub name: String,
    pub size: u32,
    pub roughness: f32,
    pub metallic: f32,
    pub normal_strength: f32,
    /// Alpha cutoff. 0 = opaque.
    pub cutout: f32,
    pub double_sided: bool,
    pub blocks: Vec<RuneBlock>,
}

impl Default for RuneMaterial {
    fn default() -> Self {
        RuneMaterial {
            id: String::new(),
            name: "Rune Material".into(),
            size: 512,
            roughness: 0.8,
            metallic: 0.0,
            normal_strength: 1.0,
            cutout: 0.0,
            double_sided: false,
            blocks: vec![RuneBlock {
                rune: "fill".into(),
                ..Default::default()
            }],
        }
    }
}

pub struct Baked {
    pub size: u32,
    pub albedo: Vec<u8>,
    pub normal: Vec<u8>,
    /// R = ambient occlusion, G = roughness, B = metallic (glTF layout)
    pub orm: Vec<u8>,
    pub height: Vec<u8>,
    pub emission: Vec<u8>,
    pub has_emission: bool,
    pub avg: [f32; 3],
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Fill,
    Gradient,
    Noise,
    Voronoi,
    Bark,
    Stripes,
    Spots,
    Leaf,
    Petal,
    Glyph,
    Warp,
    Tint,
    Unknown,
}

fn kind_of(s: &str) -> Kind {
    match s {
        "fill" => Kind::Fill,
        "gradient" => Kind::Gradient,
        "noise" => Kind::Noise,
        "voronoi" => Kind::Voronoi,
        "bark" => Kind::Bark,
        "stripes" => Kind::Stripes,
        "spots" => Kind::Spots,
        "leaf" => Kind::Leaf,
        "petal" => Kind::Petal,
        "glyph" => Kind::Glyph,
        "warp" => Kind::Warp,
        "tint" => Kind::Tint,
        _ => Kind::Unknown,
    }
}

#[derive(Clone, Copy)]
enum Blend {
    Normal,
    Multiply,
    Add,
    Screen,
    Overlay,
}

fn blend_of(s: &str) -> Blend {
    match s {
        "multiply" => Blend::Multiply,
        "add" => Blend::Add,
        "screen" => Blend::Screen,
        "overlay" => Blend::Overlay,
        _ => Blend::Normal,
    }
}

#[inline]
fn contrast(f: f32, c: f32, th: f32) -> f32 {
    ((f - th) * c + 0.5).clamp(0.0, 1.0)
}

#[inline]
fn mix3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        lerp(a[0], b[0], t),
        lerp(a[1], b[1], t),
        lerp(a[2], b[2], t),
    ]
}

fn seg_dist(px: f32, py: f32, a: (f32, f32), b: (f32, f32)) -> f32 {
    let (vx, vy) = (b.0 - a.0, b.1 - a.1);
    let (wx, wy) = (px - a.0, py - a.1);
    let l2 = vx * vx + vy * vy;
    let t = if l2 > 1e-9 {
        ((wx * vx + wy * vy) / l2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let (dx, dy) = (wx - vx * t, wy - vy * t);
    (dx * dx + dy * dy).sqrt()
}

pub fn leaf_width(shape: &str, v: f32, count: u32) -> f32 {
    let v = v.clamp(0.0, 1.0);
    let s = (PI * v).sin().max(0.0);
    match shape {
        "lanceolate" => 0.40 * (PI * v.powf(0.65)).sin().max(0.0).powf(0.9),
        "heart" => 0.47 * (PI * v.powf(1.25)).sin().max(0.0).powf(0.6),
        "maple" => 0.47 * s.powf(0.55) * (0.55 + 0.45 * (v * count.max(1) as f32 * PI).cos().abs()),
        "round" => 0.48 * (1.0 - (2.0 * v - 1.0).powi(2)).max(0.0).sqrt(),
        "blade" => 0.48 * (1.0 - v).max(0.0).powf(0.35),
        "petal" => 0.47 * (PI * v.powf(0.7)).sin().max(0.0).powf(0.55),
        _ => 0.45 * s.powf(0.75),
    }
}

/// Returns (f = colour mix A->B, cover = coverage, h = height signal).
fn leaf(b: &RuneBlock, u: f32, v: f32, px: f32, petal: bool) -> (f32, f32, f32) {
    let d = (u - 0.5).abs();
    let shape = if petal { "petal" } else { b.shape.as_str() };
    match shape {
        "needle" => {
            let n = b.count.max(1);
            let mut m = 0.0f32;
            for i in 0..n {
                let a = (i as f32 + 0.5) / n as f32 - 0.5;
                let tip = (0.5 + a * 0.95, 0.98 - a.abs() * 0.25);
                let base = (0.5, 0.02);
                let dist = seg_dist(u, v, base, tip);
                let th = 0.016 * (1.1 - v) + 0.003;
                m = m.max(1.0 - smoothstep(th - px, th + px, dist));
            }
            (v * 0.7, m, m)
        }
        "frond" => {
            let w = 0.47 * (PI * v.powf(0.8)).sin().max(0.0).powf(0.5);
            let rib = 1.0 - smoothstep(0.012, 0.012 + px, d);
            let n = b.count.max(1) as f32;
            let seg = fract((v - d * 1.1) * n);
            let gap = 1.0 - smoothstep(0.6, 0.6 + px * n * 2.0, seg);
            let leaflet = gap * (1.0 - smoothstep(w - px, w + px, d));
            let cover = rib.max(leaflet);
            let f = (rib * 0.9).max((d / w.max(0.01)).min(1.0) * 0.35);
            (f, cover, rib.max(leaflet * 0.3))
        }
        _ => {
            let w = leaf_width(shape, v, b.count);
            let cover = ((w - d) / px + 0.5).clamp(0.0, 1.0);
            let veins = if petal {
                (0.5 + 0.5 * (u * b.count.max(1) as f32 * TAU).sin()) * 0.45 * (1.0 - v * 0.6)
            } else if b.count > 0 && shape != "blade" {
                let mw = 0.006 + 0.008 * (1.0 - v);
                let mid = 1.0 - smoothstep(mw, mw + px, d);
                let n = b.count as f32;
                let sv = fract((v - d * 0.9) * n);
                let sd = sv.min(1.0 - sv);
                let side = (1.0 - smoothstep(0.03, 0.03 + px * n * 2.0, sd))
                    * (1.0 - smoothstep(w * 0.7, w * 0.95, d))
                    * 0.8;
                mid.max(side)
            } else if shape == "blade" {
                (1.0 - smoothstep(0.01, 0.01 + px, d)) * 0.6
            } else {
                0.0
            };
            let edge = 1.0 - smoothstep(0.0, 0.05, w - d);
            (veins.max(edge * 0.5), cover, veins)
        }
    }
}

fn glyph(b: &RuneBlock, u: f32, v: f32, px: f32) -> (f32, f32, f32) {
    let n = b.count.max(1) as i32;
    let gu = u * n as f32;
    let gv = v * n as f32;
    let ci = gu.floor() as i32;
    let cj = gv.floor() as i32;
    let lu = gu - ci as f32;
    let lv = gv - cj as f32;
    let hsh = hash(ci.rem_euclid(n), cj.rem_euclid(n), b.seed);
    if (hsh & 0xff) as f32 / 255.0 > b.threshold {
        return (0.0, 0.0, 0.0);
    }
    let pt =
        |k: u32| -> (f32, f32) { (0.24 + 0.26 * (k % 3) as f32, 0.16 + 0.34 * (k / 3) as f32) };
    let mut rng = Rng::new(hsh);
    let mut dmin = 9.0f32;
    if rng.f() < 0.75 {
        let c = rng.next() % 3;
        dmin = dmin.min(seg_dist(lu, lv, pt(c), pt(6 + c)));
    }
    let strokes = 2 + rng.next() % 3;
    let mut cur = rng.next() % 9;
    for _ in 0..strokes {
        let (cx, cy) = ((cur % 3) as i32, (cur / 3) as i32);
        let mut nx = cur;
        for _ in 0..8 {
            let dx = (rng.next() % 3) as i32 - 1;
            let dy = (rng.next() % 3) as i32 - 1;
            let (tx, ty) = (cx + dx, cy + dy);
            if (dx != 0 || dy != 0) && (0..3).contains(&tx) && (0..3).contains(&ty) {
                nx = (ty * 3 + tx) as u32;
                break;
            }
        }
        if nx != cur {
            dmin = dmin.min(seg_dist(lu, lv, pt(cur), pt(nx)));
            cur = nx;
        }
    }
    let th = 0.045 * b.scale.max(0.05);
    let pxl = px * n as f32;
    let stroke = 1.0 - smoothstep(th - pxl, th + pxl, dmin);
    let halo = (-(dmin - th).max(0.0) * 14.0).exp() * b.contrast.clamp(0.0, 1.0);
    (1.0 - stroke, stroke.max(halo), stroke)
}

fn sample(b: &RuneBlock, k: Kind, u: f32, v: f32, px: f32) -> (f32, f32, f32) {
    let sx = (b.scale.round() as i32).clamp(1, 256);
    let sy = ((b.scale * b.stretch).round() as i32).clamp(1, 256);
    let oct = b.octaves.clamp(1, 8);
    let s = b.seed;
    match k {
        Kind::Fill => (0.0, 1.0, 1.0),
        Kind::Gradient => {
            let t = match b.shape.as_str() {
                "horizontal" => u,
                "radial" => (((u - 0.5).powi(2) + (v - 0.5).powi(2)).sqrt() * 2.0).min(1.0),
                _ => v,
            };
            let f = contrast(t, b.contrast, b.threshold);
            (f, 1.0, f)
        }
        Kind::Noise => {
            let f = contrast(fbm(u, v, sx, sy, oct, s), b.contrast, b.threshold);
            (f, 1.0, f)
        }
        Kind::Voronoi => {
            let (f1, f2, id) = voronoi(u, v, sx, sy, 1.0, s);
            let raw = match b.shape.as_str() {
                "edges" => 1.0 - smoothstep(0.0, 0.12, f2 - f1),
                "cells" => (id & 0xffff) as f32 / 65535.0,
                _ => f1.min(1.0),
            };
            let f = contrast(raw, b.contrast, b.threshold);
            (f, 1.0, f)
        }
        Kind::Bark => {
            let n = fbm(u, v, sx, sy, oct, s);
            let ridge = 1.0 - (2.0 * n - 1.0).abs();
            let grain = fbm(u, v, sx * 4, sy * 2, 2, s ^ 0x55) * 0.15;
            let f = smoothstep(b.threshold, 1.0, ridge + grain).powf(1.0 / b.contrast.max(0.05));
            (f, 1.0, f)
        }
        Kind::Stripes => {
            let coord = if b.shape == "horizontal" { v } else { u };
            let w = fbm(u, v, sx, sy, oct, s) - 0.5;
            let t = coord * b.count.max(1) as f32 + w * 1.5;
            let f = contrast(0.5 + 0.5 * (t * TAU).sin(), b.contrast, b.threshold);
            (f, 1.0, f)
        }
        Kind::Spots => {
            let (f1, _, id) = voronoi(u, v, sx, sy, 0.85, s);
            let keep = ((id >> 8) & 0xff) as f32 / 255.0 < b.contrast.clamp(0.0, 1.0);
            if !keep {
                return (0.0, 0.0, 0.0);
            }
            let r = (b.threshold * 0.5).max(0.01);
            let pxc = px * sx as f32;
            let cover = 1.0 - smoothstep(r - pxc, r + pxc, f1);
            let f = 1.0 - (f1 / r).min(1.0);
            (f, cover, f)
        }
        Kind::Leaf => leaf(b, u, v, px, false),
        Kind::Petal => leaf(b, u, v, px, true),
        Kind::Glyph => glyph(b, u, v, px),
        _ => (0.0, 0.0, 0.0),
    }
}

fn rgb_to_hsv(c: [f32; 3]) -> [f32; 3] {
    let (r, g, b) = (c[0], c[1], c[2]);
    let mx = r.max(g).max(b);
    let mn = r.min(g).min(b);
    let d = mx - mn;
    let h = if d < 1e-6 {
        0.0
    } else if mx == r {
        ((g - b) / d).rem_euclid(6.0) / 6.0
    } else if mx == g {
        ((b - r) / d + 2.0) / 6.0
    } else {
        ((r - g) / d + 4.0) / 6.0
    };
    let s = if mx > 1e-6 { d / mx } else { 0.0 };
    [h, s, mx]
}

fn hsv_to_rgb(c: [f32; 3]) -> [f32; 3] {
    let h = c[0].rem_euclid(1.0) * 6.0;
    let s = c[1].clamp(0.0, 1.0);
    let v = c[2];
    let i = h.floor();
    let f = h - i;
    let p = v * (1.0 - s);
    let q = v * (1.0 - s * f);
    let t = v * (1.0 - s * (1.0 - f));
    match i as i32 {
        0 => [v, t, p],
        1 => [q, v, p],
        2 => [p, v, t],
        3 => [p, q, v],
        4 => [t, p, v],
        _ => [v, p, q],
    }
}

#[inline]
fn blend(dst: &mut [f32; 3], src: [f32; 3], w: f32, m: Blend) {
    for i in 0..3 {
        let c = dst[i];
        let x = src[i];
        let r = match m {
            Blend::Normal => x,
            Blend::Multiply => c * x,
            Blend::Add => c + x,
            Blend::Screen => 1.0 - (1.0 - c) * (1.0 - x),
            Blend::Overlay => {
                if c < 0.5 {
                    2.0 * c * x
                } else {
                    1.0 - 2.0 * (1.0 - c) * (1.0 - x)
                }
            }
        };
        dst[i] = lerp(c, r, w);
    }
}

#[inline]
fn to8(x: f32) -> u8 {
    (x.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

pub fn bake(mat: &RuneMaterial, size_override: u32) -> Baked {
    let size = if size_override > 0 {
        size_override
    } else {
        mat.size
    }
    .clamp(8, 2048);
    let n = (size * size) as usize;
    let pre: Vec<(Kind, Blend, &RuneBlock)> = mat
        .blocks
        .iter()
        .filter(|b| b.enabled)
        .map(|b| (kind_of(&b.rune), blend_of(&b.blend), b))
        .collect();

    let mut albedo = vec![0u8; n * 4];
    let mut hbuf = vec![0f32; n];
    let mut rough = vec![0f32; n];
    let mut emis = vec![0f32; n * 3];
    let px = 1.0 / size as f32;
    let mut avg = [0f64; 3];
    let mut avg_n = 0f64;
    let mut has_emission = false;

    for y in 0..size {
        for x in 0..size {
            let i = (y * size + x) as usize;
            let u0 = (x as f32 + 0.5) * px;
            let v0 = (y as f32 + 0.5) * px;
            let mut rgb = [0.5f32; 3];
            let mut a = 1.0f32;
            let mut h = 0.0f32;
            let mut r = mat.roughness;
            let mut e = [0.0f32; 3];
            let mut du = 0.0f32;
            let mut dv = 0.0f32;
            for &(k, bm, b) in &pre {
                let u = (u0 + du).rem_euclid(1.0);
                let v = (v0 + dv).rem_euclid(1.0);
                match k {
                    Kind::Warp => {
                        let sx = (b.scale.round() as i32).clamp(1, 256);
                        let sy = ((b.scale * b.stretch).round() as i32).clamp(1, 256);
                        let o = b.octaves.clamp(1, 8);
                        du += (fbm(u, v, sx, sy, o, b.seed) - 0.5) * b.opacity * 0.25;
                        dv += (fbm(u, v, sx, sy, o, b.seed ^ 0x5bd1) - 0.5) * b.opacity * 0.25;
                        continue;
                    }
                    Kind::Tint => {
                        let mut hsv = rgb_to_hsv(rgb);
                        hsv[0] += b.threshold - 0.5;
                        hsv[1] *= b.contrast;
                        let t = hsv_to_rgb(hsv);
                        let t = [
                            t[0] * b.color_a[0],
                            t[1] * b.color_a[1],
                            t[2] * b.color_a[2],
                        ];
                        rgb = mix3(rgb, t, b.opacity.clamp(0.0, 1.0));
                        continue;
                    }
                    Kind::Unknown => continue,
                    _ => {}
                }
                let (f, cover, hs) = sample(b, k, u, v, px);
                let col = mix3(b.color_a, b.color_b, f);
                let leafy = k == Kind::Leaf || k == Kind::Petal;
                let wc = cover * b.opacity;
                let w = if leafy { b.opacity } else { wc };
                if leafy {
                    a *= lerp(1.0, cover, b.opacity.clamp(0.0, 1.0));
                }
                blend(&mut rgb, col, w.clamp(0.0, 1.0), bm);
                h += b.height * hs * wc;
                if b.roughness >= 0.0 {
                    r = lerp(r, b.roughness, wc.clamp(0.0, 1.0));
                }
                if b.emission > 0.0 {
                    for c in 0..3 {
                        e[c] += col[c] * b.emission * wc;
                    }
                }
            }
            albedo[i * 4] = to8(rgb[0]);
            albedo[i * 4 + 1] = to8(rgb[1]);
            albedo[i * 4 + 2] = to8(rgb[2]);
            albedo[i * 4 + 3] = to8(a);
            if a > 0.5 {
                for c in 0..3 {
                    avg[c] += rgb[c].clamp(0.0, 1.0) as f64;
                }
                avg_n += 1.0;
            }
            hbuf[i] = h;
            rough[i] = r;
            if e[0] + e[1] + e[2] > 0.002 {
                has_emission = true;
            }
            emis[i * 3..i * 3 + 3].copy_from_slice(&e);
        }
    }

    let (mut hmin, mut hmax) = (f32::MAX, f32::MIN);
    for &v in &hbuf {
        hmin = hmin.min(v);
        hmax = hmax.max(v);
    }
    let hr = hmax - hmin;
    let k = mat.normal_strength * (size as f32 / 128.0);
    let mut normal = vec![0u8; n * 4];
    let mut orm = vec![0u8; n * 4];
    let mut height = vec![0u8; n * 4];
    let mut emission = vec![0u8; n * 4];
    let s = size as i32;
    let at = |x: i32, y: i32| hbuf[(y.rem_euclid(s) * s + x.rem_euclid(s)) as usize];
    for y in 0..s {
        for x in 0..s {
            let i = (y * s + x) as usize;
            let dx = (at(x + 1, y - 1) + 2.0 * at(x + 1, y) + at(x + 1, y + 1))
                - (at(x - 1, y - 1) + 2.0 * at(x - 1, y) + at(x - 1, y + 1));
            let dy = (at(x - 1, y + 1) + 2.0 * at(x, y + 1) + at(x + 1, y + 1))
                - (at(x - 1, y - 1) + 2.0 * at(x, y - 1) + at(x + 1, y - 1));
            let nv = v3(-dx * k * 0.25, dy * k * 0.25, 1.0).norm();
            normal[i * 4] = to8(nv.x * 0.5 + 0.5);
            normal[i * 4 + 1] = to8(nv.y * 0.5 + 0.5);
            normal[i * 4 + 2] = to8(nv.z * 0.5 + 0.5);
            normal[i * 4 + 3] = 255;
            let hn = if hr > 1e-4 {
                (hbuf[i] - hmin) / hr
            } else {
                1.0
            };
            let ao = 1.0 - 0.45 * (1.0 - hn) * (1.0 - hn);
            orm[i * 4] = to8(if hr > 1e-4 { ao } else { 1.0 });
            orm[i * 4 + 1] = to8(rough[i]);
            orm[i * 4 + 2] = to8(mat.metallic);
            orm[i * 4 + 3] = 255;
            let hv = to8(if hr > 1e-4 { hn } else { 0.5 });
            height[i * 4] = hv;
            height[i * 4 + 1] = hv;
            height[i * 4 + 2] = hv;
            height[i * 4 + 3] = 255;
            emission[i * 4] = to8(emis[i * 3]);
            emission[i * 4 + 1] = to8(emis[i * 3 + 1]);
            emission[i * 4 + 2] = to8(emis[i * 3 + 2]);
            emission[i * 4 + 3] = 255;
        }
    }
    let an = avg_n.max(1.0);
    Baked {
        size,
        albedo,
        normal,
        orm,
        height,
        emission,
        has_emission,
        avg: [
            (avg[0] / an) as f32,
            (avg[1] / an) as f32,
            (avg[2] / an) as f32,
        ],
    }
}
