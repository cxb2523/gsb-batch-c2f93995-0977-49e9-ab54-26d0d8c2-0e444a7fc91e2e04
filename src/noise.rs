//! Tileable (periodic) noise functions. All inputs are UV in [0,1); periods are integer
//! lattice counts so every texture tiles seamlessly.
use crate::math::lerp;

#[inline]
pub fn hash(x: i32, y: i32, s: u32) -> u32 {
    let mut h = (x as u32).wrapping_mul(0x8da6_b343)
        ^ (y as u32).wrapping_mul(0xd816_3841)
        ^ s.wrapping_mul(0xcb1a_b31f).wrapping_add(0x1656_67b1);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2c1b_3c6d);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297a_2d39);
    h ^= h >> 15;
    h
}

#[inline]
pub fn hf(x: i32, y: i32, s: u32) -> f32 {
    (hash(x, y, s) >> 8) as f32 / 16_777_215.0
}

#[inline]
fn fade(t: f32) -> f32 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

pub fn value(x: f32, y: f32, px: i32, py: i32, s: u32) -> f32 {
    let xf = x.floor();
    let yf = y.floor();
    let xi = xf as i32;
    let yi = yf as i32;
    let fx = fade(x - xf);
    let fy = fade(y - yf);
    let x0 = xi.rem_euclid(px);
    let x1 = (xi + 1).rem_euclid(px);
    let y0 = yi.rem_euclid(py);
    let y1 = (yi + 1).rem_euclid(py);
    let a = hf(x0, y0, s);
    let b = hf(x1, y0, s);
    let c = hf(x0, y1, s);
    let d = hf(x1, y1, s);
    lerp(lerp(a, b, fx), lerp(c, d, fx), fy)
}

/// Fractal value noise, roughly in [0,1].
pub fn fbm(u: f32, v: f32, sx: i32, sy: i32, oct: u32, s: u32) -> f32 {
    let mut sum = 0.0;
    let mut amp = 0.5;
    let mut norm = 0.0;
    for o in 0..oct {
        let m = 1i32 << o;
        let px = sx * m;
        let py = sy * m;
        sum += amp
            * value(
                u * px as f32,
                v * py as f32,
                px,
                py,
                s.wrapping_add(o.wrapping_mul(0x9e37)),
            );
        norm += amp;
        amp *= 0.5;
    }
    ((sum / norm - 0.5) * 1.6 + 0.5).clamp(0.0, 1.0)
}

/// Periodic Worley noise. Returns (F1, F2, cell id hash).
pub fn voronoi(u: f32, v: f32, sx: i32, sy: i32, jitter: f32, s: u32) -> (f32, f32, u32) {
    let x = u * sx as f32;
    let y = v * sy as f32;
    let xi = x.floor() as i32;
    let yi = y.floor() as i32;
    let mut f1 = 9.0f32;
    let mut f2 = 9.0f32;
    let mut id = 0u32;
    for dy in -1..=1 {
        for dx in -1..=1 {
            let cx = xi + dx;
            let cy = yi + dy;
            let wx = cx.rem_euclid(sx);
            let wy = cy.rem_euclid(sy);
            let hx = hf(wx, wy, s);
            let hy = hf(wx, wy, s ^ 0x68bc_21eb);
            let px = cx as f32 + 0.5 + (hx - 0.5) * jitter;
            let py = cy as f32 + 0.5 + (hy - 0.5) * jitter;
            let d = ((px - x) * (px - x) + (py - y) * (py - y)).sqrt();
            if d < f1 {
                f2 = f1;
                f1 = d;
                id = hash(wx, wy, s.wrapping_add(7));
            } else if d < f2 {
                f2 = d;
            }
        }
    }
    (f1, f2, id)
}
