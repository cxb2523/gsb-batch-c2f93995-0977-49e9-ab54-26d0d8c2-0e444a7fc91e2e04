//! Minimal PNG encoder (adaptive filtering + zlib via miniz_oxide) and CRC32.

const fn make_table() -> [u32; 256] {
    let mut t = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut c = i as u32;
        let mut k = 0;
        while k < 8 {
            c = if c & 1 != 0 {
                0xEDB8_8320 ^ (c >> 1)
            } else {
                c >> 1
            };
            k += 1;
        }
        t[i] = c;
        i += 1;
    }
    t
}
static CRC: [u32; 256] = make_table();

pub fn crc32_update(mut crc: u32, data: &[u8]) -> u32 {
    crc = !crc;
    for &b in data {
        crc = CRC[((crc ^ b as u32) & 0xff) as usize] ^ (crc >> 8);
    }
    !crc
}

pub fn crc32(data: &[u8]) -> u32 {
    crc32_update(0, data)
}

fn chunk(out: &mut Vec<u8>, ty: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(ty);
    out.extend_from_slice(data);
    let crc = crc32_update(crc32(ty), data);
    out.extend_from_slice(&crc.to_be_bytes());
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let p = a as i16 + b as i16 - c as i16;
    let pa = (p - a as i16).abs();
    let pb = (p - b as i16).abs();
    let pc = (p - c as i16).abs();
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

/// Encode an RGBA8 buffer. `channels` selects output: 4 = RGBA, 3 = RGB, 1 = grey (from R).
pub fn encode(w: u32, h: u32, rgba: &[u8], channels: u8) -> Vec<u8> {
    let ch = channels as usize;
    let stride = w as usize * ch;
    let mut prev = vec![0u8; stride];
    let mut cur = vec![0u8; stride];
    let mut raw = Vec::with_capacity((stride + 1) * h as usize);
    let mut cand = vec![0u8; stride];
    let mut best = vec![0u8; stride];
    for y in 0..h as usize {
        for x in 0..w as usize {
            let s = (y * w as usize + x) * 4;
            match ch {
                4 => cur[x * 4..x * 4 + 4].copy_from_slice(&rgba[s..s + 4]),
                3 => cur[x * 3..x * 3 + 3].copy_from_slice(&rgba[s..s + 3]),
                _ => cur[x] = rgba[s],
            }
        }
        let mut best_ty = 0u8;
        let mut best_score = u64::MAX;
        for ty in 0..5u8 {
            for i in 0..stride {
                let a = if i >= ch { cur[i - ch] } else { 0 };
                let b = prev[i];
                let c = if i >= ch { prev[i - ch] } else { 0 };
                cand[i] = match ty {
                    0 => cur[i],
                    1 => cur[i].wrapping_sub(a),
                    2 => cur[i].wrapping_sub(b),
                    3 => cur[i].wrapping_sub(((a as u16 + b as u16) / 2) as u8),
                    _ => cur[i].wrapping_sub(paeth(a, b, c)),
                };
            }
            let score: u64 = cand.iter().map(|&v| (v as i8).unsigned_abs() as u64).sum();
            if score < best_score {
                best_score = score;
                best_ty = ty;
                best.copy_from_slice(&cand);
            }
        }
        raw.push(best_ty);
        raw.extend_from_slice(&best);
        std::mem::swap(&mut prev, &mut cur);
    }
    let z = miniz_oxide::deflate::compress_to_vec_zlib(&raw, 6);
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    let color_type = match ch {
        4 => 6u8,
        3 => 2u8,
        _ => 0u8,
    };
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, color_type, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &z);
    chunk(&mut out, b"IEND", &[]);
    out
}
