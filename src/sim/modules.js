/**
 * COMPONENT SHAPES
 * ================
 *
 * A component used to be a rectangle: anything that crossed the rectangle hit
 * "the crew". It is now a small solid model built from a handful of primitives
 * - a seated human figure for a crew position, a rack of rounds for
 * ammunition, a block with its ancillaries for a powerpack - and a strike only
 * counts if it meets the shape. A fragment that passes between a crewman's arm
 * and his chest misses him.
 *
 * ONE MODEL, THREE USES
 * ---------------------
 * The same primitive list is used to
 *   - draw the component (2-D silhouette and 3-D solid),
 *   - decide whether a point or a path meets it, and
 *   - say WHAT was met: each primitive belongs to a named part with its own
 *     vulnerability weight (a head or torso strike counts for more than a hand).
 *
 * FRAMES
 * ------
 * Shapes are authored in a unit frame: x in [-0.5, 0.5] across the component's
 * width (positive x is deeper into the vehicle, so a figure "faces" -x, towards
 * the armour), y in [-0.5, 0.5] over its height, z in [-0.5, 0.5] through its
 * depth. `figure` types keep their proportions when the box is not the
 * figure's own shape; everything else fills the box.
 *
 * The 2-D engine has no third dimension, so against it a shape is tested by
 * its SILHOUETTE in the scene plane. The 3-D engine and its debris test the
 * solid.
 *
 * The vulnerability weights are placeholders in the same sense as the
 * toughness figures in internals.js: plausible ordering, not casualty data.
 */

import { DEG } from '../core/math.js';

const P = {
  /** ellipsoid: centre, radii */
  ell: (part, c, r, o = {}) => ({ k: 'ell', part, c, r, ...o }),
  /** capsule: two end points and a radius (in units of the SMALLER box side) */
  cap: (part, a, b, r, o = {}) => ({ k: 'cap', part, a, b, r, ...o }),
  /** box: centre, half sizes */
  box: (part, c, h, o = {}) => ({ k: 'box', part, c, h, ...o }),
  /** cylinder along x, y or z: centre, radius, half length */
  cyl: (part, axis, c, r, hl, o = {}) => ({ k: 'cyl', part, axis, c, r, hl, ...o }),
};

/**
 * Seated crewman, facing -x. Authored in metres on a 0.70 x 1.20 x 0.50 box
 * (seat pan to crown about 0.92 m, hands forward on the controls) and
 * normalised below, so the figure is life-size when the component is that big.
 */
function seatedFigure() {
  const W = 0.70, H = 1.20, D = 0.50;
  const n = (x, y, z) => [x / W, y / H, z / D];
  const R = (r) => r / Math.min(W, H, D);            // capsule radii scale with the smallest side
  const s = [];
  // origin of the authoring frame: box centre. Seat at y = -0.16, back at x = +0.20.
  const hipY = -0.16, hipX = 0.16;
  s.push(P.ell('head', n(0.10, 0.50, 0), [0.095 / W, 0.115 / H, 0.085 / D]));
  s.push(P.cap('neck', n(0.12, 0.36, 0), n(0.11, 0.42, 0), R(0.055)));
  s.push(P.ell('torso', n(0.15, 0.20, 0), [0.125 / W, 0.20 / H, 0.19 / D]));          // chest
  s.push(P.ell('torso', n(0.16, -0.04, 0), [0.120 / W, 0.15 / H, 0.17 / D]));         // abdomen / pelvis
  for (const sg of [1, -1]) {
    const z = sg * 0.105;
    s.push(P.cap('leg', n(hipX, hipY, z), n(-0.24, hipY + 0.02, z), R(0.075)));        // thigh
    s.push(P.cap('leg', n(-0.24, hipY + 0.02, z), n(-0.27, -0.52, z), R(0.055)));      // shin
    s.push(P.cap('leg', n(-0.27, -0.56, z), n(-0.33, -0.56, z), R(0.04)));             // foot
    const za = sg * 0.215;
    s.push(P.cap('arm', n(0.14, 0.32, za), n(0.02, 0.10, za), R(0.045)));              // upper arm
    s.push(P.cap('arm', n(0.02, 0.10, za), n(-0.24, 0.16, za * 0.8), R(0.038)));       // forearm
    s.push(P.ell('arm', n(-0.28, 0.165, za * 0.8), [0.045 / W, 0.035 / H, 0.04 / D])); // hand
  }
  return { figure: true, aspect: [W, H, D], prims: s };
}

function ammoRack() {
  // a rack of fixed rounds lying along the vehicle axis: 4 high, 2 deep
  const s = [];
  const rows = 4, cols = 2;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const y = -0.375 + r * 0.25, z = -0.25 + c * 0.5;
    s.push(P.cap('propellant', [0.02, y, z], [0.40, y, z], 0.10, { boxR: true }));      // cartridge case
    s.push(P.cap('projectile', [-0.40, y, z], [-0.06, y, z], 0.085, { boxR: true }));   // shell
  }
  return { prims: s };
}

const SHAPES = {
  crew: seatedFigure(),
  ammo: ammoRack(),
  fuel: { prims: [
    P.box('tank', [0, -0.03, 0], [0.48, 0.44, 0.48]),
    P.cyl('filler', 'y', [0.25, 0.46, 0.15], 0.06, 0.05),
  ] },
  engine: { prims: [
    P.box('block', [0.02, -0.12, 0], [0.42, 0.30, 0.34]),
    P.box('heads', [0.02, 0.24, -0.2], [0.36, 0.10, 0.12]),
    P.box('heads', [0.02, 0.24, 0.2], [0.36, 0.10, 0.12]),
    P.cyl('turbo', 'z', [-0.36, 0.30, 0], 0.11, 0.30),
    P.cyl('fan', 'x', [0.47, -0.05, 0], 0.30, 0.03),
  ] },
  transmission: { prims: [
    P.box('gearbox', [0.05, 0, 0], [0.36, 0.38, 0.30]),
    P.cyl('final drive', 'z', [-0.30, -0.10, 0], 0.26, 0.48),
  ] },
  electronics: { prims: [
    P.box('unit', [0, 0.26, 0], [0.46, 0.20, 0.40]),
    P.box('unit', [-0.12, -0.24, 0], [0.34, 0.22, 0.40]),
    P.box('unit', [0.36, -0.24, 0], [0.10, 0.22, 0.30]),
  ] },
  battery: { prims: [
    P.box('cell', [-0.26, 0, 0], [0.22, 0.46, 0.44]),
    P.box('cell', [0.26, 0, 0], [0.22, 0.46, 0.44]),
  ] },
  hydraulics: { prims: [
    P.cyl('pump', 'x', [0.1, -0.15, 0], 0.26, 0.30),
    P.cyl('reservoir', 'y', [-0.28, 0.05, 0], 0.16, 0.40),
    P.cap('line', [0.1, 0.12, 0.2], [0.42, 0.44, 0.2], 0.05, { boxR: true }),
    P.cap('line', [-0.28, 0.44, -0.2], [0.40, 0.44, -0.2], 0.05, { boxR: true }),
  ] },
  breech: { prims: [
    P.box('breech block', [0.22, 0, 0], [0.27, 0.46, 0.40]),
    P.cyl('barrel', 'x', [-0.26, 0, 0], 0.24, 0.24),
    P.box('recoil', [-0.05, 0.36, 0], [0.30, 0.10, 0.20]),
  ] },
  optics: { prims: [
    P.box('housing', [0.15, 0, 0], [0.33, 0.42, 0.40]),
    P.cyl('lens', 'x', [-0.30, 0.05, 0], 0.26, 0.20),
  ] },
  void: { prims: [] },
};

/** Vulnerability weight of a part: how much of a strike's energy counts. */
export const PART_WEIGHT = {
  head: 1.6, neck: 1.6, torso: 1.0, leg: 0.45, arm: 0.35,
  propellant: 1.0, projectile: 0.35,
  line: 1.5, lens: 1.5,
};

export function shapeOf(type) { return SHAPES[type] || SHAPES.void; }

/** Out-of-plane depth of a component (m). */
export function moduleDepth(m) {
  if (m.d > 0) return m.d;
  const sh = shapeOf(m.type);
  if (sh.figure) {
    const sc = Math.min(m.w / sh.aspect[0], m.h / sh.aspect[1]);
    return sh.aspect[2] * sc;
  }
  return Math.min(m.w, m.h);
}

/**
 * The component's primitives in WORLD coordinates (z relative to the scene
 * plane). Cached on the module until its geometry changes.
 * Each: {k, part, ...world-space parameters}, plus a bounding radius.
 */
export function worldPrims(m) {
  const key = `${m.type}|${m.x}|${m.y}|${m.w}|${m.h}|${m.d || 0}|${m.angle || 0}`;
  if (m._prims && m._primKey === key) return m._prims;
  const sh = shapeOf(m.type);
  let sx = m.w, sy = m.h, sz = moduleDepth(m);
  if (sh.figure) {
    const sc = Math.min(m.w / sh.aspect[0], m.h / sh.aspect[1]);
    sx = sh.aspect[0] * sc; sy = sh.aspect[1] * sc; sz = sh.aspect[2] * sc;
  }
  const c = Math.cos((m.angle || 0) * DEG), s = Math.sin((m.angle || 0) * DEG);
  const pt = (p) => {
    const x = p[0] * sx, y = p[1] * sy;
    return [m.x + x * c - y * s, m.y + x * s + y * c, p[2] * sz];
  };
  const rmin = Math.min(sx, sy, sz);
  const out = [];
  for (const q of sh.prims) {
    if (q.k === 'ell') {
      out.push({ k: 'ell', part: q.part, c: pt(q.c), r: [q.r[0] * sx, q.r[1] * sy, q.r[2] * sz], cs: c, sn: s });
    } else if (q.k === 'cap') {
      out.push({ k: 'cap', part: q.part, a: pt(q.a), b: pt(q.b), r: q.r * (q.boxR ? Math.min(sy, sz) : rmin) });
    } else if (q.k === 'box') {
      out.push({ k: 'box', part: q.part, c: pt(q.c), h: [q.h[0] * sx, q.h[1] * sy, q.h[2] * sz], cs: c, sn: s });
    } else if (q.k === 'cyl') {
      const cross = q.axis === 'x' ? Math.min(sy, sz) : q.axis === 'y' ? Math.min(sx, sz) : Math.min(sx, sy);
      const len = q.axis === 'x' ? sx : q.axis === 'y' ? sy : sz;
      out.push({ k: 'cyl', part: q.part, axis: q.axis, c: pt(q.c), r: q.r * cross, hl: q.hl * len, cs: c, sn: s });
    }
  }
  m._prims = out; m._primKey = key;
  return out;
}

/** Local (unrotated) offset of a world point from a primitive's centre. */
function local(q, x, y) {
  const dx = x - q.c[0], dy = y - q.c[1];
  return [dx * q.cs + dy * q.sn, -dx * q.sn + dy * q.cs];
}

/**
 * Is (x, y[, z]) inside this primitive? With z omitted (null) the test is
 * against the silhouette in the scene plane.
 */
function inside(q, x, y, z) {
  const flat = z === null || z === undefined;
  if (q.k === 'ell') {
    const [lx, ly] = local(q, x, y);
    const a = lx / q.r[0], b = ly / q.r[1];
    const e = a * a + b * b;
    if (flat) return e <= 1;
    const c = (z - q.c[2]) / q.r[2];
    return e + c * c <= 1;
  }
  if (q.k === 'cap') {
    const ax = q.a[0], ay = q.a[1], az = flat ? 0 : q.a[2];
    const bx = q.b[0], by = q.b[1], bz = flat ? 0 : q.b[2];
    const zz = flat ? 0 : z;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const L2 = ux * ux + uy * uy + uz * uz;
    let t = L2 > 0 ? ((x - ax) * ux + (y - ay) * uy + (zz - az) * uz) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - ax - ux * t, dy = y - ay - uy * t, dz = zz - az - uz * t;
    return dx * dx + dy * dy + dz * dz <= q.r * q.r;
  }
  if (q.k === 'box') {
    const [lx, ly] = local(q, x, y);
    if (Math.abs(lx) > q.h[0] || Math.abs(ly) > q.h[1]) return false;
    return flat || Math.abs(z - q.c[2]) <= q.h[2];
  }
  if (q.k === 'cyl') {
    const [lx, ly] = local(q, x, y);
    const lz = flat ? 0 : z - q.c[2];
    if (q.axis === 'x') return Math.abs(lx) <= q.hl && (flat ? Math.abs(ly) <= q.r : ly * ly + lz * lz <= q.r * q.r);
    if (q.axis === 'y') return Math.abs(ly) <= q.hl && (flat ? Math.abs(lx) <= q.r : lx * lx + lz * lz <= q.r * q.r);
    return lx * lx + ly * ly <= q.r * q.r && (flat || Math.abs(lz) <= q.hl);
  }
  return false;
}

/**
 * Which part of the component, if any, is at this point.
 * @returns {string|null} part name, or null for a miss
 */
export function partAt(m, x, y, z = null) {
  const prims = worldPrims(m);
  let best = null, bw = -1;
  for (const q of prims) {
    if (!inside(q, x, y, z)) continue;
    const w = PART_WEIGHT[q.part] ?? 1;
    if (w > bw) { bw = w; best = q.part; }      // overlapping parts: the more vital one
  }
  return best;
}

/**
 * First point along a path at which the component is met.
 * The path starts at (x0, y0, z0) and runs in direction (ux, uy, uz); only the
 * stretch t in [t0, t1] is examined (the caller has already clipped it to the
 * component's box). `flat` tests the silhouette (2-D engine).
 * @returns {{t:number, part:string}|null}
 */
export function pathHit(m, x0, y0, z0, ux, uy, uz, t0, t1, flat) {
  const prims = worldPrims(m);
  if (!prims.length) return null;
  let rmin = Infinity;
  for (const q of prims) {
    const r = q.k === 'ell' ? Math.min(q.r[0], q.r[1], flat ? Infinity : q.r[2])
      : q.k === 'box' ? Math.min(q.h[0], q.h[1]) : q.k === 'cyl' ? Math.min(q.r, q.hl) : q.r;
    if (r < rmin) rmin = r;
  }
  const step = Math.max(0.004, rmin * 0.6);
  const n = Math.min(400, Math.max(2, Math.ceil((t1 - t0) / step)));
  for (let k = 0; k <= n; k++) {
    const t = t0 + ((t1 - t0) * k) / n;
    const part = partAt(m, x0 + ux * t, y0 + uy * t, flat ? null : z0 + uz * t);
    if (part) return { t, part };
  }
  return null;
}
