/**
 * 3-D PERIDYNAMIC SOLVER
 * ======================
 *
 * The same explicit velocity-Verlet scheme, the same bond law and the same
 * failure criteria as the 2-D solver (see solver.js for the constitutive
 * model, the volumetric/deviatoric split and why the isotropic term is
 * differentiated as a neighbourhood potential). What is different here:
 *
 *   - every vector has three components;
 *   - bonds and contacts that cross the symmetry plane z = 0 are evaluated
 *     against image positions (domain3.js): for a mirror bond i-j' the force
 *     on i is f*e with e pointing from i to the image of j, and the reaction
 *     on j is the mirror image of -f*e, i.e. (-f ex, -f ey, +f ez);
 *   - there is no out-of-plane confinement factor to fit. The isotropic term
 *     carries only the ratio of the material's bulk modulus to the bond
 *     network's (Poisson's ratio 1/4), which is a material constant;
 *   - contact stiffness is E*dx (a chain of nodes of cross-section dx^2).
 *
 * Energies are those of the meshed half; the world doubles what it reports.
 */

import { SpatialGrid3 } from './lattice3.js';
import { BOND, ROLE } from './domain.js';
import { clamp } from '../../core/math.js';
import { TUNE3 } from '../../materials/tuning.js';

const RAMP = (pen, dC) => (pen >= 0.25 * dC ? 1 : pen / (0.25 * dC));
const CFL_TRAVEL = 0.125;

export class PDSolver3 {
  constructor(domain, opts = {}) {
    const d = this.d = domain;
    this.dim = 3;
    const n = d.n;
    this.grid = new SpatialGrid3(d.dx * 1.05);
    this.contactSet = new Int32Array(n);
    this.contactCount = 0;
    this.contactMask = new Uint8Array(n);
    this.contactTargets = new Int32Array(n);
    this.contactTargetCount = 0;
    this.near = new Int32Array(Math.max(256, Math.min(n, 4096)));
    this.time = 0;
    this.steps = 0;
    this.safety = opts.safety ?? 0.32;
    this.dt = d.dtStable * this.safety;
    this.gravity = opts.gravity ?? -9.81;
    this.friction = opts.friction ?? TUNE3.friction;

    // contact stiffness: a node stands for a column of cross-section dx^2
    this.kNode = new Float32Array(n);
    let kMax = 0, ratio = Infinity;
    for (let i = 0; i < n; i++) {
      const k = d.matTable[d.matIndex[i]].pd.E * d.dx * d.pscale[i];
      this.kNode[i] = k;
      if (k > kMax) kMax = k;
      const r = d.mass[i] / Math.max(2 * k, 1e-30);
      if (r < ratio) ratio = r;
    }
    this.kContact = kMax;
    this.dcContact = d.dx * 0.98;
    this.contactZeta = opts.contactZeta ?? 0.25;
    this.dampLin = opts.dampLin ?? 0.2;
    this.dampQuad = opts.dampQuad ?? 1;
    this.confinement = opts.confinement ?? TUNE3.confinement;
    this.compDuct = TUNE3.compDuct;

    const dtC = 0.22 * 2 * Math.sqrt(ratio);
    this.dt = Math.min(this.dt, dtC);
    this.dtBase = this.dt;
    this.dt = Math.min(this.dt, this.velocityLimitedDt());

    this.bdc = new Float32Array(d.nb);
    this.bdc.fill(this.dcContact);
    this.isoAcc = new Float64Array(n);
    this.bstretch = new Float32Array(d.nb);
    this.bse = new Float32Array(d.nb);
    this.ber = new Float32Array(d.nb);      // current length and unit vector, per bond
    this.bex = new Float32Array(d.nb); this.bey = new Float32Array(d.nb); this.bez = new Float32Array(d.nb);
    // boundary: kinetic energy the absorbing and clamped rows take out of the
    // window (the plate beyond it); exported: the kinetic energy of nodes
    // retired from the lattice (debris handed to the fragment transport,
    // slow pieces put to rest). Neither is lost by the scheme, so both belong
    // on the books, not in the closure error.
    this.energy = { plastic: 0, fracture: 0, damping: 0, contact: 0, iso: 0, boundary: 0, exported: 0 };
    this.E0 = null;
    this.brokenThisStep = 0;
    this.totalBroken = 0;
    this.maxContactForce = 0;
    this.maxProjContact = 0;
    this.computeForces();
    this.E0 = this.kinetic() + this.strainEnergy();
  }

  refreshContactSet() {
    const d = this.d;
    const flags = d.flags, damage = d.damage, alive = d.alive;
    let k = 0, targets = 0;
    for (let i = 0; i < d.n; i++) {
      this.contactMask[i] = 0;
      if (!alive[i]) continue;
      this.contactTargets[targets++] = i;
      const fl = flags[i];
      // The corridor's own outer walls are "surface" by bond count but are
      // clamped stand-ins for plate that continues; nothing ever reaches them
      // except loose debris, which initiates its own query.
      if (((fl & 1) && !(fl & 4)) || damage[i] > 0.02 || (fl & 8)) {
        this.contactSet[k++] = i;
        this.contactMask[i] = 1;
      }
    }
    this.contactCount = k;
    this.contactTargetCount = targets;
  }

  velocityLimitedDt() {
    const d = this.d;
    const vx = d.vx, vy = d.vy, vz = d.vz, alive = d.alive;
    let v2 = 0;
    for (let i = 0; i < d.n; i++) {
      if (!alive[i]) continue;
      const q = vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
      if (q > v2) v2 = q;
    }
    const v = Math.sqrt(v2);
    return v > 1 ? (CFL_TRAVEL * d.dx) / v : Infinity;
  }

  step(dt = this.dt) {
    const d = this.d, n = d.n;
    const px = d.px, py = d.py, pz = d.pz, vx = d.vx, vy = d.vy, vz = d.vz;
    const fx = d.fx, fy = d.fy, fz = d.fz, invM = d.invM, alive = d.alive;
    const half = 0.5 * dt;

    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      const a = invM[i] * half;
      vx[i] += fx[i] * a; vy[i] += fy[i] * a; vz[i] += fz[i] * a;
    }
    this.applyConstraints(dt);
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      px[i] += vx[i] * dt; py[i] += vy[i] * dt;
      let z = pz[i] + vz[i] * dt;
      // A node crossing the symmetry plane meets its own image coming the
      // other way; for identical twins that exchange is a reflection.
      if (z < 0) { z = -z; vz[i] = -vz[i]; }
      pz[i] = z;
    }

    this.computeForces(dt);

    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      const a = invM[i] * half;
      vx[i] += fx[i] * a; vy[i] += fy[i] * a; vz[i] += fz[i] * a;
    }
    this.applyConstraints(dt);

    this.time += dt;
    this.steps++;
    if (this.steps % 8 === 0) this.dt = Math.min(this.dtBase, this.velocityLimitedDt());
    if (this.steps % 4 === 0) this.updateFlowFactors();
    return dt;
  }

  applyConstraints(dt) {
    const d = this.d, n = d.n;
    const vx = d.vx, vy = d.vy, vz = d.vz, flags = d.flags, alive = d.alive, bcRate = d.bcRate, mass = d.mass;
    let eB = 0, eX = 0;
    for (let i = 0; i < n; i++) {
      if (!alive[i]) {
        const q = vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
        if (q > 0) { eX += 0.5 * mass[i] * q; vx[i] = 0; vy[i] = 0; vz[i] = 0; }
        continue;
      }
      const fl = flags[i];
      if (!(fl & 6)) continue;
      const q = vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
      if (fl & 4) { eB += 0.5 * mass[i] * q; vx[i] = 0; vy[i] = 0; vz[i] = 0; continue; }
      const k = 1 / (1 + bcRate[i] * dt);
      eB += 0.5 * mass[i] * q * (1 - k * k);
      vx[i] *= k; vy[i] *= k; vz[i] *= k;
    }
    this.energy.boundary += eB;
    this.energy.exported += eX;
  }

  updateFlowFactors() {
    const d = this.d;
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i]) continue;
      const pd = d.matTable[d.matIndex[i]].pd;
      let f = 1;
      const edot = d.srate[i];
      if (pd.jcC > 0 && edot > 1) f += pd.jcC * Math.log(edot);
      const Tstar = clamp((d.temp[i] - 293) / (pd.Tm - 293), 0, 1);
      if (Tstar > 0) f *= Math.max(0.03, 1 - Math.pow(Tstar, pd.jcM));
      d.flowMul[i] = f;
      d.srate[i] *= 0.5;
    }
  }

  computeForces(dt = this.dt) {
    const d = this.d;
    const n = d.n, nb = d.nb;
    const px = d.px, py = d.py, pz = d.pz, vx = d.vx, vy = d.vy, vz = d.vz;
    const fx = d.fx, fy = d.fy, fz = d.fz;
    const bi = d.bi, bj = d.bj, bmir = d.bmir, bk = d.bk, bref = d.bref, bsp = d.bsp;
    const bsy = d.bsy, bsf = d.bsf, bsten = d.bsten, bstate = d.bstate;
    const theta = d.theta, thetaAcc = d.thetaAcc;
    const bstretch = this.bstretch, bse = this.bse;
    const plStrain = d.plStrain;
    const bdamp = d.bdamp, bdampQ = d.bdampQ, bcrit = d.bcrit;
    const mass = d.mass, temp = d.temp, flowMul = d.flowMul, srate = d.srate;
    const virial = d.virial, damage = d.damage, nBroken = d.nBroken, nBond0 = d.nBond0;
    const flags = d.flags, alive = d.alive;
    const matIndex = d.matIndex, matTable = d.matTable;

    fx.fill(0); fy.fill(0); fz.fill(0); virial.fill(0);

    // ---- pass 1: bond geometry and local dilatation ------------------------
    // The geometry of every bond is needed twice (stretch here, force
    // direction in pass 3), and gathering node positions is the expensive
    // part of a bond loop. It is computed once and kept per bond.
    const ber = this.ber, bex = this.bex, bey = this.bey, bez = this.bez;
    thetaAcc.fill(0);
    for (let b = 0; b < nb; b++) {
      const i = bi[b], j = bj[b];
      const dx = px[j] - px[i], dy = py[j] - py[i];
      const dz = (bmir[b] ? -pz[j] : pz[j]) - pz[i];
      let r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (r < 1e-12) r = 1e-12;
      const inv = 1 / r;
      ber[b] = r; bex[b] = dx * inv; bey[b] = dy * inv; bez[b] = dz * inv;
      if (bstate[b] !== BOND.INTACT) continue;
      if (!alive[i] || !alive[j]) continue;
      const r0 = bref[b];
      const st = (r - r0) / r0;
      bstretch[b] = st;
      thetaAcc[i] += st;
      if (j !== i) thetaAcc[j] += st;
    }
    for (let i = 0; i < n; i++) theta[i] = nBond0[i] > 0 ? thetaAcc[i] / nBond0[i] : 0;

    let ePlast = 0, eFrac = 0, eDamp = 0;
    let broken = 0;
    const kNode = this.kNode, zetaC = this.contactZeta;
    const dLin = this.dampLin, dQuad = this.dampQuad, conf = this.confinement;
    const dC = this.dcContact;
    const mu = this.friction;
    const invDt = dt > 0 ? 1 / dt : 0;
    const compDuct = this.compDuct;

    // ---- pass 2: constitutive update --------------------------------------
    const isoAcc = this.isoAcc, bdc = this.bdc;
    isoAcc.fill(0);
    let uIso = 0;
    for (let b = 0; b < nb; b++) {
      if (bstate[b] !== BOND.INTACT) continue;
      const i = bi[b], j = bj[b];
      if (!alive[i] || !alive[j]) continue;
      const self = j === i;
      const r0 = bref[b];
      const s = bstretch[b];

      let sIso = 0.5 * (theta[i] + theta[j]);
      if (sIso < -1) sIso = -1;
      let sp = bsp[b];
      let se = s - sIso - sp;
      const sy = bsy[b] * 0.5 * (flowMul[i] + flowMul[j]);

      if (se > sy || se < -sy) {
        const dsp = se > sy ? se - sy : se + sy;
        sp += dsp; se = se > 0 ? sy : -sy;
        const w = Math.abs(dsp) * r0 * Math.abs(bk[b] * sy);
        const hw = 0.5 * w;
        temp[i] += hw / (mass[i] * matTable[matIndex[i]].pd.cp);
        bsp[b] = sp;
        const dpe = Math.abs(dsp) * 0.5;
        plStrain[i] += dpe;
        if (self) ePlast += hw;
        else {
          ePlast += w;
          temp[j] += hw / (mass[j] * matTable[matIndex[j]].pd.cp);
          plStrain[j] += dpe;
        }
      }

      if (s >= bsf[b] || Math.abs(sp) >= bsf[b] * compDuct) {
        bstate[b] = BOND.BROKEN;
        nBroken[i]++;
        damage[i] = nBroken[i] / (nBond0[i] || 1);
        if (damage[i] >= 0.96) flags[i] |= 8;
        if (!self) {
          nBroken[j]++;
          damage[j] = nBroken[j] / (nBond0[j] || 1);
          if (damage[j] >= 0.96) flags[j] |= 8;
        }
        const rBreak = r0 * (1 + s);
        if (rBreak < dC) bdc[b] = rBreak;
        let phiB = 0;
        if (sIso < 0) phiB = 0.5 * (conf - 1) * sIso * sIso;
        else if (sIso > bsten[b]) { const e = sIso - bsten[b]; phiB = -0.5 * e * e; }
        eFrac += (self ? 0.5 : 1) * r0 * bk[b] * (0.5 * se * se + 0.5 * sIso * sIso + phiB);
        broken++;
        continue;
      }
      if (bcrit[b] < s) bcrit[b] = s;
      bse[b] = se;

      const stn = bsten[b];
      let dphi = 0, phi = 0;
      if (sIso < 0) { dphi = (conf - 1) * sIso; phi = 0.5 * (conf - 1) * sIso * sIso; }
      else if (sIso > stn) { const e = sIso - stn; dphi = -e; phi = -0.5 * e * e; }
      const w = r0 * bk[b];
      uIso += (self ? 0.5 : 1) * w * (phi + 0.5 * sIso * sIso);
      const g = w * (sIso + dphi - se) * 0.5;
      isoAcc[i] += g / nBond0[i];
      if (!self) isoAcc[j] += g / nBond0[j];
    }
    this.energy.iso = uIso;

    // ---- pass 3: bond forces and broken-bond contact ----------------------
    for (let b = 0; b < nb; b++) {
      const i = bi[b], j = bj[b];
      if (!alive[i] || !alive[j]) continue;
      const mir = bmir[b];
      const self = j === i;
      const r = ber[b];
      const ex = bex[b], ey = bey[b], ez = bez[b];
      const dvx = vx[j] - vx[i], dvy = vy[j] - vy[i];
      const dvz = (mir ? -vz[j] : vz[j]) - vz[i];
      const vn = dvx * ex + dvy * ey + dvz * ez;

      if (bstate[b] === BOND.INTACT) {
        const r0 = bref[b];
        const sdot = Math.abs(vn) / r0;
        srate[i] += sdot;
        if (!self) srate[j] += sdot;
        const F = bk[b] * bse[b] + (isoAcc[i] + isoAcc[j]) / r0;
        let Fd = bdamp[b] * dLin * vn;
        if (vn < 0) Fd -= bdampQ[b] * dQuad * vn * vn;
        eDamp += (self ? 0.5 : 1) * Math.abs(Fd * vn) * dt;
        const Ft = F + Fd;
        fx[i] += Ft * ex; fy[i] += Ft * ey; fz[i] += Ft * ez;
        const vir = F * r * 0.5;
        virial[i] += vir;
        if (!self) {
          fx[j] -= Ft * ex; fy[j] -= Ft * ey;
          fz[j] += mir ? Ft * ez : -Ft * ez;
          virial[j] += vir;
        }
      } else {
        const dCb = bdc[b];
        if (r < dCb) {
          const meff = (mass[i] * mass[j]) / (mass[i] + mass[j]);
          const kC = (2 * kNode[i] * kNode[j]) / (kNode[i] + kNode[j]);
          const pen = dCb - r;
          let Fn = kC * pen;
          if (vn < 0) Fn += RAMP(pen, dCb) * 2 * zetaC * Math.sqrt(kC * meff) * -vn;
          fx[i] -= Fn * ex; fy[i] -= Fn * ey; fz[i] -= Fn * ez;
          let sfr = 0, vtx = 0, vty = 0, vtz = 0;
          const tx = dvx - vn * ex, ty = dvy - vn * ey, tz = dvz - vn * ez;
          const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
          if (vt > 1e-6) {
            sfr = Math.min(mu * Fn, meff * vt * invDt * 0.5) / vt;
            vtx = tx; vty = ty; vtz = tz;
            fx[i] += sfr * vtx; fy[i] += sfr * vty; fz[i] += sfr * vtz;
          }
          virial[i] -= Fn * r * 0.5;
          if (!self) {
            fx[j] += Fn * ex - sfr * vtx; fy[j] += Fn * ey - sfr * vty;
            fz[j] += mir ? -(Fn * ez - sfr * vtz) : (Fn * ez - sfr * vtz);
            virial[j] -= Fn * r * 0.5;
          }
        }
      }
    }

    // ---- non-neighbour contact --------------------------------------------
    this.refreshContactSet();
    const cs = this.contactSet, cn = this.contactCount;
    if (cn > 0 && this.contactTargetCount > 1) {
      this.grid.cell = dC * 1.02;
      this.grid.build(px, py, pz, n, this.contactTargets, this.contactTargetCount);
      const near = this.near;
      const rx = d.rx, ry = d.ry, rz = d.rz, group = d.group, mask = this.contactMask;
      const deltaCut = d.delta + d.dx * 0.5, dc2 = deltaCut * deltaCut;
      const dC2 = dC * dC;
      let maxF = 0, eCont = 0, maxP = 0;
      const role = d.role;
      for (let q = 0; q < cn; q++) {
        const i = cs[q];
        const xi = px[i], yi = py[i], zi = pz[i];
        const cnt = this.grid.query(xi, yi, zi, dC, near);
        for (let z = 0; z < cnt; z++) {
          const j = near[z];
          if (j === i || (j < i && mask[j])) continue;
          const sameGroup = group[i] === group[j];
          const dx = px[j] - xi, dy = py[j] - yi;
          const dxy2 = dx * dx + dy * dy;
          // two passes: the direct pair, then the pair across the mirror plane
          for (let pass = 0; pass < 2; pass++) {
            const zj = pass ? -pz[j] : pz[j];
            const dz = zj - zi;
            const r2 = dxy2 + dz * dz;
            if (r2 >= dC2) break;                 // the image is never nearer
            if (sameGroup) {
              const rdx = rx[j] - rx[i], rdy = ry[j] - ry[i];
              const rdz = (pass ? -rz[j] : rz[j]) - rz[i];
              if (rdx * rdx + rdy * rdy + rdz * rdz <= dc2) continue;   // a bond handles it
            }
            let r = Math.sqrt(r2);
            if (r < 1e-12) continue;
            const ex = dx / r, ey = dy / r, ez = dz / r;
            const dvx = vx[j] - vx[i], dvy = vy[j] - vy[i];
            const dvz = (pass ? -vz[j] : vz[j]) - vz[i];
            const vn = dvx * ex + dvy * ey + dvz * ez;
            const pen = dC - r;
            const meff = (mass[i] * mass[j]) / (mass[i] + mass[j]);
            const kC = (2 * kNode[i] * kNode[j]) / (kNode[i] + kNode[j]);
            let Fn = kC * pen;
            if (vn < 0) Fn += RAMP(pen, dC) * 2 * zetaC * Math.sqrt(kC * meff) * -vn;
            if (Fn > maxF) maxF = Fn;
            // contact that involves the projectile (or its debris), as opposed to two
            // armour layers resting against each other
            if (Fn > maxP && (role[i] !== ROLE.ARMOUR || role[j] !== ROLE.ARMOUR)) maxP = Fn;
            let gx = -Fn * ex, gy = -Fn * ey, gz = -Fn * ez;      // force on i
            const tx = dvx - vn * ex, ty = dvy - vn * ey, tz = dvz - vn * ez;
            const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
            if (vt > 1e-6) {
              const sfr = Math.min(mu * Fn, meff * vt * invDt * 0.5) / vt;
              gx += sfr * tx; gy += sfr * ty; gz += sfr * tz;
            }
            fx[i] += gx; fy[i] += gy; fz[i] += gz;
            fx[j] -= gx; fy[j] -= gy; fz[j] += pass ? gz : -gz;
            virial[i] -= Fn * r * 0.5; virial[j] -= Fn * r * 0.5;
            eCont += Math.abs(Fn * vn) * dt * 0.25;
          }
        }
      }
      this.energy.contact += eCont;
      this.maxContactForce = maxF;
      this.maxProjContact = maxP;
    } else { this.maxContactForce = 0; this.maxProjContact = 0; }

    const g = this.gravity, invVol = 1 / d.vol;
    for (let i = 0; i < n; i++) {
      if (!alive[i]) { fx[i] = 0; fy[i] = 0; fz[i] = 0; continue; }
      fy[i] += mass[i] * g;
      virial[i] *= invVol;
    }

    this.energy.plastic += ePlast;
    this.energy.fracture += eFrac;
    this.energy.damping += eDamp;
    this.brokenThisStep = broken;
    this.totalBroken += broken;
  }

  kineticOf(role) {
    const d = this.d;
    let e = 0;
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i]) continue;
      if (role !== undefined && d.role[i] !== role) continue;
      e += 0.5 * d.mass[i] * (d.vx[i] * d.vx[i] + d.vy[i] * d.vy[i] + d.vz[i] * d.vz[i]);
    }
    return e;
  }

  kinetic() { return this.kineticOf(undefined); }

  strainEnergy() {
    const d = this.d;
    let U = 0;
    for (let b = 0; b < d.nb; b++) {
      if (d.bstate[b] !== BOND.INTACT) continue;
      const i = d.bi[b], j = d.bj[b];
      if (!d.alive[i] || !d.alive[j]) continue;
      const dx = d.px[j] - d.px[i], dy = d.py[j] - d.py[i];
      const dz = (d.bmir[b] ? -d.pz[j] : d.pz[j]) - d.pz[i];
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const sIso = 0.5 * (d.theta[i] + d.theta[j]);
      const se = (r - d.bref[b]) / d.bref[b] - sIso - d.bsp[b];
      U += (j === i ? 0.25 : 0.5) * d.bk[b] * se * se * d.bref[b];
    }
    return U + this.energy.iso;
  }

  /**
   * Closure of the energy budget, in whole-round figures (the lattice holds
   * half the round; every term is doubled back, the drift is a ratio).
   *   drift = (KE + U + dissipated + absorbed at the window's edge
   *            + carried off by retired nodes) / E0 - 1
   */
  energyAudit() {
    const S = this.d.sym || 1, e = this.energy;
    const ke = this.kinetic();
    const U = this.strainEnergy();
    if (this.E0 === null || this.E0 <= 0) this.E0 = ke + U;
    const diss = e.plastic + e.fracture + e.damping + e.boundary + e.exported;
    const total = ke + U + diss;
    return {
      E0: this.E0 * S, kinetic: ke * S, strain: U * S,
      plastic: e.plastic * S, fracture: e.fracture * S,
      damping: e.damping * S, contactWork: e.contact * S,
      boundary: e.boundary * S, exported: e.exported * S,
      total: total * S, drift: this.E0 > 0 ? total / this.E0 - 1 : 0,
    };
  }
}

export { ROLE };
