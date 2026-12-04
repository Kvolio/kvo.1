/**
 * 3-D ENGINE: MESH PLANNING AND DOMAIN ASSEMBLY
 * =============================================
 *
 * The world orchestrates both engines; this module holds the part that is
 * specific to the 3-D lattice - how fine it is, how much plate is meshed, and
 * how the scene's solids are handed to PDDomain3.
 *
 * COST, AND WHAT IT BUYS
 * ----------------------
 * A 3-D lattice at spacing dx has 1/dx^3 nodes per unit volume and needs
 * 1/dx steps per unit time, so cost goes as dx^-4. The budgets below are sized
 * for a phone: a full-calibre shell is meshed 7-14 nodes across, a long rod
 * 4-6 across. That is coarser than the 2-D slice, which can afford 8-19. What
 * the third dimension buys is that nothing has to stand in for it: a shell is
 * a body of revolution with its real mass, a plug is held all round its
 * perimeter, a plate bends as a plate, and there are no out-of-plane
 * correction factors to calibrate.
 *
 * HOW MUCH PLATE
 * --------------
 * Only a core of plate around the shot line is meshed (`plateHalf`); beyond it
 * the plate is represented by an absorbing band and clamped outer rows on
 * every side. The lattice itself may be wider than that core when the
 * projectile is (a shaped-charge liner is a calibre across but its jet needs
 * only a narrow column of plate).
 */

import { PDDomain3 } from './pd/domain3.js';
import { PDSolver3 } from './pd/solver3.js';
import { ROLE } from './pd/domain.js';
import { bestAcross } from './pd/lattice3.js';
import { Projectile } from './projectile.js';
import { clamp, normalize } from '../core/math.js';
import { TUNE3 } from '../materials/tuning.js';

/**
 * `budget`   nodes in the meshed half
 * `across`   target nodes across a full-calibre body
 * `rod`      target nodes across a long rod or sub-calibre core (snapped to a
 *            spacing at which the lattice represents a disc well)
 */
/** 3-D resolution a device tier starts at: one step coarser than its 2-D one. */
export const TIER_QUALITY3 = { high: 'normal', balanced: 'low', fallback: 'low' };

export const QUALITY3 = {
  low: { budget: 12000, across: 7, rod: 3.91, stencil: 'm2', label: 'Low — fastest' },
  normal: { budget: 24000, across: 9, rod: 3.91, stencil: 'm2', label: 'Normal' },
  high: { budget: 48000, across: 11, rod: 5.53, stencil: 'm2', label: 'High' },
  ultra: { budget: 90000, across: 14, rod: 6.39, stencil: 'm2', label: 'Ultra — slowest' },
};

const SUBCAL = new Set(['apfsds', 'apds', 'apheds']);

/**
 * The shaped-charge liner as the 3-D lattice meshes it: already collapsed
 * onto the axis, as a solid rod with the liner's own mass. Converging a cone
 * of nodes onto a line on a lattice does not form a jet, it makes the nodes
 * collide and scatter. The formation is an imposed model either way (see
 * World.formJet); this only changes the shape it is imposed on.
 *
 * Without `dx` the rod spans the liner's axial extent (its radius sizes the
 * mesh). With the lattice spacing `dx` it is the rod the lattice is given: the
 * same volume drawn out to a radius of TUNE3.jetRadius spacings, ending at the
 * liner's front. A real jet thins as it stretches; lattice nodes cannot, so a
 * jet meshed at the fat slug's radius (four or five nodes across) stretched
 * into a sparse cloud of the same width and penetrated about 25 % less than
 * the slice's. Meshed as thin as the lattice resolves, it agrees with the
 * slice at every quality setting (MODEL.md §7b).
 */
export function heatSlug(p, dx = 0) {
  const part = p.meshParts().find((q) => q.role === 2 && /liner/.test(q.label));
  if (!part) return null;
  // the section's upper half (y >= 0), clipped
  const src = part.poly, up = [];
  const m = src.length / 2;
  let x0 = Infinity, x1 = -Infinity;
  for (let k = 0; k < m; k++) {
    const xa = src[2 * k], ya = src[2 * k + 1];
    const xb = src[(2 * k + 2) % src.length], yb = src[(2 * k + 3) % src.length];
    x0 = Math.min(x0, xa); x1 = Math.max(x1, xa);
    if (ya >= 0) up.push(xa, ya);
    if ((ya >= 0) !== (yb >= 0)) { const t = ya / (ya - yb); up.push(xa + t * (xb - xa), 0); }
  }
  // Pappus: the revolved volume is 2 pi times the half-section's first
  // moment about the axis, integral y dA = sum (xa - xb)(ya^2 + ya yb + yb^2) / 6
  let mom = 0;
  for (let k = 0, n = up.length / 2; k < n; k++) {
    const xa = up[2 * k], ya = up[2 * k + 1];
    const xb = up[(2 * k + 2) % up.length], yb = up[(2 * k + 3) % up.length];
    mom += (xa - xb) * (ya * ya + ya * yb + yb * yb) / 6;
  }
  const vol = 2 * Math.PI * Math.abs(mom);
  const len = Math.max(x1 - x0, 1e-4);
  const r = Math.sqrt(vol / (Math.PI * len));
  const slug = {
    part, r, d: 2 * r, len, vol, front: x1,
    poly: Float64Array.from([x0, -r, x1, -r, x1, r, x0, r]),
  };
  const k = TUNE3.jetRadius ?? 0;
  if (dx > 0 && k > 0 && k * dx < r) {
    const rt = k * dx, lt = vol / (Math.PI * rt * rt);
    slug.thin = { r: rt, len: lt };
    slug.poly = Float64Array.from([x1 - lt, -rt, x1, -rt, x1, rt, x1 - lt, rt]);
  }
  return slug;
}

export function meshPlan3(w) {
  const p = w.projectile;
  // the 3-D engine has its own resolution setting (a 3-D lattice costs dx^-4,
  // so a phone runs it a step coarser than the slice); tools that set only
  // `quality` get that
  const q = QUALITY3[w.settings.quality3 || w.settings.quality] || QUALITY3.normal;
  const type = p.cfg.type;
  const cal = p.cfg.caliber ?? p.geom.refDiameter;
  const pen = p.geom.penDiameter;
  const los = w.scene.losTotal;
  const chemical = p.type.family === 'chemical';
  const slender = SUBCAL.has(type) || pen < 0.6 * cal;

  let refD, across, plateHalf, snap = false;
  if (type === 'heat') {
    // the collapsed liner (heatSlug) and the hole its jet cuts
    const slug = heatSlug(p);
    refD = slug ? slug.d : cal / 6;
    across = q.rod; snap = true;
    plateHalf = Math.max(0.42 * cal, 3 * refD);
  } else if (w.isBlast()) {
    refD = cal;
    across = q.across;
    plateHalf = w.blastFootprint() + 2.0 * los + 0.3 * cal;
  } else if (slender) {
    refD = pen;
    across = q.rod; snap = true;
    plateHalf = 3.25 * refD;
  } else {
    refD = pen;
    across = q.across;
    plateHalf = 2.75 * refD;
  }
  plateHalf *= w.settings.corridorScale ?? 1;
  return {
    dim: 3, refD, across, snap, plateHalf, chemical, slender,
    dx0: refD / across, budget: q.budget, stencil: q.stencil,
  };
}

/** Largest radius of anything in the projectile that will be meshed. */
function projectileRadius(p) {
  if (p.cfg.type === 'heat') { const slug = heatSlug(p); if (slug) return slug.r; }
  let r = 0;
  for (const part of p.meshParts()) {
    if (p.cfg.type === 'heat' && !/liner/.test(part.label)) continue;
    for (let i = 1; i < part.poly.length; i += 2) r = Math.max(r, Math.abs(part.poly[i]));
  }
  return r;
}

export function assembleDomain3(w, { dx, plateHalf, length, originX, originY, dirx, diry, stencil }) {
  const p = w.projectile;
  const rProj = projectileRadius(p);
  const half = Math.max(plateHalf, rProj + 3 * dx);
  const dom = new PDDomain3({
    dx, origin: [originX, originY], dir: [dirx, diry],
    length, width: 2 * half, depth: half, seed: w.settings.seed, stencil,
  });
  dom.plateHalf = Math.min(plateHalf, dom.depth);

  let bodyId = 1;
  const heatLinerOnly = p.cfg.type === 'heat';
  const slug = heatLinerOnly ? heatSlug(p, dx) : null;
  const sub = SUBCAL.has(p.cfg.type);
  for (const part of p.meshParts()) {
    if (heatLinerOnly && (part.role !== 2 || !/liner/.test(part.label))) continue;
    const pen = part.role === 1;
    dom.addSolid({
      rev: { poly: slug && part === slug.part ? slug.poly : part.poly, x: p.x, y: p.y, ang: p.ang },
      material: part.mat,
      bodyId: bodyId++,
      bondGroup: 1000,
      role: pen ? ROLE.PENETRATOR : part.role === 3 ? ROLE.FILLER : ROLE.PROJ_AUX,
      vel: [p.vx, p.vy],
      fill: Projectile.fill3(part),
      massMul: part.massMul,
      // a formed jet stretches many times its length before it particulates;
      // bulk copper's tensile failure strain does not describe that
      failMul: slug && part === slug.part ? TUNE3.jetDuctility : pen && sub ? TUNE3.rodDuctility
        : pen && part.mat.class === 'metal' && p.type.family === 'kinetic' ? (TUNE3.shotDuctility ?? 1) : 1,
      strengthMul: part.mat.class === 'metal' || part.mat.class === 'ceramic'
        ? (pen && sub ? TUNE3.rodYield : TUNE3.shotYield) : 1,
      label: part.label,
      partRef: part,
      massTarget: true,
      // hard nose, tougher body (a graded shot steel; others ignore it)
      gradientAxis: (x, y) => p.axialFraction(x, y),
    });
  }

  let group = 1;
  // metal armour's bond failure stretch relative to TUNE3.failMetal: its own
  // calibration (TUNE3.plateDuctility), or under a squash head's contact load
  // TUNE3.blastDuctility
  const plateMul = p.cfg.type === 'hesh' ? (TUNE3.blastDuctility ?? 1) : (TUNE3.plateDuctility ?? 1);
  w.scene.activeLayers().forEach((L, idx) => {
    if (L.passed) return;        // perforated in flight (World.passThinPlate)
    const prevBonded = L.bonded && idx > 0;
    const g = prevBonded ? group : ++group;
    dom.addSolid({
      poly: L.poly, material: L.mat, bodyId: 100 + idx, bondGroup: g,
      role: ROLE.ARMOUR, layerIdx: idx, label: L.label || L.mat.name,
      limit: dom.plateHalf,
      gradientAxis: (x, y) => L.depthAt(x, y) / L.thickness,
      failMul: L.mat.class === 'metal' ? plateMul : 1,
    });
  });
  return dom;
}

/**
 * Size and build the 3-D domain for the shot about to land.
 * @returns {{dom, solver, plan, dx, length}}
 */
export function buildDomain3(w, hits) {
  const p = w.projectile;
  const plan = meshPlan3(w);
  const [dirx, diry] = normalize(p.vx, p.vy);

  let back = p.geom.length + 6 * plan.dx0;
  // the thinned jet reaches back past the round (at the finest spacing the
  // search below can choose, it is longest)
  if (p.cfg.type === 'heat') {
    const sl = heatSlug(p, plan.dx0 * 0.6);
    if (sl && sl.thin) back = Math.max(back, sl.thin.len + p.geom.length + 6 * plan.dx0);
  }
  const deepest = Math.max(
    hits[hits.length - 1].tExit,
    ...w.scene.modules.map((m) => Math.hypot(m.x - p.x, m.y - p.y) + Math.max(m.w, m.h)),
    0.05,
  );
  const originX = p.x - dirx * back;
  const originY = p.y - diry * back;
  const length = back + deepest + 0.10;

  // SPACING. Finer than the nominal when the budget allows, coarser when it
  // does not - but a slender penetrator is never meshed below four nodes
  // across (below that it is a 2x2 bar, not a rod), and a spacing is snapped
  // to one at which the lattice represents the rod's cross-section properly.
  const layers = w.scene.activeLayers();
  let thinnest = Infinity;
  for (const L of layers) if (!L.passed && L.thickness < thinnest) thinnest = L.thickness;
  const dxFloor = plan.dx0 * 0.6;
  let dxCeil = plan.snap ? plan.refD / 3.91 : plan.refD / 5;
  // a plate needs at least a node or two through it to exist at all
  if (isFinite(thinnest) && !plan.snap) dxCeil = Math.min(dxCeil, Math.max(thinnest / 2.2, plan.dx0 * 0.6));
  if (w.isBlast() && isFinite(thinnest)) dxCeil = Math.min(dxCeil, thinnest / 5);
  const snapDx = (dx) => (plan.snap ? plan.refD / bestAcross(plan.refD / dx) : dx);

  let dx = snapDx(clamp(plan.dx0, dxFloor, dxCeil));
  let plateHalf = plan.plateHalf;
  const halfFloor = Math.max(0.7 * plan.plateHalf, 2.2 * plan.refD);
  const args = () => ({ dx, plateHalf, length, originX, originY, dirx, diry, stencil: plan.stencil });
  let dom = assembleDomain3(w, args());
  let count = dom.countSites();
  const target = plan.budget * 0.85;
  for (let attempt = 0; attempt < 6; attempt++) {
    const ratio = count / target;
    let next = dx;
    if (ratio > 1.0) next = dx * Math.cbrt(ratio) * 1.01;
    else if (ratio < 0.6) next = dx * Math.cbrt(Math.max(ratio, 0.25));
    else break;
    next = snapDx(clamp(next, dxFloor, dxCeil));
    if (Math.abs(next - dx) < dx * 0.02) break;
    dx = next;
    dom = assembleDomain3(w, args());
    count = dom.countSites();
  }
  // over budget at the coarsest allowed spacing: give up plate before quality
  let guard = 0;
  while (count > plan.budget && plateHalf > halfFloor * 1.02 && guard++ < 8) {
    plateHalf = Math.max(halfFloor, plateHalf * 0.9);
    dom = assembleDomain3(w, args());
    count = dom.countSites();
  }
  plan.overBudget = count > plan.budget * 1.1;
  plan.plateHalf = plateHalf;
  plan.width = 2 * plateHalf;
  dom.build();
  dom.applyLateralBC((x, y) => !!w.scene.isSolid(x, y), dom.plateHalf);
  const solver = new PDSolver3(dom, { safety: w.settings.safety3 ?? 0.45, dampQuad: TUNE3.dampQuad, dampLin: TUNE3.dampLin });
  return { dom, solver, plan, dx, length };
}
