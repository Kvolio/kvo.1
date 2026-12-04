/**
 * 3-D PERIDYNAMIC DOMAIN
 * ======================
 *
 * The same structure-of-arrays particle set and flat bond list as the 2-D
 * domain, on a cubic lattice in three dimensions.
 *
 * WHAT IS MESHED
 * --------------
 * The lattice is laid out in the shot frame: `a` along the shot, `b` across it
 * in the plane of the scene, and z out of that plane. Solids come in two
 * kinds:
 *
 *   revolved   a projectile part: its profile polygon is swept about the
 *              body axis, so a shell is a real shell - a cavity is surrounded
 *              by wall on every side, an ogive is a pointed solid, and the mass
 *              is the body's own mass with no out-of-plane correction factor;
 *   extruded   an armour layer: its section polygon continues unchanged in z.
 *
 * HALF THE PROBLEM, MIRRORED
 * --------------------------
 * Every shot this tool can set up is mirror-symmetric about the plane of the
 * scene (z = 0): the shot line and every plate normal lie in it. Only z > 0
 * is meshed. The other half is not ignored - it is supplied exactly:
 *
 *   - a bond that would cross the plane to a node in the missing half is kept
 *     as a MIRROR BOND to the image of the corresponding real node. Its force
 *     on the real node is computed against the image position; the reaction on
 *     the partner is the mirror image of that force. A node next to the plane
 *     is also bonded to its own image.
 *   - contact across the plane is evaluated against image positions in the
 *     same way (see solver3.js).
 *
 * So a node on the shot axis has its full complement of neighbours and the
 * axis is not a free surface. Reported masses and energies are doubled (the
 * `sym` factor) so they refer to the whole body.
 *
 * BONDS
 * -----
 * Built from a fixed lattice stencil with per-shell weights chosen for exact
 * elastic isotropy (see lattice3.js), not from a distance search.
 */

import { PDDomain, ROLE, BOND } from './domain.js';
import { makeStencil } from './lattice3.js';
import { derivePD3, bondPair, flowStress } from '../../materials/derive.js';
import { TUNE3 } from '../../materials/tuning.js';
import { clamp, pointInPoly, polyBounds, weibullFactor } from '../../core/math.js';
import { sampleGradient } from '../../materials/database.js';

export class PDDomain3 extends PDDomain {
  /**
   * @param {object} o  as PDDomain, plus
   * @param {number} o.depth    half-depth of the corridor out of plane (m)
   * @param {string} [o.stencil] 'm2' (32 neighbours) or 'm2h' (56)
   */
  constructor(o) {
    super(o);
    this.dim = 3;
    this.sym = 2;                               // reported quantities x2
    this.lat = makeStencil(o.stencil || 'm2');
    this.delta = this.dx * this.lat.rmax;
    this.vol = this.dx * this.dx * this.dx;
    this.slab = this.dx;                        // legacy readers only
    // An even number of cells across puts the shot line on a cell boundary in
    // b exactly as the symmetry plane puts it on one in z, so a body of
    // revolution is sampled with the same pattern in both directions.
    this.ns = Math.max(1, Math.round(this.length / this.dx));
    this.nu = Math.max(2, 2 * Math.round(this.width / (2 * this.dx)));
    this.nw = Math.max(1, Math.round((o.depth ?? this.width * 0.5) / this.dx));
    this.width = this.nu * this.dx;
    this.depth = this.nw * this.dx;
  }

  pdOf(m) {
    let d = this.pdCache.get(m.key);
    if (!d) { d = derivePD3(m, this.dx, this.lat); this.pdCache.set(m.key, d); }
    return d;
  }

  /** Lattice site (i,j,k) -> world position. */
  siteWorld3(i, j, k, out) {
    const s = (i + 0.5) * this.dx;
    const u = -this.width * 0.5 + (j + 0.5) * this.dx;
    out[0] = this.ox + this.ax * s + this.bx * u;
    out[1] = this.oy + this.ay * s + this.by * u;
    out[2] = (k + 0.5) * this.dx;
    return out;
  }

  /** Per-solid data for the occupancy tests. */
  prepSolids() {
    return this.solids.map((s) => {
      if (s.rev) {
        const bb = polyBounds(s.rev.poly);
        return {
          rev: true, poly: s.rev.poly, bb,
          c: Math.cos(s.rev.ang), sn: Math.sin(s.rev.ang), x: s.rev.x, y: s.rev.y,
          rmax: Math.max(Math.abs(bb.y0), Math.abs(bb.y1)),
        };
      }
      // `limit`: mesh this solid only within that distance of the shot line
      // across the scene and out of plane (the plate core, see world3.js)
      return { rev: false, poly: s.poly, bb: polyBounds(s.poly), limit: s.limit ?? Infinity };
    });
  }

  countSites() {
    const { ns, nu, nw, dx } = this;
    const prep = this.prepSolids();
    const nsol = prep.length;
    const owner = new Int16Array(ns * nu * nw).fill(-1);
    const colIn = new Uint8Array(nsol);
    const xl = new Float64Array(nsol), yl = new Float64Array(nsol);
    let count = 0;
    for (let i = 0; i < ns; i++) {
      const s = (i + 0.5) * dx;
      for (let j = 0; j < nu; j++) {
        const u = -this.width * 0.5 + (j + 0.5) * dx;
        const x = this.ox + this.ax * s + this.bx * u;
        const y = this.oy + this.ay * s + this.by * u;
        let any = false;
        for (let q = 0; q < nsol; q++) {
          const p = prep[q];
          colIn[q] = 0;
          if (p.rev) {
            const ddx = x - p.x, ddy = y - p.y;
            const a = ddx * p.c + ddy * p.sn, b = -ddx * p.sn + ddy * p.c;
            if (a >= p.bb.x0 && a <= p.bb.x1 && Math.abs(b) <= p.rmax) { colIn[q] = 2; xl[q] = a; yl[q] = b; any = true; }
          } else if (Math.abs(u) <= p.limit && x >= p.bb.x0 && x <= p.bb.x1 && y >= p.bb.y0 && y <= p.bb.y1
            && pointInPoly(p.poly, x, y)) {
            colIn[q] = 1; any = true;
          }
        }
        if (!any) continue;
        const base = (i * nu + j) * nw;
        for (let k = 0; k < nw; k++) {
          const z = (k + 0.5) * dx;
          for (let q = 0; q < nsol; q++) {
            const ci = colIn[q];
            if (ci === 0) continue;
            const p = prep[q];
            if (ci === 1) {
              if (z > p.limit) continue;
              owner[base + k] = q; count++; break;
            }
            const r = Math.sqrt(yl[q] * yl[q] + z * z);
            if (r <= p.rmax && pointInPoly(p.poly, xl[q], r)) { owner[base + k] = q; count++; break; }
          }
        }
      }
    }
    this._owner = owner;
    this._count = count;
    return count;
  }

  build() {
    if (this._owner === undefined) this.countSites();
    const { ns, nu, nw, dx } = this;
    const owner = this._owner;
    this.alloc(this._count);
    const siteNode = new Int32Array(ns * nu * nw).fill(-1);
    const jitter = dx * 0.06;
    const p = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < ns; i++) {
      for (let j = 0; j < nu; j++) {
        const base = (i * nu + j) * nw;
        for (let k = 0; k < nw; k++) {
          const q = owner[base + k];
          if (q < 0) continue;
          const sol = this.solids[q];
          this.siteWorld3(i, j, k, p);
          const x = p[0] + (this.rng() - 0.5) * jitter;
          const y = p[1] + (this.rng() - 0.5) * jitter;
          const z = p[2] + (this.rng() - 0.5) * jitter;

          let m = sol.material;
          let gradKey = '';
          if (m.gradient && sol.gradientAxis) {
            const f = Math.round(clamp(sol.gradientAxis(x, y), 0, 1) * 24) / 24;
            m = sampleGradient(m, f);
            gradKey = `:${f.toFixed(3)}`;
          }
          const pd = gradKey ? derivePD3(m, dx, this.lat) : this.pdOf(m);

          this.rx[n] = x; this.ry[n] = y; this.rz[n] = z;
          this.px[n] = x; this.py[n] = y; this.pz[n] = z;
          this.vx[n] = sol.vel ? sol.vel[0] : 0;
          this.vy[n] = sol.vel ? sol.vel[1] : 0;
          this.vz[n] = 0;

          // `fill` is the solid fraction of a part that is not solid metal in
          // reality (fins drawn as a swept block, a hollow windscreen); it
          // scales mass and stiffness together.
          const fill = sol.fill ?? 1;
          this.pscale[n] = fill;
          this.mass[n] = m.rho * this.vol * fill * (sol.massMul ?? 1);
          this.invM[n] = 1 / this.mass[n];
          this.body[n] = sol.bodyId;
          this.group[n] = sol.bondGroup;
          this.role[n] = sol.role;
          this.layer[n] = sol.layerIdx ?? -1;
          this.temp[n] = 293;
          this.matIndex[n] = this.internMat(m, pd, gradKey);
          this.strength[n] = clamp(weibullFactor(this.rng, pd.weibull), 0.45, 1.7);
          this.ymul[n] = (sol.strengthMul ?? 1)
            * (sol.role === ROLE.ARMOUR ? plateStrengthFactor3(m) : 1);
          this.fmul[n] = sol.failMul ?? 1;
          this.lat_i[n] = i; this.lat_j[n] = j; this.lat_k[n] = k;
          siteNode[base + k] = n;
          n++;
        }
      }
    }
    this.n = n;
    this.siteNode = siteNode;
    this.correctAliasedMass();
    this.buildBonds();
    this.classifySurface();
    this.computeStableDt();
    return this;
  }

  /**
   * As the 2-D correction, in volume: a body only a few spacings across is
   * given the mass and stiffness of its true (revolved) volume. Only the
   * meshed half is counted on both sides of the ratio.
   */
  correctAliasedMass() {
    const dx = this.dx;
    this.massCorrection = [];
    const prep = this.prepSolids();
    for (let k = 0; k < this.solids.length; k++) {
      const sol = this.solids[k];
      if (!sol.massTarget || !sol.rev) continue;
      let realised = 0;
      for (let i = 0; i < this.n; i++) if (this.body[i] === sol.bodyId) realised++;
      if (realised < 2) continue;
      // half-volume of the part: pi * INT r dA over the profile it owns
      const p = prep[k];
      const NX = 220, NR = 90;
      const cw = (p.bb.x1 - p.bb.x0) / NX, ch = p.rmax / NR;
      let vol = 0;
      for (let a = 0; a < NX; a++) {
        const x = p.bb.x0 + (a + 0.5) * cw;
        for (let b = 0; b < NR; b++) {
          const r = (b + 0.5) * ch;
          if (!pointInPoly(p.poly, x, r)) continue;
          let mine = true;
          for (let q = 0; q < k; q++) {
            const e = prep[q];
            // earlier parts of the same body share its pose
            if (e.rev && e.x === p.x && e.y === p.y && pointInPoly(e.poly, x, r)) { mine = false; break; }
          }
          if (mine) vol += Math.PI * r * cw * ch;
        }
      }
      const ratio = clamp(vol / (realised * dx * dx * dx), 0.5, 2.0);
      this.massCorrection.push({ label: sol.label, ratio, expected: vol, realised });
      if (Math.abs(ratio - 1) < 0.005) continue;
      for (let i = 0; i < this.n; i++) {
        if (this.body[i] !== sol.bodyId) continue;
        this.pscale[i] *= ratio;
        this.mass[i] *= ratio;
        this.invM[i] = 1 / this.mass[i];
      }
    }
  }

  alloc(n) {
    super.alloc(n);
    this.rz = new Float64Array(n);
    this.pz = new Float64Array(n);
    this.vz = new Float32Array(n);
    this.fz = new Float32Array(n);
    this.lat_k = new Int32Array(n);
  }

  /**
   * Visit every bond once: cb(i, j, stencilIndex, mirror).
   * Ordinary bonds come from the half stencil. A stencil offset that reaches
   * below k = 0 lands on the image of the real node in cell (-k-1); each such
   * pair is reported once, from its lower-indexed member, and a node paired
   * with its own image is reported with i === j.
   */
  forEachBond(cb) {
    const { ns, nu, nw, lat, siteNode } = this;
    const half = lat.half, below = lat.below;
    const di = lat.di, dj = lat.dj, dk = lat.dk;
    const kDown = Math.ceil(lat.rmax);
    for (let a = 0; a < this.n; a++) {
      const i = this.lat_i[a], j = this.lat_j[a], k = this.lat_k[a], g = this.group[a];
      for (let h = 0; h < half.length; h++) {
        const q = half[h];
        const ii = i + di[q], jj = j + dj[q], kk = k + dk[q];
        if (ii < 0 || ii >= ns || jj < 0 || jj >= nu || kk < 0 || kk >= nw) continue;
        const b = siteNode[(ii * nu + jj) * nw + kk];
        if (b < 0 || this.group[b] !== g) continue;
        cb(a, b, q, 0);
      }
      if (k >= kDown) continue;                     // too far from the plane to reach an image
      for (let h = 0; h < below.length; h++) {
        const q = below[h];
        const kk = k + dk[q];
        if (kk >= 0) continue;
        const km = -kk - 1;
        if (km >= nw) continue;
        const ii = i + di[q], jj = j + dj[q];
        if (ii < 0 || ii >= ns || jj < 0 || jj >= nu) continue;
        const b = siteNode[(ii * nu + jj) * nw + km];
        if (b < a || this.group[b] !== g) continue;      // b < a covers b === -1
        cb(a, b, q, 1);
      }
    }
  }

  buildBonds() {
    const lat = this.lat, V = this.vol;
    let nb = 0;
    this.forEachBond(() => { nb++; });

    this.bi = new Int32Array(nb); this.bj = new Int32Array(nb);
    this.bmir = new Uint8Array(nb);
    this.bk = new Float32Array(nb);
    this.bref = new Float32Array(nb);
    this.bsp = new Float32Array(nb);
    this.bsy = new Float32Array(nb);
    this.bsf = new Float32Array(nb);
    this.bsten = new Float32Array(nb);
    this.bepf = new Float32Array(nb);
    this.bdamp = new Float32Array(nb);
    this.bdampQ = new Float32Array(nb);
    this.bstate = new Uint8Array(nb);
    this.bcrit = new Float32Array(nb);

    let b = 0;
    this.forEachBond((i, j, q, mir) => {
      const ddx = this.rx[j] - this.rx[i], ddy = this.ry[j] - this.ry[i];
      const ddz = (mir ? -this.rz[j] : this.rz[j]) - this.rz[i];
      const r = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
      const mi = this.matTable[this.matIndex[i]].pd, mj = this.matTable[this.matIndex[j]].pd;
      const iface = this.body[i] === this.body[j] ? 1 : 0.55;
      const bp = bondPair(mi, mj, iface);
      const w = lat.w[q];
      const sc = Math.sqrt(this.pscale[i] * this.pscale[j]);
      const k = bp.c * V * V * w * sc;
      const meff = (this.mass[i] * this.mass[j]) / (this.mass[i] + this.mass[j]);

      this.bi[b] = i; this.bj[b] = j; this.bmir[b] = mir;
      this.bref[b] = r;
      this.bk[b] = k;
      const sScale = 0.5 * (this.strength[i] + this.strength[j]);
      const yMul = Math.sqrt(this.ymul[i] * this.ymul[j]);
      this.bsy[b] = bp.sy * yMul;
      this.bsf[b] = Math.max(bp.sf * sScale * Math.sqrt(this.fmul[i] * this.fmul[j]), this.bsy[b] * 1.05);
      this.bsten[b] = bp.sTen * yMul;
      this.bepf[b] = bp.epsF * sScale;
      const K = Math.max(k, 1e-9) / Math.max(r, 1e-9);
      const cdCrit = 2 * Math.sqrt(K * meff);
      this.bdamp[b] = 0.05 * cdCrit;
      this.bdampQ[b] = 0.6 * cdCrit / Math.min(mi.cWave, mj.cWave);
      this.bstate[b] = BOND.INTACT;
      this.nBond[i]++;
      this.stiffSum[i] += bp.c * V * w * sc / (r * this.pscale[i]);
      if (j !== i) {
        this.nBond[j]++;
        this.stiffSum[j] += bp.c * V * w * sc / (r * this.pscale[j]);
      }
      b++;
    });
    this.nb = b;
    this.nBond0 = Uint16Array.from(this.nBond);
  }

  /**
   * Boundary treatment at the corridor walls. The corridor is a window cut out
   * of a larger plate, and here - unlike the 2-D slice - that plate surrounds
   * the shot on every side: the two walls across the scene AND the far wall
   * out of plane are absorbing, with the outermost rows clamped. z = 0 is the
   * symmetry plane and is left alone.
   */
  applyLateralBC(insideTest, freeHalf = Infinity) {
    const band = this.dx * 4.4;
    const clampAt = this.dx * 1.6;
    const halfU = Math.min(this.width * 0.5, freeHalf);
    const halfW = Math.min(this.depth, freeHalf);
    const len = this.length;
    for (let i = 0; i < this.n; i++) {
      if (this.role[i] !== ROLE.ARMOUR) continue;
      const dxp = this.rx[i] - this.ox, dyp = this.ry[i] - this.oy;
      const u = dxp * this.bx + dyp * this.by;
      const s = dxp * this.ax + dyp * this.ay;
      const dU = halfU - Math.abs(u);
      const dW = halfW - this.rz[i];
      const dEnd = Math.min(s, len - s);
      let dEdge = Infinity;
      if (dU <= band) {
        const uo = (u > 0 ? halfU + this.dx * 2 : -halfU - this.dx * 2);
        if (insideTest(this.ox + this.ax * s + this.bx * uo, this.oy + this.ay * s + this.by * uo)) dEdge = dU;
      }
      // armour is extruded, so it always continues past the far z wall
      if (dW <= band && dW < dEdge) dEdge = dW;
      // sloped plates also run out through the corridor's end faces
      if (dEnd <= band && dEnd < dEdge) {
        const sOut = s < len * 0.5 ? -this.dx * 2 : len + this.dx * 2;
        if (insideTest(this.ox + this.ax * sOut + this.bx * u, this.oy + this.ay * sOut + this.by * u)) dEdge = dEnd;
      }
      if (dEdge > band) continue;
      this.flags[i] |= 2;
      const f = 1 - clamp(dEdge / band, 0, 1);
      this.bcRate[i] = Math.max(this.bcRate[i], 4.0e5 * f * f);
      if (dEdge < clampAt) this.flags[i] |= 4;
    }
  }

  stats() {
    let ke = 0, mArm = 0, mPen = 0, mFree = 0, dmgSum = 0, tmax = 0;
    for (let i = 0; i < this.n; i++) {
      const m = this.mass[i] * this.sym;
      ke += 0.5 * m * (this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i] + this.vz[i] * this.vz[i]);
      if (this.role[i] === ROLE.ARMOUR) mArm += m;
      else if (this.role[i] === ROLE.PENETRATOR) mPen += m;
      if (this.flags[i] & 8) mFree += m;
      dmgSum += this.damage[i];
      if (this.temp[i] > tmax) tmax = this.temp[i];
    }
    return { ke, mArm, mPen, mFree, dmgMean: this.n ? dmgSum / this.n : 0, tmax };
  }
}

/**
 * Flow-strength factor for an armour material in the 3-D engine. Soft metals
 * are pulled towards RHA exactly as in the 2-D engine (their rate hardening is
 * stronger, so their dynamic strength is a smaller fraction below RHA's than
 * the static ratio says); a material's own `plateScale` still applies.
 */
export function plateStrengthFactor3(m) {
  if (m.class === 'ceramic') return TUNE3.ceramicYield * (m.plateScale3 ?? m.plateScale ?? 1);
  if (m.class !== 'metal') return 1;
  const yRef = 1.05e9;
  let f = TUNE3.plateYield;
  const flow = flowStress(m, TUNE3.hardening);
  if (flow < yRef) f *= Math.pow(flow / yRef, TUNE3.softMetalExp - 1);
  return f * (m.plateScale3 ?? m.plateScale ?? 1);
}

export { ROLE, BOND };
