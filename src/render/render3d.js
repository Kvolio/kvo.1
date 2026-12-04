/**
 * 3-D VIEW
 * ========
 *
 * A second renderer that draws the same state the 2-D view draws, in
 * perspective, with an orbit camera. Like the 2-D view it is strictly a
 * reader: it never writes simulation state and it draws nothing the solver did
 * not produce.
 *
 * WHAT IS DRAWN
 * -------------
 *   nodes      every live lattice node as a lit sphere of the lattice's own
 *              spacing, coloured by the same field modes as the 2-D view;
 *   armour     the plate OUTSIDE the meshed core, as solid extruded geometry
 *              with the core cut out of it (the core is the nodes);
 *   components the shape models from sim/modules.js;
 *   projectile before it is meshed, its parts as surfaces of revolution;
 *   debris     ballistic fragments as spheres.
 *
 * CUTAWAY
 * -------
 * The 3-D engine simulates the half of the shot behind the plane of the scene
 * and supplies the other half by symmetry. "Cutaway" draws just that half, so
 * the section through the middle of the shot is the face you look at - the
 * same picture as the 2-D view, with the rest of the body receding behind it.
 * "Whole" draws the mirror image as well, which is the complete object.
 * (The simulated half is drawn on the far side, z < 0, so the cut face is
 * towards the default camera.)
 *
 * A run on the 2-D engine can be looked at here too. It is drawn as what it
 * is: a single layer of nodes on the section plane.
 */

import { MODULE_TYPES } from '../sim/scene.js';
import { worldPrims } from '../sim/modules.js';
import { hexToRgb } from './palette.js';
import { clamp } from '../core/math.js';

const VS_POINT = `#version 300 es
precision highp float;
layout(location=0) in vec4 aPos;       // xyz, radius
layout(location=1) in vec4 aCol;
uniform mat4 uVP;
uniform float uPx;                      // pixels per metre at unit depth
uniform float uZ;                       // +1 or -1: which half is being drawn
out vec3 vCol; out float vW; out float vRad;
void main(){
  gl_Position = uVP * vec4(aPos.xy, aPos.z * uZ, 1.0);
  vW = gl_Position.w; vRad = aPos.w;
  gl_PointSize = max(1.5, uPx * 2.0 * aPos.w / max(gl_Position.w, 1e-4));
  vCol = aCol.rgb;
}`;
const FS_POINT = `#version 300 es
precision highp float;
in vec3 vCol; in float vW; in float vRad;
uniform vec2 uAB;                       // projection depth terms
uniform vec3 uL;
out vec4 o;
void main(){
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  float nz = sqrt(1.0 - r2);
  // The spheres overlap, so a solid reads as a continuous surface rather than
  // as beads: the shading normal is flattened towards the eye for the same
  // reason. The depth written below is the true sphere depth.
  vec3 n = normalize(vec3(c.x * 0.55, -c.y * 0.55, nz + 0.35));
  float d = max(dot(n, uL), 0.0);
  o = vec4(vCol * (0.46 + 0.62 * d), 1.0);
  // the sphere bulges towards the eye: push its depth forward accordingly
  float w = vW - nz * vRad;
  gl_FragDepth = 0.5 * ((uAB.x * -w + uAB.y) / w) + 0.5;
}`;
const VS_MESH = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec4 aCol;
uniform mat4 uVP; uniform mat4 uM; uniform mat3 uN;
out vec3 vN; out vec4 vCol;
void main(){ gl_Position = uVP * uM * vec4(aPos, 1.0); vN = uN * aNrm; vCol = aCol; }`;
const FS_MESH = `#version 300 es
precision highp float;
in vec3 vN; in vec4 vCol;
uniform vec3 uLw; uniform float uAlpha; uniform vec3 uTint;
out vec4 o;
void main(){
  vec3 n = normalize(vN);
  float d = abs(dot(n, uLw));
  o = vec4(vCol.rgb * uTint * (0.38 + 0.62 * d), vCol.a * uAlpha);
}`;

// ------------------------------------------------------------------ matrices

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function lookAt(e, c, up) {
  let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
}
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// ------------------------------------------------------------------- camera

export class Camera3 {
  constructor() {
    this.target = [0.3, 0, 0];
    this.yaw = -0.62; this.pitch = 0.30; this.dist = 2.2;
    this.fov = 36 * Math.PI / 180;
    this.w = 1; this.h = 1;
  }
  eye() {
    const cp = Math.cos(this.pitch);
    return [this.target[0] + this.dist * Math.sin(this.yaw) * cp,
      this.target[1] + this.dist * Math.sin(this.pitch),
      this.target[2] + this.dist * Math.cos(this.yaw) * cp];
  }
  orbit(dx, dy) {
    this.yaw -= dx * 0.006;
    this.pitch = clamp(this.pitch + dy * 0.006, -1.45, 1.45);
  }
  zoom(f) { this.dist = clamp(this.dist / f, 0.05, 60); }
  /** Slide the target in the screen plane. */
  pan(dx, dy) {
    const k = (2 * this.dist * Math.tan(this.fov / 2)) / Math.max(this.h, 1);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const rx = cy, rz = -sy;                         // screen right
    const ux = -sy * sp, uy = cp, uz = -cy * sp;     // screen up
    this.target[0] += (-dx * rx + dy * ux) * k;
    this.target[1] += dy * uy * k;
    this.target[2] += (-dx * rz + dy * uz) * k;
  }
  frame(b) {
    this.target = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0];
    // fit the larger of the two spans into the smaller of the two view angles
    const aspect = this.w / Math.max(this.h, 1);
    const tv = Math.tan(this.fov / 2), th = tv * aspect;
    const need = Math.max((b.y1 - b.y0) * 0.5 / tv, (b.x1 - b.x0) * 0.62 / th, 0.3);
    this.dist = need * 1.12 + 0.2;
  }
  matrices() {
    const near = Math.max(0.01, this.dist * 0.02), far = this.dist * 12 + 20;
    const P = perspective(this.fov, this.w / Math.max(this.h, 1), near, far);
    const V = lookAt(this.eye(), this.target, [0, 1, 0]);
    return { P, V, VP: mul(P, V), near, far };
  }
}

// ------------------------------------------------------------- mesh builder

class Mesh {
  constructor() { this.p = []; this.n = []; this.c = []; }
  tri(a, b, c, nrm, col) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let k = 0; k < 3; k++) { this.n.push(nrm[0], nrm[1], nrm[2]); this.c.push(col[0], col[1], col[2], col[3] ?? 255); }
  }
  /** triangle with per-vertex normals */
  triN(a, b, c, na, nb, nc, col) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.n.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    for (let k = 0; k < 3; k++) this.c.push(col[0], col[1], col[2], col[3] ?? 255);
  }
  quad(a, b, c, d, nrm, col) { this.tri(a, b, c, nrm, col); this.tri(a, c, d, nrm, col); }
  get count() { return this.p.length / 3; }
}

/** Ear-clipping triangulation of a simple polygon given as [x0,y0,x1,y1,...]. */
function triangulate(poly) {
  const n = poly.length / 2;
  const idx = [];
  let area = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += poly[j * 2] * poly[i * 2 + 1] - poly[i * 2] * poly[j * 2 + 1];
  for (let i = 0; i < n; i++) idx.push(area > 0 ? i : n - 1 - i);
  const out = [];
  const X = (i) => poly[i * 2], Y = (i) => poly[i * 2 + 1];
  let guard = 0;
  while (idx.length > 3 && guard++ < 4000) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      const cross = (X(b) - X(a)) * (Y(c) - Y(a)) - (Y(b) - Y(a)) * (X(c) - X(a));
      if (cross <= 1e-14) continue;
      let ok = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        const d1 = (X(b) - X(a)) * (Y(q) - Y(a)) - (Y(b) - Y(a)) * (X(q) - X(a));
        const d2 = (X(c) - X(b)) * (Y(q) - Y(b)) - (Y(c) - Y(b)) * (X(q) - X(b));
        const d3 = (X(a) - X(c)) * (Y(q) - Y(c)) - (Y(a) - Y(c)) * (X(q) - X(c));
        if (d1 > 0 && d2 > 0 && d3 > 0) { ok = false; break; }
      }
      if (!ok) continue;
      out.push(a, b, c); idx.splice(k, 1); clipped = true; break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

/** Clip a polygon to the half-plane a*x + b*y <= c (Sutherland-Hodgman). */
function clipHalf(poly, a, b, c) {
  const out = [];
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const x0 = poly[i * 2], y0 = poly[i * 2 + 1];
    const j = (i + 1) % n, x1 = poly[j * 2], y1 = poly[j * 2 + 1];
    const d0 = a * x0 + b * y0 - c, d1 = a * x1 + b * y1 - c;
    if (d0 <= 0) out.push(x0, y0);
    if ((d0 <= 0) !== (d1 <= 0)) { const t = d0 / (d0 - d1); out.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); }
  }
  return out;
}

/** Extrude a section polygon between two z planes. */
function extrude(mesh, poly, z0, z1, col, capCol = col) {
  if (poly.length < 6 || z0 === z1) return;
  const tris = triangulate(poly);
  const zf = Math.max(z0, z1), zb = Math.min(z0, z1);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const P = (i, z) => [poly[i * 2], poly[i * 2 + 1], z];
    mesh.tri(P(a, zf), P(b, zf), P(c, zf), [0, 0, 1], capCol);
    mesh.tri(P(a, zb), P(c, zb), P(b, zb), [0, 0, -1], col);
  }
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = poly[i * 2], y0 = poly[i * 2 + 1], x1 = poly[j * 2], y1 = poly[j * 2 + 1];
    let nx = y1 - y0, ny = -(x1 - x0);
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    mesh.quad([x0, y0, zf], [x1, y1, zf], [x1, y1, zb], [x0, y0, zb], [nx, ny, 0], col);
  }
}

/** Unit sphere directions for an ellipsoid / capsule cap. */
function sphereGrid(ns, nt) {
  const g = [];
  for (let i = 0; i <= ns; i++) {
    const th = (Math.PI * i) / ns, st = Math.sin(th), ct = Math.cos(th);
    const row = [];
    for (let j = 0; j <= nt; j++) { const ph = (2 * Math.PI * j) / nt; row.push([st * Math.cos(ph), ct, st * Math.sin(ph)]); }
    g.push(row);
  }
  return g;
}
const SPH = sphereGrid(8, 12);

function addEllipsoid(mesh, c, r, rot, col) {
  const [cs, sn] = rot;
  const V = (u) => {
    const x = u[0] * r[0], y = u[1] * r[1];
    return [c[0] + x * cs - y * sn, c[1] + x * sn + y * cs, c[2] + u[2] * r[2]];
  };
  const N = (u) => {
    const x = u[0] / r[0], y = u[1] / r[1], z = u[2] / r[2];
    const l = Math.hypot(x, y, z) || 1;
    return [(x * cs - y * sn) / l, (x * sn + y * cs) / l, z / l];
  };
  for (let i = 0; i < SPH.length - 1; i++) for (let j = 0; j < SPH[0].length - 1; j++) {
    const a = SPH[i][j], b = SPH[i + 1][j], d = SPH[i][j + 1], e = SPH[i + 1][j + 1];
    mesh.triN(V(a), V(b), V(e), N(a), N(b), N(e), col);
    mesh.triN(V(a), V(e), V(d), N(a), N(e), N(d), col);
  }
}

function addCapsule(mesh, a, b, r, col) {
  // an ellipsoid at each end and a tube between them
  let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const L = Math.hypot(ux, uy, uz);
  addEllipsoid(mesh, a, [r, r, r], [1, 0], col);
  if (L < 1e-6) return;
  addEllipsoid(mesh, b, [r, r, r], [1, 0], col);
  ux /= L; uy /= L; uz /= L;
  // any vector not parallel to the axis
  let px = Math.abs(ux) < 0.9 ? 1 : 0, py = Math.abs(ux) < 0.9 ? 0 : 1, pz = 0;
  let vx = uy * pz - uz * py, vy = uz * px - ux * pz, vz = ux * py - uy * px;
  let l = Math.hypot(vx, vy, vz); vx /= l; vy /= l; vz /= l;
  const wx = uy * vz - uz * vy, wy = uz * vx - ux * vz, wz = ux * vy - uy * vx;
  const S = 12;
  for (let k = 0; k < S; k++) {
    const t0 = (2 * Math.PI * k) / S, t1 = (2 * Math.PI * (k + 1)) / S;
    const n0 = [vx * Math.cos(t0) + wx * Math.sin(t0), vy * Math.cos(t0) + wy * Math.sin(t0), vz * Math.cos(t0) + wz * Math.sin(t0)];
    const n1 = [vx * Math.cos(t1) + wx * Math.sin(t1), vy * Math.cos(t1) + wy * Math.sin(t1), vz * Math.cos(t1) + wz * Math.sin(t1)];
    const A0 = [a[0] + n0[0] * r, a[1] + n0[1] * r, a[2] + n0[2] * r], A1 = [a[0] + n1[0] * r, a[1] + n1[1] * r, a[2] + n1[2] * r];
    const B0 = [b[0] + n0[0] * r, b[1] + n0[1] * r, b[2] + n0[2] * r], B1 = [b[0] + n1[0] * r, b[1] + n1[1] * r, b[2] + n1[2] * r];
    mesh.triN(A0, B0, B1, n0, n0, n1, col);
    mesh.triN(A0, B1, A1, n0, n1, n1, col);
  }
}

function addBox(mesh, c, h, rot, col) {
  const [cs, sn] = rot;
  const V = (x, y, z) => [c[0] + x * cs - y * sn, c[1] + x * sn + y * cs, c[2] + z];
  const Nn = (x, y, z) => [x * cs - y * sn, x * sn + y * cs, z];
  const [a, b, d] = h;
  mesh.quad(V(-a, -b, d), V(a, -b, d), V(a, b, d), V(-a, b, d), Nn(0, 0, 1), col);
  mesh.quad(V(a, -b, -d), V(-a, -b, -d), V(-a, b, -d), V(a, b, -d), Nn(0, 0, -1), col);
  mesh.quad(V(a, -b, d), V(a, -b, -d), V(a, b, -d), V(a, b, d), Nn(1, 0, 0), col);
  mesh.quad(V(-a, -b, -d), V(-a, -b, d), V(-a, b, d), V(-a, b, -d), Nn(-1, 0, 0), col);
  mesh.quad(V(-a, b, d), V(a, b, d), V(a, b, -d), V(-a, b, -d), Nn(0, 1, 0), col);
  mesh.quad(V(-a, -b, -d), V(a, -b, -d), V(a, -b, d), V(-a, -b, d), Nn(0, -1, 0), col);
}

function addCylinder(mesh, axis, c, r, hl, rot, col) {
  const [cs, sn] = rot;
  const S = 18;
  // local point (along, p, q) -> world, by axis
  const W = (al, p, q) => {
    let x, y, z;
    if (axis === 'x') { x = al; y = p; z = q; } else if (axis === 'y') { x = p; y = al; z = q; } else { x = p; y = q; z = al; }
    return [c[0] + x * cs - y * sn, c[1] + x * sn + y * cs, c[2] + z];
  };
  const D = (al, p, q) => {
    let x, y, z;
    if (axis === 'x') { x = al; y = p; z = q; } else if (axis === 'y') { x = p; y = al; z = q; } else { x = p; y = q; z = al; }
    return [x * cs - y * sn, x * sn + y * cs, z];
  };
  for (let k = 0; k < S; k++) {
    const t0 = (2 * Math.PI * k) / S, t1 = (2 * Math.PI * (k + 1)) / S;
    const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
    mesh.triN(W(-hl, c0 * r, s0 * r), W(hl, c0 * r, s0 * r), W(hl, c1 * r, s1 * r), D(0, c0, s0), D(0, c0, s0), D(0, c1, s1), col);
    mesh.triN(W(-hl, c0 * r, s0 * r), W(hl, c1 * r, s1 * r), W(-hl, c1 * r, s1 * r), D(0, c0, s0), D(0, c1, s1), D(0, c1, s1), col);
    mesh.tri(W(hl, 0, 0), W(hl, c0 * r, s0 * r), W(hl, c1 * r, s1 * r), D(1, 0, 0), col);
    mesh.tri(W(-hl, 0, 0), W(-hl, c1 * r, s1 * r), W(-hl, c0 * r, s0 * r), D(-1, 0, 0), col);
  }
}

/**
 * Surface of revolution of a profile polygon about the x axis (local frame).
 * `sweep` is the angle covered, starting in the +y direction and turning
 * towards -z (so a half sweep is the far half).
 */
function lathe(mesh, poly, sweep, col) {
  const n = poly.length / 2;
  const S = Math.max(6, Math.round(22 * sweep / (2 * Math.PI)));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    let x0 = poly[i * 2], r0 = poly[i * 2 + 1], x1 = poly[j * 2], r1 = poly[j * 2 + 1];
    if (r0 < 0 || r1 < 0) continue;                 // the mirrored lower outline
    if (r0 < 1e-7 && r1 < 1e-7) continue;
    // outward normal of the edge in the (x, r) half plane
    let nx = r1 - r0, nr = -(x1 - x0);
    const l = Math.hypot(nx, nr) || 1; nx /= l; nr /= l;
    for (let k = 0; k < S; k++) {
      const a0 = (sweep * k) / S, a1 = (sweep * (k + 1)) / S;
      const c0 = Math.cos(a0), s0 = -Math.sin(a0), c1 = Math.cos(a1), s1 = -Math.sin(a1);
      const A = [x0, r0 * c0, r0 * s0], B = [x1, r1 * c0, r1 * s0], C = [x1, r1 * c1, r1 * s1], Dd = [x0, r0 * c1, r0 * s1];
      const n0 = [nx, nr * c0, nr * s0], n1 = [nx, nr * c1, nr * s1];
      mesh.triN(A, B, C, n0, n0, n1, col);
      mesh.triN(A, C, Dd, n0, n1, n1, col);
    }
  }
}

// ----------------------------------------------------------------- renderer

export class Renderer3 {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {function} nodeColor  (domain, i, frame) -> [r,g,b]; the 2-D
   *        renderer's own colouring, so both views agree
   */
  constructor(canvas, nodeColor) {
    this.canvas = canvas;
    this.nodeColor = nodeColor;
    this.cam = new Camera3();
    this.opts = { whole: false, showFarField: true, showModules: true, showFragments: true, nodeGain: 1.0 };
    this.pixelRatio = 1;
    this.ok = false;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) return;
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; }, false);
    canvas.addEventListener('webglcontextrestored', () => this.init(), false);
    this.init();
  }

  init() {
    const gl = this.gl;
    const build = (vs, fs) => {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { this.error = gl.getShaderInfoLog(s); return null; }
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { this.error = gl.getProgramInfoLog(p); return null; }
      return p;
    };
    this.pPoint = build(VS_POINT, FS_POINT);
    this.pMesh = build(VS_MESH, FS_MESH);
    if (!this.pPoint || !this.pMesh) { this.ok = false; return; }
    const U = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
    this.uPoint = U(this.pPoint, ['uVP', 'uPx', 'uZ', 'uAB', 'uL']);
    this.uMesh = U(this.pMesh, ['uVP', 'uM', 'uN', 'uLw', 'uAlpha', 'uTint']);
    this.ptVao = gl.createVertexArray();
    this.ptPos = gl.createBuffer(); this.ptCol = gl.createBuffer();
    gl.bindVertexArray(this.ptVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ptPos);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ptCol);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.bindVertexArray(null);
    this.posData = new Float32Array(0); this.colData = new Uint8Array(0);
    this.meshes = new Map();           // name -> {vao, count, sig}
    this.ok = true;
  }

  setPixelRatio(r) { this.pixelRatio = Math.max(0.5, r); }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * this.pixelRatio));
    const h = Math.max(1, Math.round(r.height * this.pixelRatio));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.cam.w = w; this.cam.h = h;
  }

  /** Upload (or reuse) a static mesh. */
  setMesh(name, sig, buildFn) {
    const gl = this.gl;
    let m = this.meshes.get(name);
    if (m && m.sig === sig) return m;
    const mesh = new Mesh();
    buildFn(mesh);
    if (!m) {
      m = { vao: gl.createVertexArray(), bp: gl.createBuffer(), bn: gl.createBuffer(), bc: gl.createBuffer() };
      gl.bindVertexArray(m.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.bp); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.bn); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.bc); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 0, 0);
      gl.bindVertexArray(null);
      this.meshes.set(name, m);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, m.bp); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.p), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.bn); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.n), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.bc); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(mesh.c), gl.STATIC_DRAW);
    m.count = mesh.count; m.sig = sig;
    return m;
  }

  drawMesh(m, VP, model = IDENT, alpha = 1, tint = [1, 1, 1]) {
    if (!m || !m.count) return;
    const gl = this.gl;
    gl.uniformMatrix4fv(this.uMesh.uVP, false, VP);
    gl.uniformMatrix4fv(this.uMesh.uM, false, model);
    gl.uniformMatrix3fv(this.uMesh.uN, false, [model[0], model[1], model[2], model[4], model[5], model[6], model[8], model[9], model[10]]);
    gl.uniform1f(this.uMesh.uAlpha, alpha);
    gl.uniform3fv(this.uMesh.uTint, tint);
    gl.bindVertexArray(m.vao);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  }

  // ----------------------------------------------------------- scene meshes

  /** Armour outside the meshed core, with the core cut out of it. */
  buildArmour(mesh, world) {
    const d = world.domain;
    const whole = this.opts.whole;
    for (const L of world.scene.activeLayers()) {
      const base = hexToRgb(L.mat.color || '#8a93a0');
      const col = [base[0] * 0.78, base[1] * 0.78, base[2] * 0.78, 255];
      const cap = [base[0] * 0.92, base[1] * 0.92, base[2] * 0.92, 255];
      const Z = Math.min(Math.max((L.height || 1) * 0.5, 0.25), 0.9);
      const poly = Array.from(L.poly);
      if (L.passed && L.hole) {
        // perforated in flight, never meshed: the plate either side of the
        // hole, and the strip through it only beyond the hole's radius
        const h = L.hole, [tx, ty] = L.tangent, c = tx * h.x + ty * h.y;
        const above = clipHalf(poly, -tx, -ty, -(c + h.half));
        const below = clipHalf(poly, tx, ty, c - h.half);
        const band = clipHalf(clipHalf(poly, tx, ty, c + h.half), -tx, -ty, -(c - h.half));
        for (const piece of [above, below]) if (piece.length >= 6) extrude(mesh, piece, whole ? Z : 0, -Z, col, cap);
        if (band.length >= 6 && Z > h.r) {
          extrude(mesh, band, -h.r, -Z, col, cap);
          if (whole) extrude(mesh, band, Z, h.r, col, cap);
        }
        continue;
      }
      if (!d) {
        extrude(mesh, poly, whole ? Z : 0, -Z, col, cap);
        continue;
      }
      // the core: |u| <= half across the scene, and as deep as the lattice
      const half = (d.dim === 3 ? (d.plateHalf ?? d.depth) : d.width * 0.5);
      const deep = d.dim === 3 ? (d.plateHalf ?? d.depth) : (d.slab || d.dx);
      const c0 = d.ox * d.bx + d.oy * d.by;
      const above = clipHalf(poly, -d.bx, -d.by, -(c0 + half));
      const below = clipHalf(poly, d.bx, d.by, c0 - half);
      for (const piece of [above, below]) {
        if (piece.length >= 6) extrude(mesh, piece, whole ? Math.min(deep, Z) : 0, -Math.min(deep, Z), col, cap);
      }
      if (Z > deep) {
        extrude(mesh, poly, -deep, -Z, col, cap);
        if (whole) extrude(mesh, poly, Z, deep, col, cap);
      }
    }
  }

  buildModule(mesh, m) {
    const spec = MODULE_TYPES[m.type] || MODULE_TYPES.void;
    const base = hexToRgb(spec.color || '#888888');
    const k = m.state === 'destroyed' ? 0.38 : m.state === 'damaged' ? 0.62 : 1;
    const col = [base[0] * k, base[1] * k, base[2] * k, 255];
    for (const q of worldPrims(m)) {
      // lighter shade for the parts that matter most, so a figure reads as one
      const c = q.part === 'head' ? [Math.min(255, col[0] * 1.15), Math.min(255, col[1] * 1.1), col[2], 255] : col;
      if (q.k === 'ell') addEllipsoid(mesh, q.c, q.r, [q.cs, q.sn], c);
      else if (q.k === 'cap') addCapsule(mesh, q.a, q.b, q.r, c);
      else if (q.k === 'box') addBox(mesh, q.c, q.h, [q.cs, q.sn], c);
      else if (q.k === 'cyl') addCylinder(mesh, q.axis, q.c, q.r, q.hl, [q.cs, q.sn], c);
    }
  }

  buildProjectile(mesh, p) {
    const sweep = this.opts.whole ? 2 * Math.PI : Math.PI;
    const parts = p.meshParts();
    // inner parts first is irrelevant with a depth buffer; the cut faces are
    // drawn in priority order just in front of the section plane
    parts.forEach((part, k) => {
      const base = hexToRgb(part.mat.color || '#999999');
      lathe(mesh, part.poly, sweep, [base[0], base[1], base[2], 255]);
      if (!this.opts.whole) {
        const z = 0.0004 * (parts.length - k);
        const tris = triangulate(Array.from(part.poly));
        const cap = [Math.min(255, base[0] * 1.12), Math.min(255, base[1] * 1.12), Math.min(255, base[2] * 1.12), 255];
        for (let t = 0; t < tris.length; t += 3) {
          const P = (i) => [part.poly[i * 2], part.poly[i * 2 + 1], z];
          mesh.tri(P(tris[t]), P(tris[t + 1]), P(tris[t + 2]), [0, 0, 1], cap);
        }
      }
    });
  }

  // ------------------------------------------------------------------ draw

  draw(world, frame) {
    if (!this.ok) return;
    this.resize();
    const gl = this.gl, cam = this.cam;
    const { VP, near, far } = cam.matrices();
    gl.viewport(0, 0, cam.w, cam.h);
    gl.clearColor(0.043, 0.055, 0.075, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    const d = world.domain;
    // light fixed relative to the camera, slightly above and to the left
    const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    const Lw = normalize3([sy * 0.75 - cy * 0.45, 0.62, cy * 0.75 + sy * 0.45]);

    // ---- meshes -----------------------------------------------------------
    gl.useProgram(this.pMesh);
    gl.uniform3fv(this.uMesh.uLw, Lw);
    if (this.opts.showFarField) {
      const sig = `${world.scene.activeLayers().map((L) => `${L.id}:${L.material}:${L.hole ? `h${L.hole.x.toFixed(4)},${L.hole.y.toFixed(4)}` : ''}:${Array.from(L.poly).map((v) => v.toFixed(4)).join(',')}`).join('|')}`
        + `#${d ? `${d.ox.toFixed(4)},${d.oy.toFixed(4)},${d.width.toFixed(4)},${d.depth || 0},${d.plateHalf || 0}` : '-'}#${this.opts.whole}`;
      this.drawMesh(this.setMesh('armour', sig, (m) => this.buildArmour(m, world)), VP);
    }
    if (this.opts.showModules && world.scene.modules.length) {
      const sig = world.scene.modules.map((m) => `${m.id}:${m.type}:${m.x}:${m.y}:${m.w}:${m.h}:${m.d || 0}:${m.angle || 0}:${m.state}`).join('|');
      this.drawMesh(this.setMesh('modules', sig, (mesh) => { for (const m of world.scene.modules) this.buildModule(mesh, m); }), VP);
    }
    const p = world.projectile;
    const flying = p && !d && world.state !== 'done';
    if (p && (flying || world.state === 'idle')) {
      const pose = frame && frame.proj ? frame.proj : p;
      const sig = `${JSON.stringify(p.cfg)}#${p.sabotAttached}#${this.opts.whole}#${p.dim}`;
      const mesh = this.setMesh('projectile', sig, (m) => this.buildProjectile(m, p));
      const c = Math.cos(pose.ang), s = Math.sin(pose.ang);
      this.drawMesh(mesh, VP, [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, pose.x, pose.y, 0, 1]);
    }

    // ---- nodes and fragments ---------------------------------------------
    let count = 0;
    const n = d ? (frame && frame.px ? frame.n : d.n) : 0;
    const frags = this.opts.showFragments ? (frame ? frame.frags : world.fragments.list) : [];
    const need = n + frags.length;
    if (this.posData.length < need * 4) {
      this.posData = new Float32Array(Math.ceil(need * 1.3) * 4);
      this.colData = new Uint8Array(Math.ceil(need * 1.3) * 4);
    }
    const pos = this.posData, col = this.colData;
    if (d) {
      // Bonded material is drawn with overlapping spheres (a solid); a node
      // with no bonds left is a loose particle and is drawn at its own size.
      const radSolid = 0.5 * d.dx * this.opts.nodeGain * (d.dim === 3 ? 1.7 : 1.25);
      const radFree = 0.5 * d.dx * this.opts.nodeGain * 0.9;
      const fpx = frame && frame.px ? frame : null;
      const px = fpx ? fpx.px : d.px, py = fpx ? fpx.py : d.py;
      const pz = d.dim === 3 ? (fpx ? fpx.pz : d.pz) : null;
      const alv = fpx ? fpx.alv : null;
      for (let i = 0; i < n; i++) {
        if (alv ? !(alv[i] & 1) : !d.alive[i]) continue;
        const o = count * 4;
        const free = alv ? (alv[i] & 2) : (d.flags[i] & 8);
        pos[o] = px[i]; pos[o + 1] = py[i]; pos[o + 2] = pz ? -pz[i] : 0; pos[o + 3] = free ? radFree : radSolid;
        const c = this.nodeColor(d, i, fpx);
        col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2]; col[o + 3] = 255;
        count++;
      }
    }
    const nodeCount = count;
    for (const f of frags) {
      const live = Array.isArray(f);
      const x = live ? f[0] : f.x, y = live ? f[1] : f.y, z = live ? (f[9] || 0) : (f.z || 0);
      if (!live && !f.alive) continue;
      const size = live ? f[5] : f.size;
      const a = live ? f[8] : f.appearance;
      const o = count * 4;
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = -z; pos[o + 3] = Math.max(0.0015, size * 0.42);
      const c = a && a.materialColor ? hexToRgb(a.materialColor) : [200, 150, 90];
      col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2]; col[o + 3] = 255;
      count++;
    }
    if (count > 0) {
      gl.useProgram(this.pPoint);
      gl.bindVertexArray(this.ptVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ptPos); gl.bufferData(gl.ARRAY_BUFFER, pos.subarray(0, count * 4), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ptCol); gl.bufferData(gl.ARRAY_BUFFER, col.subarray(0, count * 4), gl.DYNAMIC_DRAW);
      gl.uniformMatrix4fv(this.uPoint.uVP, false, VP);
      gl.uniform1f(this.uPoint.uPx, cam.h / (2 * Math.tan(cam.fov / 2)));
      gl.uniform2f(this.uPoint.uAB, (far + near) / (near - far), (2 * far * near) / (near - far));
      gl.uniform3fv(this.uPoint.uL, normalize3([-0.45, 0.62, 0.65]));
      gl.uniform1f(this.uPoint.uZ, 1);
      gl.drawArrays(gl.POINTS, 0, count);
      // the mirror half: the lattice nodes only (fragments already exist as twins)
      if (this.opts.whole && d && d.dim === 3 && nodeCount > 0) {
        gl.uniform1f(this.uPoint.uZ, -1);
        gl.drawArrays(gl.POINTS, 0, nodeCount);
      }
    }
    gl.bindVertexArray(null);
    this.drawn = { nodes: nodeCount, fragments: count - nodeCount };
  }
}

function normalize3(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
