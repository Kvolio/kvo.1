/**
 * 3-D LATTICE: STENCIL, CALIBRATION AND CONTACT GRID
 * ==================================================
 *
 * The 3-D engine discretises material on a cubic lattice and bonds every node
 * to a fixed STENCIL of lattice neighbours, rather than to "everything within
 * a radius" as the 2-D engine does. Two reasons:
 *
 *   1. Cost. In 3-D the neighbour count grows with the cube of the horizon:
 *      the 2-D engine's partial-volume rule would bond each node to 80
 *      neighbours at a horizon of two spacings, most of them carrying almost
 *      no weight. A stencil is exactly as large as it is useful.
 *   2. Isotropy. Central-force bonds on a cubic lattice are not isotropic by
 *      default: stiffness along the cube axes differs from stiffness along
 *      the diagonals, and cracks and plastic flow would follow the lattice.
 *      With one weight per neighbour shell the weights can be chosen so that
 *      the elastic tensor is EXACTLY isotropic (C11 = 3*C12, with C12 = C44
 *      as for any central-force solid). For shells at distances 1, sqrt2,
 *      sqrt3, 2 with weights w1..w4, isotropy requires
 *
 *          2*w1 + 4*w4 = sqrt2*w2 + (8/(3*sqrt3))*2*w3
 *
 *      which w = [1, 1, 1, 0.6233] satisfies. That is the standard stencil:
 *      32 neighbours, 16 bonds per node.
 *
 * CALIBRATION FROM LATTICE SUMS, NOT CONTINUUM INTEGRALS
 * ------------------------------------------------------
 * The textbook micromodulus c = 18K/(pi*delta^4) assumes the neighbourhood is
 * a continuum sphere. At two spacings it is a few dozen points, and the
 * continuum integral is off by tens of percent. Both constants the engine
 * needs are therefore computed from the stencil itself:
 *
 *   S  = SUM_j w_j |xi_j|            so that  c = 18K / (S dx^4)
 *        reproduces the bulk modulus exactly in the interior;
 *
 *   gY = 6 <|1.5 mu^2 - 0.5|>_w       the ratio of the lattice's fully
 *        plastic uniaxial flow stress to E*s_y, averaged over loading
 *        directions (mu = cosine between bond and load). In the continuum
 *        limit this is 2.309: a bond that yields at stretch s_y gives a
 *        material that flows at 2.3*E*s_y, because bonds in every direction
 *        contribute. The bond yield stretch is therefore Y/(gY*E), so that the
 *        lattice flows at the material's own flow stress with no fitted
 *        factor. (The 2-D engine never made this correction, which is part of
 *        why it needed its plate-strength multipliers.)
 */

/** Shell weights by squared lattice distance. */
const STENCIL_DEFS = {
  // 32 neighbours; exactly isotropic elasticity
  m2: { 1: 1, 2: 1, 3: 1, 4: 0.62333 },
  // 56 neighbours; 2*w1 + 4*w4 + 3.5777*w5 = 1.4142*w2 + 3.0792*w3
  m2h: { 1: 1, 2: 1, 3: 1, 4: 0.40, 5: 0.24967 },
};

const cache = new Map();

/**
 * Build a stencil and its calibration sums.
 * @returns {{kind, n, di, dj, dk, w, len, half:Int32Array, below:Int32Array,
 *            S:number, gY:number, rmax:number}}
 */
export function makeStencil(kind = 'm2') {
  if (cache.has(kind)) return cache.get(kind);
  const def = STENCIL_DEFS[kind] || STENCIL_DEFS.m2;
  const maxR2 = Math.max(...Object.keys(def).map(Number));
  const R = Math.ceil(Math.sqrt(maxR2));
  const di = [], dj = [], dk = [], w = [], len = [];
  for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let c = -R; c <= R; c++) {
    const r2 = a * a + b * b + c * c;
    if (r2 === 0 || !(r2 in def)) continue;
    di.push(a); dj.push(b); dk.push(c); w.push(def[r2]); len.push(Math.sqrt(r2));
  }
  const n = di.length;
  // half stencil: each ordinary bond is generated once
  const half = [], below = [];
  for (let q = 0; q < n; q++) {
    if (dk[q] > 0 || (dk[q] === 0 && dj[q] > 0) || (dk[q] === 0 && dj[q] === 0 && di[q] > 0)) half.push(q);
    if (dk[q] < 0) below.push(q);          // can cross the symmetry plane
  }
  let S = 0;
  for (let q = 0; q < n; q++) S += w[q] * len[q];
  // plastic flow factor, averaged over a fixed set of loading directions
  const dirs = [];
  const GA = Math.PI * (3 - Math.sqrt(5));
  const ND = 48;
  for (let q = 0; q < ND; q++) {
    const y = 1 - (2 * (q + 0.5)) / ND, r = Math.sqrt(1 - y * y), t = GA * q;
    dirs.push([Math.cos(t) * r, y, Math.sin(t) * r]);
  }
  let gSum = 0, gMin = Infinity, gMax = 0;
  for (const [nx, ny, nz] of dirs) {
    let acc = 0;
    for (let q = 0; q < n; q++) {
      const mu = (di[q] * nx + dj[q] * ny + dk[q] * nz) / len[q];
      acc += w[q] * len[q] * Math.abs(1.5 * mu * mu - 0.5);
    }
    const g = 6 * acc / S;
    gSum += g; if (g < gMin) gMin = g; if (g > gMax) gMax = g;
  }
  const st = {
    kind, n,
    di: Int8Array.from(di), dj: Int8Array.from(dj), dk: Int8Array.from(dk),
    w: Float64Array.from(w), len: Float64Array.from(len),
    half: Int32Array.from(half), below: Int32Array.from(below),
    S, gY: gSum / ND, gYmin: gMin, gYmax: gMax, rmax: Math.sqrt(maxR2),
  };
  cache.set(kind, st);
  return st;
}

/**
 * How well a disc of diameter `across` lattice spacings is represented by the
 * lattice points inside it, when the disc is centred on a cell corner (which
 * is where the shot axis sits: on the symmetry plane and on a cell boundary).
 * Returns realised/ideal cross-section; 1 is perfect.
 */
export function discFill(across) {
  const R = across / 2, R2 = R * R;
  let cnt = 0;
  const m = Math.ceil(R) + 1;
  for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) {
    if ((a + 0.5) * (a + 0.5) + (b + 0.5) * (b + 0.5) < R2) cnt++;
  }
  return (4 * cnt) / (Math.PI * R2);
}

/**
 * The spacing nearest `target` nodes across a body of revolution at which the
 * lattice represents its cross-section best. A slender rod is only a few nodes
 * across in 3-D, and at an unlucky spacing a 4-node-wide rod becomes a 2x2 bar
 * with half its cross-section missing. The search is confined to +/-`span`.
 */
export function bestAcross(target, span = 0.45) {
  let best = target, err = Infinity;
  for (let a = target - span; a <= target + span + 1e-9; a += 0.02) {
    if (a < 1.2) continue;
    const e = Math.abs(discFill(a) - 1) + 0.04 * Math.abs(a - target);
    if (e < err) { err = e; best = a; }
  }
  return best;
}

// ---------------------------------------------------------------------------
/** Uniform 3-D grid for the contact search. */
export class SpatialGrid3 {
  constructor(cell) { this.cell = cell; }

  build(xs, ys, zs, n, subset, count) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let q = 0; q < count; q++) {
      const i = subset[q];
      const x = xs[i], y = ys[i], z = zs[i];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    if (!isFinite(x0)) { x0 = y0 = z0 = 0; x1 = y1 = z1 = 1; }
    let cell = this.cell;
    let gw, gh, gd;
    // a stray fast node can stretch the bounding box; never let that blow the
    // cell count up - coarsen the grid instead (correctness is unaffected,
    // each query just visits more nodes)
    for (;;) {
      gw = Math.ceil((x1 - x0) / cell) + 3;
      gh = Math.ceil((y1 - y0) / cell) + 3;
      gd = Math.ceil((z1 - z0) / cell) + 3;
      if (gw * gh * gd <= 3e6) break;
      cell *= 1.3;
    }
    this.cellNow = cell;
    this.inv = 1 / cell;
    this.x0 = x0 - cell; this.y0 = y0 - cell; this.z0 = z0 - cell;
    this.gw = gw; this.gh = gh; this.gd = gd;
    const nc = gw * gh * gd;
    if (!this.head || this.head.length < nc) this.head = new Int32Array(Math.ceil(nc * 1.2));
    this.head.fill(-1, 0, nc);
    if (!this.next || this.next.length < n) this.next = new Int32Array(n);
    const inv = this.inv;
    for (let q = 0; q < count; q++) {
      const i = subset[q];
      const cx = ((xs[i] - this.x0) * inv) | 0;
      const cy = ((ys[i] - this.y0) * inv) | 0;
      const cz = ((zs[i] - this.z0) * inv) | 0;
      const c = (cz * gh + cy) * gw + cx;
      this.next[i] = this.head[c];
      this.head[c] = i;
    }
    this.xs = xs; this.ys = ys; this.zs = zs;
  }

  /** All nodes within r of (x,y,z); returns the count written to `out`. */
  query(x, y, z, r, out) {
    const inv = this.inv, gw = this.gw, gh = this.gh, gd = this.gd;
    let c0x = (((x - r) - this.x0) * inv) | 0, c1x = (((x + r) - this.x0) * inv) | 0;
    let c0y = (((y - r) - this.y0) * inv) | 0, c1y = (((y + r) - this.y0) * inv) | 0;
    let c0z = (((z - r) - this.z0) * inv) | 0, c1z = (((z + r) - this.z0) * inv) | 0;
    if (c0x < 0) c0x = 0; if (c0y < 0) c0y = 0; if (c0z < 0) c0z = 0;
    if (c1x > gw - 1) c1x = gw - 1; if (c1y > gh - 1) c1y = gh - 1; if (c1z > gd - 1) c1z = gd - 1;
    const xs = this.xs, ys = this.ys, zs = this.zs, head = this.head, next = this.next;
    const r2 = r * r, cap = out.length;
    let k = 0;
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cy = c0y; cy <= c1y; cy++) {
        const row = (cz * gh + cy) * gw;
        for (let cx = c0x; cx <= c1x; cx++) {
          for (let i = head[row + cx]; i !== -1; i = next[i]) {
            const dx = xs[i] - x, dy = ys[i] - y, dz = zs[i] - z;
            if (dx * dx + dy * dy + dz * dz <= r2 && k < cap) out[k++] = i;
          }
        }
      }
    }
    return k;
  }
}
