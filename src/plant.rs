//! Procedural vegetation generators. Every plant kind writes into one mesh with up to four
//! material slots: bark, leaf, petal, detail.
use crate::math::*;
use serde::{Deserialize, Serialize};
use std::f32::consts::{PI, TAU};

pub const SLOTS: [&str; 4] = ["bark", "leaf", "petal", "detail"];
pub const BARK: usize = 0;
pub const LEAF: usize = 1;
pub const PETAL: usize = 2;
pub const DETAIL: usize = 3;
const GOLDEN: f32 = 2.399_963;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct PlantParams {
    pub kind: String,
    pub seed: u32,
    pub height: f32,
    pub trunk_radius: f32,
    pub trunk_taper: f32,
    pub trunk_bend: f32,
    pub levels: u32,
    pub branches: u32,
    pub sub_branches: u32,
    pub branch_angle: f32,
    pub branch_start: f32,
    pub length_ratio: f32,
    pub radius_ratio: f32,
    pub gravity: f32,
    pub wander: f32,
    pub crown_shape: f32,
    pub radial_segments: u32,
    pub length_segments: u32,
    pub leaf_density: f32,
    pub leaf_size: f32,
    pub leaf_aspect: f32,
    pub leaf_droop: f32,
    pub blade_count: u32,
    pub spread: f32,
    pub flower_size: f32,
    pub petal_angle: f32,
    pub ribs: u32,
    pub arms: u32,
    pub bark_tiling: f32,
}

impl Default for PlantParams {
    fn default() -> Self {
        PlantParams {
            kind: "tree".into(),
            seed: 1,
            height: 5.0,
            trunk_radius: 0.25,
            trunk_taper: 0.3,
            trunk_bend: 0.1,
            levels: 3,
            branches: 6,
            sub_branches: 4,
            branch_angle: 45.0,
            branch_start: 0.35,
            length_ratio: 0.55,
            radius_ratio: 0.55,
            gravity: 0.4,
            wander: 0.35,
            crown_shape: 0.0,
            radial_segments: 10,
            length_segments: 10,
            leaf_density: 2.5,
            leaf_size: 0.35,
            leaf_aspect: 0.8,
            leaf_droop: 0.2,
            blade_count: 12,
            spread: 0.2,
            flower_size: 0.06,
            petal_angle: 75.0,
            ribs: 12,
            arms: 2,
            bark_tiling: 1.0,
        }
    }
}

pub struct Mesh {
    pub pos: Vec<f32>,
    pub nrm: Vec<f32>,
    pub uv: Vec<f32>,
    pub subs: Vec<(String, Vec<u32>)>,
}

impl Mesh {
    pub fn new() -> Self {
        Mesh {
            pos: vec![],
            nrm: vec![],
            uv: vec![],
            subs: SLOTS.iter().map(|s| (s.to_string(), vec![])).collect(),
        }
    }
    #[inline]
    pub fn vcount(&self) -> u32 {
        (self.pos.len() / 3) as u32
    }
    #[inline]
    pub fn v(&mut self, p: V3, n: V3, u: f32, v: f32) -> u32 {
        let i = self.vcount();
        self.pos.extend_from_slice(&[p.x, p.y, p.z]);
        self.nrm.extend_from_slice(&[n.x, n.y, n.z]);
        self.uv.extend_from_slice(&[u, v]);
        i
    }
    #[inline]
    pub fn t(&mut self, s: usize, a: u32, b: u32, c: u32) {
        self.subs[s].1.extend_from_slice(&[a, b, c]);
    }
    /// Slot index by name (bark, leaf, petal, detail); unknown names map to bark.
    pub fn slot_index(name: &str) -> usize {
        SLOTS.iter().position(|s| *s == name).unwrap_or(BARK)
    }

    /// Append another mesh, transformed by translation + yaw (degrees) + uniform scale.
    pub fn append_transformed(&mut self, o: &Mesh, t: V3, yaw_deg: f32, scale: f32) {
        let base = self.vcount();
        let yaw = yaw_deg.to_radians();
        for i in 0..o.vcount() as usize {
            let p = rotate(o.vert(i), V3::UP, yaw) * scale + t;
            let n = rotate(o.normal(i), V3::UP, yaw);
            self.v(p, n, o.uv[i * 2], o.uv[i * 2 + 1]);
        }
        for (k, (_, idx)) in o.subs.iter().enumerate() {
            self.subs[k].1.extend(idx.iter().map(|i| i + base));
        }
    }

    /// Build from raw arrays (used for script-generated meshes passed to the exporter).
    pub fn from_raw(
        pos: Vec<f32>,
        nrm: Vec<f32>,
        uv: Vec<f32>,
        slots: &std::collections::HashMap<String, Vec<u32>>,
    ) -> Mesh {
        let mut m = Mesh {
            pos,
            nrm,
            uv,
            ..Mesh::new()
        };
        let n = m.vcount();
        for (name, idx) in slots {
            let k = Self::slot_index(name);
            m.subs[k].1.extend(idx.iter().copied().filter(|&i| i < n));
        }
        m
    }

    pub fn tri_count(&self) -> usize {
        self.subs.iter().map(|s| s.1.len() / 3).sum()
    }
    pub fn vert(&self, i: usize) -> V3 {
        v3(self.pos[i * 3], self.pos[i * 3 + 1], self.pos[i * 3 + 2])
    }
    pub fn normal(&self, i: usize) -> V3 {
        v3(self.nrm[i * 3], self.nrm[i * 3 + 1], self.nrm[i * 3 + 2])
    }
}

impl Default for Mesh {
    fn default() -> Self {
        Self::new()
    }
}

/// Swept tube along a polyline, optional radial ribs (cactus) and end cap.
#[allow(clippy::too_many_arguments)]
pub fn tube(
    m: &mut Mesh,
    slot: usize,
    pts: &[V3],
    radii: &[f32],
    segs: u32,
    tiling: f32,
    ribs: u32,
    rib_amp: f32,
    cap: bool,
) {
    let n = pts.len();
    if n < 2 {
        return;
    }
    let segs = segs.max(3);
    let tangent = |i: usize| -> V3 {
        let a = if i == 0 { 0 } else { i - 1 };
        let b = (i + 1).min(n - 1);
        (pts[b] - pts[a]).norm()
    };
    let mut nrm = tangent(0).perp();
    let circ = TAU * radii[0].max(0.005);
    let mut vacc = 0.0;
    let base = m.vcount();
    for i in 0..n {
        let t = tangent(i);
        let cand = nrm - t * nrm.dot(t);
        nrm = if cand.len() < 1e-4 {
            t.perp()
        } else {
            cand.norm()
        };
        let bin = t.cross(nrm);
        if i > 0 {
            vacc += (pts[i] - pts[i - 1]).len() / circ * tiling;
        }
        for j in 0..=segs {
            let th = j as f32 / segs as f32 * TAU;
            let (s, c) = th.sin_cos();
            let dir = nrm * c + bin * s;
            let (rr, nn) = if ribs > 0 {
                let tc = bin * c - nrm * s;
                let rf = ribs as f32;
                let f = 1.0 + rib_amp * (th * rf).cos();
                let df = -rib_amp * rf * (th * rf).sin();
                (radii[i] * f, (dir * f - tc * df).norm())
            } else {
                (radii[i], dir)
            };
            m.v(pts[i] + dir * rr, nn, j as f32 / segs as f32, vacc);
        }
    }
    let ring = segs + 1;
    for i in 0..(n as u32 - 1) {
        for j in 0..segs {
            let a = base + i * ring + j;
            let b = a + 1;
            let c = a + ring;
            let d = c + 1;
            m.t(slot, a, b, c);
            m.t(slot, b, d, c);
        }
    }
    if cap && radii[n - 1] > 1e-4 {
        let t = tangent(n - 1);
        let center = m.v(pts[n - 1] + t * (radii[n - 1] * 0.4), t, 0.5, vacc);
        let last = base + (n as u32 - 1) * ring;
        for j in 0..segs {
            m.t(slot, last + j, last + j + 1, center);
        }
    }
}

/// Surface of revolution around `axis`. Profile points are (radius, height).
pub fn lathe(
    m: &mut Mesh,
    slot: usize,
    origin: V3,
    axis: V3,
    prof: &[(f32, f32)],
    segs: u32,
    flip: bool,
) {
    let a = axis.norm();
    let e1 = a.perp();
    let e2 = a.cross(e1);
    let n = prof.len();
    if n < 2 {
        return;
    }
    let base = m.vcount();
    for i in 0..n {
        let p0 = prof[if i == 0 { 0 } else { i - 1 }];
        let p1 = prof[(i + 1).min(n - 1)];
        let (dr, dy) = (p1.0 - p0.0, p1.1 - p0.1);
        let l = (dr * dr + dy * dy).sqrt().max(1e-6);
        let (nr, ny) = (dy / l, -dr / l);
        for j in 0..=segs {
            let th = j as f32 / segs as f32 * TAU;
            let dir = e1 * th.cos() + e2 * th.sin();
            let p = origin + dir * prof[i].0 + a * prof[i].1;
            let mut nn = (dir * nr + a * ny).norm();
            if flip {
                nn = -nn;
            }
            m.v(p, nn, j as f32 / segs as f32, i as f32 / (n - 1) as f32);
        }
    }
    let ring = segs + 1;
    for i in 0..(n as u32 - 1) {
        for j in 0..segs {
            let a0 = base + i * ring + j;
            let b0 = a0 + 1;
            let c0 = a0 + ring;
            let d0 = c0 + 1;
            if flip {
                m.t(slot, a0, c0, b0);
                m.t(slot, b0, c0, d0);
            } else {
                m.t(slot, a0, b0, c0);
                m.t(slot, b0, d0, c0);
            }
        }
    }
}

/// A bent, slightly folded leaf card. UV: u across (0..1), v base->tip (0..1).
#[allow(clippy::too_many_arguments)]
pub fn leaf_card(
    m: &mut Mesh,
    slot: usize,
    base: V3,
    dir: V3,
    len: f32,
    width: f32,
    droop: f32,
    fold: f32,
    center: Option<V3>,
    roll: f32,
) {
    let dir = dir.norm();
    let mut side = dir.cross(V3::UP);
    if side.len() < 0.1 {
        side = dir.perp();
    }
    let side = rotate(side.norm(), dir, roll);
    let nrm = side.cross(dir).norm();
    let rows = 4u32;
    let b0 = m.vcount();
    for i in 0..=rows {
        let t = i as f32 / rows as f32;
        let p = base + dir * (len * t) + V3::DOWN * (droop * len * t * t);
        for k in -1i32..=1 {
            let off = side * (k as f32 * width * 0.5);
            let lift = if k == 0 {
                nrm * (fold * width)
            } else {
                V3::ZERO
            };
            let pos = p + off + lift;
            let n = match center {
                Some(c) => (nrm * 0.35 + (pos - c).norm() * 0.65).norm(),
                None => nrm,
            };
            m.v(pos, n, (k + 1) as f32 * 0.5, t);
        }
    }
    for i in 0..rows {
        for k in 0..2 {
            let a = b0 + i * 3 + k;
            let b = a + 1;
            let c = a + 3;
            let d = c + 1;
            m.t(slot, a, b, c);
            m.t(slot, b, d, c);
        }
    }
}

fn sample_path(pts: &[V3], radii: &[f32], t: f32) -> (V3, V3, f32) {
    let n = pts.len();
    let f = t.clamp(0.0, 1.0) * (n - 1) as f32;
    let i = (f.floor() as usize).min(n - 2);
    let k = f - i as f32;
    (
        pts[i].lerp(pts[i + 1], k),
        (pts[i + 1] - pts[i]).norm(),
        lerp(radii[i], radii[i + 1], k),
    )
}

fn crown_factor(s: f32, t: f32) -> f32 {
    let round = 0.55 + 0.45 * (PI * (0.15 + 0.85 * t)).sin();
    let conic = 1.0 - 0.8 * t;
    let inv = 0.45 + 0.55 * t;
    if s >= 0.0 {
        lerp(round, conic, s)
    } else {
        lerp(round, inv, -s)
    }
}

struct G<'a> {
    p: &'a PlantParams,
    rng: Rng,
    m: Mesh,
    budget: i32,
    center: Option<V3>,
}

fn branch(g: &mut G, start: V3, dir: V3, length: f32, radius: f32, level: u32) {
    if g.budget <= 0 || length < 0.01 {
        return;
    }
    g.budget -= 1;
    let p = g.p;
    let segs = (p.length_segments >> level.min(3)).max(3);
    let rseg = (p.radial_segments >> level.min(2)).max(3);
    let step = length / segs as f32;
    let mut pts = vec![start];
    let mut radii = vec![radius];
    let mut d = dir.norm();
    let mut pos = start;
    let lvl_f = (level as f32 + 1.0) / (p.levels as f32 + 1.0);
    let end_r = if level == 0 {
        radius * p.trunk_taper
    } else {
        radius * 0.25
    };
    for i in 1..=segs {
        let t = i as f32 / segs as f32;
        let w = g.rng.unit() * (p.wander * 0.3);
        let grav = V3::DOWN * (p.gravity * 0.12 * lvl_f);
        d = (d + w + grav).norm();
        if level == 0 {
            d = (d + V3::UP * 0.15).norm();
        }
        pos += d * step;
        pts.push(pos);
        radii.push(lerp(radius, end_r, t));
    }
    tube(
        &mut g.m,
        BARK,
        &pts,
        &radii,
        rseg,
        p.bark_tiling,
        0,
        0.0,
        level >= p.levels,
    );

    if level < p.levels {
        let n = if level == 0 {
            p.branches
        } else {
            p.sub_branches
        };
        let t0 = if level == 0 { p.branch_start } else { 0.2 };
        let phase = g.rng.f() * TAU;
        for k in 0..n {
            let t = t0 + (1.0 - t0) * ((k as f32 + 0.3 + g.rng.f() * 0.4) / n as f32);
            let (bp, bd, br) = sample_path(&pts, &radii, t.min(0.97));
            let az = phase + k as f32 * GOLDEN;
            let side = rotate(bd.perp(), bd, az);
            let ang = (p.branch_angle * g.rng.range(0.85, 1.15)).to_radians();
            let cd = (bd * ang.cos() + side * ang.sin()).norm();
            let cl =
                length * p.length_ratio * crown_factor(p.crown_shape, t) * g.rng.range(0.85, 1.15);
            let cr = (br * p.radius_ratio).max(0.002);
            branch(g, bp, cd, cl, cr, level + 1);
        }
    }

    let leafy_level = level >= p.levels.saturating_sub(1) && (level > 0 || p.levels == 0);
    if p.leaf_density > 0.0 && leafy_level {
        let count = ((p.leaf_density * length * 8.0).round() as u32).min(240);
        for k in 0..count {
            let t = 0.25 + 0.75 * (k as f32 + g.rng.f()) / count as f32;
            let (lp, ld, _) = sample_path(&pts, &radii, t);
            let az = k as f32 * GOLDEN + g.rng.f();
            let side = rotate(ld.perp(), ld, az);
            let ldir = (ld * 0.5 + side * 0.9 + g.rng.unit() * 0.25).norm();
            let s = p.leaf_size * g.rng.range(0.75, 1.2);
            let roll = g.rng.range(-0.6, 0.6);
            leaf_card(
                &mut g.m,
                LEAF,
                lp,
                ldir,
                s,
                s * p.leaf_aspect,
                p.leaf_droop * s,
                0.15,
                g.center,
                roll,
            );
        }
        let s = p.leaf_size;
        leaf_card(
            &mut g.m,
            LEAF,
            pos,
            d,
            s,
            s * p.leaf_aspect,
            p.leaf_droop * s,
            0.15,
            g.center,
            0.0,
        );
    }
}

fn gen_tree(g: &mut G) {
    let p = g.p;
    let lean_axis = rotate(v3(1.0, 0.0, 0.0), V3::UP, g.rng.f() * TAU);
    let dir = rotate(V3::UP, lean_axis, p.trunk_bend * 0.35);
    g.center = Some(v3(0.0, p.height * 0.75, 0.0));
    branch(g, V3::ZERO, dir, p.height, p.trunk_radius, 0);
}

fn gen_bush(g: &mut G) {
    let p = g.p;
    g.center = Some(v3(0.0, p.height * 0.5, 0.0));
    let stems = p.branches.max(1);
    for k in 0..stems {
        let az = k as f32 * GOLDEN + g.rng.f();
        let horiz = v3(az.cos(), 0.0, az.sin());
        let a = (p.branch_angle * g.rng.range(0.4, 1.1)).to_radians();
        let dir = (V3::UP * a.cos() + horiz * a.sin()).norm();
        let start = horiz * (p.spread * g.rng.f() * 0.3);
        let len = p.height * g.rng.range(0.7, 1.0);
        branch(g, start, dir, len, p.trunk_radius, 1);
    }
}

fn gen_conifer(g: &mut G) {
    let p = g.p;
    g.center = Some(v3(0.0, p.height * 0.45, 0.0));
    let segs = p.length_segments.max(4);
    let mut pts = vec![];
    let mut radii = vec![];
    let mut pos = V3::ZERO;
    let mut d = V3::UP;
    for i in 0..=segs {
        let t = i as f32 / segs as f32;
        if i > 0 {
            d = (d + g.rng.unit() * (p.wander * 0.05) + V3::UP * 0.2).norm();
            pos += d * (p.height / segs as f32);
        }
        pts.push(pos);
        radii.push(lerp(
            p.trunk_radius,
            p.trunk_radius * p.trunk_taper.min(0.1),
            t,
        ));
    }
    tube(
        &mut g.m,
        BARK,
        &pts,
        &radii,
        p.radial_segments,
        p.bark_tiling,
        0,
        0.0,
        true,
    );
    let whorls = p.branches.max(1);
    for i in 0..whorls {
        let t = p.branch_start + (0.96 - p.branch_start) * (i as f32 / (whorls.max(2) - 1) as f32);
        let (wp, _, wr) = sample_path(&pts, &radii, t);
        let per = 4 + g.rng.next() % 3;
        let off = g.rng.f() * TAU;
        for j in 0..per {
            let az = off + j as f32 / per as f32 * TAU + g.rng.range(-0.2, 0.2);
            let horiz = v3(az.cos(), 0.0, az.sin());
            let a = (p.branch_angle * g.rng.range(0.9, 1.1)).to_radians();
            let dir = (V3::UP * a.cos() + horiz * a.sin()).norm();
            let len =
                crown_factor(p.crown_shape, t) * p.height * p.length_ratio * g.rng.range(0.85, 1.1)
                    + 0.05;
            branch(g, wp, dir, len, (wr * p.radius_ratio).max(0.004), 1);
        }
    }
    let top = *pts.last().unwrap();
    for k in 0..5 {
        let az = k as f32 * GOLDEN;
        let dir = (V3::UP * 2.0 + v3(az.cos(), 0.0, az.sin())).norm();
        leaf_card(
            &mut g.m,
            LEAF,
            top,
            dir,
            p.leaf_size,
            p.leaf_size * p.leaf_aspect,
            0.0,
            0.1,
            g.center,
            az,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn frond(
    g: &mut G,
    base: V3,
    dir: V3,
    length: f32,
    rib_r: f32,
    leaflets: u32,
    leaflet_len: f32,
    fern: bool,
) {
    let p = g.p;
    let segs = 10;
    let mut pts = vec![base];
    let mut radii = vec![rib_r];
    let mut d = dir.norm();
    let mut pos = base;
    for i in 1..=segs {
        let t = i as f32 / segs as f32;
        d = (d + V3::DOWN * (p.gravity * 0.06 * (0.5 + t))).norm();
        pos += d * (length / segs as f32);
        pts.push(pos);
        radii.push(lerp(rib_r, rib_r * 0.2, t));
    }
    tube(
        &mut g.m,
        BARK,
        &pts,
        &radii,
        4,
        p.bark_tiling,
        0,
        0.0,
        false,
    );
    for k in 0..leaflets {
        let t = 0.06 + 0.94 * k as f32 / leaflets.max(1) as f32;
        let (lp, ld, _) = sample_path(&pts, &radii, t);
        let mut side = ld.cross(V3::UP);
        if side.len() < 0.1 {
            side = ld.perp();
        }
        let side = side.norm();
        let env = if fern {
            (1.0 - t).max(0.0).powf(0.6) * (t * 6.0).min(1.0)
        } else {
            (PI * (0.1 + 0.9 * t)).sin().max(0.0).powf(0.5)
        };
        let size = leaflet_len * env.max(0.08);
        for s in [-1.0f32, 1.0] {
            let ldir = (side * (s * 0.9) + ld * 0.55 + V3::DOWN * (p.leaf_droop * 0.5)).norm();
            leaf_card(
                &mut g.m,
                LEAF,
                lp,
                ldir,
                size,
                size * p.leaf_aspect,
                p.leaf_droop * size * 0.5,
                0.1,
                None,
                0.0,
            );
        }
    }
}

fn gen_palm(g: &mut G) {
    let p = g.p;
    let segs = p.length_segments.max(6) * 2;
    let lean = g.rng.f() * TAU;
    let lean_dir = v3(lean.cos(), 0.0, lean.sin());
    let mut pts = vec![];
    let mut radii = vec![];
    for i in 0..=segs {
        let t = i as f32 / segs as f32;
        let pos = V3::UP * (t * p.height) + lean_dir * (p.trunk_bend * p.height * 0.35 * t * t);
        pts.push(pos);
        let ring = 1.0 + 0.06 * (t * segs as f32 * PI).sin().abs();
        radii.push(
            lerp(
                p.trunk_radius,
                p.trunk_radius * (0.4 + 0.6 * p.trunk_taper),
                t,
            ) * ring,
        );
    }
    tube(
        &mut g.m,
        BARK,
        &pts,
        &radii,
        p.radial_segments,
        p.bark_tiling,
        0,
        0.0,
        true,
    );
    let top = *pts.last().unwrap();
    let fronds = p.blade_count.max(1);
    let leaflets = ((p.leaf_density * 30.0).round() as u32).clamp(2, 200);
    for k in 0..fronds {
        let az = k as f32 * GOLDEN + g.rng.f() * 0.3;
        let horiz = v3(az.cos(), 0.0, az.sin());
        let layer = (k % 3) as f32 / 2.0;
        let a = (p.branch_angle * (0.55 + 0.7 * layer) * g.rng.range(0.9, 1.1)).to_radians();
        let dir = (V3::UP * a.cos() + horiz * a.sin()).norm();
        let len = p.height * p.length_ratio * g.rng.range(0.85, 1.1);
        frond(
            g,
            top,
            dir,
            len,
            p.trunk_radius * 0.12,
            leaflets,
            p.leaf_size,
            false,
        );
    }
}

fn gen_fern(g: &mut G) {
    let p = g.p;
    let fronds = p.blade_count.max(1);
    let leaflets = ((p.leaf_density * 24.0).round() as u32).clamp(2, 160);
    for k in 0..fronds {
        let az = k as f32 * GOLDEN + g.rng.f() * 0.4;
        let horiz = v3(az.cos(), 0.0, az.sin());
        let a = (p.branch_angle * g.rng.range(0.6, 1.2)).to_radians();
        let dir = (V3::UP * a.cos() + horiz * a.sin()).norm();
        let len = p.height * p.length_ratio * g.rng.range(0.7, 1.05);
        frond(
            g,
            horiz * 0.02,
            dir,
            len,
            p.trunk_radius.max(0.002),
            leaflets,
            p.leaf_size,
            true,
        );
    }
}

fn gen_grass(g: &mut G) {
    let p = g.p;
    let segs = p.length_segments.clamp(2, 16);
    for _ in 0..p.blade_count {
        let r = p.spread * g.rng.f().sqrt();
        let az = g.rng.f() * TAU;
        let base = v3(az.cos() * r, 0.0, az.sin() * r);
        let az2 = az + g.rng.range(-0.8, 0.8);
        let horiz = v3(az2.cos(), 0.0, az2.sin());
        let tilt = (p.branch_angle * g.rng.range(0.2, 1.0)).to_radians();
        let d0 = (V3::UP * tilt.cos() + horiz * tilt.sin()).norm();
        let h = p.height * g.rng.range(0.55, 1.1);
        let w = p.leaf_size * g.rng.range(0.8, 1.2);
        let mut side = d0.cross(V3::UP);
        if side.len() < 0.1 {
            side = d0.perp();
        }
        let side = rotate(side.norm(), d0, g.rng.range(-0.5, 0.5));
        let mut pos = base;
        let mut d = d0;
        let b0 = g.m.vcount();
        for i in 0..=segs {
            let t = i as f32 / segs as f32;
            if i > 0 {
                d = (d + horiz * (p.gravity * 0.1 * t) + V3::DOWN * (p.gravity * 0.05 * t)).norm();
                pos += d * (h / segs as f32);
            }
            let width = w * (1.0 - t * 0.85);
            let n = (side.cross(d).norm() * 0.7 + V3::UP * 0.3).norm();
            g.m.v(pos - side * (width * 0.5), n, 0.0, t);
            g.m.v(pos + side * (width * 0.5), n, 1.0, t);
        }
        for i in 0..segs {
            let a = b0 + i * 2;
            g.m.t(LEAF, a, a + 1, a + 2);
            g.m.t(LEAF, a + 1, a + 3, a + 2);
        }
    }
}

fn flower_head(g: &mut G, top: V3, td: V3, fs: f32, petals: u32, open_deg: f32) {
    let hv = td.perp();
    let open = open_deg.to_radians();
    for k in 0..petals {
        let az = k as f32 / petals as f32 * TAU + g.rng.range(-0.08, 0.08);
        let radial = rotate(hv, td, az);
        let pd = (td * open.cos() + radial * open.sin()).norm();
        let roll = g.rng.range(-0.15, 0.15);
        leaf_card(
            &mut g.m,
            PETAL,
            top + radial * (fs * 0.12),
            pd,
            fs,
            fs * 0.42,
            fs * 0.15,
            0.12,
            None,
            roll,
        );
    }
    let cr = fs * 0.24;
    let prof: Vec<(f32, f32)> = (0..=5)
        .map(|i| {
            let a = i as f32 / 5.0 * PI * 0.5;
            (cr * a.cos(), cr * 0.55 * a.sin())
        })
        .collect();
    lathe(
        &mut g.m,
        DETAIL,
        top - td * (cr * 0.1),
        td,
        &prof,
        12,
        false,
    );
}

fn gen_flower(g: &mut G) {
    let p = g.p;
    let segs = p.length_segments.max(4);
    let mut pts = vec![V3::ZERO];
    let mut radii = vec![p.trunk_radius];
    let mut d = V3::UP;
    let mut pos = V3::ZERO;
    for i in 1..=segs {
        let t = i as f32 / segs as f32;
        d = (d + g.rng.unit() * (p.wander * 0.12)).norm();
        d = (d + V3::UP * 0.1).norm();
        pos += d * (p.height / segs as f32);
        pts.push(pos);
        radii.push(lerp(p.trunk_radius, p.trunk_radius * 0.75, t));
    }
    tube(
        &mut g.m,
        BARK,
        &pts,
        &radii,
        p.radial_segments.min(8),
        p.bark_tiling,
        0,
        0.0,
        false,
    );
    let nl = p.branches;
    for k in 0..nl {
        let t = 0.1 + 0.5 * (k as f32 + 0.5) / nl.max(1) as f32;
        let (lp, _, _) = sample_path(&pts, &radii, t);
        let az = k as f32 * GOLDEN * 1.3 + g.rng.f();
        let horiz = v3(az.cos(), 0.0, az.sin());
        let a = p.branch_angle.to_radians();
        let dir = (V3::UP * a.cos() + horiz * a.sin()).norm();
        leaf_card(
            &mut g.m,
            LEAF,
            lp,
            dir,
            p.leaf_size,
            p.leaf_size * p.leaf_aspect,
            p.leaf_droop * p.leaf_size,
            0.15,
            None,
            0.0,
        );
    }
    flower_head(g, pos, d, p.flower_size, p.blade_count, p.petal_angle);
}

fn gen_mushroom(g: &mut G) {
    let p = g.p;
    let count = p.branches.max(1);
    for k in 0..count {
        let s = if k == 0 { 1.0 } else { g.rng.range(0.45, 0.85) };
        let az = g.rng.f() * TAU;
        let r = if k == 0 {
            0.0
        } else {
            p.spread * g.rng.range(0.4, 1.0)
        };
        let base = v3(az.cos() * r, 0.0, az.sin() * r);
        let lean = (V3::UP + v3(az.cos(), 0.0, az.sin()) * (p.wander * 0.3 * g.rng.f())).norm();
        let h = p.height * s;
        let segs = 6;
        let mut pts = vec![];
        let mut radii = vec![];
        let mut pos = base;
        let mut d = lean;
        for i in 0..=segs {
            let t = i as f32 / segs as f32;
            if i > 0 {
                d = (d + g.rng.unit() * (p.wander * 0.05)).norm();
                pos += d * (h / segs as f32);
            }
            pts.push(pos);
            radii.push(p.trunk_radius * s * (1.25 - 0.35 * t));
        }
        tube(
            &mut g.m,
            BARK,
            &pts,
            &radii,
            p.radial_segments.min(12),
            p.bark_tiling,
            0,
            0.0,
            false,
        );
        let cap_r = p.flower_size * s;
        let cap_h = cap_r * 0.62;
        let origin = pos - d * (cap_r * 0.15);
        let prof: Vec<(f32, f32)> = (0..=10)
            .map(|i| {
                let a = i as f32 / 10.0 * PI * 0.5;
                (
                    cap_r * a.cos() * (1.0 + 0.06 * (1.0 - a.sin())),
                    cap_h * a.sin(),
                )
            })
            .collect();
        lathe(
            &mut g.m,
            PETAL,
            origin,
            d,
            &prof,
            p.radial_segments.max(12),
            false,
        );
        let gills = [(cap_r * 1.0, 0.0), (radii[segs] * 1.15, cap_h * 0.3)];
        lathe(
            &mut g.m,
            DETAIL,
            origin,
            d,
            &gills,
            p.radial_segments.max(12),
            true,
        );
    }
}

fn cactus_column(g: &mut G, pts: &[V3], r: f32) {
    let p = g.p;
    let n = pts.len();
    let radii: Vec<f32> = (0..n)
        .map(|i| {
            let t = i as f32 / (n - 1) as f32;
            let top = if t > 0.8 {
                (1.0 - ((t - 0.8) / 0.2).powi(2)).max(0.02).sqrt()
            } else {
                1.0
            };
            r * top
        })
        .collect();
    tube(
        &mut g.m,
        BARK,
        pts,
        &radii,
        p.radial_segments.max(p.ribs * 2),
        p.bark_tiling,
        p.ribs,
        0.07,
        true,
    );
}

fn gen_cactus(g: &mut G) {
    let p = g.p;
    let segs = p.length_segments.max(8);
    let mut pts = vec![];
    let mut d = V3::UP;
    let mut pos = V3::ZERO;
    for i in 0..=segs {
        if i > 0 {
            d = (d + g.rng.unit() * (p.wander * 0.04) + V3::UP * 0.3).norm();
            pos += d * (p.height / segs as f32);
        }
        pts.push(pos);
    }
    cactus_column(g, &pts, p.trunk_radius);
    let r = p.trunk_radius;
    for k in 0..p.arms {
        let t = g.rng.range(0.3, 0.62);
        let (sp, _, _) = sample_path(&pts, &vec![r; pts.len()], t);
        let az = k as f32 * GOLDEN * 1.7 + g.rng.f();
        let horiz = v3(az.cos(), 0.0, az.sin());
        let ar = r * g.rng.range(0.55, 0.7);
        let out = r * g.rng.range(1.3, 1.9);
        let up = p.height * g.rng.range(0.18, 0.32);
        let mut apts = vec![];
        let start = sp + horiz * (r * 0.5);
        for i in 0..=14 {
            let u = i as f32 / 14.0;
            let q = if u < 0.5 {
                let a = u / 0.5 * PI * 0.5;
                start + horiz * (out * a.sin()) + V3::UP * (out * (1.0 - a.cos()))
            } else {
                let w = (u - 0.5) / 0.5;
                start + horiz * out + V3::UP * (out + up * w)
            };
            apts.push(q);
        }
        cactus_column(g, &apts, ar);
    }
    if p.blade_count > 0 {
        let top = *pts.last().unwrap();
        let fs = p.flower_size;
        for k in 0..3u32.min(p.blade_count) {
            let az = k as f32 * GOLDEN * 2.0;
            let off = v3(az.cos(), 0.0, az.sin()) * (r * 0.35);
            flower_head(
                g,
                top + off,
                (V3::UP * 2.0 + off.norm()).norm(),
                fs,
                p.blade_count,
                p.petal_angle,
            );
        }
    }
}

pub fn generate(p: &PlantParams) -> Mesh {
    let mut g = G {
        p,
        rng: Rng::new(p.seed),
        m: Mesh::new(),
        budget: 6000,
        center: None,
    };
    match p.kind.as_str() {
        "conifer" => gen_conifer(&mut g),
        "palm" => gen_palm(&mut g),
        "bush" => gen_bush(&mut g),
        "grass" => gen_grass(&mut g),
        "fern" => gen_fern(&mut g),
        "flower" => gen_flower(&mut g),
        "cactus" => gen_cactus(&mut g),
        "mushroom" => gen_mushroom(&mut g),
        _ => gen_tree(&mut g),
    }
    g.m
}

pub const KINDS: [&str; 9] = [
    "tree", "conifer", "palm", "bush", "grass", "fern", "flower", "cactus", "mushroom",
];
