/**
 * Headless physics regression checks.
 *
 *   node tools/checks.mjs
 *
 * These are behavioural assertions, not numerical ones: they assert that the
 * model still *discriminates* the way terminal ballistics does — thicker plate
 * defeats what thinner plate does not, obliquity helps the armour, a long rod
 * needs velocity — rather than pinning exact depths, which would break on any
 * legitimate model improvement.
 *
 * Exit code 1 on failure, so CI refuses to publish a broken solver.
 */

import { World } from '../src/sim/world.js';
import { Scene, makeLayer, makeModule } from '../src/sim/scene.js';
import { makeProjectileConfig } from '../src/sim/projectileTypes.js';
import { PROJECTILE_TYPES, TYPE_ORDER } from '../src/sim/projectileTypes.js';
import { PRESETS, PRESET_ORDER } from '../src/ui/presets.js';
import { AMMO, AMMO_ORDER, AMMO_GROUPS, ammoGroupKey, ammoLabel } from '../src/ui/ammo.js';
import { sandwichFlyerVelocity } from '../src/sim/era.js';
import { lanzOdermatt, lanzOdermattFamily, deMarreThickness } from '../src/sim/analytics.js';
import { FragmentSystem, clipLine, perforate } from '../src/sim/fragments.js';
import { MATERIALS, ARMOUR_KEYS, PENETRATOR_KEYS, GROUPS, sampleGradient, describeMaterial,
  getMaterial, keysFor } from '../src/materials/database.js';
import { BOND, ROLE } from '../src/sim/pd/domain.js';
import { flightBody, strikingConditions } from '../src/sim/exterior.js';
import { Projectile } from '../src/sim/projectile.js';
import { partAt } from '../src/sim/modules.js';
import { PRESET_GROUP_OF } from '../src/ui/presets.js';
import { nameCalibre } from '../src/ui/ammo.js';

let failures = 0;
const pass = (m) => console.log(`  ok    ${m}`);
const fail = (m) => { console.log(`  FAIL  ${m}`); failures++; };
function check(cond, m) { (cond ? pass : fail)(m); return cond; }

// maxFrames used to be 3000, which was ample when the resolved window was cut
// off at 600 us. Now that runs end on the physics, the cap became the new
// truncation: an 88 mm APCBC against 70 mm at 60 deg was being scored at
// frame 3000 while still moving. Runs exit the loop as soon as they are done,
// so a generous cap costs time only where it is actually needed.
function run({ type, proj = {}, layers, modules = [], quality = 'low', maxFrames = 9000, engine = '2d' }) {
  const w = new World();
  w.setEngine(engine);
  w.settings.deterministic = true;
  w.settings.quality = quality;
  w.settings.recordFrames = false;
  const sc = new Scene();
  sc.setLayers(layers.map((l) => makeLayer(l)));
  if (modules.length) sc.setModules(modules.map((m) => makeModule(m)));
  w.setScene(sc);
  w.setProjectile(makeProjectileConfig(type, proj));
  w.fire();
  let f = 0;
  while (w.state !== 'done' && f < maxFrames) { w.update(1 / 60); f++; }
  return { w, stats: w.stats, verdict: w.verdict(), frames: f };
}

/** Mesh the scene and stop: enough to ask questions about the lattice. */
function meshOnly({ type, proj = {}, layers, quality = 'normal' }) {
  const w = new World();
  w.settings.deterministic = true;
  w.settings.quality = quality;
  w.settings.recordFrames = false;
  w.settings.deterministic = true;
  const sc = new Scene();
  sc.setLayers(layers.map((l) => makeLayer(l)));
  w.setScene(sc);
  w.setProjectile(makeProjectileConfig(type, proj));
  w.fire();
  let f = 0;
  while (!w.domain && f < 900) { w.update(1 / 60); f++; }
  return w;
}

console.log('\n== every projectile type meshes and runs ==');
for (const t of TYPE_ORDER) {
  const standoff = PROJECTILE_TYPES[t].sabot ? 2.2 : 0.6;
  try {
    const r = run({ type: t, proj: { standoff }, layers: [{ material: 'rha', thickness: 0.05 }] });
    check(r.w.state === 'done' && r.w.domain && r.w.domain.n > 200 && Number.isFinite(r.stats.maxDepth),
      `${t}: meshed ${r.w.domain ? r.w.domain.n : 0} nodes, depth ${(r.stats.maxDepth * 1000).toFixed(0)} mm`);
  } catch (e) {
    fail(`${t}: threw — ${e.message}`);
  }
}

console.log('\n== every preset loads and meshes ==');
for (const key of PRESET_ORDER) {
  const p = PRESETS[key];
  try {
    const w = new World();
    w.settings.deterministic = true;
    w.settings.quality = 'low';
    w.settings.recordFrames = false;
    w.setScene(Scene.fromJSON(p.scene));
    w.setProjectile(makeProjectileConfig(p.projectile.type, p.projectile));
    w.fire();
    let f = 0;
    while (w.state === 'flight' && f < 4000) { w.update(1 / 60); f++; }
    check(!!w.domain && w.domain.n > 100, `${key}: ${w.domain ? w.domain.n : 0} nodes`);
  } catch (e) {
    fail(`${key}: threw — ${e.message}`);
  }
}

console.log('\n== the Soviet laminate presets ==');
{
  // The T-series glacis presets are the only ones with a soft filler between
  // steel, so they are the only ones that exercise a low-impedance layer in
  // the middle of the stack. Assert the geometry the published figures give,
  // not a penetration number - the layout is a claim about the plate, the
  // penetration is a claim about the model.
  const los = (key) => PRESETS[key].scene.layers.reduce(
    (s, l) => s + l.thickness / Math.cos(((l.slope || 0) * Math.PI) / 180), 0);
  const normal = (key) => PRESETS[key].scene.layers.reduce((s, l) => s + l.thickness, 0);

  check(Math.abs(normal('t72-ural-ufp') - 0.205) < 1e-6,
    `T-72 Ural glacis is 80 + 105 + 20 mm = ${(normal('t72-ural-ufp') * 1000).toFixed(0)} mm of plate`);
  check(Math.abs(los('t72-ural-ufp') - 0.547) < 0.005,
    `and ${(los('t72-ural-ufp') * 1000).toFixed(0)} mm along the line of sight at 68 deg`);
  check(PRESETS['t72-ural-ufp'].scene.layers.some((l) => l.material === 'textolite'),
    'its middle layer is textolite, not more steel');
  check(PRESETS['t90a-ufp'].scene.layers.some((l) => l.kind === 'era'),
    'the T-90A preset carries a reactive cassette');

  // and all four must actually survive a shot, not just parse
  for (const key of ['t55-ufp', 't72-ural-ufp', 't72b-ufp', 't90a-ufp']) {
    const w = new World();
    w.settings.deterministic = true;
    w.settings.quality = 'low';
    w.settings.recordFrames = false;
    w.setScene(Scene.fromJSON(PRESETS[key].scene));
    w.setProjectile(makeProjectileConfig(PRESETS[key].projectile.type, PRESETS[key].projectile));
    w.fire();
    let f = 0;
    while (w.state !== 'done' && f < 3000) { w.update(1 / 60); f++; }
    check(Number.isFinite(w.stats.maxDepth) && Number.isFinite(w.stats.residualVelocity)
      && w.stats.residualVelocity >= 0,
      `${key}: runs to completion (${(w.stats.maxDepth * 1000).toFixed(0)} mm, `
      + `residual ${w.stats.residualVelocity.toFixed(0)} m/s)`);
  }
}

console.log('\n== the historic ammunition catalogue ==');
{
  check(AMMO_ORDER.length === Object.keys(AMMO).length,
    `every round is in the ordering (${AMMO_ORDER.length} rounds)`);
  // grouped by era (then experimental, then naval); within a group, dated
  // entries oldest first and undated ones after them
  let ordered = true;
  for (let i = 1; i < AMMO_ORDER.length; i++) {
    const a = AMMO_ORDER[i - 1], b = AMMO_ORDER[i];
    const ga = AMMO_GROUPS.findIndex(([k]) => k === ammoGroupKey(a)), gb = AMMO_GROUPS.findIndex(([k]) => k === ammoGroupKey(b));
    if (gb < ga) ordered = false;
    if (ga === gb && (AMMO[b].year ?? Infinity) < (AMMO[a].year ?? Infinity)) ordered = false;
  }
  check(ordered, 'grouped by era, then experimental and naval; dated entries oldest first within a group');

  // Every entry must name a real projectile type and describe itself.
  let wellFormed = 0;
  for (const key of AMMO_ORDER) {
    const a = AMMO[key];
    const ok = !!PROJECTILE_TYPES[a.type] && typeof a.name === 'string' && a.name.length > 0
      && typeof a.vehicle === 'string' && a.vehicle.length > 0
      && (a.year === undefined || Number.isFinite(a.year))
      && AMMO_GROUPS.some(([k]) => k === ammoGroupKey(key))
      && a.cfg && Number.isFinite(a.cfg.velocity)
      && a.cfg.velocity > 0 && Number.isFinite(a.cfg.caliber) && a.cfg.caliber > 0
      && ammoLabel(key).includes(a.name);
    if (ok) wellFormed++; else fail(`${key}: malformed entry`);
  }
  check(wellFormed === AMMO_ORDER.length, `all ${wellFormed} entries are well formed`);

  // and every one of them must mesh and fire without throwing. This is the
  // check that catches a mass/geometry combination the mesher cannot resolve,
  // which is the realistic failure mode for a hand-written catalogue.
  let fired = 0;
  for (const key of AMMO_ORDER) {
    const a = AMMO[key];
    try {
      const r = run({ type: a.type, proj: a.cfg, layers: [{ material: 'rha', thickness: 0.10 }] });
      const ok = r.w.state === 'done' && r.w.domain && r.w.domain.n > 200
        && Number.isFinite(r.stats.maxDepth) && r.stats.maxDepth >= 0
        && Number.isFinite(r.stats.residualVelocity) && r.stats.residualVelocity >= 0;
      if (ok) fired++; else fail(`${key}: ran but produced unusable stats`);
    } catch (e) {
      fail(`${key}: threw — ${e.message}`);
    }
  }
  check(fired === AMMO_ORDER.length,
    `all ${fired} rounds mesh and fire at 100 mm RHA`);

  // The catalogue exists to show the problem getting harder. A 1939 2-pdr and
  // a 2003 M829A3 must not land in the same place.
  const old = run({ type: AMMO['qf2pdr-ap'].type, proj: AMMO['qf2pdr-ap'].cfg,
    layers: [{ material: 'rha', thickness: 0.10 }] });
  const modern = run({ type: AMMO['m829a3'].type, proj: AMMO['m829a3'].cfg,
    layers: [{ material: 'rha', thickness: 0.10 }] });
  // Both perforate 100 mm, so depth is clipped to 100 mm for both and cannot
  // separate them. Residual velocity is what still carries the difference.
  check(modern.stats.residualVelocity > old.stats.residualVelocity * 3,
    `1939 vs 2003 through the same 100 mm plate: `
    + `2-pdr exits at ${old.stats.residualVelocity.toFixed(0)} m/s, `
    + `M829A3 at ${modern.stats.residualVelocity.toFixed(0)} m/s`);
}

console.log('\n== a long rod is meshed at the geometry it is given ==');
{
  // THE BUG THIS GUARDS
  // The builder used to match the quoted mass by stretching the rod. Catalogue
  // masses include the sabot, the match excluded it, so the sabot's share
  // became extra rod: simulated L/D was off by -34 % to +170 %, a 360 mm
  // steel rod was meshed 971 mm long, and penetration followed the length.
  let worst = 0, worstKey = '';
  for (const key of AMMO_ORDER) {
    const a = AMMO[key];
    if (a.type !== 'apfsds' || !(a.cfg.rodLd > 0)) continue;
    const w = new World();
    const sc = new Scene(); sc.setLayers([makeLayer({ material: 'rha', thickness: 0.1 })]);
    w.setScene(sc);
    w.setProjectile(makeProjectileConfig(a.type, a.cfg));
    const d = w.projectile.describe();
    const err = Math.abs(d.length / d.penDiameter / a.cfg.rodLd - 1);
    if (err > worst) { worst = err; worstKey = key; }
  }
  check(worst < 0.01,
    `every catalogue rod is meshed at its specified L/D (worst ${(worst * 100).toFixed(1)} %`
    + `${worstKey ? `, ${worstKey}` : ''})`);
  // and a round with no explicit L/D still honours its mass target
  const def = new World();
  const sc = new Scene(); sc.setLayers([makeLayer({ material: 'rha', thickness: 0.1 })]);
  def.setScene(sc);
  def.setProjectile(makeProjectileConfig('apcbc', { mass: 9.0 }));
  check(Math.abs(def.projectile.massNoSabot / 9.0 - 1) < 0.02,
    `a full-calibre shot still meets its mass target (${def.projectile.massNoSabot.toFixed(2)} kg for 9.00)`);
}

console.log('\n== curved plates ==');
{
  // geometry: radial depth runs 0 -> T, and the local face angle off-centre
  // is exactly the arc angle, asin(y / R)
  const cs = new Scene();
  cs.setLayers([{ material: 'cast', thickness: 0.10, shape: 'convex', radius: 0.9, height: 1.3 }]);
  const C = cs.layers[0];
  check(Math.abs(C.depthAt(C.frontX, 0)) < 1e-9 && Math.abs(C.depthAt(C.frontX + 0.1, 0) - 0.1) < 1e-9,
    'a convex plate measures depth radially: 0 on the front face, T on the back');
  cs.aimAt(-2, 0.30, 1, 0);
  // high on a convex face the surface leans back: a positive slope
  const want = Math.asin(0.3 / 0.9) * 180 / Math.PI;
  check(Math.abs(C.shotSlope - want) < 0.05,
    `a shot 300 mm high on R 0.9 m meets a ${Math.abs(C.shotSlope).toFixed(2)} deg face `
    + `(asin(0.3/0.9) = ${Math.abs(want).toFixed(2)})`);
  const ks = new Scene();
  ks.setLayers([{ material: 'rha', thickness: 0.05, shape: 'concave', radius: 1.0, height: 1.0 }]);
  ks.aimAt(-2, 0.30, 1, 0);
  check(ks.layers[0].shotSlope * C.shotSlope < 0, 'a concave plate leans the opposite way to a convex one');

  // a flat layer's depth function is exactly the plane expression it replaced
  const fs = new Scene();
  fs.setLayers([{ material: 'rha', thickness: 0.08, slope: 30 }]);
  const F = fs.layers[0];
  const px = 0.05, py = 0.02;
  check(F.depthAt(px, py) === (px - F.frontX) * F.normal[0] + py * F.normal[1],
    'a flat plate is measured exactly as before curved plates existed');

  // physics: off-centre on a convex plate costs the round more than dead centre
  const shotAt = (aimY) => run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6, aimY },
    layers: [{ material: 'cast', thickness: 0.08, shape: 'convex', radius: 0.9, height: 2.4 }],
    maxFrames: 14000 });
  const c0 = shotAt(0), c30 = shotAt(0.45);
  check([c0, c30].every((r) => Number.isFinite(r.stats.residualVelocity) && r.w.domain.n > 200),
    `curved plates mesh and run (${c0.w.domain.n} / ${c30.w.domain.n} nodes)`);
  check(c30.stats.residualVelocity < c0.stats.residualVelocity - 50,
    `meeting the curve at 30 deg costs the round more than dead centre `
    + `(${c30.stats.residualVelocity.toFixed(0)} vs ${c0.stats.residualVelocity.toFixed(0)} m/s)`);

  // save / load keeps both the curve and an ERA cassette intact
  const rs = Scene.fromJSON({ layers: [
    { kind: 'era', label: 'K1', slope: 60, frontThickness: 0.003, chargeThickness: 0.006, backThickness: 0.003 },
    { material: 'cast', thickness: 0.1, shape: 'convex', radius: 0.9 },
  ] });
  const back = Scene.fromJSON(JSON.parse(JSON.stringify(rs.toJSON())));
  check(back.layers.filter((l) => l.eraPart === 'charge').length === 1
    && back.layers.find((l) => l.eraPart === 'charge').material === 'era4s20',
    'an ERA cassette survives export and re-import as a cassette (it used to come back inert)');
  check(back.layers.some((l) => l.shape === 'convex' && l.radius === 0.9),
    'a curved plate survives export and re-import');
}

console.log('\n== Lanz-Odermatt reference ==');
{
  // Hand check against the published equation, and the unit choice: only
  // kg/m3 with km/s gives a sensible v_min (~0.97 km/s, tungsten vs 260 BHN).
  const h = lanzOdermatt({ family: 'tungsten', Lw: 0.66, D: 0.022, rhoP: 17600, rhoT: 7850,
    bhnT: 260, v: 1650 });
  check(Math.abs(h.los / 0.66 - 0.904) < 0.005,
    `tungsten L/D 30 at 1650 m/s into 260 BHN: P/L ${(h.los / 0.66).toFixed(3)} (hand-computed 0.904)`);
  check(Math.abs(h.vmin - 972) < 10 && h.valid,
    `v_min ${h.vmin.toFixed(0)} m/s confirms density in kg/m3 and velocity in km/s`);
  // obliquity: m < 0, so line-of-sight perforation grows and normal shrinks
  const o = lanzOdermatt({ family: 'tungsten', Lw: 0.66, D: 0.022, rhoP: 17600, rhoT: 7850,
    bhnT: 260, v: 1650, obliquity: Math.PI / 3 });
  check(o.los > h.los && o.normal < h.los,
    `at 60 deg the LOS limit grows (${(o.los * 1000).toFixed(0)} mm) and the normal shrinks `
    + `(${(o.normal * 1000).toFixed(0)} mm)`);
  check(lanzOdermattFamily(getMaterial('du')) === 'du'
    && lanzOdermattFamily(getMaterial('wha')) === 'tungsten'
    && lanzOdermattFamily(getMaterial('diamond')) === null,
    'core materials map to their fitted family, and unfitted ones to none');
}

console.log('\n== explosive reactive armour ==');
{
  const cassette = (slope, explosive) => ({
    kind: 'era', label: 'ERA', plate: 'hha', slope, height: 0.7,
    frontThickness: 0.003, chargeThickness: 0.006, backThickness: 0.003, explosive,
  });
  const main = (slope) => ({ material: 'rha', thickness: 0.09, gap: 0.10, slope, height: 1.0 });

  // the Gurney split must balance momentum for an asymmetric cassette,
  // otherwise the detonation pushes the whole cassette downrange
  const sym = sandwichFlyerVelocity(15.6, 15.6, 10.2, 2400, 0.45);
  const asym = sandwichFlyerVelocity(78, 15.6, 10.2, 2400, 0.45);
  check(Math.abs(sym.front - sym.back) < 1e-9, `symmetric cassette throws both plates alike (${sym.front.toFixed(0)} m/s)`);
  check(Math.abs(78 * asym.front - 15.6 * asym.back) < 1e-6 && asym.front < asym.back,
    `asymmetric cassette conserves momentum and the heavy plate is slower `
    + `(${asym.front.toFixed(0)} vs ${asym.back.toFixed(0)} m/s)`);
  check(sym.front > 300 && sym.front < 1200,
    `light-ERA flyer velocity is in the published band (${sym.front.toFixed(0)} m/s)`);

  // a shaped charge must set it off, and the charge must be wholly consumed
  const hot = run({ type: 'heat', proj: { standoff: 0.6 },
    layers: [cassette(60), main(60)] });
  const c = hot.w.cassettes[0];
  check(hot.w.cassettes.length === 1, `cassette is found in the meshed domain (${c.columns.length} charge slices)`);
  check(c.initiated, 'a shaped-charge jet initiates the cassette');
  // The charge must be entirely REACTED. It is no longer deleted - detonation
  // products keep their mass, because annihilating them handed the threat
  // ~16 kg/m2 of free path at the exact moment the cassette should start
  // helping (see era.js). So the test is that nothing unreacted is left, not
  // that nothing is left: every column has fired, and every surviving charge
  // node is flagged as products (16) with no strength rather than sitting
  // there as intact explosive.
  const dHot = hot.w.domain;
  check(c.firedColumns === c.columns.length,
    `every charge slice reacted (${c.firedColumns}/${c.columns.length})`);
  let unreacted = 0, products = 0;
  for (const col of c.columns) {
    for (const i of col.charge) {
      if (!dHot.alive[i]) continue;
      if (dHot.flags[i] & 16) products++; else unreacted++;
    }
  }
  check(unreacted === 0,
    `no unreacted explosive is left once it functions `
    + `(${unreacted} intact, ${products} as products)`);
  // and the products must have no strength left
  let bonded = 0;
  for (let b = 0; b < dHot.nb; b++) {
    if (dHot.bstate[b] !== BOND.INTACT) continue;
    if ((dHot.flags[dHot.bi[b]] & 16) || (dHot.flags[dHot.bj[b]] & 16)) bonded++;
  }
  check(bonded === 0, `detonation products carry no strength (${bonded} intact bonds on them)`);

  // THE ARTEFACT THIS GUARDS
  // Deleting the charge on detonation removed ~16 kg/m2 of areal mass from the
  // threat's path - against 23.5 kg/m2 for a 3 mm HHA flyer plate, so very
  // nearly a whole plate, handed over for free at the exact moment the
  // cassette was supposed to start helping. Measured, it was the same size as
  // the entire effect under test. Products must therefore keep their mass.
  {
    const w2 = new World();
    w2.settings.deterministic = true; w2.settings.quality = 'low'; w2.settings.recordFrames = false;
    const sc2 = new Scene();
    sc2.setLayers([cassette(60), main(60)].map((l) => makeLayer(l)));
    w2.setScene(sc2);
    w2.setProjectile(makeProjectileConfig('heat', { standoff: 0.6 }));
    w2.fire();
    const chargeMass = () => {
      const c2 = w2.cassettes[0]; let m = 0;
      if (!c2) return 0;
      for (const col of c2.columns) for (const i of col.charge) if (w2.domain.alive[i]) m += w2.domain.mass[i];
      return m;
    };
    let f2 = 0, before = 0, after = -1;
    while (w2.state !== 'done' && f2 < 3000) {
      const c2 = w2.cassettes[0];
      const wasInit = c2 && c2.initiated;
      if (c2 && !wasInit) before = chargeMass();
      w2.update(1 / 60); f2++;
      const c3 = w2.cassettes[0];
      if (after < 0 && c3 && c3.initiated && c3.firedColumns >= c3.columns.length) after = chargeMass();
    }
    check(before > 0 && after > before * 0.9,
      `detonation converts the charge, it does not annihilate it `
      + `(${(before * 1000).toFixed(0)} g before, ${(after * 1000).toFixed(0)} g of products after)`);
  }
  check(c.vFront > 0 && c.drivenMass > 0,
    `plate is actually driven (${(c.drivenMass * 1000).toFixed(0)} g at ${c.vFront.toFixed(0)} m/s)`);

  // nothing may still join the two plates once the charge between them has
  // gone: the horizon is wider than the charge is thick, so the plates are
  // bonded straight through it and the detonation was trying to throw two
  // plates that were still stitched together
  {
    const d = hot.w.domain;
    const ls = hot.w.scene.activeLayers();
    const fi = ls.findIndex((L) => L.eraPart === 'front');
    const bi2 = ls.findIndex((L) => L.eraPart === 'back');
    let spanning = 0;
    for (let b = 0; b < d.nb; b++) {
      if (d.bstate[b] !== BOND.INTACT) continue;
      const a = d.layer[d.bi[b]], z = d.layer[d.bj[b]];
      if ((a === fi && z === bi2) || (a === bi2 && z === fi)) spanning++;
    }
    check(spanning === 0,
      `no bond still spans the consumed charge after the cassette functions (${spanning})`);
  }

  // INITIATION MUST DISCRIMINATE BY BOTH INTENSITY AND EXTENT.
  // A rifle bullet drives a narrow plug of filler very fast; a full-calibre AP
  // shot drives a much wider region more slowly. An insensitive filler must
  // shrug off the first and function on the second, and a velocity- or
  // pressure-only test cannot express that.
  const cold = run({ type: 'ap', proj: { caliber: 0.0076, mass: 0.012, velocity: 700, standoff: 0.4 },
    layers: [cassette(0), main(0)], maxFrames: 1800 });
  check(!cold.w.cassettes[0].initiated,
    `a rifle-calibre strike does not initiate an insensitive filler (${cold.verdict.headline})`);
  const mg = run({ type: 'ap', proj: { caliber: 0.0145, mass: 0.064, velocity: 1000, standoff: 0.35 },
    layers: [cassette(0), main(0)], maxFrames: 1800 });
  check(!mg.w.cassettes[0].initiated, 'a 14.5 mm AP strike does not initiate it either');
  const shot = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
    layers: [cassette(0), main(0)], maxFrames: 1800 });
  check(shot.w.cassettes[0].initiated,
    'a full-calibre AP shot DOES initiate it (narrow-and-fast must not be the only path)');

  // an inert filler must not produce a functioning cassette at all, or the
  // control below is worthless
  const inertOnly = run({ type: 'heat', proj: { standoff: 0.6 },
    layers: [cassette(0, 'rubber'), main(0)] });
  check(inertOnly.w.cassettes.length === 0,
    `an inert filler registers no cassette and cannot detonate (${inertOnly.w.cassettes.length})`);

  // A thin layer must get enough nodes through it to behave as a plate, and
  // the run must SAY SO when it cannot. This is the defect that made a live
  // cassette come out worse than an inert one: 3 mm plates were being meshed
  // at 0.7 nodes through thickness and could only be pushed aside.
  const heavy = {
    kind: 'era', label: 'Heavy ERA', plate: 'hha', slope: 60, height: 0.9,
    frontThickness: 0.015, chargeThickness: 0.010, backThickness: 0.005,
  };
  const hv = meshOnly({ type: 'heat', proj: { standoff: 0.6 },
    layers: [heavy, { material: 'rha', thickness: 0.15, gap: 0.08, slope: 60, height: 1.2 }] });
  check(hv.meshInfo.throughThickness[0] >= 3,
    `a heavy cassette's front plate is resolved as a plate `
    + `(${hv.meshInfo.throughThickness[0].toFixed(1)} nodes through 15 mm)`);
  const lightRes = meshOnly({ type: 'heat', proj: { standoff: 0.6 },
    layers: [cassette(60), main(60)] });
  check(lightRes.meshInfo.minNodesThroughLayer >= 2 || lightRes.log.has('under-resolved'),
    `an under-resolved layer is reported rather than quietly simulated `
    + `(${lightRes.meshInfo.minNodesThroughLayer.toFixed(1)} nodes through the thinnest layer)`);

  // THE POINT OF THE WHOLE THING: a live cassette must destroy more of the
  // penetrator than an inert one of identical geometry and mass. Measured on
  // surviving penetrator mass rather than residual velocity - a functioning
  // cassette chews up the slow tail of a jet and leaves the fast tip, so it
  // can RAISE residual velocity while doing more damage.
  const survivors = (r) => {
    const d = r.w.domain;
    let m = 0;
    for (let i = 0; i < d.n; i++) if (d.alive[i] && d.role[i] === 1) m += d.mass[i];
    return m;
  };
  const liveL = run({ type: 'heat', proj: { standoff: 0.6 }, quality: 'normal',
    layers: [cassette(60, 'era4s20'), { material: 'rha', thickness: 0.15, gap: 0.09, slope: 60, height: 1.2 }] });
  const inertL = run({ type: 'heat', proj: { standoff: 0.6 }, quality: 'normal',
    layers: [cassette(60, 'rubber'), { material: 'rha', thickness: 0.15, gap: 0.09, slope: 60, height: 1.2 }] });
  const ml = survivors(liveL), mi = survivors(inertL);
  // NOT an assertion, a record. Once the runs were made reproducible the
  // comparison came out MIXED across geometry - a light cassette at 60 deg
  // leaves more jet alive than an inert one of the same mass, at 30 deg less;
  // a heavy cassette at 60 deg clearly better, at 30 deg identical. Earlier
  // versions of this file asserted a direction, and it passed or failed
  // depending on wall-clock timing rather than on physics. The honest position
  // is that this model does not yet reproduce the net benefit of ERA reliably;
  // see MODEL.md 5.1a. Only the mechanism is checked above, and that is solid.
  check(Number.isFinite(ml) && Number.isFinite(mi) && ml > 0 && mi > 0,
    `live-vs-inert comparison produces finite masses `
    + `(${(ml * 1000).toFixed(0)} g live vs ${(mi * 1000).toFixed(0)} g inert; direction is NOT asserted)`);

  // NOT asserted: that a HEAVY cassette beats an inert one against a shaped
  // charge. It does not yet - the momentum-balanced Gurney split leaves its
  // thick front plate too slow to pay for the filler the detonation removes.
  // See MODEL.md 5.1a. Pinning an expectation that is currently false would be
  // worse than pinning none.
}

console.log('\n== a round does not gain speed in free flight ==');
{
  // The reported velocity is an average, and an average over a set that
  // changes as the round erodes will tick upward even though nothing is
  // accelerating. Quoting the core of a capped shot on its own was the worst
  // of it: the core exchanges momentum with its cap through elastic waves and
  // was measured swinging 877 -> 874 -> 876 m/s while the assembly decelerated
  // smoothly, so a round crossing a stand-off gap looked like it was speeding
  // up. Between plates, with nothing in contact, the figure must not rise.
  const w = new World();
  w.settings.deterministic = true;
  w.settings.quality = 'normal';
  w.settings.recordFrames = false;
  const sc = new Scene();
  sc.setLayers([
    makeLayer({ material: 'rha', thickness: 0.030, height: 1.0 }),
    makeLayer({ material: 'rha', thickness: 0.045, gap: 0.30, height: 1.0 }),
    makeLayer({ material: 'rha', thickness: 0.060, gap: 0.30, height: 1.0 }),
  ]);
  w.setScene(sc);
  w.setProjectile(makeProjectileConfig('apcbc', { velocity: 900, standoff: 0.8 }));
  w.fire();
  let f = 0;
  while (!w.domain && f < 900) { w.update(1 / 60); f++; }
  let prev = null, worstRise = 0, quiet = 0;
  while (w.state !== 'done' && f < 3000) {
    w.update(1 / 60); f++;
    if (f % 10) continue;
    const v = w.stats.residualVelocity;
    if (v <= 1) continue;
    const still = w.solver.maxContactForce === 0 && w.solver.brokenThisStep === 0;
    if (still && prev !== null) { quiet++; if (v - prev > worstRise) worstRise = v - prev; }
    prev = v;
  }
  check(quiet > 0, `the round spends time in free flight between the plates (${quiet} samples)`);
  check(worstRise < 0.05,
    `reported velocity does not rise while nothing is touching the round `
    + `(worst +${worstRise.toFixed(3)} m/s)`);
}

console.log('\n== armour materials ==');
for (const k of ARMOUR_KEYS) {
  const m = MATERIALS[k];
  if (!check(!!m, `${k}: present in the database`)) continue;
  const bad = ['rho', 'E', 'Y', 'UTS', 'epsF', 'G0', 'Tm', 'cp']
    .filter((f) => !Number.isFinite(m[f]) || m[f] <= 0);
  check(bad.length === 0, `${k}: physical constants are finite and positive${bad.length ? ` (bad: ${bad})` : ''}`);
}
{
  // the dense metals are new as armour; they must mesh and run, and their
  // areal mass must come out where the density says it should
  for (const k of ['wha', 'du', 'tantalum', 'maraging', 'tib2', 'ti64']) {
    const r = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
      layers: [{ material: k, thickness: 0.06, height: 1.0 }] });
    const finite = Number.isFinite(r.stats.maxDepth) && Number.isFinite(r.stats.armourDefeated);
    check(finite && r.w.domain.n > 200,
      `${k}: meshes and runs (${r.w.domain.n} nodes, ${(r.stats.armourDefeated * 1000).toFixed(0)} mm defeated)`);
  }
  // and a dense metal must beat steel of the SAME THICKNESS while costing more
  // mass to do it - the whole trade the material list exists to show
  const w1 = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
    layers: [{ material: 'wha', thickness: 0.09, height: 1.0 }] });
  const s1 = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
    layers: [{ material: 'rha', thickness: 0.09, height: 1.0 }] });
  check(w1.stats.maxDepth <= s1.stats.maxDepth,
    `tungsten alloy resists better than RHA at equal thickness `
    + `(${(w1.stats.maxDepth * 1000).toFixed(0)} vs ${(s1.stats.maxDepth * 1000).toFixed(0)} mm)`);
  check(MATERIALS.wha.rho > 2 * MATERIALS.rha.rho,
    `and costs the mass to do it (${MATERIALS.wha.rho} vs ${MATERIALS.rha.rho} kg/m3)`);

  // Textolite is the opposite trade and must behave like it: a soft laminate
  // filler, far worse than steel per millimetre. If it ever tests as
  // *stronger* than RHA at equal thickness the constants have been mistyped,
  // and the T-72 glacis preset built on it becomes nonsense.
  //
  // Note on how this is measured: depth saturates once a round exits and
  // keeps flying, so at 100 mm both materials report the same number and a
  // depth comparison there proves nothing. Use residual velocity where both
  // perforate, and thickness where only one does.
  const tx = MATERIALS.textolite;
  check(tx && tx.rho < MATERIALS.rha.rho * 0.25,
    `textolite is a light filler (${tx.rho} vs ${MATERIALS.rha.rho} kg/m3 for RHA)`);
  check(tx && tx.UTS < MATERIALS.rha.UTS * 0.15,
    `and a weak one (${(tx.UTS / 1e6).toFixed(0)} vs ${(MATERIALS.rha.UTS / 1e6).toFixed(0)} MPa)`);
  const txThin = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
    layers: [{ material: 'textolite', thickness: 0.10, height: 1.0 }] });
  const rhaThin = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
    layers: [{ material: 'rha', thickness: 0.10, height: 1.0 }] });
  check(txThin.w.domain.n > 200 && Number.isFinite(txThin.stats.maxDepth),
    `textolite meshes and runs (${txThin.w.domain.n} nodes)`);
  check(txThin.stats.residualVelocity > rhaThin.stats.residualVelocity * 1.5,
    `100 mm of textolite costs the round far less speed than 100 mm of steel `
    + `(exits at ${txThin.stats.residualVelocity.toFixed(0)} vs `
    + `${rhaThin.stats.residualVelocity.toFixed(0)} m/s)`);
  const txThick = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
    layers: [{ material: 'textolite', thickness: 0.20, height: 1.0 }] });
  const rhaThick = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
    layers: [{ material: 'rha', thickness: 0.20, height: 1.0 }] });
  check(txThick.stats.perforated && !rhaThick.stats.perforated,
    '200 mm of textolite is perforated by the shot that 200 mm of steel stops');
}

console.log('\n== the material library ==');
{
  const dupes = ARMOUR_KEYS.filter((k, i) => ARMOUR_KEYS.indexOf(k) !== i);
  check(dupes.length === 0, `no armour key appears twice (${ARMOUR_KEYS.length} armour materials)${dupes.length ? ` (${dupes})` : ''}`);
  check(ARMOUR_KEYS.every((k) => MATERIALS[k]), 'every key resolves to a material');
  const groupIds = new Set(GROUPS.map((g) => g.id));
  const orphans = Object.values(MATERIALS).filter((m) => !groupIds.has(m.group)).map((m) => m.key);
  check(orphans.length === 0, `every material belongs to a known family${orphans.length ? ` (${orphans})` : ''}`);
  const noData = Object.values(MATERIALS).filter((m) => !['A', 'B', 'C'].includes(m.grade) || !m.refs || !m.refs.length).map((m) => m.key);
  check(noData.length === 0, `every material carries a data grade and at least one reference${noData.length ? ` (${noData})` : ''}`);
  check(['mil12560', 'mil46100', 'mars240', 'hha430', 'ths', 'b4chp'].every((k) => getMaterial(k)),
    'keys of merged duplicates still resolve (old scenarios load)');
  check(!ARMOUR_KEYS.includes('mil12560') && !Object.keys(MATERIALS).includes('mil12560'),
    'and the merged duplicates are not listed twice');
  check(keysFor('cap').length >= 4 && keysFor('sabot').includes('al7075') && keysFor('liner').includes('copper'),
    'projectile material pick-lists are generated from the uses tags');

  // Property sanity across the whole library. The bar wave speed floor is
  // class-dependent on purpose: an unfilled silicone at E = 2 MPa really does
  // give ~43 m/s, so a single universal floor would flag correct data.
  let sane = 0;
  for (const k of ARMOUR_KEYS) {
    const m = MATERIALS[k];
    const probs = [];
    for (const f of ['rho', 'E', 'nu', 'Y', 'UTS', 'epsF', 'G0', 'BHN', 'Tm', 'cp', 'jcM']) {
      if (!Number.isFinite(m[f]) || m[f] <= 0) probs.push(f);
    }
    if (!(m.nu > 0 && m.nu < 0.5)) probs.push('nu');
    if (!(m.brittle >= 0 && m.brittle <= 1)) probs.push('brittle');
    if (!(m.weibull > 0) || !(m.erosionResist > 0)) probs.push('scatter/erosion');
    const c = Math.sqrt(m.E / m.rho);
    if (!(c > (m.class === 'polymer' ? 20 : 300) && c < 25000)) probs.push(`wave speed ${c.toFixed(0)}`);
    if (m.class === 'metal' && m.UTS < m.Y) probs.push('UTS below yield');
    if (!m.source || !m.notes) probs.push('undocumented');
    if (probs.length) fail(`${k}: ${probs.join(', ')}`); else sane++;
  }
  check(sane === ARMOUR_KEYS.length, `all ${sane} materials have sane, documented properties`);

  // Every material must describe itself, in both halves: a generated
  // quantitative line and a written note saying what it is for. The generated
  // half is derived from the solver's own constants, so it cannot drift; the
  // check is that it is well formed and that K_IC recovers what the entry
  // documents (G0 was defined as K_IC^2/E, so sqrt(G0*E) must invert it).
  let described = 0;
  for (const k of [...ARMOUR_KEYS, ...PENETRATOR_KEYS]) {
    const m = MATERIALS[k];
    const d = describeMaterial(m);
    const kic = Math.sqrt(Math.max(m.G0, 0) * m.E) / 1e6;
    const ok = typeof d === 'string' && d.length > 30 && !/NaN|undefined/.test(d)
      && d.includes(String(m.BHN)) && d.includes(String(m.rho))
      && Number.isFinite(kic) && kic > 0 && kic < 500
      && typeof m.notes === 'string' && m.notes.length > 30;
    if (ok) described++; else fail(`${k}: bad descriptor "${d}" / notes ${m.notes ? m.notes.length : 0} chars`);
  }
  const uniq = new Set([...ARMOUR_KEYS, ...PENETRATOR_KEYS]).size;
  check(described === uniq + (ARMOUR_KEYS.length + PENETRATOR_KEYS.length - uniq),
    `all ${described} material entries carry a descriptor and a written note`);
  // the bands must actually discriminate, or the words are decoration
  check(/ceramic-hard/.test(describeMaterial(MATERIALS.diamond))
    && /very soft/.test(describeMaterial(MATERIALS.silicone))
    && /fails brittle/.test(describeMaterial(MATERIALS.b4c))
    && /fails ductile/.test(describeMaterial(MATERIALS.inconel625)),
    'the hardness and failure-mode bands separate diamond, silicone, B4C and Inconel 625');

  // A live shot through one material of every class, so a class-wide breakage
  // is caught without paying for all 81 on every CI run.
  for (const k of ['uhh600', 'armox600', 'al7075', 'ti64eli', 'tungsten', 'diamond',
    'si3n4', 'zta', 'pbo', 'carbonepoxy', 'inconel718', 'wha93', 'silicone',
    'polycarbonate', 'alhoneycomb', 'viscoelastic']) {
    const r = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
      layers: [{ material: k, thickness: 0.060, height: 1.0 }], maxFrames: 14000 });
    const st = r.stats;
    check(r.w.domain && r.w.domain.n > 200 && Number.isFinite(st.armourDefeated)
      && Number.isFinite(st.residualVelocity) && st.residualVelocity >= 0
      && st.residualVelocity < 20000 && st.maxDepth <= 0.0601,
      `${k}: ${(st.armourDefeated * 1000).toFixed(0)} mm defeated, exit `
      + `${st.residualVelocity.toFixed(0)} m/s`);
  }

  // Ordering the library has to reproduce, or the numbers mean nothing.
  // (the residual velocity at break-out, as the verdict reports it - the live
  // remnant figure at the end of the run measures whatever is left in the
  // window after the plug and debris have gone, and put RHA and mild steel
  // level at 387 / 383 m/s where they break out at 443 / 528)
  const exit = (k, t = 0.060) => {
    const v = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
      layers: [{ material: k, thickness: t, height: 1.0 }], maxFrames: 14000 }).verdict;
    return v.perforated ? (v.residualVelocity || 0) : 0;
  };
  const vUhh = exit('uhh600'), vRha = exit('rha'), vMild = exit('mild'), vWha = exit('wha');
  check(vUhh < vRha && vRha < vMild,
    `harder steel resists more at equal thickness: 600 BHN ${vUhh.toFixed(0)} < `
    + `RHA ${vRha.toFixed(0)} < mild ${vMild.toFixed(0)} m/s`);
  check(vWha < vUhh,
    `and a tungsten heavy alloy plate beats any steel (${vWha.toFixed(0)} m/s)`);
  const vAl = exit('al5083'), vFoam = exit('alhoneycomb');
  check(vRha < vAl && vAl < vFoam,
    `steel beats aluminium beats a crushable core: ${vRha.toFixed(0)} / `
    + `${vAl.toFixed(0)} / ${vFoam.toFixed(0)} m/s`);

  // Graded plates must genuinely vary through the thickness.
  for (const k of ['dhs', 'ths', 'fha']) {
    const m = MATERIALS[k];
    if (!check(!!m.gradient, `${k}: carries a through-thickness gradient`)) continue;
    const face = sampleGradient(m, 0.02), back = sampleGradient(m, 0.98);
    check(face.Y > back.Y * 1.15 && back.epsF > face.epsF * 1.3
      && ['Y', 'UTS', 'epsF', 'G0', 'brittle'].every((f) => Number.isFinite(face[f]) && Number.isFinite(back[f])),
      `${k}: hard face (${(face.Y / 1e9).toFixed(2)} GPa, epsF ${face.epsF.toFixed(3)}) over a `
      + `tough back (${(back.Y / 1e9).toFixed(2)} GPa, epsF ${back.epsF.toFixed(3)})`);
  }
}

console.log('\n== every penetrator core fires ==');
for (const k of PENETRATOR_KEYS) {
  try {
    const r = run({ type: 'apcr', proj: { velocity: 1100, standoff: 0.8, core: k },
      layers: [{ material: 'rha', thickness: 0.080, height: 1.0 }], maxFrames: 14000 });
    check(Number.isFinite(r.stats.residualVelocity) && r.stats.residualVelocity >= 0
      && r.w.domain && r.w.domain.n > 200,
      `${k}: exit ${r.stats.residualVelocity.toFixed(0)} m/s`);
  } catch (e) { fail(`${k}: threw — ${e.message}`); }
}

console.log('\n== fragments ==');
{
  const stubBus = { emit() {}, on() {} };
  const log = { add() {} };
  const mkScene = (thick) => {
    const sc = new Scene();
    sc.setLayers([makeLayer({ material: 'rha', thickness: thick, slope: 0, height: 1.0 })]);
    return sc;
  };
  const sc = mkScene(0.002);
  const L = sc.activeLayers()[0];
  let x0 = Infinity, x1 = -Infinity, ymid = 0;
  for (let i = 0; i < L.poly.length; i += 2) { x0 = Math.min(x0, L.poly[i]); x1 = Math.max(x1, L.poly[i]); ymid += L.poly[i + 1] / (L.poly.length / 2); }
  const internals = { applyHit() {} };

  // a 6 mm step across a 2 mm plate: the old end-point test stepped straight over it
  const F = new FragmentSystem(stubBus, log);
  F.add({ x: x0 - 0.002, y: ymid, vx: 1500, vy: 0, mass: 0.004, matKey: 'rha' });
  F.step(4e-6, sc, 0, internals);
  check(F.perforations + F.stoppedInPlate === 1,
    `a fragment cannot step over a thin plate inside one frame (${F.perforations} through, ${F.stoppedInPlate} stopped)`);

  // quadratic drag integrated exactly: a light fragment given a huge step slows, never reverses
  const F2 = new FragmentSystem(stubBus, log);
  const g = F2.add({ x: -5, y: 5, vx: 2000, vy: 0, mass: 0.0005, matKey: 'rha' });
  F2.step(5e-2, mkScene(0.002), 0, internals);
  check(g.vx > 0 && g.vx < 2000, `drag slows a light fragment over a long step without reversing it (${g.vx.toFixed(0)} m/s)`);

  // chord length, not nominal thickness: crossing a plate obliquely costs more
  const f1 = { vx: 900, vy: 0, mass: 0.004, dia: 0.006, size: 0.006 };
  const thin = perforate(f1, 0.005, MATERIALS.rha), thick = perforate(f1, 0.010, MATERIALS.rha);
  check(thin.vbl < thick.vbl && thin.through && thick.vbl / thin.vbl > 1.5,
    `a longer chord is harder to punch (limit ${thin.vbl.toFixed(0)} m/s for 5 mm, ${thick.vbl.toFixed(0)} for 10 mm)`);
  check(thin.plugMass > 0 && Math.abs(thin.mass - f1.mass) < 1e-12, 'the plug leaves as its own piece and the striker keeps its mass');
  const cl = clipLine(L.poly, x0 - 0.01, ymid, 1, 0);
  check(cl && Math.abs((cl.tOut - cl.tIn) - (x1 - x0)) < 1e-9, 'a segment through a plate is clipped to its true chord');

  // detonation products are gas: a cassette that functions sheds no fragments made of its charge
  const era = run({ type: 'heat', proj: { standoff: 0.6 },
    layers: [{ kind: 'era', label: 'ERA', plate: 'hha', slope: 60, height: 0.7,
      frontThickness: 0.003, chargeThickness: 0.006, backThickness: 0.003 },
    { material: 'rha', thickness: 0.09, gap: 0.10, slope: 60, height: 1.0 }] });
  const gas = era.w.fragments.list.filter((q) => q.matKey === 'era4s20').length;
  check(era.w.cassettes[0] && era.w.cassettes[0].initiated && gas === 0,
    `detonation products are not turned into shrapnel (${gas} charge fragments)`);
  check(era.w.state === 'done' && era.w.fragments.liveCount === 0,
    'the run ends only once the debris has stopped or left the scene');
}

console.log('\n== aiming ==');
{
  // aimY moves the launch line up or down; the impact point must follow it
  const lo = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.8, aimY: -0.20 },
    layers: [{ material: 'rha', thickness: 0.08, height: 1.4 }] });
  const mid = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.8, aimY: 0 },
    layers: [{ material: 'rha', thickness: 0.08, height: 1.4 }] });
  const hi = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.8, aimY: 0.20 },
    layers: [{ material: 'rha', thickness: 0.08, height: 1.4 }] });
  check(lo.stats.impactY < mid.stats.impactY - 0.10 && hi.stats.impactY > mid.stats.impactY + 0.10,
    `aim height moves the impact point (${(lo.stats.impactY * 1000).toFixed(0)}, `
    + `${(mid.stats.impactY * 1000).toFixed(0)}, ${(hi.stats.impactY * 1000).toFixed(0)} mm)`);

  // a round aimed clean off the top of a short plate must not report a hit
  const miss = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.8, aimY: 1.2 },
    layers: [{ material: 'rha', thickness: 0.08, height: 0.4 }] });
  check(!miss.stats.perforated && miss.stats.armourDefeated < 1e-6,
    `a round aimed past the edge of the plate defeats no armour (${miss.verdict.headline})`);

  // elevating the aim off-axis must change where it lands
  const up = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.8, attack: 10 },
    layers: [{ material: 'rha', thickness: 0.08, height: 1.6 }] });
  check(Math.abs(up.stats.impactY - mid.stats.impactY) > 0.03,
    `aim elevation moves the impact point (${(up.stats.impactY * 1000).toFixed(0)} mm vs `
    + `${(mid.stats.impactY * 1000).toFixed(0)} mm on axis)`);
}

console.log('\n== back-face bulge is measured on the plate being deformed ==');
{
  // the round stops in the front plate; the rear plate is never touched.
  // Measuring the bulge on the last layer in the array reported 0 for a
  // plate that is visibly dished.
  const r = run({ type: 'apcbc', proj: { velocity: 650, standoff: 0.8 }, quality: 'normal',
    layers: [
      { material: 'rha', thickness: 0.105, height: 1.2 },
      { material: 'rha', thickness: 0.020, gap: 0.5, height: 1.2 },
    ] });
  check(!r.stats.perforated, `round is stopped by the front plate (${r.verdict.headline})`);
  check(r.stats.backfaceBulge > 1e-4,
    `a stopped round still reports a bulge on the plate it deformed `
    + `(${(r.stats.backfaceBulge * 1000).toFixed(1)} mm)`);
}

console.log('\n== recorded-frame capacity ==');
{
  const w = new World();
  w.settings.deterministic = true;
  w.settings.quality = 'normal';
  w.settings.recordedFrames = 1500;
  const asked = w.frameCapacity();
  w.settings.recordedFrames = 200;
  const fewer = w.frameCapacity();
  check(asked > fewer, `the frame count setting is honoured (${fewer} -> ${asked})`);
  w.settings.recordedFrames = 3000;
  w.settings.quality = 'ultra';
  const coarse = w.frameCapacity();
  check(coarse * w.bytesPerFrame() < 400e6,
    `capacity stays under the memory ceiling at the finest mesh `
    + `(${coarse} frames, ${((coarse * w.bytesPerFrame()) / 1e6).toFixed(0)} MB)`);
}

console.log('\n== the model discriminates ==');

const thin = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 }, layers: [{ material: 'rha', thickness: 0.06 }] });
const thick = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 }, layers: [{ material: 'rha', thickness: 0.20 }] });
// Compare the FRACTION of each plate defeated, not raw depth. Depth is clipped
// at the back of the array (world.js), so a perforated plate always reports its
// own full thickness and a raw-depth comparison between a thin plate and a
// thick one is comparing 60 against 200 and calling the thick one deeper.
const frac = (r, t) => r.stats.armourDefeated / t;
check(frac(thin, 0.06) > frac(thick, 0.20),
  `thicker plate is harder: 60 mm -> ${(frac(thin, 0.06) * 100).toFixed(0)}% defeated, `
  + `200 mm -> ${(frac(thick, 0.20) * 100).toFixed(0)}% defeated`);
check(thin.stats.residualVelocity > thick.stats.residualVelocity,
  `and the round comes out of the thin plate faster `
  + `(${thin.stats.residualVelocity.toFixed(0)} vs ${thick.stats.residualVelocity.toFixed(0)} m/s)`);
check(!thick.stats.perforated, '200 mm RHA defeats an 88 mm APCBC at 800 m/s');

const fast = run({ type: 'apfsds', proj: { velocity: 1650, standoff: 2.2 }, layers: [{ material: 'rha', thickness: 0.20 }] });
const slow = run({ type: 'apfsds', proj: { velocity: 800, standoff: 2.2 }, layers: [{ material: 'rha', thickness: 0.20 }] });
// Both perforate 200 mm once the run is allowed to finish, so depth is clipped
// to 200 for each and cannot separate them. Exit velocity can.
check(fast.stats.residualVelocity > slow.stats.residualVelocity * 1.5,
  `long rod needs velocity: through 200 mm at ${fast.stats.residualVelocity.toFixed(0)} m/s `
  + `from 1650, ${slow.stats.residualVelocity.toFixed(0)} m/s from 800`);

// OBLIQUITY. Measured at 100 mm, where the model discriminates hard: flat is
// perforated, 60 deg ricochets the shot off with nothing defeated.
//
// NOT measured at 70 mm, and that is deliberate rather than convenient. At
// 70 mm this model gives 399 m/s exit flat and 416 m/s at 60 deg - the extra
// 70 mm of line-of-sight steel costs the round nothing at all, where 140 mm
// of FLAT plate costs it a great deal (173 m/s). So below the ricochet
// threshold the sloped plate here behaves as though only its normal thickness
// counts. That is a real weakness, it is recorded in MODEL.md 7, and pinning
// a check to the 70 mm case would only have hidden it.
const flat = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 }, layers: [{ material: 'rha', thickness: 0.10, slope: 0 }] });
const sloped = run({ type: 'apcbc', proj: { velocity: 800, standoff: 0.6 }, layers: [{ material: 'rha', thickness: 0.10, slope: 60 }] });
check(sloped.stats.armourDefeated < flat.stats.armourDefeated,
  `obliquity helps the armour at 100 mm: 0° -> ${(flat.stats.armourDefeated * 1000).toFixed(0)} mm defeated, `
  + `60° -> ${(sloped.stats.armourDefeated * 1000).toFixed(0)} mm`);
check(!sloped.stats.perforated && flat.stats.perforated,
  `and it is the difference between a perforation and a ricochet `
  + `(60°: ${sloped.stats.residualVelocity.toFixed(0)} m/s away from the plate)`);

// A shot thrown straight back off a face it met square has rebounded, not
// ricocheted; the label used to say ricochet for both.
{
  const bounce = run({ type: 'ap', proj: { velocity: 600, standoff: 0.6 }, layers: [{ material: 'rha', thickness: 0.15, slope: 0 }] });
  check(bounce.stats.rebound && !bounce.stats.ricochet,
    `a shot thrown back off flat plate is a rebound, not a ricochet (rebound=${bounce.stats.rebound}, ricochet=${bounce.stats.ricochet})`);
  check(sloped.stats.ricochet && !sloped.stats.rebound, 'and a glance off 60° plate is still a ricochet');
}

console.log('\n== depth frames: normal vs line of sight ==');
// Regression guard. Depth is measured along the plate normal; the perforation
// threshold must therefore be the plate's NORMAL thickness, not its
// line-of-sight thickness. Comparing the two under-reports perforation by
// 1/cos(theta) and pins the back-face bulge at zero, and only shows up on
// sloped plate - a flat-plate test cannot see it.
const slopeThrough = run({
  type: 'apcbc', proj: { velocity: 800, standoff: 0.6 },
  layers: [{ material: 'rha', thickness: 0.04, slope: 60 }],
});
check(slopeThrough.stats.perforated,
  `40 mm RHA at 60 deg (80 mm LOS) is reported perforated `
  + `(normal depth ${(slopeThrough.stats.maxDepth * 1000).toFixed(0)} mm vs 40 mm of plate)`);
check(slopeThrough.stats.maxDepthLOS >= slopeThrough.stats.maxDepth * 0.999,
  `line-of-sight depth >= normal depth on sloped plate `
  + `(${(slopeThrough.stats.maxDepthLOS * 1000).toFixed(0)} vs ${(slopeThrough.stats.maxDepth * 1000).toFixed(0)} mm)`);
check(slopeThrough.stats.backfaceBulge > 0,
  `back-face bulge is measured on sloped plate (${(slopeThrough.stats.backfaceBulge * 1000).toFixed(1)} mm)`);

console.log('\n== a run may not end while the round is still going ==');
{
  // THE BUG THIS GUARDS
  // The resolved window used to be a fixed clock after first contact. It was
  // ending essentially every run: a 120 mm long rod at 600 mm of RHA was cut
  // off 400 mm in, still doing ~1000 m/s, and reported as "did not perforate,
  // residual 1000 m/s" - which reads exactly like a round that never slows
  // down. A finished run must therefore be in one of three honest states:
  // through the array, actually stopped, or explicitly flagged as truncated.
  const deep = [
    ['M829A3 vs 600 mm RHA', AMMO['m829a3'], 0.60],
    ['3BM46 vs 500 mm RHA', AMMO['3bm46-svinets'], 0.50],
    ['M111 vs 300 mm RHA', AMMO['m111-hetz'], 0.30],
  ];
  for (const [name, a, t] of deep) {
    const r = run({ type: a.type, proj: a.cfg, layers: [{ material: 'rha', thickness: t }] });
    const st = r.stats;
    const resolved = st.perforated || st.residualVelocity < 150 || st.truncated;
    check(resolved,
      `${name}: ended honestly — perforated=${st.perforated} `
      + `residual=${st.residualVelocity.toFixed(0)} m/s truncated=${!!st.truncated}`);
  }
  // and the window must actually be able to exceed the old fixed cap
  const long = run({ type: AMMO['m829a3'].type, proj: AMMO['m829a3'].cfg,
    layers: [{ material: 'rha', thickness: 0.60 }] });
  check(long.w.stats.contactTime > 6e-4,
    `a deep penetration resolves past the old 600 us cap `
    + `(${(long.w.stats.contactTime * 1e6).toFixed(0)} us of contact)`);
}

console.log('\n== depth is bounded by the armour ==');
{
  // Depth used to keep growing after break-out, so it reported 466 mm of
  // "depth" on a 266 mm array and converged to the same value for every
  // variant of a perforating shot - the reason two cassettes, live and inert,
  // measured identical to the millimetre.
  for (const [name, r, t] of [
    ['60 mm plate', thin, 0.06], ['200 mm plate', thick, 0.20],
  ]) {
    check(r.stats.maxDepth <= t * 1.001,
      `${name}: reported depth ${(r.stats.maxDepth * 1000).toFixed(0)} mm never exceeds `
      + `the ${(t * 1000).toFixed(0)} mm of armour in front of it`);
  }
  const through = run({ type: 'apfsds', proj: { velocity: 1650, standoff: 2.2 },
    layers: [{ material: 'rha', thickness: 0.05 }] });
  check(through.stats.perforated && through.stats.maxDepth <= 0.05 * 1.001,
    `a round that goes clean through a 50 mm plate reports 50 mm, not the distance it flew `
    + `(${(through.stats.maxDepth * 1000).toFixed(0)} mm)`);
}

console.log('\n== conservation and sanity ==');
check(thin.w.solver && Number.isFinite(thin.w.solver.energyAudit().drift),
  `energy audit produces a finite drift (${(thin.w.solver.energyAudit().drift * 100).toFixed(0)} %)`);
for (const r of [thin, thick, fast, slow, flat, sloped]) {
  if (!Number.isFinite(r.stats.residualVelocity) || r.stats.residualVelocity < 0
    || r.stats.residualVelocity > 20000) {
    fail(`residual velocity out of range: ${r.stats.residualVelocity}`);
  }
}
pass('residual velocities finite and physical in every case');

const spall = run({
  type: 'hesh', proj: { velocity: 730, standoff: 0.6 },
  layers: [{ material: 'rha', thickness: 0.05 }],
});
check(spall.stats.brokenBonds > 0, `HESH damages the plate (${spall.stats.brokenBonds} failed bonds)`);
check(!spall.stats.perforated,
  'HESH does not report perforating a plate it never entered (chemical rounds have no kinetic penetrator, '
  + 'so the depth threshold must not be zero)');

console.log('\n== depth and perforation cannot disagree ==');
// Both are read from the same mass-percentile measure, so "the depth exceeds
// the plate" and "perforated" must always agree. They disagreed before: depth
// came from the single deepest node, perforation from a bulk-mass test, and a
// comminuted penetrator would report 155 mm into a 150 mm plate as "partial".
for (const [name, r, thickness] of [
  ['60 mm flat', thin, 0.06], ['200 mm flat', thick, 0.20],
  ['70 mm flat', flat, 0.07], ['70 mm at 60 deg', sloped, 0.07],
  ['40 mm at 60 deg', slopeThrough, 0.04],
]) {
  // depth is clipped at the back of the array (see world.js), so "through"
  // is depth REACHING the back face, not exceeding it
  const past = r.stats.maxDepth >= thickness * 0.999;
  check(past === r.stats.perforated,
    `${name}: depth ${(r.stats.maxDepth * 1000).toFixed(0)} mm vs ${(thickness * 1000).toFixed(0)} mm `
    + `-> past=${past}, perforated=${r.stats.perforated}`);
}


console.log('\n== obliquity: no ricochet where a round should get through ==');
// The 2-D slice used to turn rounds that should bite (see TUNE.obliqueDepth).
// Each pair below is a round well inside its capability on a sloped plate,
// and one well outside it: the first must perforate, the second must not.
{
  const ammoRun = (key, mm, slope, engine) => {
    const a = AMMO[key];
    return run({ type: a.type, proj: { ...a.cfg, standoff: 1.0 }, engine,
      layers: [{ material: 'rha', thickness: mm / 1000, slope, height: 2.0 }] });
  };
  for (const engine of ['2d', '3d']) {
    for (const [key, mm, slope] of [['kwk43-pzgr39', 80, 55], ['17pdr-apcbc', 60, 55]]) {
      const r = ammoRun(key, mm, slope, engine);
      check(r.verdict.perforated && !r.verdict.ricochet,
        `${engine}: ${AMMO[key].name} perforates ${mm} mm at ${slope} deg (${r.verdict.headline})`);
    }
    const r = ammoRun('m62-apcbc', 80, 55, engine);
    check(!r.verdict.perforated, `${engine}: 76 mm M62 does not perforate 80 mm at 55 deg (${r.verdict.headline})`);
  }
}

console.log('\n== the 3-D engine ==');
{
  // the meshed half carries half the round: reported masses are doubled back
  const r = run({ type: 'apcbc', proj: { caliber: 0.088, mass: 10.2, velocity: 773, standoff: 0.6 },
    layers: [{ material: 'rha', thickness: 0.10, height: 2.0 }], engine: '3d' });
  const d = r.w.domain;
  let pm = 0;
  for (let i = 0; i < d.n; i++) if (d.role[i] !== ROLE.ARMOUR) pm += d.mass[i];
  check(d.dim === 3 && d.sym === 2, `3-D lattice with mirror symmetry (dim ${d.dim}, sym ${d.sym})`);
  check(Math.abs(pm * d.sym - 10.2) / 10.2 < 0.06 || r.stats.perforated,
    `projectile mass in the lattice ${(pm * d.sym).toFixed(2)} kg of 10.2 kg (after the run)`);
  // de Marre gives 124 mm for this round: it must get through 100 mm ...
  check(r.verdict.perforated, `8.8 cm PzGr. 39 perforates 100 mm RHA in 3-D (${r.verdict.headline})`);
  // ... and not 160 mm
  const r2 = run({ type: 'apcbc', proj: { caliber: 0.088, mass: 10.2, velocity: 773, standoff: 0.6 },
    layers: [{ material: 'rha', thickness: 0.16, height: 2.0 }], engine: '3d' });
  check(!r2.verdict.perforated, `and does not perforate 160 mm (${r2.verdict.headline})`);
  const e = r.w.solver.energyAudit();
  // the books include what leaves the window (into the plate around it, with
  // debris); a penetrating shot then shows the lattice's known excess of
  // booked plastic and viscous work, about +40 % (MODEL.md section 4.5)
  check(Number.isFinite(e.drift) && Math.abs(e.drift) < 0.5, `energy closure ${(e.drift * 100).toFixed(1)} %`);
  check(Math.abs(e.E0 - 0.5 * 10.2 * 773 * 773) / (0.5 * 10.2 * 773 * 773) < 0.03,
    `the 3-D energy books are whole-round figures (E0 ${(e.E0 / 1000).toFixed(0)} kJ for a 10.2 kg shot at 773 m/s)`);
  // chemical rounds run to completion on the 3-D lattice
  for (const [type, mm] of [['he', 20], ['hesh', 60], ['heat', 150]]) {
    try {
      const rc = run({ type, proj: { standoff: type === 'heat' ? 0.15 : 0.6 }, engine: '3d',
        layers: [{ material: 'rha', thickness: mm / 1000, height: 1.5 }] });
      check(rc.w.state === 'done' && Number.isFinite(rc.stats.maxDepth) && rc.w.projectile.fuzeState === 'functioned',
        `3-D ${type} vs ${mm} mm runs to completion (${rc.verdict.headline})`);
    } catch (err) { fail(`3-D ${type}: threw — ${err.message}`); }
  }
}

console.log('\n== exterior ballistics ==');
{
  const body = (key) => { const a = AMMO[key]; return [flightBody(new Projectile(makeProjectileConfig(a.type, a.cfg))), a.cfg.velocity]; };
  const [b16, v16] = body('16in-mk8');
  const s = strikingConditions(b16, v16, 18288);    // 20,000 yards
  // US range tables give about 514-530 m/s and 17-17.6 deg at 20,000 yd with
  // the gun at about 12 deg. A point-mass model falls a degree or two shallow
  // at long range (no yaw of repose on the descending branch); the tolerances
  // are the accuracy MODEL.md claims for it.
  check(Math.abs(s.velocity - 520) / 520 < 0.06 && Math.abs(s.fall - 17.3) < 3 && Math.abs(s.elevation - 12) < 1.5,
    `16-inch Mk 8 at 20,000 yd: ${s.velocity.toFixed(0)} m/s, falling ${s.fall.toFixed(1)} deg, gun at ${s.elevation.toFixed(1)} deg (tables: ~520 m/s, ~17 deg, ~12 deg)`);
  const loss = (key) => { const [b, v] = body(key); return v - strikingConditions(b, v, 1000).velocity; };
  const rod = loss('m829a1'), cap = loss('kwk36-pzgr39'), hvap = loss('m93-hvap');
  check(rod < 80 && cap > rod && hvap > cap,
    `velocity lost over 1 km: rod ${rod.toFixed(0)}, capped shell ${cap.toFixed(0)}, HVAP ${hvap.toFixed(0)} m/s`);
  let mono = true, prev = Infinity;
  for (const R of [0, 500, 1000, 2000, 3000]) { const v = strikingConditions(b16, v16, R).velocity; if (v > prev) mono = false; prev = v; }
  check(mono, 'striking velocity falls with range');
}

console.log('\n== presets: components are clear of the armour ==');
{
  let bad = [];
  for (const key of PRESET_ORDER) {
    const p = PRESETS[key];
    const sc = Scene.fromJSON(p.scene);
    for (const m of sc.modules) {
      let hit = false;
      for (let i = 0; i <= 20 && !hit; i++) for (let j = 0; j <= 20 && !hit; j++) {
        const x = m.x - m.w / 2 + (m.w * i) / 20, y = m.y - m.h / 2 + (m.h * j) / 20;
        if (partAt(m, x, y, null) && sc.isSolid(x, y)) hit = true;
      }
      if (hit) bad.push(`${key}/${m.label || m.type}`);
    }
  }
  check(bad.length === 0, `no component's shape overlaps a plate${bad.length ? ': ' + bad.join(', ') : ''}`);
  const groups = new Set(PRESET_ORDER.map((k) => PRESET_GROUP_OF[k]));
  check(PRESET_ORDER.length >= 90 && [...groups].some((g) => /^Naval/.test(g)),
    `${PRESET_ORDER.length} presets in ${groups.size} groups, including naval`);
  const crewSizes = PRESET_ORDER.flatMap((k) => PRESETS[k].scene.modules.filter((m) => m.type === 'crew'));
  check(crewSizes.every((m) => m.w >= 0.69 && m.h >= 1.19), `all ${crewSizes.length} crew positions are life-size figures`);
  const mism = AMMO_ORDER.filter((k) => { const c = nameCalibre(AMMO[k].name); return c && Math.abs(c - makeProjectileConfig(AMMO[k].type, AMMO[k].cfg).caliber) / c > 0.03; });
  check(mism.length === 0, `every round's name matches its simulated calibre${mism.length ? ': ' + mism.join(', ') : ''}`);
}


console.log('\n== plates too thin for the lattice ==');
{
  // The Iowa's 38 mm outer hull in front of its belt, under a 46 cm shell:
  // passed in flight by the plugging model, caps stripped, belt simulated.
  for (const engine of ['2d', '3d']) {
    const pr = PRESETS['iowa-belt'];
    const w = new World();
    w.settings.deterministic = true; w.settings.quality = 'low'; w.settings.recordFrames = false;
    w.setEngine(engine);
    w.setScene(Scene.fromJSON(pr.scene));
    w.setProjectile(makeProjectileConfig(pr.projectile.type, pr.projectile));
    w.fire();
    let f = 0;
    while (w.state !== 'done' && f < 60000) { w.update(1 / 60); f++; }
    const hull = w.scene.activeLayers()[0];
    const tp = (w.stats.thinPlates || [])[0];
    check(hull.passed && hull.hole && tp && tp.v1 < tp.v0 && tp.v1 > 0.9 * tp.v0,
      `${engine}: outer hull passed in flight, ${tp ? `${tp.v0.toFixed(0)} -> ${tp.v1.toFixed(0)} m/s, ${tp.plugMass.toFixed(0)} kg plug` : 'not passed'}`);
    check(tp && tp.caps.includes('penetrating cap'), `${engine}: a 0.08-calibre plate strips the penetrating cap`);
    let hullNodes = 0;
    for (let i = 0; i < w.domain.n; i++) if (w.domain.layer[i] === 0 && w.domain.role[i] === ROLE.ARMOUR) hullNodes++;
    check(hullNodes === 0 && w.stats.armourDefeated > 0, `${engine}: the hull is not meshed and the belt is simulated (${w.verdict().headline})`);
  }
  // a plate the lattice CAN resolve is still meshed: the 10 mm screen of the
  // spaced array in the slice
  const sp = PRESETS['spaced-array'];
  const w2 = new World(); w2.settings.quality = 'low'; w2.setEngine('2d');
  w2.setScene(Scene.fromJSON(sp.scene)); w2.setProjectile(makeProjectileConfig(sp.projectile.type, sp.projectile));
  const hits = w2.scene.raycast(w2.projectile.x, w2.projectile.y, 1, 0, 60);
  check(!w2.passThinPlate(hits), 'a 10 mm screen the 2-D lattice resolves is meshed, not passed');
}

console.log('\n== chemical-energy rounds: the two engines agree ==');
{
  // HESH: the 105 mm round dishes 120 mm RHA in the slice; the 3-D lattice
  // used to tear the whole footprint out of it (TUNE3.blastDuctility)
  const plate = (mm) => [{ material: 'rha', thickness: mm / 1000, height: 2.0 }];
  const h3 = run({ type: 'hesh', layers: plate(120), engine: '3d', maxFrames: 60000 });
  check(!h3.verdict.perforated && !(h3.verdict.blast && h3.verdict.blast.breached),
    `3-D: 105 mm HESH does not breach 120 mm RHA (${h3.verdict.headline})`);
  const h3t = run({ type: 'hesh', layers: plate(60), engine: '3d', maxFrames: 60000 });
  check(!!(h3t.verdict.blast && h3t.verdict.blast.breached), `3-D: and does breach 60 mm (${h3t.verdict.headline})`);
  // HEAT: the default 100 mm round against a block it cannot get through; the
  // 3-D jet, meshed as thin as the lattice resolves, now penetrates as far as
  // the slice's (it was ~25 % short)
  const j2 = run({ type: 'heat', layers: plate(600), engine: '2d', maxFrames: 60000 });
  const j3 = run({ type: 'heat', layers: plate(600), engine: '3d', maxFrames: 60000 });
  const p2 = j2.stats.armourDefeated * 1000, p3 = j3.stats.armourDefeated * 1000;
  check(p3 / p2 > 0.8 && p3 / p2 < 1.25, `HEAT into 600 mm: 3-D ${p3.toFixed(0)} mm, slice ${p2.toFixed(0)} mm (ratio ${(p3 / p2).toFixed(2)})`);
  // what comes back out of a jet's crater is not the round rebounding
  check(!j2.verdict.rebound && !j2.verdict.ricochet && /Partial penetration/.test(j2.verdict.headline),
    `a stopped jet is a partial penetration, not a rebound (${j2.verdict.headline})`);
}

console.log('\n== the December 2026 recalibration ==');
{
  // the reference: de Marre refitted at the 30 degrees its source points were
  // measured at (8.8 cm PzGr. 39 at 773 m/s: 143 mm, not 124)
  const T = deMarreThickness({ velocity: 773, diameter: 0.088, mass: 10.2 });
  check(Math.abs(T - 0.143) < 0.002, `corrected de Marre: 8.8 cm PzGr. 39 at 773 m/s -> ${(T * 1000).toFixed(0)} mm (was 124)`);
  // a battleship shell is not declared stopped while it is still going: the
  // 15-inch shell was cut off 145 mm into its plate at 410 m/s
  const nv = run({ type: 'aphe', proj: { ...AMMO['15in-mk17b'].cfg }, engine: '3d', maxFrames: 60000,
    layers: [{ material: 'rha', thickness: 0.5, height: 3 }] });
  check(nv.verdict.perforated, `3-D: the 15-inch Mk XVIIB perforates 500 mm (${nv.verdict.headline})`);
  // the slice says so when it is asked to do a battleship shell
  const n2 = run({ type: 'aphe', proj: { ...AMMO['15in-mk17b'].cfg }, engine: '2d', maxFrames: 3000,
    layers: [{ material: 'rha', thickness: 0.3, height: 3 }] });
  check(n2.w.log.has('engine-limit'), 'the slice warns that battleship shells need the 3-D engine');
  // a long rod on a 60 deg slope in the slice: Lanz-Odermatt puts 3BM15's
  // limit at 249 mm (normal thickness); the slab deepening for full-calibre
  // shot used to hold it to 0.74 of that
  const rod60 = (mm) => run({ type: 'apfsds', proj: { ...AMMO['3bm15'].cfg }, maxFrames: 20000,
    layers: [{ material: 'rha', thickness: mm / 1000, slope: 60, height: 3 }] }).verdict;
  const r225 = rod60(225), r280 = rod60(280);
  check(r225.perforated && !r280.perforated,
    `2-D: 3BM15 at 60 deg perforates 225 mm and not 280 (Lanz-Odermatt 249): ${r225.headline} / ${r280.headline}`);
  // uncapped shot keeps a hard nose on a tougher body
  const ap = getMaterial('apsteel');
  check(ap.gradient && sampleGradient(ap, 1).Y < 0.7 * ap.Y && sampleGradient(ap, 0).Y === ap.Y,
    'AP shot steel is differentially hardened (hard nose, ~400 BHN body)');
}

console.log(`\n${failures === 0 ? 'all checks passed' : `${failures} CHECK(S) FAILED`}\n`);
process.exit(failures === 0 ? 0 : 1);
