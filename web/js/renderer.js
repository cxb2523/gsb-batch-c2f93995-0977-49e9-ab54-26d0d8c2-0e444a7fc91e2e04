// WebGL2 renderer: PBR-lite lit pass, PCF sun shadows, procedural skybox, grid,
// selection outline, GPU picking, offscreen thumbnails. Wind sway in the vertex shader.

export const M4 = {
  ident() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
    }
    return o;
  },
  perspective(fovy, aspect, n, f) {
    const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
    o[0] = t / aspect; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o;
  },
  ortho(l, r, b, t, n, f) {
    const o = M4.ident();
    o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n);
    o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); return o;
  },
  lookAt(e, c, up) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx; l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
  invert(m) {
    const inv = new Float32Array(16);
    inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
    inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
    inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
    inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
    inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
    inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
    inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
    inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
    inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
    inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
    inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
    inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
    inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
    inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
    inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
    inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
    let det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
    if (Math.abs(det) < 1e-12) return M4.ident();
    det = 1 / det; for (let i = 0; i < 16; i++) inv[i] *= det; return inv;
  },
  /** Unity-style TRS: Euler degrees applied Z, then X, then Y. */
  trs(p, r, s) {
    const [x, y, z] = r.map(d => d * Math.PI / 180);
    const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
    // R = Ry * Rx * Rz
    const m00 = cy * cz + sy * sx * sz, m01 = -cy * sz + sy * sx * cz, m02 = sy * cx;
    const m10 = cx * sz, m11 = cx * cz, m12 = -sx;
    const m20 = -sy * cz + cy * sx * sz, m21 = sy * sz + cy * sx * cz, m22 = cy * cx;
    return new Float32Array([m00 * s[0], m10 * s[0], m20 * s[0], 0, m01 * s[1], m11 * s[1], m21 * s[1], 0, m02 * s[2], m12 * s[2], m22 * s[2], 0, p[0], p[1], p[2], 1]);
  },
  point(m, v) {
    const w = m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15];
    return [(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12]) / w, (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13]) / w, (m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]) / w];
  },
};

/** Forward vector for a Unity-style rotation (x = pitch down, y = yaw). */
export function forwardFromEuler(r) {
  const p = r[0] * Math.PI / 180, y = r[1] * Math.PI / 180;
  return [Math.sin(y) * Math.cos(p), -Math.sin(p), Math.cos(y) * Math.cos(p)];
}

/**
 * Single source of truth for the wind vertex displacement.
 *
 * This chunk is textually injected into EVERY mesh vertex program: the lit
 * shading pass (VS_MESH + FS_LIT), the shadow-depth pass and the GPU id-pick /
 * selection-outline mask passes (VS_MESH + FS_DEPTH). All three render paths
 * therefore compile and run the exact same windDisplace() formula with the same
 * uTime/uWind uniforms and the same world-position phase, so the shadow map,
 * click hit-test and orange outline can never drift away from the visible
 * swaying foliage.
 *
 * uWind carries the Wind Zone amplitude (main * turbulence envelope). The phase
 * is derived from the instance's WORLD translation (model[3]) so plants at
 * different world positions sway out of sync. Every term is multiplied by
 * wind: when uWind === 0 (edit mode, paused, or Wind Main = 0) the displacement
 * is bit-for-bit zero and static framing/thumbnails are unchanged.
 */
const WIND_GLSL = `
uniform float uTime;
uniform float uWind;
uniform float uFoliage;
vec3 windDisplace(vec3 aPos, mat4 model, float time, float wind, float foliage) {
  float h = max(aPos.y, 0.0);
  float ph = model[3].x * 0.37 + model[3].z * 0.23;
  float sway = (sin(time * 1.1 + ph) * 0.6 + sin(time * 2.3 + ph * 1.7) * 0.25) * wind;
  vec3 d = vec3(sway * h * h * 0.012, 0.0, sway * h * h * 0.006);
  if (foliage > 0.5) {
    d += wind * 0.02 * vec3(
      sin(time * 6.0 + aPos.x * 13.0 + aPos.y * 7.0),
      sin(time * 7.3 + aPos.z * 11.0),
      sin(time * 5.1 + aPos.y * 9.0));
  }
  return d;
}
`;

const VS_MESH = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv;
uniform mat4 uVP; uniform mat4 uModel;
${WIND_GLSL}
out vec3 vWorld; out vec3 vNrm; out vec2 vUv;
void main(){
  vec4 w = uModel * vec4(aPos, 1.0);
  // Identical wind deformation for lit / shadow-depth / pick-id / outline-mask.
  w.xyz += windDisplace(aPos, uModel, uTime, uWind, uFoliage);
  vWorld = w.xyz; vNrm = mat3(uModel) * aNrm; vUv = aUv;
  gl_Position = uVP * w;
}`;

const FS_LIT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vWorld; in vec3 vNrm; in vec2 vUv;
uniform sampler2D uAlb, uNrm, uOrm, uEm; uniform sampler2DShadow uShadow;
uniform mat4 uLightVP; uniform vec3 uLightDir, uLightCol, uCam, uSkyCol, uGroundCol, uFogCol;
uniform float uCutout, uFoliage, uDebug, uShadowOn, uFogDensity;
out vec4 outColor;
vec3 perturb(vec3 N, vec3 p, vec2 uv, vec3 tn){
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * du1.x + dp1perp * du2.x; vec3 B = dp2perp * du1.y + dp1perp * du2.y;
  float m = max(dot(T,T), dot(B,B)); if (m < 1e-20) return N;
  float inv = inversesqrt(m);
  return normalize(mat3(T * inv, B * inv, N) * tn);
}
float shadow(vec3 p, vec3 n){
  vec4 lp = uLightVP * vec4(p + n * 0.03, 1.0); vec3 c = lp.xyz / lp.w * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  vec2 ts = 1.0 / vec2(textureSize(uShadow, 0)); float s = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(uShadow, vec3(c.xy + vec2(x, y) * ts, c.z - 0.0015));
  return s / 9.0;
}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
void main(){
  vec4 alb = texture(uAlb, vUv);
  // Sharpened alpha test: crisp cutouts at any mip level, anti-aliased via alpha-to-coverage.
  float cov = 1.0;
  if (uCutout > 0.0) { cov = clamp((alb.a - uCutout) / max(fwidth(alb.a), 1e-4) + 0.5, 0.0, 1.0); if (cov <= 0.01) discard; }
  vec3 Ng = normalize(vNrm);
  if (!gl_FrontFacing && uFoliage < 0.5) Ng = -Ng;
  vec3 tn = texture(uNrm, vUv).xyz * 2.0 - 1.0; tn.y = -tn.y;
  vec3 N = perturb(Ng, vWorld, vUv, tn);
  vec3 orm = texture(uOrm, vUv).rgb;
  float rough = clamp(orm.g, 0.05, 1.0), metal = orm.b, ao = orm.r;
  vec3 base = pow(alb.rgb, vec3(2.2));
  vec3 V = normalize(uCam - vWorld), L = normalize(uLightDir), H = normalize(L + V);
  float ndl = dot(N, L), ndlc = max(ndl, 0.0);
  float diff = uFoliage > 0.5 ? max(ndl * 0.55 + 0.45, 0.0) * 0.9 : ndlc;
  float sh = uShadowOn > 0.5 ? shadow(vWorld, Ng) : 1.0;
  float a = rough * rough, a2 = a * a, ndh = max(dot(N, H), 0.0);
  float d = ndh * ndh * (a2 - 1.0) + 1.0, D = a2 / (3.14159 * d * d);
  float ndv = max(dot(N, V), 0.001), k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float G = (ndv / (ndv * (1.0 - k) + k)) * (ndlc / (ndlc * (1.0 - k) + k));
  vec3 F0 = mix(vec3(0.04), base, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  vec3 spec = D * G * F / (4.0 * ndv * max(ndlc, 0.001) + 0.001) * ndlc;
  vec3 kd = (1.0 - F) * (1.0 - metal);
  vec3 amb = mix(uGroundCol, uSkyCol, N.y * 0.5 + 0.5);
  vec3 col = (kd * base * diff + spec) * uLightCol * sh + base * amb * ao;
  if (uFoliage > 0.5) col += base * uLightCol * pow(max(dot(-L, V), 0.0), 4.0) * 0.4 * sh;
  col += pow(texture(uEm, vUv).rgb, vec3(2.2)) * 3.0;
  if (uDebug > 0.5 && uDebug < 1.5) col = base * 1.2;
  else if (uDebug > 1.5) col = pow(N * 0.5 + 0.5, vec3(2.2));
  float fog = 1.0 - exp(-uFogDensity * length(uCam - vWorld));
  col = mix(col, uFogCol, fog);
  outColor = vec4(pow(aces(col), vec3(1.0/2.2)), cov);
}`;

const FS_DEPTH = `#version 300 es
precision highp float;
in vec3 vWorld; in vec3 vNrm; in vec2 vUv;
uniform sampler2D uAlb; uniform float uCutout; uniform vec4 uFlat;
out vec4 o;
void main(){ if (uCutout > 0.0 && texture(uAlb, vUv).a < uCutout) discard; o = uFlat; }`;

const VS_FULL = `#version 300 es
out vec2 vNdc;
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; vNdc = p; gl_Position = vec4(p, 0.9999, 1.0); }`;

const FS_SKY = `#version 300 es
precision highp float;
in vec2 vNdc; uniform mat4 uInvVP; uniform vec3 uCam, uLightDir; uniform float uGame;
out vec4 o;
void main(){
  vec4 p = uInvVP * vec4(vNdc, 1.0, 1.0); vec3 d = normalize(p.xyz / p.w - uCam);
  vec3 top = vec3(0.30, 0.45, 0.68), hor = vec3(0.74, 0.79, 0.86), gnd = vec3(0.37, 0.35, 0.33);
  vec3 c = d.y > 0.0 ? mix(hor, top, pow(d.y, 0.55)) : mix(hor, gnd, pow(min(-d.y * 6.0, 1.0), 0.6));
  float sun = max(dot(d, normalize(uLightDir)), 0.0);
  c += vec3(1.0, 0.92, 0.75) * (pow(sun, 900.0) * 3.0 + pow(sun, 12.0) * 0.12);
  o = vec4(c, 1.0);
}`;

const VS_GRID = `#version 300 es
layout(location=0) in vec2 aP; uniform mat4 uVP; uniform vec3 uOrigin; uniform float uSize; out vec3 vW;
void main(){ vec3 w = vec3(aP.x * uSize + uOrigin.x, 0.0, aP.y * uSize + uOrigin.z); vW = w; gl_Position = uVP * vec4(w, 1.0); }`;

const FS_GRID = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vW; uniform vec3 uCam, uLightDir, uLightCol, uSkyCol, uFogCol; uniform mat4 uLightVP; uniform sampler2DShadow uShadow;
uniform float uGame, uShadowOn, uFogDensity, uFade;
out vec4 o;
float shadow(vec3 p){
  vec4 lp = uLightVP * vec4(p, 1.0); vec3 c = lp.xyz / lp.w * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  vec2 ts = 1.0 / vec2(textureSize(uShadow, 0)); float s = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(uShadow, vec3(c.xy + vec2(x, y) * ts, c.z - 0.002));
  return s / 9.0;
}
float grid(vec2 p, float sc){ vec2 g = abs(fract(p / sc - 0.5) - 0.5) / fwidth(p / sc); return 1.0 - min(min(g.x, g.y), 1.0); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
void main(){
  float dist = length(uCam - vW);
  float sh = uShadowOn > 0.5 ? shadow(vW) : 1.0;
  if (uGame > 0.5) {
    vec3 base = pow(vec3(0.36, 0.40, 0.27), vec3(2.2));
    float n = fract(sin(dot(floor(vW.xz * 4.0), vec2(12.9898, 78.233))) * 43758.5453);
    base *= 0.92 + 0.16 * n;
    float ndl = max(normalize(uLightDir).y, 0.0);
    vec3 col = base * (uLightCol * ndl * sh + uSkyCol * 0.9);
    col = mix(col, uFogCol, 1.0 - exp(-uFogDensity * dist));
    o = vec4(pow(aces(col), vec3(1.0/2.2)), 1.0);
    return;
  }
  float fade = 1.0 - smoothstep(uFade * 0.4, uFade, dist);
  float g1 = grid(vW.xz, 1.0) * 0.35, g10 = grid(vW.xz, 10.0) * 0.6;
  float line = max(g1, g10) * fade;
  float sa = (1.0 - sh) * 0.45 * (1.0 - smoothstep(30.0, 80.0, dist));
  vec3 lc = vec3(0.55);
  if (abs(vW.x) < 0.02 * dist * 0.1 + 0.01) lc = vec3(0.35, 0.45, 0.85);
  if (abs(vW.z) < 0.02 * dist * 0.1 + 0.01) lc = vec3(0.85, 0.35, 0.3);
  float a = max(line, sa);
  vec3 rgb = lc * line;
  o = vec4(rgb, a);
}`;

const FS_OUTLINE = `#version 300 es
precision highp float;
in vec2 vNdc; uniform sampler2D uMask; uniform vec2 uTexel; out vec4 o;
void main(){
  vec2 uv = vNdc * 0.5 + 0.5; float c = texture(uMask, uv).r; float m = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) m = max(m, texture(uMask, uv + vec2(x, y) * uTexel * 1.5).r);
  if (c > 0.5 || m < 0.5) discard;
  // Skip gaps enclosed by the selection (e.g. between leaf cards): outline outer silhouette only.
  float inside = 0.0;
  for (int i = 0; i < 16; i++) { float a = float(i) * 0.3927; inside += step(0.5, texture(uMask, uv + vec2(cos(a), sin(a)) * uTexel * 6.0).r); }
  if (inside > 11.0) discard;
  o = vec4(1.0, 0.55, 0.1, 1.0);
}`;

function compile(gl, vs, fs) {
  const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) + '\n' + s); return sh; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: false });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.lit = compile(gl, VS_MESH, FS_LIT);
    this.flat = compile(gl, VS_MESH, FS_DEPTH);
    this.sky = compile(gl, VS_FULL, FS_SKY);
    this.grid = compile(gl, VS_GRID, FS_GRID);
    this.outline = compile(gl, VS_FULL, FS_OUTLINE);
    this.emptyVao = gl.createVertexArray();
    this.gridVao = gl.createVertexArray(); gl.bindVertexArray(this.gridVao);
    const gb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, gb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    this.defaults = {
      albedo: this.texture(new Uint8Array([170, 170, 170, 255]), 1),
      normal: this.texture(new Uint8Array([128, 128, 255, 255]), 1),
      orm: this.texture(new Uint8Array([255, 200, 0, 255]), 1),
      emission: this.texture(new Uint8Array([0, 0, 0, 255]), 1),
    };
    this.defaultMat = { albedo: this.defaults.albedo, normal: this.defaults.normal, orm: this.defaults.orm, emission: this.defaults.emission, cutout: 0, foliage: false, doubleSided: false };
    this.shadowSize = 2048;
    this.shadowTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.targets = {};
    this.stats = { draws: 0, tris: 0 };
  }

  texture(data, size, mips = true) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (mips && size > 1) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    if (this.aniso && size > 1) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }

  /** baked: {size, albedo, normal, orm, emission, has_emission}, mat: rune material json */
  createMaterial(baked, mat) {
    const s = baked.size;
    return {
      albedo: this.texture(baked.albedo, s), normal: this.texture(baked.normal, s), orm: this.texture(baked.orm, s),
      emission: baked.has_emission ? this.texture(baked.emission, s) : this.defaults.emission,
      cutout: mat.cutout || 0, foliage: (mat.cutout || 0) > 0, doubleSided: !!mat.double_sided,
    };
  }
  deleteMaterial(m) {
    if (!m) return; const gl = this.gl;
    for (const k of ['albedo', 'normal', 'orm', 'emission']) if (m[k] && !Object.values(this.defaults).includes(m[k])) gl.deleteTexture(m[k]);
  }

  /** mesh: {positions, normals, uvs, slots:[{name, indices}]} */
  createMesh(mesh) {
    const gl = this.gl, vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const bufs = [];
    const attr = (loc, data, n) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0); };
    attr(0, mesh.positions, 3); attr(1, mesh.normals, 3); attr(2, mesh.uvs, 2);
    let total = 0; for (const s of mesh.slots) total += s.indices.length;
    const all = new Uint32Array(total); const slots = []; let off = 0;
    for (const s of mesh.slots) { all.set(s.indices, off); slots.push({ name: s.name, offset: off * 4, count: s.indices.length }); off += s.indices.length; }
    const ib = gl.createBuffer(); bufs.push(ib); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const p = mesh.positions; const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]); }
    if (!p.length) { mn.fill(0); mx.fill(0); }
    return { vao, bufs, slots, bounds: { min: mn, max: mx }, tris: total / 3, verts: p.length / 3 };
  }
  deleteMesh(m) { if (!m) return; const gl = this.gl; gl.deleteVertexArray(m.vao); m.bufs.forEach(b => gl.deleteBuffer(b)); }

  target(name, w, h, depth = true) {
    const gl = this.gl; let t = this.targets[name];
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); if (t.rb) gl.deleteRenderbuffer(t.rb); }
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let rb = null;
    if (depth) { rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    t = { fbo, tex, rb, w, h }; this.targets[name] = t; return t;
  }

  // view: {eye, target, fov, aspect}
  camera(view) {
    const proj = M4.perspective(view.fov * Math.PI / 180, view.aspect, view.near || 0.05, view.far || 600);
    const v = M4.lookAt(view.eye, view.target, [0, 1, 0]);
    const vp = M4.mul(proj, v);
    return { vp, inv: M4.invert(vp), eye: view.eye };
  }

  lightSetup(frame) {
    const L = frame.lightDir; const c = frame.sceneCenter; const R = Math.max(frame.sceneRadius, 2);
    const eye = [c[0] + L[0] * R * 2, c[1] + L[1] * R * 2, c[2] + L[2] * R * 2];
    const up = Math.abs(L[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    const view = M4.lookAt(eye, c, up);
    return M4.mul(M4.ortho(-R, R, -R, R, 0.1, R * 4), view);
  }

  drawItems(prog, items, vp, frame, mode) {
    const gl = this.gl, u = prog.u;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform1f(u.uTime, frame.time); gl.uniform1f(u.uWind, frame.wind);
    for (const it of items) {
      if (!it.mesh) continue;
      gl.uniformMatrix4fv(u.uModel, false, it.model);
      gl.bindVertexArray(it.mesh.vao);
      for (const s of it.mesh.slots) {
        if (!s.count) continue;
        const m = it.materials[s.name] || this.defaultMat;
        gl.uniform1f(u.uFoliage, m.foliage ? 1 : 0);
        // The outline mask must keep the same alpha-tested leaf silhouette as the
        // lit/depth/id passes; forcing cutout to 0 here would mask whole cards and
        // make the orange stroke trace static rectangles instead of the blown leaves.
        gl.uniform1f(u.uCutout, m.cutout);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, m.albedo);
        if (mode === 'lit') {
          gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, m.normal);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, m.orm);
          gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, m.emission);
        } else if (mode === 'id') {
          const id = it.pickId; gl.uniform4f(u.uFlat, (id & 255) / 255, ((id >> 8) & 255) / 255, ((id >> 16) & 255) / 255, 1);
        }
        gl.drawElements(gl.TRIANGLES, s.count, gl.UNSIGNED_INT, s.offset);
        this.stats.draws++; this.stats.tris += s.count / 3;
      }
    }
    gl.bindVertexArray(null);
  }

  /**
   * frame: {view, items, time, wind, lightDir, lightCol, sceneCenter, sceneRadius, game, grid, shadows, debug,
   *         selected: [items], fog, width, height, fbo}
   */
  render(frame) {
    const gl = this.gl; this.stats = { draws: 0, tris: 0 };
    const W = frame.width, H = frame.height;
    const cam = this.camera(frame.view);
    const lightVP = this.lightSetup(frame);

    // shadow pass
    if (frame.shadows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE);
      gl.colorMask(false, false, false, false);
      gl.useProgram(this.flat.p); gl.uniform1i(this.flat.u.uAlb, 0); gl.uniform4f(this.flat.u.uFlat, 1, 1, 1, 1);
      this.drawItems(this.flat, frame.items, lightVP, frame, 'depth');
      gl.colorMask(true, true, true, true);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.fbo || null);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0.19, 0.19, 0.19, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // sky
    gl.disable(gl.DEPTH_TEST); gl.useProgram(this.sky.p);
    gl.uniformMatrix4fv(this.sky.u.uInvVP, false, cam.inv); gl.uniform3fv(this.sky.u.uCam, cam.eye); gl.uniform3fv(this.sky.u.uLightDir, frame.lightDir);
    gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);

    const sky = [0.42, 0.5, 0.62], gnd = [0.22, 0.2, 0.17], fogCol = [0.52, 0.58, 0.67];
    // meshes
    const L = this.lit; gl.useProgram(L.p);
    gl.uniform1i(L.u.uAlb, 0); gl.uniform1i(L.u.uNrm, 1); gl.uniform1i(L.u.uOrm, 2); gl.uniform1i(L.u.uEm, 3); gl.uniform1i(L.u.uShadow, 4);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniformMatrix4fv(L.u.uLightVP, false, lightVP);
    gl.uniform3fv(L.u.uLightDir, frame.lightDir); gl.uniform3fv(L.u.uLightCol, frame.lightCol); gl.uniform3fv(L.u.uCam, cam.eye);
    gl.uniform3fv(L.u.uSkyCol, sky); gl.uniform3fv(L.u.uGroundCol, gnd); gl.uniform3fv(L.u.uFogCol, fogCol);
    gl.uniform1f(L.u.uShadowOn, frame.shadows ? 1 : 0); gl.uniform1f(L.u.uDebug, frame.debug || 0); gl.uniform1f(L.u.uFogDensity, frame.fog || 0);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this.drawItems(L, frame.items, cam.vp, frame, 'lit');
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

    // grid / ground
    if (frame.grid || frame.game) {
      const G = this.grid; gl.useProgram(G.p);
      gl.uniformMatrix4fv(G.u.uVP, false, cam.vp); gl.uniform3fv(G.u.uCam, cam.eye);
      const snap = frame.game ? [0, 0, 0] : [Math.round(cam.eye[0] / 10) * 10, 0, Math.round(cam.eye[2] / 10) * 10];
      gl.uniform3fv(G.u.uOrigin, snap); gl.uniform1f(G.u.uSize, frame.game ? 400 : 200);
      gl.uniform3fv(G.u.uLightDir, frame.lightDir); gl.uniform3fv(G.u.uLightCol, frame.lightCol); gl.uniform3fv(G.u.uSkyCol, sky); gl.uniform3fv(G.u.uFogCol, fogCol);
      gl.uniformMatrix4fv(G.u.uLightVP, false, lightVP); gl.uniform1i(G.u.uShadow, 4);
      gl.uniform1f(G.u.uGame, frame.game ? 1 : 0); gl.uniform1f(G.u.uShadowOn, frame.shadows ? 1 : 0); gl.uniform1f(G.u.uFogDensity, frame.fog || 0);
      gl.uniform1f(G.u.uFade, Math.max(60, Math.hypot(...cam.eye) * 4));
      if (!frame.game) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1); }
      gl.bindVertexArray(this.gridVao); gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // selection outline
    if (frame.selected && frame.selected.length) {
      const t = this.target('mask', W, H, false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.flat.p); gl.uniform1i(this.flat.u.uAlb, 0); gl.uniform4f(this.flat.u.uFlat, 1, 1, 1, 1);
      this.drawItems(this.flat, frame.selected, cam.vp, frame, 'mask');
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame.fbo || null); gl.viewport(0, 0, W, H);
      gl.useProgram(this.outline.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.uniform1i(this.outline.u.uMask, 0); gl.uniform2f(this.outline.u.uTexel, 1 / W, 1 / H);
      gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST);
    }
    return cam;
  }

  /** Returns pickId under pixel (x,y in canvas pixels, y from top) or 0. */
  pick(frame, x, y) {
    const gl = this.gl, W = frame.width, H = frame.height;
    const t = this.target('pick', W, H, true);
    const cam = this.camera(frame.view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.flat.p); gl.uniform1i(this.flat.u.uAlb, 0);
    this.drawItems(this.flat, frame.items, cam.vp, frame, 'id');
    const px = new Uint8Array(4); gl.readPixels(Math.floor(x), Math.floor(H - y - 1), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return px[3] ? px[0] | (px[1] << 8) | (px[2] << 16) : 0;
  }

  /** Render items into an offscreen square and return a data URL. */
  thumbnail(items, bounds, size = 128, opts = {}) {
    const t = this.target('thumb' + size, size, size, true);
    const c = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2];
    const r = Math.max(0.05, Math.hypot(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]) / 2);
    const yaw = opts.yaw ?? 0.6, pitch = opts.pitch ?? 0.25, dist = r * (opts.distMul ?? 2.3);
    const eye = [c[0] + Math.sin(yaw) * Math.cos(pitch) * dist, c[1] + Math.sin(pitch) * dist, c[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
    const ld = norm([0.5, 0.8, 0.35]);
    this.render({
      view: { eye, target: c, fov: 30, aspect: 1, near: r * 0.05, far: r * 20 }, items, time: 0, wind: 0,
      lightDir: ld, lightCol: [2.6, 2.5, 2.3], sceneCenter: c, sceneRadius: r * 1.5, game: false, grid: false,
      shadows: true, fog: 0, width: size, height: size, fbo: t.fbo,
    });
    const gl = this.gl, px = new Uint8Array(size * size * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const cv = document.createElement('canvas'); cv.width = cv.height = size; const ctx = cv.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    ctx.putImageData(img, 0, 0); return cv.toDataURL('image/png');
  }
}

export function norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

/** UV sphere / quad meshes for material previews. */
export function previewSphere(seg = 32) {
  const pos = [], nrm = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const v = i / seg, th = v * Math.PI;
    for (let j = 0; j <= seg * 2; j++) {
      const u = j / (seg * 2), ph = u * Math.PI * 2;
      const n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      pos.push(n[0] * 0.5, n[1] * 0.5 + 0.5, n[2] * 0.5); nrm.push(...n); uv.push(u * 2, v);
    }
  }
  const row = seg * 2 + 1;
  for (let i = 0; i < seg; i++) for (let j = 0; j < seg * 2; j++) { const a = i * row + j, b = a + 1, c = a + row, d = c + 1; idx.push(a, b, c, b, d, c); }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array(uv), slots: [{ name: 'bark', indices: new Uint32Array(idx) }] };
}
export function previewQuad() {
  return {
    positions: new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), slots: [{ name: 'bark', indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }],
  };
}
