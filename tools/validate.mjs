/**
 * Ballistic-limit validation against closed-form engineering references.
 *
 *   node tools/validate.mjs [--quality low|normal|high] [--obl DEG] [--tol 0.25] [key ...]
 *
 * For every round in the ammunition catalogue (or the keys given) this finds,
 * by bisection on plate thickness, the thickest RHA plate the simulation
 * perforates at the round's striking velocity, and sets it beside an
 * independent estimate:
 *
 *   - capped / uncapped full-calibre shot   de Marre (analytics.js)
 *   - long rods and discarding-sabot shot   Tate / Alekseevskii with
 *                                           handbook rod and RHA strengths
 *   - shaped charges are skipped: their penetration does not depend on plate
 *     strength in the way a bisection on thickness would assume
 *
 * The reference is NOT ground truth - it is a correlation - so the tolerance is
 * wide by default (+/-25 %). The point is to catch the simulation being wrong by
 * tens of percent in one direction across a whole class of round, which is what
 * a mis-calibrated material or confinement factor looks like.
 */

import { World } from '../src/sim/world.js';
import { Scene, makeLayer } from '../src/sim/scene.js';
import { makeProjectileConfig } from '../src/sim/projectileTypes.js';
import { AMMO, AMMO_ORDER } from '../src/ui/ammo.js';
import { deMarreThickness, tatePenetration, lanzOdermatt, lanzOdermattFamily } from '../src/sim/analytics.js';
import { getMaterial } from '../src/materials/database.js';
import { DEG } from '../src/core/math.js';
import { TUNE, TUNE3 } from '../src/materials/tuning.js';

const argv = process.argv.slice(2);
const opt = { quality: 'low', obl: 0, tol: 0.25, json: false, engine: '2d', res: 0.06 };
const keys = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--quality') opt.quality = argv[++i];
  else if (argv[i] === '--obl') opt.obl = +argv[++i];
  else if (argv[i] === '--tol') opt.tol = +argv[++i];
  else if (argv[i] === '--json') opt.json = true;
  else if (argv[i] === '--engine') opt.engine = argv[++i];
  else if (argv[i] === '--res') opt.res = +argv[++i];
  // calibration experiments: override 3-D (or 2-D) tuning constants for this run
  else if (argv[i] === '--tune3') Object.assign(TUNE3, JSON.parse(argv[++i]));
  else if (argv[i] === '--tune') Object.assign(TUNE, JSON.parse(argv[++i]));
  else keys.push(argv[i]);
}
const todo = keys.length ? keys : AMMO_ORDER;

/** One shot; returns whether the plate was perforated and the exit velocity. */
function shoot(a, thickness) {
  const w = new World();
  w.settings.deterministic = true;
  w.settings.quality = opt.quality;
  w.settings.recordFrames = false;
  w.setEngine(opt.engine);
  const sc = new Scene();
  sc.setLayers([makeLayer({ material: 'rha', thickness, slope: opt.obl, ...(opt.engine === '3d' ? { height: 3 } : {}) })]);
  w.setScene(sc);
  w.setProjectile(makeProjectileConfig(a.type, a.cfg));
  w.fire();
  let f = 0;
  while (w.state !== 'done' && f < 60000) { w.update(1 / 60); f++; }
  const v = w.verdict();
  return { perforated: !!v.perforated, vres: v.residualVelocity || 0, depth: v.depth };
}

/** Reference ballistic-limit thickness (m, normal to the plate) for a round. */
function reference(a) {
  const rha = getMaterial('rha');
  const obl = opt.obl * DEG;
  const cfg = makeProjectileConfig(a.type, a.cfg);
  const probe = new World();
  probe.setEngine(opt.engine);
  probe.setScene((() => { const s = new Scene(); s.setLayers([makeLayer({ material: 'rha', thickness: 0.1 })]); return s; })());
  probe.setProjectile(cfg);
  const d = probe.projectile.describe();
  if (a.type === 'apcr') {
    // de Marre on the CORE: the light body is stripped at the face and does
    // no work. With the whole round's mass on the core's diameter the
    // correlation is applied outside its meaning (it read 315 mm for M93).
    const core = probe.projectile.parts.find((p) => p.role === 1);
    return {
      model: 'de Marre (core)',
      T: deMarreThickness({ velocity: probe.projectile.speed, diameter: d.penDiameter,
        mass: core ? core.mass : probe.projectile.mass, obliquity: obl }),
    };
  }
  if (a.type === 'ap') {
    // UNCAPPED SOLID SHOT against homogeneous plate at normal impact goes
    // further than capped shot: the cap is there for face-hardened plate and
    // obliquity, and costs penetration on soft plate square-on. Bird &
    // Livingston's tables for the same gun give the 17-pdr's AP 1.15x its
    // APCBC (both solid shot; the US AP/APC-HE pairs show 1.15-1.24 but their
    // APC rounds are shells). de Marre's constant is fitted on capped rounds.
    return {
      model: 'de Marre x1.15 (uncapped)',
      T: 1.15 * deMarreThickness({ velocity: probe.projectile.speed, diameter: d.penDiameter,
        mass: probe.projectile.mass, obliquity: obl }),
    };
  }
  if (['apc', 'apbc', 'apcbc', 'aphe', 'sapc'].includes(a.type)) {
    return {
      model: 'de Marre',
      T: deMarreThickness({ velocity: probe.projectile.speed, diameter: d.penDiameter,
        mass: probe.projectile.mass, obliquity: obl }),
    };
  }
  if (a.type === 'apfsds') {
    // LANZ-ODERMATT first. It is a perforation-limit fit to 181 firings, which
    // is exactly what the bisection below measures. Tate was used here before:
    // it has two hand-chosen constants and predicts SEMI-INFINITE depth, yet
    // it read 7-17 % above Lanz-Odermatt on 9 of 10 catalogue rods - i.e. it
    // was 15-25 % too generous, and the rods had been calibrated to it.
    const pen = probe.projectile.parts.find((p) => p.role === 1) || probe.projectile.parts[0];
    const family = lanzOdermattFamily(pen.mat);
    if (family) {
      const lo = lanzOdermatt({ family, Lw: d.length, D: d.penDiameter, rhoP: pen.mat.rho,
        rhoT: rha.rho, bhnT: rha.BHN, bhnP: pen.mat.BHN, v: probe.projectile.speed, obliquity: obl });
      return { model: `Lanz-Odermatt (${family})${lo.valid ? '' : ' OUT OF RANGE: ' + lo.why}`, T: lo.normal };
    }
  }
  if (a.type === 'apds') {
    // A DISCARDING-SABOT CORE. A tungsten-alloy core long enough for Lanz-
    // Odermatt (L/D >= 4) is a short rod; a carbide core is a hard, nearly
    // rigid slug, judged like an APCR core by de Marre on the core alone.
    // Tate with a fixed R_t used to stand in for both, and put the 17-pdr's
    // APDS at 160 mm where Bird & Livingston's table has 275 mm (240 BHN).
    const pen = probe.projectile.parts.find((p) => p.role === 1) || probe.projectile.parts[0];
    const family = pen.mat.class === 'metal' ? lanzOdermattFamily(pen.mat) : null;
    if (family && d.length / d.penDiameter >= 4) {
      const lo = lanzOdermatt({ family, Lw: d.length, D: d.penDiameter, rhoP: pen.mat.rho,
        rhoT: rha.rho, bhnT: rha.BHN, bhnP: pen.mat.BHN, v: probe.projectile.speed, obliquity: obl });
      return { model: `Lanz-Odermatt (${family} core)${lo.valid ? '' : ' OUT OF RANGE: ' + lo.why}`, T: lo.normal };
    }
    return {
      model: 'de Marre (core)',
      T: deMarreThickness({ velocity: probe.projectile.speed, diameter: d.penDiameter,
        mass: pen.mass, obliquity: obl }),
    };
  }
  if (['apds', 'apfsds'].includes(a.type)) {
    const pen = probe.projectile.parts.find((p) => p.role === 1) || probe.projectile.parts[0];
    // Handbook strengths: rod flow strength 1.7x yield (as analytics.js), and a
    // target resistance of 5.0 GPa for ~300 BHN steel, which is the value
    // Alekseevskii-Tate fits to tungsten-into-RHA data settle on.
    const Yp = 1.7 * pen.mat.Y;
    const Rt = 5.0e9;
    const r = tatePenetration({ rhoP: pen.mat.rho, rhoT: rha.rho, Yp, Rt,
      L0: d.length, v0: probe.projectile.speed, obliquity: obl });
    return { model: 'Tate (Rt = 5 GPa)', T: r.depth * Math.cos(obl) };
  }
  return null;
}

/** Bisection on thickness: largest plate perforated, to within `resolution`. */
function ballisticLimit(a, guess) {
  let lo = 0.004, hi = Math.max(0.03, guess * 2.4);
  // make sure the bracket is valid
  if (!shoot(a, lo).perforated) return { T: 0, runs: 1 };
  let runs = 1;
  while (shoot(a, hi).perforated && hi < 2.0) { lo = hi; hi *= 1.6; runs++; }
  runs++;
  while ((hi - lo) / hi > opt.res && runs < 14) {
    const mid = 0.5 * (lo + hi);
    if (shoot(a, mid).perforated) lo = mid; else hi = mid;
    runs++;
  }
  return { T: 0.5 * (lo + hi), runs };
}

const rows = [];
console.log(`ballistic-limit validation vs RHA at ${opt.obl} deg, engine=${opt.engine}, quality=${opt.quality}, tolerance +/-${(opt.tol * 100).toFixed(0)} %\n`);
console.log('round'.padEnd(16), 'type'.padEnd(7), 'v m/s'.padStart(6), 'sim BL mm'.padStart(10), 'ref mm'.padStart(8), 'sim/ref'.padStart(8), '  reference model');
for (const key of todo) {
  const a = AMMO[key];
  if (!a) { console.log(`unknown round: ${key}`); continue; }
  const ref = reference(a);
  if (!ref) { console.log(key.padEnd(16), a.type.padEnd(7), String(a.cfg.velocity).padStart(6), '   (skipped: not a plate-strength-limited round)'); continue; }
  const t0 = Date.now();
  const bl = ballisticLimit(a, ref.T);
  const ratio = bl.T / ref.T;
  const flag = Math.abs(ratio - 1) <= opt.tol ? '' : (ratio > 1 ? '  << sim too strong' : '  >> sim too weak');
  rows.push({ key, type: a.type, velocity: a.cfg.velocity, sim: bl.T, ref: ref.T, ratio, model: ref.model });
  console.log(key.padEnd(16), a.type.padEnd(7), String(a.cfg.velocity).padStart(6),
    (bl.T * 1000).toFixed(0).padStart(10), (ref.T * 1000).toFixed(0).padStart(8), ratio.toFixed(2).padStart(8),
    `  ${ref.model}${flag}  (${bl.runs} runs, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
if (opt.json) console.log(JSON.stringify(rows));
const inband = rows.filter((r) => Math.abs(r.ratio - 1) <= opt.tol).length;
console.log(`\n${inband}/${rows.length} within tolerance`);
