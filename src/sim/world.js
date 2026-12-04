/**
 * WORLD — SIMULATION ORCHESTRATION
 * ================================
 *
 * Owns the regimes and the handovers between them. There is exactly one
 * source of truth for the state of the shot at any moment, and the renderer
 * only ever reads it.
 *
 *   idle    nothing loaded / not fired
 *   flight  rigid-body ballistic flight (large time step)
 *   impact  peridynamic continuum (time step ~1e-7 s, CFL limited)
 *   coast   inside the impact regime: nothing is in contact and the armour is
 *           quiet, so the remaining bodies are advanced ballistically in big
 *           steps until something is about to touch again
 *   settle  the event is over; residual elastic energy is bled off so the
 *           permanent deformed shape is what remains
 *   done    final state, fully inspectable
 *
 * Per frame:
 *   1. read the requested amount of simulated time (real dt x time scale)
 *   2. advance the active regime in stable sub-steps
 *   3. run fuzes / detonations / sabot discard as they fall due
 *   4. promote peridynamic material that has left the meshed corridor into
 *      the ballistic fragment system
 *   5. resolve fragments and the residual penetrator against components
 *   6. record the frame
 *
 * The renderer is called afterwards by the app loop and never writes state.
 */

import { PDDomain, ROLE, BOND } from './pd/domain.js';
import { PDSolver } from './pd/solver.js';
import { buildDomain3, QUALITY3 } from './world3.js';
import { Scene, modulePoly, moduleHalfDepth } from './scene.js';
import { partAt } from './modules.js';
import { Projectile } from './projectile.js';
import { makeProjectileConfig, PROJECTILE_TYPES } from './projectileTypes.js';
import { FragmentSystem, perforate } from './fragments.js';
import { InternalDamage } from './internals.js';
import { detonate, logDetonation, contactImpulse } from './explosive.js';
import { buildCassettes, stepCassettes, logCassetteEvents } from './era.js';
import { Bus, EventLog, SEV } from '../core/events.js';
import { Recorder } from '../core/recorder.js';
import { getMaterial } from '../materials/database.js';
import { clamp, pointInPoly, distToPolyEdge, normalize } from '../core/math.js';
import { analyticPanel } from './analytics.js';
import { TUNE } from '../materials/tuning.js';
import { flowStress } from '../materials/derive.js';

/**
 * A plate thinner than two lattice spacings and than this fraction of the
 * round's diameter, in front of thicker armour, is below what the lattice
 * resolves for that round and is passed analytically in flight (see
 * World.passThinPlate).
 */
const THIN_PLATE = 0.15;

/**
 * Which of the slice's per-class plate-strength calibrations (TUNE.classPlate)
 * a round falls in. A plane-strain section misrepresents the flow round a
 * nose differently for each shape - a wedge parts the slice where a cone has
 * to push material round itself, a blunt cap shears a strip held along two
 * edges, a slender core carries a slab of plate ahead of it - so one plate
 * strength cannot serve them all.
 */
export function sliceClass(p) {
  const t = p.cfg.type;
  // battleship and cruiser shells: an order of magnitude more calibre and
  // plate than the tank rounds the other classes are fitted on
  if ((p.cfg.caliber ?? 0) >= 0.2 && ['aphe', 'apc', 'apcbc', 'sapc', 'ap'].includes(t)) return 'naval';
  if (t === 'ap') return 'pointed';
  if (t === 'apbc') return 'blunt';
  // an uncapped APHE round is a pointed SHELL (thin walls round a charge),
  // not solid shot
  if (t === 'aphe') return (p.cfg.capFrac ?? p.type.defaults.capFrac ?? 0) > 0 ? 'capped' : 'pointedShell';
  if (t === 'apc' || t === 'apcbc' || t === 'sapc') return 'capped';
  if (t === 'apcr') return 'apcr';
  if (t === 'apds' || t === 'apheds') {
    // a tungsten-alloy or uranium core is a short rod and erodes like one;
    // a carbide core is a hard slug
    const core = p.parts?.find((q) => q.role === 1);
    return core && core.mat.class === 'metal' && t === 'apds' ? 'rod' : 'apds';
  }
  if (t === 'apfsds') return 'rod';
  return null;
}
function slicePlateFactor(p) {
  const c = sliceClass(p);
  return c ? (TUNE.classPlate?.[c] ?? 1) : 1;
}

/** Out-of-plane participation of a layer sloped `slopeDeg`: see TUNE.obliqueDepth. */
export function obliquityDepth(slopeDeg, exponent = TUNE.obliqueDepth) {
  const c = Math.max(0.25, Math.cos(Math.min(Math.abs(slopeDeg), 75) * Math.PI / 180));
  return Math.pow(1 / c, exponent);
}

/** Strength multiplier for a layer sloped `slopeDeg` from the plate normal: see TUNE.obliquity. */
export function obliquityStrength(slopeDeg) {
  const c = Math.max(0.25, Math.cos(Math.min(Math.abs(slopeDeg), 75) * Math.PI / 180));
  return Math.pow(1 / c, TUNE.obliquity);
}

/**
 * Discretisation presets. `budget` is the node count the mesher aims for,
 * `across` the target number of nodes across the penetrator, `mRatio` the
 * horizon/spacing ratio (a larger horizon is more accurate peridynamics but
 * costs O(m^2) bonds), `substeps` the CFL steps evaluated per rendered frame.
 */
/**
 * Fraction of the original penetrator mass that has to reach a plane before
 * that plane counts as "reached". Used identically by the depth measure and
 * the perforation test so the two cannot contradict each other.
 */
const PEN_FRACTION = 0.01;
// Nodes a layer needs through its thickness before it behaves as a layer rather
// than as a line of loosely connected points. Three is the minimum at which a
// plate has an inside.
const MIN_NODES_THROUGH_LAYER = 3;

export const QUALITY = {
  low: { budget: 3200, across: 8, mRatio: 2.415, substeps: 3, label: 'Low — fastest' },
  normal: { budget: 6000, across: 11, mRatio: 2.715, substeps: 4, label: 'Normal' },
  high: { budget: 11000, across: 15, mRatio: 3.015, substeps: 5, label: 'High' },
  ultra: { budget: 18000, across: 19, mRatio: 3.015, substeps: 6, label: 'Ultra — slowest' },
};

export class World {
  constructor() {
    this.bus = new Bus();
    this.log = new EventLog();
    this.scene = new Scene();
    this.scene.casingMat = getMaterial('boxsteel');
    this.fragments = new FragmentSystem(this.bus, this.log);
    this.internals = new InternalDamage(this.scene, this.log, this.bus);
    this.recorder = new Recorder();
    this.projectile = null;
    this.domain = null;
    this.solver = null;

    this.settings = {
      quality: 'normal',
      timeScale: 1 / 4000,
      impactTimeScale: 1 / 60000,
      autoSlow: true,
      recordFrames: true,
      seed: 20260810,
      maxEventTime: 6e-4,       // hard bound on the resolved continuum window
      corridorScale: 1.0,       // width multiplier for the deformable corridor
      deterministic: false,     // fixed sub-steps: reproducible, not adaptive
      eraEfficiency: 0.45,      // Gurney sandwich efficiency for ERA (see sim/era.js)
      recordedFrames: 600,      // frames kept for scrubbing; see fire()
      // '3d' = the cubic-lattice engine (sim/pd/domain3.js): a real body of
      // revolution against a real plate. '2d' = the plane-strain slice, which
      // is several times faster and needs correction factors for the missing
      // dimension. See MODEL.md 2.
      engine: '2d',
    };

    this.state = 'idle';
    this.simTime = 0;
    this.paused = false;
    this.pendingSteps = 0;
    this.stats = this.blankStats();
    this.perf = {
      stepsLastFrame: 0, msLastFrame: 0, coast: false, substeps: 4, avgMs: 0,
      impactMs: 0, impactFrames: 0, impactSubsteps: 0,
    };
    this.impactStartTime = 0;
    this.setProjectile(makeProjectileConfig('apcbc'));
  }

  blankStats() {
    return {
      penetration: 0, maxDepth: 0, maxDepthLOS: 0, armourDefeated: 0, channelLength: 0,
      residualMass: 0, residualVelocity: 0, residualLength: 0,
      erodedMass: 0, spallMass: 0, fragmentCount: 0,
      perforated: false, ricochet: false, rebound: false, embedded: false,
      backfaceBulge: 0, craterDiameter: 0, craterDepth: 0,
      brokenBonds: 0, contactTime: 0, truncated: false, debrisTruncated: false,
    };
  }

  // ---------------------------------------------------------------- config

  get is3D() { return this.settings.engine === '3d'; }

  setProjectile(cfg) {
    this.projectileCfg = cfg;
    this.projectile = new Projectile(cfg, { dim: this.is3D ? 3 : 2 });
    this.reset();
    return this;
  }

  /** Switch engines; the projectile's mass model follows. */
  setEngine(engine) {
    const e = engine === '3d' ? '3d' : '2d';
    if (this.settings.engine === e) return this;
    this.settings.engine = e;
    return this.setProjectile(this.projectileCfg);
  }

  setScene(scene) {
    this.scene = scene;
    this.scene.casingMat = getMaterial('boxsteel');
    this.internals = new InternalDamage(this.scene, this.log, this.bus);
    this.fragments = new FragmentSystem(this.bus, this.log);
    this.reset();
    return this;
  }

  reset() {
    this.state = 'idle';
    this.simTime = 0;
    this.domain = null;
    this.solver = null;
    this.log.clear();
    this.fragments.clear();
    this.internals.reset();
    this.recorder.clear();
    this.stats = this.blankStats();
    if (this.perf) this.perf.playRate = 0;
    this.residual = null;
    this.impactStartTime = 0;
    this.settleTime = 0;
    this.finishReason = null;
    this.trueContactTime = null;
    this.contactSeen = false;
    this.lastActivity = null;
    this.impactKE0 = 0;
    this.progressMark = 0;
    this.lastProgressTime = null;
    this.truncationLogged = false;
    this.coastMode = false;
    this.coastDirty = false;
    this.debrisStart = 0;
    this.pendingSteps = 0;
    this._penMass0Domain = null;
    this.cassettes = [];
    this.eraLastT = 0;
    this.blastAt = null;
    this.retiredProjM = 0; this.retiredProjPX = 0; this.retiredProjPY = 0;
    if (this.projectile) this.projectile.reset();
    for (const L of this.scene.layers) { L.fragHits = 0; }
    this.bus.emit('reset');
    return this;
  }

  /** Bytes of frame buffer per recorded frame at the current discretisation. */
  bytesPerFrame() {
    // 3-D frames carry a third coordinate, and their node count is the 3-D budget
    if (this.is3D) return (QUALITY3[this.settings.quality3 || this.settings.quality] || QUALITY3.normal).budget * 18;
    return QUALITY[this.settings.quality].budget * 14;
  }

  /**
   * Frames the recorder will actually keep: what was asked for, clipped to a
   * memory ceiling that follows the device tier. The UI reads this so the
   * number on screen is the number in use.
   */
  frameCapacity() {
    const cap = { high: 340e6, balanced: 220e6, fallback: 110e6 }[
      this.governor ? this.governor.spec.key : 'balanced'] || 220e6;
    const want = this.settings.recordedFrames ?? 600;
    return clamp(Math.round(want), 60, Math.max(60, Math.floor(cap / this.bytesPerFrame())));
  }

  fire() {
    // Re-tier from what the previous run actually cost. The node budget cannot
    // change mid-impact, so this is the one safe moment to revise it.
    if (this.governor && !this.is3D && !this.settings.deterministic && this.perf.impactFrames > 40) {
      const mean = this.perf.impactMs / this.perf.impactFrames;
      const meanSteps = this.perf.impactSubsteps / this.perf.impactFrames;
      const moved = this.governor.reviewAfterRun(mean, meanSteps, QUALITY[this.settings.quality].substeps);
      if (moved) {
        this.settings.quality = this.governor.spec.quality;
        this.settings.deviceTier = moved;
        this.bus.emit('tier-changed', { tier: moved, meanSolverMs: mean });
      }
    }
    this.perf.impactMs = 0; this.perf.impactFrames = 0; this.perf.impactSubsteps = 0;
    // FRAME RECORDER CAPACITY
    // The user asks for a frame count; memory sets the ceiling. Each frame
    // costs 14 bytes per node (two float32 positions plus six byte fields), so
    // the affordable count falls as the discretisation rises. Rather than
    // silently pick a number, the requested count is honoured up to a hard
    // memory ceiling and the resulting figure is reported in the Simulation
    // panel next to the estimate, so a phone that cannot hold 2000 frames of
    // an ultra mesh says so instead of quietly recording 600.
    this.recorder.setCapacity(this.frameCapacity());
    // A 3-D shot produces far more frames than the buffer holds, and each full
    // solver checkpoint is ~10 MB: keep the whole event at an even spacing,
    // with only a handful of checkpoints.
    this.recorder.autoThin = this.is3D;
    this.recorder.keyEvery = this.is3D ? Math.max(20, 2 * Math.ceil(this.recorder.maxFrames / 8)) : 20;
    this.reset();
    this.state = 'flight';
    this.paused = false;
    this.log.add(0, 'fire',
      `FIRE — ${this.projectile.type.name} at ${this.projectile.speed.toFixed(0)} m/s, ` +
      `${(this.projectile.mass * 1000).toFixed(0)} g, ${(this.projectile.ke / 1e6).toFixed(2)} MJ`,
      SEV.MAJOR, this.projectile.describe());
    this.analytics = analyticPanel({ projectile: this.projectile, scene: this.scene, rha: getMaterial('rha') });
    this.bus.emit('fired');
    return this;
  }

  // ---------------------------------------------------------------- update

  /** @param {number} realDt seconds of wall-clock time since the last frame */
  update(realDt) {
    const t0 = performance.now();
    const sim0 = this.simTime;
    this.perf.stepsLastFrame = 0;
    if (this.state === 'idle' || this.state === 'done') { this.perf.msLastFrame = 0; return; }

    let budgetSteps = 0;
    if (this.paused) {
      if (this.pendingSteps <= 0) { this.perf.msLastFrame = 0; return; }
      budgetSteps = this.pendingSteps;
      this.pendingSteps = 0;
    }

    // deterministic 3-D runs take a fixed 4 steps per update
    const q = this.is3D ? { substeps: 4 } : QUALITY[this.settings.quality];
    const scale = (this.settings.autoSlow && (this.state === 'impact' || this.state === 'settle'))
      ? this.settings.impactTimeScale : this.settings.timeScale;
    let want = clamp(realDt, 0, 0.05) * scale;

    if (this.state === 'flight') {
      // THE APPROACH IS NOT WHERE THE INFORMATION IS.
      //
      // Free flight is a rigid body on a straight line - exactly integrable,
      // and nothing about the outcome depends on how finely it is resolved.
      // Resolving it at the ordinary time scale means a HEAT round, whose
      // defaults are a 1.8 m standoff at 300 m/s, spends 6 ms of SIMULATED
      // time getting to the plate. At 1/4000 that is roughly 1400 frames, or
      // about 24 SECONDS of real time watching a stationary picture before
      // anything happens at all. Fire a cassette scenario and it is
      // indistinguishable from "the ERA does nothing".
      //
      // So the step is scaled to the distance left to run: the approach takes
      // about the same short wall-clock time whatever the standoff and muzzle
      // velocity. `flightPhase` still sub-steps at a fixed 1.5 mm of travel,
      // so the trajectory, the sabot discard point and the moment of contact
      // are bit-for-bit what they were - only the number of frames spent
      // getting there changes.
      const pf = this.projectile;
      const [ux, uy] = normalize(pf.vx, pf.vy);
      const hit = this.scene.raycast(pf.x, pf.y, ux, uy, 60).find((h) => !h.layer.passed);
      if (hit) {
        const frames = Math.max(1, this.settings.approachFrames ?? 40);
        want = Math.max(want, (hit.t / Math.max(pf.speed, 1)) / frames);
      }
      this.flightPhase(want);
    } else if (this.state === 'debris') {
      this.debrisPhase(want);
    } else if (this.state === 'impact' || this.state === 'settle') {
      const wantSteps = this.solver ? Math.ceil(want / Math.max(this.solver.dt, 1e-12)) : q.substeps;
      const maxSteps = this.paused ? budgetSteps : this.adaptiveSubsteps(q, wantSteps);
      this.impactPhase(want, maxSteps);
    }

    this.perf.msLastFrame = performance.now() - t0;
    this.perf.avgMs = this.perf.avgMs * 0.85 + this.perf.msLastFrame * 0.15;
    // The rate the impact is ACTUALLY playing at (simulated seconds per real
    // second), smoothed. Past what the device can compute per frame it falls
    // short of the chosen time scale, and the UI shows the real figure rather
    // than letting the menu promise a speed the phone is not delivering.
    if ((this.state === 'impact' || this.state === 'settle') && !this.paused && realDt > 0) {
      const r = (this.simTime - sim0) / realDt;
      this.perf.playRate = this.perf.playRate ? this.perf.playRate * 0.9 + r * 0.1 : r;
    }
    if ((this.state === 'impact' || this.state === 'settle') && this.perf.stepsLastFrame > 0) {
      const per = this.perf.msLastFrame / this.perf.stepsLastFrame;
      this.perf.stepMs = this.perf.stepMs ? this.perf.stepMs * 0.8 + per * 0.2 : per;
    }
    if (this.state === 'impact') {
      this.perf.impactMs += this.perf.msLastFrame;
      this.perf.impactSubsteps += this.perf.stepsLastFrame;
      this.perf.impactFrames++;
    }
    if (this.settings.recordFrames && this.domain) this.recorder.capture(this);
    else if (this.settings.recordFrames) this.recorder.capture(this);
  }

  /**
   * Keep the frame inside its budget. The number of CFL sub-steps per rendered
   * frame is the only free variable that trades wall-clock smoothness against
   * how fast the event plays out; the physics per step is unchanged either way.
   */
  adaptiveSubsteps(q, wantSteps = q.substeps) {
    // DETERMINISM. The sub-step count below is chosen from measured wall-clock
    // time, which means the same scenario advances a different amount of
    // simulated time on a fast machine than on a slow one - identical runs were
    // measured ending at 2501, 2505 and 2504 us and giving different surviving
    // masses. That is fine for an interactive frame budget and fatal for
    // anything that has to reproduce: a regression check, a replay, a
    // comparison between two configurations. Setting `deterministic` fixes the
    // count so a run depends only on its inputs.
    if (this.settings.deterministic) return q.substeps;
    if (this.is3D) {
      // A 3-D step costs tens of milliseconds, so the frame rate is set by the
      // solver, not the display. Take as many steps as fit in ~45 ms (about
      // 20 frames a second) and never more than the time scale asks for.
      const per = this.perf.stepMs || 30;
      const n3 = clamp(Math.floor(45 / per), 1, 24);
      this.perf.substeps = Math.max(1, Math.min(n3, wantSteps));
      return this.perf.substeps;
    }
    const ms = this.perf.avgMs;
    let n = this.perf.substeps || q.substeps;
    // FASTER PLAYBACK. The quality level's sub-step count used to be a hard
    // ceiling, which meant the impact could never play faster than about
    // 1:10,000 however the time scale was set - the solver simply stopped at
    // its few steps per frame. When the chosen scale asks for more steps than
    // that, the ceiling rises to what was asked (up to 64), and the frame is
    // allowed to take up to ~33 ms (30 fps) to deliver it. The physics per
    // step is identical; only how much of it is shown per frame changes.
    const fast = wantSteps > q.substeps;
    const cap = fast ? Math.min(64, wantSteps) : q.substeps;
    const slowMs = fast ? 33 : 22, quickMs = fast ? 24 : 12;
    // The thresholds are deliberately loose. Trimming sub-steps aggressively
    // keeps the frame rate high but stretches a 350 us event over a minute of
    // wall time, which is worse than running at 40 fps. Prefer a slightly
    // lower frame rate over a crawling event.
    if (ms > slowMs && n > 1) n = fast ? Math.max(1, Math.floor(n * 0.8)) : n - 1;
    else if (ms < quickMs && n < cap) n = fast ? n + Math.max(1, Math.ceil(n * 0.25)) : n + 1;
    this.perf.substeps = clamp(n, 1, cap);
    return this.perf.substeps;
  }

  /** Ask for N solver sub-steps on the next update while paused. */
  requestSteps(n) { this.pendingSteps = n; }

  // ---------------------------------------------------------------- flight

  flightPhase(wantDt) {
    const p = this.projectile;
    let remaining = wantDt;
    let guard = 0;
    while (remaining > 1e-12 && guard++ < 400) {
      const v = Math.max(p.speed, 1);
      const dt = Math.min(remaining, 0.0015 / v);
      p.step(dt);
      this.simTime += dt;
      remaining -= dt;

      const petals = p.tryDiscardSabot();
      if (petals) {
        for (const q of petals) this.fragments.add({ ...q, bornAt: this.simTime, source: 'sabot' });
        this.log.add(this.simTime, 'sabot-discard',
          `Sabot discarded at ${p.distance.toFixed(2)} m — ${(p.mass * 1000).toFixed(0)} g penetrator continues`,
          SEV.NOTE);
      }

      // approach test against the meshable target (a plate already passed
      // analytically is behind the round, hole and all)
      const [dx, dy] = normalize(p.vx, p.vy);
      const hits = this.scene.raycast(p.x, p.y, dx, dy, 60).filter((h) => !h.layer.passed);
      if (hits.length === 0) {
        if (p.x > this.scene.depth + 1.0 || Math.abs(p.y) > 6) {
          this.log.add(this.simTime, 'miss', 'Projectile passed the target array without contact', SEV.NOTE);
          this.finish('miss');
          return;
        }
      } else if (hits[0].t < Math.max(0.02, this.projectile.geom.penDiameter * 1.2)) {
        if (this.passThinPlate(hits)) continue;
        this.beginImpact(hits);
        return;
      }
      this.fragments.step(dt, this.scene, this.simTime, this.internals);
    }
  }

  // ---------------------------------------------------------------- meshing

  meshPlan() {
    const p = this.projectile;
    const q = QUALITY[this.settings.quality];
    const chemical = p.type.family === 'chemical';
    const cal = p.cfg.caliber ?? p.geom.refDiameter;
    let refD, corridorCal;
    if (chemical) {
      refD = cal / (p.cfg.type === 'heat' ? 6 : 5.5);
      corridorCal = p.cfg.type === 'heat' ? 1.35 : 1.7;
    } else {
      refD = p.geom.penDiameter;
      corridorCal = 5.5;
    }
    const dx0 = refD / q.across;
    // The corridor is the deformable region. Everything outside it is drawn as
    // static geometry and enters only through the boundary treatment, so
    // widening it enlarges the part of the plate that can actually crater,
    // crack and spall. At a fixed node budget a wider corridor means a coarser
    // lattice, which is the trade the user is making with this control.
    // The plate term is capped at ten penetrator diameters. Disturbance from a
    // hit reaches a few diameters, not the whole plate thickness; uncapped, a
    // 30 mm rod into 850 mm of RHA got a 0.8 m wide corridor and, at a fixed
    // node budget, a lattice 13 mm coarse - two nodes across the rod, which
    // eroded as a ragged chain and penetrated at 0.4 of Tate. Shells are
    // unaffected: ten of their diameters is wider than any plate they face.
    const plateTerm = chemical ? this.scene.losTotal : Math.min(this.scene.losTotal, 10 * refD);
    let width = Math.max(corridorCal * (chemical ? cal : refD), 0.95 * plateTerm, 0.05);
    // A BLAST NEEDS PLATE AROUND IT
    // HE and HESH load a footprint more than a calibre across, and the corridor
    // used to be 1.7 calibres wide - so the loaded patch WAS the corridor, held
    // only by the clamped rows at its two edges, and a 50 mm plate came out as
    // a free strip blown half a metre into the compartment. The corridor now
    // reaches past the free zone, so the footprint is surrounded by plate that
    // bends and holds, and only the far edges stand in for the hull.
    if (this.isBlast()) width = Math.max(width, 2 * this.blastFreeHalf() + 12 * dx0);
    width *= this.settings.corridorScale ?? 1;
    // ERA AGAINST A SHAPED CHARGE NEEDS RESOLUTION
    // Measured with an inert cassette of identical mesh as the control: at the
    // Normal node budget (4.2 mm lattice) a light cassette's 3 mm plates are
    // sub-lattice, the jet tears an ~80 mm hole in them, and the flying plates
    // never meet the jet again - the live cassette came out WORSE than inert
    // (133 vs 90 mm into the main plate). At the Ultra budget (2.9 mm) the
    // same pair gives live 176 mm against inert perforating all 250 mm. So a
    // shaped charge facing a live cassette is meshed at no less than Ultra.
    let budget = q.budget, eraFloor = false;
    if (p.cfg.type === 'heat' && this.scene.activeLayers().some((L) => L.eraPart === 'charge' && L.mat.detVel > 0)) {
      if (budget < QUALITY.ultra.budget) { budget = QUALITY.ultra.budget; eraFloor = true; }
    }
    return { dx0, refD, width, chemical, budget, mRatio: q.mRatio, eraFloor };
  }

  /** HE and HESH: rounds whose effect on the plate is a contact blast. */
  isBlast() {
    const t = this.projectile?.cfg.type;
    return t === 'he' || t === 'hesh';
  }

  /**
   * Radius of plate a blast loads. HESH squashes into a pancake about two
   * calibres across, in contact. A nose-fuzed HE shell bursts with its charge
   * a calibre or more off the plate, so its products and nose fragments
   * spread over a wider patch; that patch is measured at the burst (see
   * detonateShell) and bounded by the figure used here for meshing.
   */
  blastFootprint() {
    const p = this.projectile, cal = p.cfg.caliber || p.geom.refDiameter;
    return (p.cfg.type === 'hesh' ? 1.0 : 1.6) * cal;
  }

  /** Half-width of the plate left free to respond to a blast (see meshPlan). */
  blastFreeHalf() {
    return this.blastFootprint() + TUNE.freeZoneBlast * this.scene.losTotal;
  }

  beginImpact(hits) {
    const p = this.projectile;
    const [dirx, diry] = normalize(p.vx, p.vy);
    // curved layers are measured in their frame at the point this shot meets
    // them; flat layers are unaffected (see Scene.aimAt)
    this.scene.aimAt(p.x, p.y, dirx, diry);
    const built = this.is3D ? buildDomain3(this, hits) : this.buildDomain2(hits, dirx, diry);
    const { dom, plan, dx, length } = built;
    if (!this.is3D && sliceClass(p) === 'naval') {
      this.log.add(this.simTime, 'engine-limit',
        'The 2-D slice does not represent battleship-calibre shells against thick plate: the slab of '
        + 'plate ahead of the shell shears out as one plug, and penetration comes out far too high. '
        + 'Switch to the 3-D engine for naval targets (MODEL.md 7c).', SEV.MAJOR);
    }

    this.domain = dom;
    this.solver = built.solver;
    this.cassettes = buildCassettes(this.scene, dom);
    this.eraLastT = this.simTime;
    this.state = 'impact';
    this.impactStartTime = this.simTime;
    this.impactKE0 = this.solver.kinetic();
    this.projectile.state = 'meshed';
    this.coastMode = false;
    this.contactSeen = false;
    this.progressMark = 0;
    this.lastProgressTime = null;
    this.truncationLogged = false;

    // record what was actually meshed so the user can audit the discretisation
    this.meshInfo = {
      particles: dom.n, bonds: dom.nb, dx, delta: dom.delta, slab: dom.slab, dim: dom.dim || 2,
      width: plan.width, length, dt: this.solver.dt,
      acrossPenetrator: p.geom.penDiameter / dx,
      throughThickness: this.scene.activeLayers().map((L) => L.thickness / dx),
    };
    this.log.add(this.simTime, 'mesh',
      `${dom.dim === 3 ? '3-D lattice' : 'Continuum domain'} built — ${dom.n} nodes${dom.dim === 3 ? ' (half, mirrored)' : ''}, `
      + `${dom.nb} bonds, dx = ${(dx * 1000).toFixed(2)} mm, dt = ${(this.solver.dt * 1e9).toFixed(0)} ns`,
      SEV.INFO, this.meshInfo);
    if (plan.overBudget) {
      this.log.add(this.simTime, 'over-budget',
        `This shot needs ${dom.n} nodes, more than the ${plan.budget} the quality level allows: a slender `
        + 'penetrator is never meshed below four nodes across, and the target is thick. It will run slower.', SEV.NOTE);
    }
    if (plan.eraFloor) {
      this.log.add(this.simTime, 'era-resolution',
        'Shaped charge against live ERA: meshed at the Ultra node budget whatever the quality setting, '
        + 'because below it the cassette plates are too coarse to meet the jet (see MODEL.md 5.1a)', SEV.NOTE);
    }
    // A layer thinner than a couple of lattice spacings is not being simulated
    // as a layer, and anything that depends on it behaving like one - an ERA
    // cassette's plates above all - will be wrong. Say so rather than quietly
    // producing a number.
    const through = this.meshInfo.throughThickness;
    let worst = Infinity, worstIdx = -1;
    through.forEach((t, i) => { if (t < worst) { worst = t; worstIdx = i; } });
    this.meshInfo.minNodesThroughLayer = worst;
    if (worstIdx >= 0 && worst < 2) {
      const L = this.scene.activeLayers()[worstIdx];
      this.log.add(this.simTime, 'under-resolved',
        `${L.label || L.mat.name} is ${(L.thickness * 1000).toFixed(1)} mm against a `
        + `${(dx * 1000).toFixed(2)} mm lattice — ${worst.toFixed(1)} nodes through it. `
        + `A layer this thin cannot behave as a plate: raise Discretisation or narrow the `
        + `deformable zone before trusting anything that depends on it.`, SEV.MAJOR);
    }
    this.log.add(this.simTime, 'contact', 'Continuum phase armed — projectile within a few lattice spacings', SEV.NOTE);
    this.bus.emit('impact-begin', {
      // a sensible viewing scale: about a dozen calibres across the frame
      span: Math.max(this.projectile.geom.penDiameter * 14, this.scene.losTotal * 3.2, plan.width * 0.55),
      x: p.x, y: p.y,
    });
  }

  /** Size and build the 2-D slice for the shot about to land. */
  buildDomain2(hits, dirx, diry) {
    const p = this.projectile;
    const plan = this.meshPlan();

    // corridor extent: from behind the tail to past the last thing it can reach
    const back = p.geom.length + 6 * plan.dx0;
    const deepest = Math.max(
      hits[hits.length - 1].tExit,
      ...this.scene.modules.map((m) => Math.hypot(m.x - p.x, m.y - p.y) + Math.max(m.w, m.h)),
      0.05,
    );
    const originX = p.x - dirx * back;
    const originY = p.y - diry * back;
    const length = back + deepest + 0.10;

    // Tune the lattice spacing to *use* the particle budget: the finer the
    // lattice the more of the crater, channel and spall structure is resolved,
    // so we refine until we are just inside the budget rather than settling
    // for whatever the nominal spacing gives.
    const target = plan.budget * 0.82;
    const dxMin = Math.max(0.0004, plan.dx0 * 0.28);
    // THIN LAYERS SET THE COARSE BOUND TOO
    // The lattice used to be sized from the penetrator and the node budget
    // alone. An array containing a thin layer - an ERA cassette's 3 mm plates,
    // a stand-off screen - was then meshed at a spacing coarser than the layer
    // itself: measured at 0.7 nodes through an ERA plate, which is not a plate
    // at all. It cannot erode a jet, it can only be pushed aside, and a live
    // cassette came out WORSE than an inert one because detonation cleared the
    // charge from the jet's path without the plates ever doing any work.
    // A layer needs a few nodes through it before it behaves like one.
    let thinnest = Infinity;
    for (const L of this.scene.activeLayers()) if (!L.passed && L.thickness < thinnest) thinnest = L.thickness;
    const dxThin = isFinite(thinnest) ? thinnest / MIN_NODES_THROUGH_LAYER : Infinity;
    // the coarse bound follows the mesh reference diameter, not the nominal
    // penetrator: for a shaped charge the "penetrator" is the jet, which is far
    // too fine to be the thing that limits how coarse the lattice may go
    const dxMax = Math.min(0.030, dxThin, Math.max(plan.refD / 3, plan.dx0 * 2.5));
    let dx = clamp(plan.dx0, dxMin, dxMax);
    let width = plan.width;
    // Below this the corridor stops being a corridor: it has to hold the
    // channel, the crater lip and enough plate either side of them to react.
    // Trading width for resolution is bounded - narrowing without limit would
    // clip the array rather than resolve it.
    const widthFloor = Math.max(0.55 * plan.width, 4 * plan.refD, 0.05);
    let dom = null, count = 0;
    for (let attempt = 0; attempt < 7; attempt++) {
      dom = this.assembleDomain({ dx, width, length, originX, originY, dirx, diry, mRatio: plan.mRatio });
      count = dom.countSites();
      const ratio = count / target;
      if (ratio > 1.0) {
        dx = clamp(dx * Math.sqrt(ratio) * 1.02, dxMin, dxMax);
      } else if (ratio < 0.62 && dx > dxMin * 1.02) {
        dx = clamp(dx * Math.sqrt(Math.max(ratio, 0.2)), dxMin, dxMax);
      } else break;
    }
    // Hard enforcement: the budget is what keeps the frame inside its time box.
    // Narrow the corridor before coarsening the lattice. Meshing 300 mm of
    // plate that mostly sits still is worth less than resolving the few
    // millimetres that are actually doing the work, and coarsening first is
    // what produced the sub-lattice ERA plates described above.
    let guard = 0;
    while (count > plan.budget && guard++ < 16) {
      if (width > widthFloor * 1.02) width = Math.max(widthFloor, width * 0.88);
      else dx = Math.min(0.030, dx * 1.14);
      dom = this.assembleDomain({ dx, width, length, originX, originY, dirx, diry, mRatio: plan.mRatio });
      count = dom.countSites();
    }
    plan.width = width;
    dom.plateRatio = this.targetStrengthRatio();
    // The softening exists to stop the rod body upsetting in the CHANNEL
    // (see targetStrengthRatio); applied to the whole plate it also weakened
    // the rear of a thick plate, which then sheared out ahead of the rod as
    // a plug from 16 rod diameters away. Kept to the channel it cuts 3BM15's
    // ballistic limit from 1.62x to 1.39x Lanz-Odermatt while semi-infinite
    // depth moves only from 0.88 to 0.83 of it. MODEL.md 7a.
    dom.plateRatioBand = TUNE.rodSoftBand * plan.refD;
    dom.build();
    // THE PLATE DOES NOT HINGE OVER THE WHOLE CORRIDOR
    // A real plate is held by the hull around it in every direction, and a
    // local hit deflects only the few thicknesses nearest the shot. The slice
    // has no such support, so left free across the corridor it behaves as a
    // 400 mm strap: it dishes like taffy, tears from its clamps and flaps open
    // while the shot slips through the gap. Everything beyond a free zone sized
    // to the penetrator and the line-of-sight thickness is held instead.
    // HE and HESH used to be exempt (free zone = infinity), so the blast shoved
    // the whole meshed strip of plate backward as a free body - a 50 mm plate
    // section ended up 200 mm inside the compartment behind it. A blast loads a
    // footprint about a calibre or two across, and the plate around that is
    // held by the hull exactly as it is for a kinetic round. HEAT keeps its old
    // treatment: its jet is narrow and its calibration was done without one.
    const freeHalf = this.isBlast() ? this.blastFreeHalf()
      : plan.chemical ? Infinity
        : TUNE.freeZoneD * plan.refD + TUNE.freeZoneT * this.scene.losTotal;
    dom.applyLateralBC((x, y) => !!this.scene.isSolid(x, y), freeHalf);
    return { dom, solver: new PDSolver(dom), plan, dx, length };
  }

  assembleDomain({ dx, width, length, originX, originY, dirx, diry, mRatio }) {
    const p = this.projectile;
    const dom = new PDDomain({
      dx, mRatio, slab: p.slab, origin: [originX, originY], dir: [dirx, diry],
      length, width, seed: this.settings.seed,
    });

    // --- projectile parts (filler/cavity first so it wins the point test) --
    let bodyId = 1;
    const parts = p.meshParts();
    const heatLinerOnly = p.cfg.type === 'heat';
    for (const part of parts) {
      if (heatLinerOnly && part.role !== 2) continue;
      if (heatLinerOnly && !/liner/.test(part.label)) continue;
      dom.addSolid({
        poly: p.worldPoly(part.poly),
        material: part.mat,
        bodyId: bodyId++,
        bondGroup: 1000,
        role: part.role === 1 ? ROLE.PENETRATOR : part.role === 3 ? ROLE.FILLER : ROLE.PROJ_AUX,
        vel: [p.vx, p.vy],
        scale: part.scale,
        massMul: part.massMul,
        // a slender kinetic rod's material has to flow, not shatter, to erode
        failMul: (part.role === 1 && ['apds', 'apfsds'].includes(p.cfg.type)) ? TUNE.rodDuctility : 1,
        strengthMul: (part.role === 1 && ['apds', 'apfsds'].includes(p.cfg.type))
          ? TUNE.rodStrength * flowStress(part.mat, TUNE.rodHardening) / flowStress(part.mat) : 1,
        label: part.label,
        partRef: part,
        // carry the stated mass, not whatever the lattice happens to sample
        massTarget: true,
        // hard nose, tougher body (a graded shot steel; others ignore it)
        gradientAxis: (x, y) => p.axialFraction(x, y),
      });
    }

    // --- armour layers ----------------------------------------------------
    let group = 1;
    // the slice's plate strength for this class of round (TUNE.classPlate),
    // and how much a sloped plate's slab deepens for it (TUNE.rodObliqueDepth)
    const classPlate = slicePlateFactor(p);
    const sliceObliqueDepth = sliceClass(p) === 'rod' ? TUNE.rodObliqueDepth : TUNE.obliqueDepth;
    this.scene.activeLayers().forEach((L, idx) => {
      if (L.passed) return;      // perforated in flight; nothing left to mesh
      const prevBonded = L.bonded && idx > 0;
      const g = prevBonded ? group : ++group;
      dom.addSolid({
        poly: L.poly, material: L.mat, bodyId: 100 + idx, bondGroup: g,
        role: ROLE.ARMOUR, layerIdx: idx, label: L.label || L.mat.name,
        strengthMul: obliquityStrength(L.shotSlope ?? L.slope ?? 0) * classPlate,
        scale: obliquityDepth(L.shotSlope ?? L.slope ?? 0, sliceObliqueDepth),
        gradientAxis: (x, y) => L.depthAt(x, y) / L.thickness,
      });
    });
    return dom;
  }

  // ---------------------------------------------------------------- impact

  impactPhase(wantDt, maxSteps) {
    const s = this.solver, d = this.domain;
    let advanced = 0;
    let steps = 0;
    const wantSteps = this.paused ? maxSteps : clamp(Math.round(wantDt / s.dt), 0, maxSteps);

    while (steps < Math.max(1, wantSteps)) {
      const dtc = this.maybeCoast();
      if (dtc > 0) {
        advanced += dtc;
        this.simTime += dtc;
      } else {
        if (this.coastDirty) {
          // positions jumped during coasting; the stored forces are stale
          s.refreshContactSet();
          s.computeForces();
          this.coastDirty = false;
          this.coastMode = false;
        }
        // step() may select a different dt for the NEXT step. Account for
        // the interval it actually integrated, including fragment transport.
        const dt = s.step();
        advanced += dt;
        this.simTime += dt;
      }
      steps++;
      // Latch transient activity before the next step overwrites the solver's
      // counters. Event ordering must not depend on substeps per video frame.
      this.observeContact();
      // ERA initiation is an integral over the shock, and a shock transit
      // through a 6 mm charge lasts under a microsecond, so it is sampled
      // twice as often as the fuze check to avoid stepping over the peak.
      if (steps % 2 === 0) this.stepEra();
      if (steps % 4 === 0) this.checkFuze();
    }
    this.perf.stepsLastFrame = steps;
    this.checkFuze();
    this.stepEra();
    this.checkModuleStrikes();
    this.fragments.step(advanced, this.scene, this.simTime, this.internals);
    // Escapees already reached the end of this interval in the node solver.
    // Hand them over AFTER advancing older fragments, so they are not moved
    // through the same interval twice or shown with an invented motion trail.
    this.promoteEscapees();
    this.updateStats();

    // settle / finish detection - only once the projectile has actually
    // touched something, otherwise the approach across the standoff gap would
    // read as "quiet" and end the run before the impact
    const armourKE = s.kineticOf(ROLE.ARMOUR);
    // QUIET MUST OUTLAST A GLANCING FIRST TOUCH
    // On a sloped plate the nose can brush the face and register contact for a
    // step or two, then register none for a few microseconds while the next
    // part of the nose reaches the surface. A fixed 4 us of silence closed the
    // run in that gap - four microseconds after first contact, with the round
    // still in flight - and reported "no penetration, depth 0". The silence has
    // to last for the round to cross a few lattice spacings at its own speed.
    const vApproach = Math.max(this.projectile.speed || 0, 50);
    const quietGap = Math.max(4e-6, 3 * d.dx / vApproach);
    // armour layers resting against each other are in contact for ever and
    // say nothing about the impact; only contact involving the projectile counts
    const quiet = this.contactSeen && !(s.maxProjContact > 0) && s.brokenThisStep === 0
      && (this.simTime - (this.lastActivity ?? 0)) > quietGap;
    // WHEN THE RESOLVED WINDOW CLOSES
    //
    // This used to be a fixed clock: `elapsed > maxEventTime` and the run was
    // over. Measurement showed that cap was ending essentially EVERY run - a
    // 120 mm long rod fired at 600 mm of RHA was cut off 400 mm in, still
    // travelling at about 1000 m/s, and reported as "did not perforate,
    // residual 1000 m/s". That is not a result, it is a stopwatch expiring
    // mid-event, and it reads exactly like a round that never slows down.
    //
    // Penetration time scales with depth: a rod eating through half a metre
    // of steel at a penetration velocity of order 1 km/s genuinely needs
    // milliseconds. So the window now closes when the PHYSICS is finished:
    //
    //   - the penetrator has stopped making progress into the array for a
    //     sustained period (it is stopped, deflected, or fully consumed), or
    //   - it has left the back of the array and is no longer in contact.
    //
    // `maxEventTime` is kept only as the minimum window, so short events still
    // get their full resolved period. A separate, much larger backstop bounds
    // pathological runs - and when THAT one fires the result is explicitly
    // flagged as truncated rather than reported as though the round stopped.
    const elapsed = this.simTime - (this.trueContactTime ?? this.simTime);
    const minWindow = this.settings.maxEventTime ?? 3.5e-4;

    // "Progress" is penetration into the armour, not flight: armourDefeated is
    // bounded by the plate, so it stops growing the moment the round is
    // through or stalled, whereas depth keeps counting as debris flies on.
    const prog = this.stats.armourDefeated || 0;
    if (prog > (this.progressMark ?? 0) + d.dx * 0.5) {
      this.progressMark = prog;
      this.lastProgressTime = this.simTime;
    }
    const sinceProgress = this.simTime - (this.lastProgressTime ?? this.trueContactTime ?? this.simTime);
    // Progress is counted in half-spacings, so the wait must scale with the
    // spacing: a fixed 80 us asked a battleship shell, meshed 54 mm coarse, to
    // advance 27 mm every 80 us - faster than 340 m/s - or be declared stopped.
    // A 15-inch shell 145 mm into its plate at 410 m/s was cut off that way
    // and turned into debris, and the naval rounds read 0.6 of de Marre. The
    // window now waits for the penetration rate to fall below ~60 m/s.
    const stallWindow = Math.max(this.settings.stallTime ?? 8e-5, (0.5 * d.dx) / 60);
    const stalled = this.contactSeen && sinceProgress > stallWindow;

    const hardCap = this.settings.maxEventTimeHard ?? 6e-3;
    const truncated = this.contactSeen && elapsed > hardCap;
    if (truncated && !this.truncationLogged) {
      this.truncationLogged = true;
      this.stats.truncated = true;
      this.log.add(this.simTime, 'truncated',
        `Resolved window hit its ${(hardCap * 1e3).toFixed(1)} ms backstop with the round still `
        + `making progress — the reported depth and residual velocity are a LOWER BOUND, `
        + `not a final state`, SEV.MAJOR);
    }
    const overrun = this.contactSeen && ((stalled && elapsed > minWindow) || truncated);
    // A meshed shot that never touches anything - it missed inside the
    // corridor, or the remnant left without contacting a later layer - would
    // otherwise sit in the impact regime forever with nothing to resolve.
    if (!this.contactSeen && this.simTime - this.impactStartTime > 3e-3) {
      this.log.add(this.simTime, 'no-contact',
        'Projectile left the meshed corridor without contacting the array', SEV.NOTE);
      this.finish('miss');
      return;
    }
    if (this.state === 'impact' && (overrun || (quiet && armourKE < Math.max(this.impactKE0 * 0.004, 1)))) {
      this.state = 'settle';
      this.settleTime = this.simTime;
      this.log.add(this.simTime, 'settle', 'Contact phase complete — residual state settling', SEV.NOTE);
    }
    if (this.state === 'settle') {
      // bleed residual elastic ringing so the permanent set is what remains
      const vz = d.dim === 3 ? d.vz : null;
      for (let i = 0; i < d.n; i++) {
        if (!d.alive[i]) continue;
        const sp = vz ? Math.hypot(d.vx[i], d.vy[i], vz[i]) : Math.hypot(d.vx[i], d.vy[i]);
        if (sp < 120) { d.vx[i] *= 0.90; d.vy[i] *= 0.90; if (vz) vz[i] *= 0.90; }
      }
      if (this.simTime - this.settleTime > 4e-5 && this.fragments.liveCount === 0) this.beginDebris('settled');
      else if (this.simTime - this.settleTime > 1.2e-4) this.beginDebris('settled');
    }
  }

  /**
   * COAST FAST-FORWARD
   * ------------------
   * Crossing a standoff gap or an air gap in a spaced array is pure free
   * flight: no contact, no bond activity, plate quiet. Resolving that at the
   * CFL step would burn thousands of steps on nothing. When the *smallest*
   * clearance between any moving node and any solid is comfortably larger
   * than the lattice spacing, the moving material is advanced ballistically
   * by a step sized so it cannot cross that clearance. As soon as the gap
   * closes to a few lattice spacings, coasting stops and every step is
   * resolved again.
   *
   * @returns {number} simulated seconds advanced, or 0 if the caller must
   *                   take a normal solver step instead.
   */
  maybeCoast() {
    const s = this.solver, d = this.domain;
    if (this.state === 'settle' || this.contactSeen) return 0;
    if (s.maxProjContact > 0 || s.brokenThisStep > 0) return 0;

    let vmax = 0, armKE = 0;
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i]) continue;
      const v2 = d.vx[i] * d.vx[i] + d.vy[i] * d.vy[i];
      if (d.role[i] === ROLE.ARMOUR) { armKE += 0.5 * d.mass[i] * v2; continue; }
      if (v2 > vmax) vmax = v2;
    }
    vmax = Math.sqrt(vmax);
    if (vmax < 50) return 0;
    if (armKE > Math.max(this.impactKE0 * 0.004, 2)) return 0;

    // smallest gap between any moving node and any solid surface
    let clearance = 0.8;
    const layers = this.scene.activeLayers();
    for (let i = 0; i < d.n && clearance > 0; i++) {
      if (!d.alive[i] || d.role[i] === ROLE.ARMOUR) continue;
      if (d.vx[i] * d.vx[i] + d.vy[i] * d.vy[i] < 2500) continue;
      for (const L of layers) {
        if (pointInPoly(L.poly, d.px[i], d.py[i])) return 0;
        const dd = distToPolyEdge(L.poly, d.px[i], d.py[i]);
        if (dd < clearance) clearance = dd;
      }
    }
    for (const m of this.scene.modules) {
      if (m.type !== 'void') clearance = Math.min(clearance, Math.max(m.w, m.h) * 0.5);
    }
    // too close to be worth it: resolve properly
    if (clearance < d.dx * 4) { this.coastMode = false; return 0; }

    const dt = clamp(0.35 * clearance / vmax, s.dt, s.dt * 500);
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i]) continue;
      if (d.vx[i] * d.vx[i] + d.vy[i] * d.vy[i] < 400) continue;
      d.px[i] += d.vx[i] * dt;
      d.py[i] += d.vy[i] * dt;
      if (d.dim === 3) d.pz[i] = Math.abs(d.pz[i] + d.vz[i] * dt);
    }
    s.time += dt;
    this.coastMode = true;
    this.coastDirty = true;
    return dt;
  }

  // ------------------------------------------------------- event hooks

  observeContact() {
    const s = this.solver, d = this.domain;
    // FIRST CONTACT IS THE PROJECTILE'S. Two armour layers that touch without
    // being bonded press on each other from the first step; counting that as
    // contact started the stall clock while a 38 cm shell was still half a
    // metre short of a belt with a teak backing, and the run ended before it
    // arrived ("no penetration").
    if (!s || !d || !(s.maxProjContact > 0 || s.brokenThisStep > 0)) return;
    this.lastActivity = this.simTime;
    if (this.contactSeen) return;
    this.contactSeen = true;
    this.trueContactTime = this.simTime;
    let bx = 0, by = 0, bs = -Infinity;
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i] || d.role[i] === ROLE.ARMOUR) continue;
      const sPos = (d.px[i] - d.ox) * d.ax + (d.py[i] - d.oy) * d.ay;
      if (sPos > bs) { bs = sPos; bx = d.px[i]; by = d.py[i]; }
    }
    this.stats.impactX = bx; this.stats.impactY = by;
    this.log.add(this.simTime, 'first-contact',
      `First resolved contact at (${(bx * 1000).toFixed(0)}, ${(by * 1000).toFixed(0)}) mm`, SEV.MAJOR);
  }

  checkFuze() {
    const p = this.projectile;
    const fz = p.type.fuze;
    if (!fz || p.detonated) return;
    // HEAT currently meshes only its liner. It is an imposed formation model,
    // not a conventional shell with filler nodes to detonate later. Sending
    // it through detonateShell() reported a spurious "filler consumed" dud.
    if (p.cfg.type === 'heat') {
      if (p.fuzeState !== 'safe') return;
      p.fuzeTimer = this.simTime;
      p.detonated = true;
      this.log.add(this.simTime, 'jet-model', 'Simplified HEAT model selected: imposed liner formation at continuum handoff', SEV.NOTE);
      const formed = this.formJet();
      p.fuzeState = formed ? 'functioned' : 'dud';
      if (!formed) this.log.add(this.simTime, 'jet-unavailable', 'No liner nodes were available for the simplified formation event', SEV.MAJOR);
      return;
    }
    // a solid-shot variant of a type that can carry a charge (APBC with no
    // filler) has nothing for the fuze to initiate
    if (!p.geom.fillerCentre) return;
    if (p.fuzeState === 'safe') {
      // Meshing starts ahead of contact. Entering the continuum regime alone
      // must not start an impact-triggered event's delay clock.
      if (!this.contactSeen) return;
      p.fuzeState = 'armed';
      p.fuzeTimer = this.trueContactTime ?? this.simTime;
      this.log.add(this.simTime, 'fuze-arm',
        `Fuze armed on impact setback (${fz.kind}, ${(this.projectile.cfg.fuzeDelay ?? fz.delay) * 1e6} µs delay)`, SEV.NOTE);
    }
    if (p.fuzeState !== 'armed') return;
    const delay = this.projectile.cfg.fuzeDelay ?? fz.delay;
    if (this.simTime - p.fuzeTimer < delay) return;
    this.detonateShell();
  }

  /**
   * Advance every ERA cassette. Called on the same cadence as the fuze check:
   * initiation is a P^2*tau integral, so it only needs to see the stress state
   * a few times per shock transit, not every step.
   */
  stepEra() {
    if (!this.cassettes || !this.cassettes.length || !this.domain) return;
    const dt = this.simTime - this.eraLastT;
    if (dt <= 0) return;
    this.eraLastT = this.simTime;
    const ev = stepCassettes(this.cassettes, this.domain, this.simTime, dt,
      this.settings.eraEfficiency ?? 0.45);
    if (!ev.length) return;
    logCassetteEvents(this.log, this.simTime, ev);
    for (const e of ev) {
      if (e.kind === 'era-initiate') this.bus.emit('era-initiate', e.cassette);
    }
  }

  detonateShell() {
    const p = this.projectile, d = this.domain;
    p.detonated = true;
    p.fuzeState = 'functioned';
    // charge mass and Gurney velocity come from the filler material record
    const fillerKey = p.cfg.filler || 'compb';
    const fm = getMaterial(fillerKey);
    let cm = 0, cx = 0, cy = 0, cn = 0;
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i] || d.role[i] !== ROLE.FILLER) continue;
      cm += d.mass[i]; cx += d.px[i]; cy += d.py[i]; cn++;
    }
    if (cn === 0) {
      p.fuzeState = 'dud';
      this.log.add(this.simTime, 'fuze-dud',
        'Fuze functioned but the filler had already been consumed or dispersed — no coherent detonation',
        SEV.NOTE);
      return;
    }
    cx /= cn; cy /= cn;
    const keBefore = this.solver.kinetic();
    // 3-D: the meshed half of a body of revolution. Masses in the domain are
    // half-figures; SYM restores the real ones wherever a real quantity is
    // needed (the footprint impulse, the log).
    const d3 = d.dim === 3, SYM = d.sym || 1;
    const radius = d3 ? Math.cbrt(3 * cn * SYM / (4 * Math.PI)) * d.dx : Math.sqrt(cn) * d.dx * 0.6;
    cm *= SYM;
    // HE and HESH burst ON the plate: load its struck face with the contact
    // impulse instead of flinging it like casing (see explosive.js). APHE bursts
    // after penetrating, inside or behind the plate, where there is no single
    // struck face; it keeps the old treatment.
    let faceOpts = {}, footprint = 0;
    if (this.isBlast()) {
      // the layer the burst is against: the one owning the nearest armour node
      let best = -1, bd = Infinity;
      for (let i = 0; i < d.n; i++) {
        if (!d.alive[i] || d.role[i] !== ROLE.ARMOUR) continue;
        const q = (d.px[i] - cx) ** 2 + (d.py[i] - cy) ** 2;
        if (q < bd) { bd = q; best = i; }
      }
      const layers = this.scene.activeLayers();
      const Ls = best >= 0 ? layers[d.layer[best]] : null;
      if (Ls && Ls.depthAt) {
        const hesh = p.cfg.type === 'hesh';
        const cal = p.cfg.caliber || 0.1;
        const D = fm.detVel || 7500;
        const [tx, ty] = Ls.tangent;
        // where the charge sits relative to the plate: its nearest point's
        // stand-off and its half-width across the plate
        let stand = Infinity, half = 0;
        for (let i = 0; i < d.n; i++) {
          if (!d.alive[i] || d.role[i] !== ROLE.FILLER) continue;
          stand = Math.min(stand, -Ls.depthAt(d.px[i], d.py[i]));
          const across = (d.px[i] - cx) * tx + (d.py[i] - cy) * ty;
          half = Math.max(half, d3 ? Math.hypot(across, d.pz[i]) : Math.abs(across));
        }
        stand = Math.max(0, stand);
        // FOOTPRINT and MOMENTUM.
        // HESH squashes into a pancake about two calibres across lying on the
        // plate, which is the planar contact case: (8/27) C D.
        // HE is not in contact. A nose-fuzed shell bursts with the front of its
        // charge about a calibre and a half off the plate (the nose is in the
        // way), and the products expand before they arrive. The plate takes
        // the products' momentum heading its way - a quarter of C sqrt(2E):
        // half the products, at a mean obliquity of 60 degrees - spread over a
        // patch as wide as the stand-off plus the charge. The nose casing
        // fragments it also throws are meshed and hit the plate on their own.
        const footR = hesh ? this.blastFootprint() : clamp(stand + half, 0.6 * cal, this.blastFootprint());
        footprint = 2 * footR;
        // The planar contact result (8/27) C D is the thick-wall limit. A thin
        // plate is itself the flyer of an open-faced Gurney sandwich and takes
        // less: a 10 mm screen was being driven at 6.9 km/s, faster than the
        // explosive can throw anything. The sandwich result covers both - it
        // tends to 0.87 C sqrt(2E), the same figure, as the plate thickens.
        // (the pancake lies on the face and pushes along its normal, so the
        // plate's areal mass is taken through its normal thickness)
        const footArea = Math.PI * footR * footR;
        const J3 = hesh
          ? contactImpulse(cm / footArea, (Ls.mat.rho || 7850) * Ls.thickness, fm.gurney || 2400).impulse * footArea
          : 0.25 * cm * (fm.gurney || 2400);
        // FROM THE ROUND TO THE SLICE. The charge mass is the real one (the
        // body-of-revolution correction sees to that), but in 3D it loads a
        // disc of radius r while this section loads a strip 2r wide and one
        // slab deep. Matching impulse per unit area would give the strip
        // J3 * 2 r slab / (pi r^2) - but the strip's plug is held along two
        // edges where the disc's is held all round, half the shear per unit
        // loaded area, so at that impulse a section plugs plates a real round
        // only dents (a 105 mm HESH blew the full footprint out of 120 mm).
        // What the plate's survival turns on is the plug's kinetic energy
        // against the work to shear it out; equating that ratio between disc
        // and strip gives J3 * sqrt(2) slab / (pi r), 0.71 of the per-area
        // match. (A HESH section is cut pi/2 r deep - see buildProjectile -
        // so for HESH this is J3 / sqrt(2).)
        const i3 = J3 / (Math.PI * footR * footR);
        // (the 3-D lattice meshes the disc itself and takes the real impulse:
        // half of it, on the meshed half)
        const J2 = d3 ? J3 / SYM : J3 * Math.SQRT2 * d.slab / (Math.PI * footR);
        // DEPTH. The momentum arrives as a pulse no stronger than the
        // explosive's Chapman-Jouguet pressure (~rho D^2/4); a pulse of
        // specific impulse i at peak pressure p occupies c i / p of plate,
        // which is how deep the load is laid in, decaying linearly from the
        // face.
        const pCJ = (fm.rho || 1600) * D * D / 4;
        const cP = Math.sqrt((Ls.mat.E || 2e11) / (Ls.mat.rho || 7850));
        // A plate thinner than the pulse is simply thrown as a flyer: load
        // its whole thickness evenly.
        const depth = Math.max(cP * i3 / pCJ, 2 * d.dx);
        const flyer = depth >= 0.6 * Ls.thickness;
        const li = d.layer[best];
        this.blastAt = { layer: li, cx, cy, footR };
        faceOpts = {
          armourFace: (i) => {
            if (d.layer[i] !== li) return 0;
            const across = (d.px[i] - cx) * tx + (d.py[i] - cy) * ty;
            const rr = d3 ? Math.hypot(across, d.pz[i]) : Math.abs(across);
            if (rr > footR) return 0;
            const z = Ls.depthAt(d.px[i], d.py[i]);
            if (flyer) return 1;
            return z < depth ? 1 - Math.max(z, 0) / depth : 0;
          },
          faceNormal: Ls.normal,
          impulse: J2,
        };
      }
    }
    const info = detonate(d, {
      cx, cy, chargeMass: cm / SYM, gurneyVel: fm.gurney || 2400, radius,
      geometry: p.cfg.type === 'hesh' ? 'sandwich' : 'cylindrical',
      // the shell's axis, so a cylindrical casing bursts sideways
      axis: normalize(p.vx, p.vy),
      ...faceOpts,
    });
    info.chargeMass = cm; info.x = cx; info.y = cy; info.footprint = footprint;
    // report real masses and impulse, not the meshed half's
    info.drivenMass *= SYM; info.faceMass *= SYM; info.faceJ *= SYM;
    // The burst injects chemical energy the audit baseline knows nothing about.
    // Fold the delivered kinetic energy into E0 so the closure figure keeps
    // meaning something after a detonation.
    this.solver.E0 += Math.max(0, this.solver.kinetic() - keBefore);
    info.deliveredKE = (this.solver.kinetic() - keBefore) * SYM;
    logDetonation(this.log, this.simTime, p.type.name, info);
    this.stats.detonation = info;
    this.bus.emit('detonation', info);
  }

  /**
   * HEAT: impose the collapse outcome on the liner. The liner particles are
   * given an inward-radial collapse component plus the axial velocity gradient
   * predicted by the PER collapse model, and the peridynamic solver takes it
   * from there — the jet forms, stretches, and (at long standoff) particulates
   * on its own. Liner collapse itself is NOT simulated; see MODEL.md §5.3.
   */
  formJet() {
    const p = this.projectile, d = this.domain;
    const j = p.type.jet;
    const tip = p.cfg.jetTip ?? j.tip, tail = p.cfg.jetTail ?? j.tail;
    const [ax, ay] = normalize(p.vx, p.vy);
    const bx = -ay, by = ax;
    // apex position along the axis
    let sMin = Infinity, sMax = -Infinity;
    const idx = [];
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i] || d.role[i] !== ROLE.PROJ_AUX) continue;
      idx.push(i);
      const s = (d.px[i] - p.x) * ax + (d.py[i] - p.y) * ay;
      if (s < sMin) sMin = s;
      if (s > sMax) sMax = s;
    }
    if (!idx.length) return false;
    const keBefore = this.solver.kinetic();
    const span = Math.max(sMax - sMin, 1e-4);
    const d3 = d.dim === 3;
    for (const i of idx) {
      const s = (d.px[i] - p.x) * ax + (d.py[i] - p.y) * ay;
      const u = (d.px[i] - p.x) * bx + (d.py[i] - p.y) * by;
      const f = clamp((s - sMin) / span, 0, 1);     // 1 = apex end (jet tip)
      const vAx = tail + (tip - tail) * f;
      const collapse = 1800;                        // radial collapse velocity
      if (d3) {
        // the 3-D lattice meshes the liner already collapsed onto its axis
        // (world3.js heatSlug): only the axial gradient is imposed
        d.vx[i] = ax * vAx; d.vy[i] = ay * vAx; d.vz[i] = 0;
      } else {
        d.vx[i] = ax * vAx - Math.sign(u) * bx * collapse * clamp(Math.abs(u) / (span * 0.5), 0, 1);
        d.vy[i] = ay * vAx - Math.sign(u) * by * collapse * clamp(Math.abs(u) / (span * 0.5), 0, 1);
      }
      d.role[i] = ROLE.PENETRATOR;
    }
    this.solver.E0 += Math.max(0, this.solver.kinetic() - keBefore);
    // the liner has just become the penetrator; the cached initial penetrator
    // mass was measured before that and is now stale
    this._penMass0Domain = null;
    this.log.add(this.simTime, 'jet-formed',
      `Shaped-charge liner collapsed — imposed jet gradient ${tail.toFixed(0)}-${tip.toFixed(0)} m/s over ${(span * 1000).toFixed(0)} mm`,
      SEV.MAJOR);
    return true;
  }

  /**
   * PLATES TOO THIN FOR THE LATTICE
   * The lattice spacing is set by the round, so a battleship shell is meshed a
   * few centimetres coarse and a 38 mm deck or outer hull in front of the main
   * armour would be one row of nodes - not a plate at all. A plate under about
   * 0.15 of the round's diameter, standing in front of thicker armour, is
   * therefore not meshed. The round's passage through it is computed in flight
   * with the plugging model the fragment transport uses (fragments.js
   * perforate): the work to shear out a plug of the round's diameter through
   * the plate's line of sight, then momentum shared with the plug. A plate
   * that thick relative to the shell also strips its caps - the windscreen
   * from about 0.03 calibre, the penetrating cap from about 0.08, which is
   * how a "decapping" outer hull was meant to work. The hole is drawn and the
   * plug and the caps fly on as debris; the continuum then resolves the main
   * armour behind. Returns false (resolve it in the continuum after all) when
   * the plate is not sub-resolution or the model says it would stop the round.
   */
  passThinPlate(hits) {
    const p = this.projectile, h = hits[0], L = h.layer;
    if (p.type.family !== 'kinetic') return false;
    const d = p.geom.penDiameter;
    const ob = h.obliquity || 0;
    const tLos = L.thickness / Math.max(0.2, Math.cos(ob));
    // below about two lattice spacings through its thickness a plate is not
    // a plate; and never for a plate a sizeable fraction of the calibre
    const dx = this.spacingEstimate();
    // (through its NORMAL thickness: a plate one node thick is not a plate
    // whatever angle it is struck at)
    const thin = (Q) => Q.thickness < 2 * dx && Q.thickness < THIN_PLATE * d;
    if (!thin(L) || L.eraPart !== undefined || L.bonded) return false;
    const layers = this.scene.activeLayers();
    const next = layers[layers.indexOf(L) + 1];
    if (next && next.bonded) return false;                        // part of a laminate
    if (!hits.slice(1).some((q) => !thin(q.layer))) return false; // nothing thicker to simulate
    const v0 = p.speed;
    const r = perforate({ vx: p.vx, vy: p.vy, mass: p.mass, dia: d }, tLos, L.mat);
    if (!r.through) return false;
    const [ux, uy] = normalize(p.vx, p.vy);
    // where the round meets the plate, and the hole's centre on its mid-plane
    const ex = p.x + ux * h.t, ey = p.y + uy * h.t;
    L.passed = true;
    // the hole's extent along the plate: wider than the round when it is oblique
    L.hole = { x: ex + ux * tLos * 0.5, y: ey + uy * tLos * 0.5, r: 0.55 * d,
      half: (0.55 * d) / Math.max(0.25, Math.cos(ob)), ux, uy };
    const k = r.vr / Math.max(v0, 1e-9);
    p.vx *= k; p.vy *= k;
    // the plug flies on ahead of the round
    if (r.plugMass > 0) {
      this.fragments.add({
        x: ex + ux * (tLos + 0.02), y: ey + uy * (tLos + 0.02), vx: ux * r.vr * 1.04, vy: uy * r.vr * 1.04,
        mass: r.plugMass, size: d, dia: d, kind: 'spall', matKey: L.material, source: 'armour',
        label: 'plug', bornAt: this.simTime,
      });
    }
    // caps
    const ratio = tLos / d;
    const level = ratio >= 0.08 ? 2 : ratio >= 0.03 ? 1 : 0;
    const caps = level ? p.stripCaps(level) : [];
    // the caps come off at the plate and go on through the hole with the plug
    for (const q of caps) {
      this.fragments.add({ ...q, x: ex + ux * (tLos + 0.05), y: ey + uy * (tLos + 0.05), bornAt: this.simTime });
    }
    const st = this.stats;
    (st.thinPlates || (st.thinPlates = [])).push({
      label: L.label || L.mat.name, thickness: L.thickness, los: tLos, v0, v1: r.vr,
      plugMass: r.plugMass, caps: caps.map((q) => q.label),
    });
    this.log.add(this.simTime, 'thin-plate',
      `${L.label || L.mat.name}: ${(L.thickness * 1000).toFixed(0)} mm (${(ratio).toFixed(2)} calibre along the line of sight) is `
      + `thinner than the lattice can resolve for this round, so its effect is computed in flight with the plugging model: `
      + `${v0.toFixed(0)} -> ${r.vr.toFixed(0)} m/s, ${r.plugMass.toFixed(1)} kg plug punched out`
      + `${caps.length ? `; ${caps.map((q) => q.label).join(' and ')} stripped` : ''}.`, SEV.MAJOR);
    return true;
  }

  /**
   * The finest lattice spacing the engine can afford for this round: the
   * round itself has to fit in a good part of the node budget, and the 3-D
   * engine never refines below 0.6 of its nominal spacing (world3.js). Used
   * only to decide whether a plate is too thin to mesh.
   */
  spacingEstimate() {
    const p = this.projectile;
    const d = p.geom.penDiameter, L = p.geom.length;
    if (this.is3D) {
      const q3 = QUALITY3[this.settings.quality3 || this.settings.quality] || QUALITY3.normal;
      const vHalf = (Math.PI / 8) * d * d * L;
      return Math.max(0.6 * d / q3.across, Math.cbrt(vHalf / (0.35 * q3.budget)));
    }
    const q = QUALITY[this.settings.quality] || QUALITY.normal;
    return Math.min(0.030, Math.max(0.28 * d / q.across, Math.sqrt((d * L) / (0.4 * q.budget))));
  }

  /** Fast peridynamic material striking an internal component. */
  checkModuleStrikes() {
    const d = this.domain;
    if (!d || !this.scene.modules.length) return;
    // ONE STRIKE PER PIECE OF MATERIAL PER COMPONENT
    // This used to score every fast node inside a component's outline on every
    // call. A node still BONDED to the plate is pulled back up to speed by its
    // neighbours after each "spent" velocity cut, so it re-scored every step:
    // 121 plate nodes behind an UNPERFORATED 50 mm plate registered 16,953
    // hits on a crew position and killed it. A piece of material delivers its
    // energy to a component once, on arrival.
    if (!this.moduleStruck || this.moduleStruck.domain !== d) {
      this.moduleStruck = { domain: d, sets: new Map() };
    }
    for (const m of this.scene.modules) {
      if (m.type === 'void') continue;
      let seen = this.moduleStruck.sets.get(m.id);
      if (!seen) { seen = new Set(); this.moduleStruck.sets.set(m.id, seen); }
      const poly = modulePoly(m);
      const d3 = d.dim === 3, hd = moduleHalfDepth(m);
      for (let i = 0; i < d.n; i++) {
        if (!d.alive[i] || seen.has(i)) continue;
        let v2 = d.vx[i] * d.vx[i] + d.vy[i] * d.vy[i];
        if (d3) { if (d.pz[i] > hd) continue; v2 += d.vz[i] * d.vz[i]; }
        if (v2 < 2500) continue;
        if (!pointInPoly(poly, d.px[i], d.py[i])) continue;
        // inside the component's box is not yet a hit: it has to meet the
        // component's shape (its silhouette in 2-D, its solid in 3-D)
        const part = partAt(m, d.px[i], d.py[i], d3 ? d.pz[i] : null);
        if (!part) continue;
        seen.add(i);
        const e = 0.5 * d.mass[i] * v2;
        const free = d.role[i] !== ROLE.ARMOUR || (d.flags[i] & 8);
        // in 3-D each node has a twin across the section plane, striking at the
        // same instant with the same energy: two strikes, not one of double
        this.internals.applyHit(m, {
          energy: e, mass: d.mass[i], velocity: Math.sqrt(v2), count: d.sym || 1, part,
          source: d.role[i] === ROLE.PENETRATOR ? 'penetrator'
            : d.role[i] === ROLE.ARMOUR ? (free ? 'spall' : 'plate bulge') : 'fragment',
          t: this.simTime, x: d.px[i], y: d.py[i], z: d3 ? d.pz[i] : 0,
        });
        // a loose piece spends itself on the component; plate still bonded to
        // the armour is held by the armour, not by a velocity cut
        if (free) { d.vx[i] *= 0.25; d.vy[i] *= 0.25; if (d3) d.vz[i] *= 0.25; }
      }
    }
  }

  /**
   * Material that has left the meshed corridor is promoted to a ballistic
   * fragment. It keeps its mass, velocity and energy; the continuum solver
   * has nothing left to say about it.
   *
   * WHAT COUNTS AS "LEFT"
   * The corridor is a window cut out of a larger plate, so its side walls are
   * NOT free space: the plate continues beyond them, and the outermost rows
   * are clamped or absorbing boundary nodes standing in for it. This used to
   * test a threshold one lattice spacing INSIDE the wall, which every boundary
   * node started beyond. The clamped rows were deleted as "slow debris", and
   * any boundary node the shock set trembling above 12 m/s was launched as a
   * ballistic fragment - a spray of fake spall coming off the edges of the
   * window. It also let material that really did leave sideways fly on through
   * the surrounding plate as if it were air.
   *
   * Now:
   *   - nodes still bonded into the lattice (not free, not projectile) and
   *     every boundary node stay where they are;
   *   - beyond the walls, material that ends up INSIDE a plate is stopped by
   *     that plate and is retired, with its momentum kept on the books if it
   *     was projectile;
   *   - only material that emerges into open space becomes a fragment.
   * Front and rear exits are open space by construction.
   */
  promoteEscapees(force = false) {
    const d = this.domain;
    const halfW = d.width * 0.5 + d.dx;
    const layers = this.scene.activeLayers();
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i]) continue;
      const fl = d.flags[i];
      if (fl & 4) continue;                       // clamped: part of the wall, never debris
      const dx = d.px[i] - d.ox, dy = d.py[i] - d.oy;
      const s = dx * d.ax + dy * d.ay;
      const u = dx * d.bx + dy * d.by;
      const d3 = d.dim === 3;
      // 3-D: the far wall out of plane is a side wall like the other two
      const lateral = Math.abs(u) >= halfW || (d3 && d.pz[i] >= d.depth + d.dx);
      const ends = s <= -d.dx || s >= d.length + d.dx;
      const pen = d.role[i] !== ROLE.ARMOUR && d.role[i] !== ROLE.MODULE;
      const free = pen || (fl & 8) !== 0;
      const v = d3 ? Math.hypot(d.vx[i], d.vy[i], d.vz[i]) : Math.hypot(d.vx[i], d.vy[i]);
      const SYM = d.sym || 1;
      if (force) {
        // end of the continuum phase: loose, moving material that is not
        // sitting inside a plate goes ballistic; everything else rests
        if (!free || v < 12) continue;
        if (layers.some((L) => pointInPoly(L.poly, d.px[i], d.py[i]))) continue;
      } else {
        if (!lateral && !ends) continue;
        // Lattice material still attached to its neighbours is not debris
        // while it is inside the window. Once it is past a side wall it has
        // left, bonded or not: the clamped rows are the wall, so anything out
        // there has moved at least a lattice spacing sideways out of the
        // meshed region. This used to keep such material in the continuum
        // because it was still bonded - a whole torn-off piece of a HESH-struck
        // screen flew out of the side of the window as one bonded chunk, and
        // with nothing meshed out there it passed straight through the main
        // plate behind and into the ammunition. Past the wall it is now
        // stopped by any plate it is inside, or flown as fragments.
      }
      const inPlate = lateral && !ends && layers.some((L) => pointInPoly(L.poly, d.px[i], d.py[i]));
      // slow debris, material that has run into the plate beside the window,
      // and (past the cap) the unimportant tail are retired rather than
      // transported. Their mass is still accounted for.
      const ke = 0.5 * d.mass[i] * v * v;
      // Detonation products and loose explosive are gas and dust, not
      // fragments. Carrying them as steel-like pieces made a functioning
      // reactive cassette "fire" hundreds of grams of fake shrapnel through the
      // hull at 600 m/s, and punched them into the crew compartment as
      // fragment hits. Their mass is still accounted for as retired.
      const gas = (fl & 16) !== 0 || d.matTable[d.matIndex[i]].mat.class === 'explosive';
      if (v < 12 || inPlate || gas || !this.fragments.accepts(ke)) {
        d.alive[i] = 0;
        this.stats.retiredMass = (this.stats.retiredMass || 0) + d.mass[i] * SYM;
        this.stats.retiredCount = (this.stats.retiredCount || 0) + SYM;
        // Keep its momentum on the books if it was part of the projectile.
        // Dropping a slow piece silently RAISES the reported remnant speed,
        // which is one of the ways the round appears to accelerate.
        if (pen) {
          this.retiredProjM = (this.retiredProjM || 0) + d.mass[i] * SYM;
          this.retiredProjPX = (this.retiredProjPX || 0) + d.vx[i] * d.mass[i] * SYM;
          this.retiredProjPY = (this.retiredProjPY || 0) + d.vy[i] * d.mass[i] * SYM;
        }
        continue;
      }
      const frag = {
        x: d.px[i], y: d.py[i], vx: d.vx[i], vy: d.vy[i],
        mass: d.mass[i], size: d.dx * 1.1,
        kind: d.role[i] === ROLE.PENETRATOR ? 'penetrator' : d.role[i] === ROLE.ARMOUR ? 'spall' : 'casing',
        matKey: d.matTable[d.matIndex[i]].mat.key,
        bornAt: this.simTime,
        source: d.role[i] === ROLE.ARMOUR ? 'armour' : 'projectile',
        // Rendering metadata only: preserve the material's appearance when
        // switching representation, rather than flashing new orange squares.
        appearance: {
          materialColor: d.matTable[d.matIndex[i]].mat.color,
          damage: d.damage[i], detached: (fl & 8) !== 0,
          plastic: d.plStrain[i] / Math.max(d.matTable[d.matIndex[i]].pd.epsF * 3, 1e-4),
          temp: d.temp[i], stress: d.virial[i], nodeSize: d.dx,
        },
      };
      if (d3) {
        // the piece and its twin across the section plane both fly on
        this.fragments.add({ ...frag, z: d.pz[i], vz: d.vz[i] });
        this.fragments.add({ ...frag, z: -d.pz[i], vz: -d.vz[i], twin: true });
      } else this.fragments.add(frag);
      d.alive[i] = 0;
    }
  }

  /**
   * THE LAST OF THE CONTINUUM, THEN THE DEBRIS
   * The resolved window ends when the penetrator and the plate have stopped
   * interacting - but anything thrown out of it is still flying. The run used
   * to be declared finished at that instant and the world frozen, so spall and
   * remnant pieces hung motionless in the air a few centimetres from the plate
   * and never reached the crew compartment, the ammunition or the next layer
   * of an array that sits a metre behind. Component damage was therefore
   * decided by what happened to be in range at the moment of the freeze.
   *
   * Now the loose material that is still moving is handed to the ballistic
   * transport and the world keeps flying it until everything has stopped or
   * left. The verdict is issued after that, so it includes what the debris did.
   */
  beginDebris(reason) {
    this.finishReason = reason;
    this.promoteEscapees(true);
    this.state = 'debris';
    this.debrisStart = this.simTime;
    this.log.add(this.simTime, 'debris',
      `Continuum resolved - ${this.fragments.liveCount} pieces of debris still in flight`, SEV.NOTE);
    if (this.fragments.liveCount === 0) this.endDebris();
  }

  debrisPhase(wantDt) {
    const vmax = this.fragments.fastest();
    // a frame moves the fastest piece about 2 cm, so it is seen to travel
    let dt = clamp(0.02 / Math.max(vmax, 1), 5e-6, 6e-4);
    dt = Math.min(dt, Math.max(wantDt, 5e-6) * 4);
    // A user-specified budget is a stop request, not evidence that debris has
    // settled. Without one, let the existing transport finish naturally. The
    // generous backstop bounds pathological scenes and is reported explicitly.
    const limit = this.settings.debrisTime ?? 30;
    for (let k = 0; k < 4 && this.fragments.liveCount > 0; k++) {
      this.simTime += dt;
      this.fragments.step(dt, this.scene, this.simTime, this.internals);
      if (this.simTime - this.debrisStart >= limit) break;
    }
    this.updateStats();
    if (this.fragments.liveCount > 0 && this.simTime - this.debrisStart >= limit) {
      this.stats.debrisTruncated = true;
      this.log.add(this.simTime, 'debris-truncated',
        `Debris time budget reached with ${this.fragments.liveCount} pieces still active; later interactions were not simulated`, SEV.MAJOR);
    }
    if (this.fragments.liveCount === 0 || this.stats.debrisTruncated) {
      this.endDebris();
    }
  }

  endDebris() {
    const F = this.fragments;
    if (F.stoppedInPlate || F.stoppedByCasing || F.impacts.length) {
      this.log.add(this.simTime, 'debris-end',
        `Debris ${this.stats.debrisTruncated ? 'stopped at budget' : 'complete'}: ${F.stoppedInPlate} pieces embedded in plate, ${F.impacts.length} reached components`
        + `${F.stoppedByCasing ? `, ${F.stoppedByCasing} stopped by casings` : ''}`, SEV.NOTE);
    }
    this.finish(this.finishReason || 'settled');
  }

  // ---------------------------------------------------------------- stats

  updateStats() {
    const d = this.domain, st = this.stats;
    if (!d) return;
    const layers = this.scene.activeLayers();
    const first = layers[0];
    if (!first) return;
    // the face the continuum struck: a plate passed in flight is behind it
    const struck = layers.find((L) => !L.passed) || first;

    // DEPTH FRAMES
    // Two different measures get confused very easily, so they are kept
    // explicitly apart here:
    //   normal depth  - distance through the plate along its own normal. This
    //                   is "how much plate thickness has been defeated", and it
    //                   is what the perforation test must use.
    //   line of sight - distance along the shot line. On a plate sloped at
    //                   theta this is longer by 1/cos(theta): a 120 mm plate at
    //                   60 deg is 240 mm of LOS.
    // Comparing a normal depth against an LOS thickness under-reports
    // perforation by exactly that factor, and pins the back-face bulge test at
    // a threshold the plate can never reach.
    const n0 = struck.normal;
    const fx = first.frontX;
    const last = layers[layers.length - 1];
    const nL = last.normal, fxL = last.frontX;
    const tL = last.thickness;              // NORMAL thickness of the last layer
    const ix = st.impactX ?? fx, iy = st.impactY ?? 0;
    const ax = d.ax, ay = d.ay;             // shot direction
    const channelHalfWidth = this.projectile.geom.penDiameter * 0.9;
    const channelRadius = this.projectile.geom.penDiameter * 2.0;
    // 3-D: only half the body is meshed, so every mass and energy read off the
    // lattice is doubled before it is reported; and "distance from the shot
    // line" is radial rather than a distance within the plane.
    const SYM = d.sym || 1;
    const pz = d.dim === 3 ? d.pz : null, rz = d.dim === 3 ? d.rz : null;

    // DEPTH AS A MASS PERCENTILE, NOT A SINGLE DEEPEST NODE
    // The tip of a comminuted penetrator is a cloud, and its foremost node is
    // noise. Depth is therefore the deepest plane that at least PEN_FRACTION of
    // the original penetrator mass has reached, accumulated from the deep end
    // of a histogram. Perforation uses the same measure in the last layer's
    // frame, so "depth exceeds the plate" and "perforated" can no longer
    // disagree - they are the same number read against the same threshold.
    const NB = 256, NL = 64;
    if (!this._histA) { this._histA = new Float32Array(NB); this._histB = new Float32Array(NB); }
    const histA = this._histA, histB = this._histB;
    histA.fill(0); histB.fill(0);

    // PER-LAYER PENETRATION
    // Depth measured from the struck face counts air gaps: a round that has
    // crossed a 300 mm stand-off in a spaced array reads as "300 mm of
    // penetration" while having defeated 10 mm of plate. What the user wants
    // is armour defeated, so each layer keeps its own histogram and the totals
    // are summed with the gaps excluded.
    if (!this._histL || this._histL.length < layers.length) {
      this._histL = layers.map(() => new Float32Array(NL));
      this._pastL = new Float32Array(layers.length);
    }
    const histL = this._histL, pastL = this._pastL;
    for (let k = 0; k < layers.length; k++) { histL[k].fill(0); pastL[k] = 0; }
    const aLo = -0.03, aHi = this.scene.normalTotal + 0.20;
    const bLo = -0.05, bHi = tL + 0.20;
    const aStep = (aHi - aLo) / NB, bStep = (bHi - bLo) / NB;

    // WHICH LAYER IS THE BULGE MEASURED ON
    // The last layer in the array is not necessarily the one being deformed.
    // A round that stops in the front plate of a two-plate array leaves that
    // plate visibly dished while the rear plate is untouched, and measuring
    // the bulge on the rear plate reported 0 um for an obvious bulge. The
    // bulge belongs to the deepest layer the penetrator has actually entered.
    let bulgeIdx = 0;
    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i] || d.role[i] !== ROLE.PENETRATOR) continue;
      for (let k = layers.length - 1; k > bulgeIdx; k--) {
        const Lk = layers[k];
        if (Lk.depthAt(d.px[i], d.py[i]) > 0) { bulgeIdx = k; break; }
      }
    }
    const Lb = layers[bulgeIdx];
    const nB = Lb.normal, fxB = Lb.frontX, tB = Lb.thickness;

    let deepest = -Infinity, deepestLast = -Infinity, deepestLos = -Infinity;
    let penMass = 0;
    let chanMass = 0, chanKE = 0, chanVX = 0, chanVY = 0, massThrough = 0;
    let sMin = Infinity, sMax = -Infinity, uMin = Infinity, uMax = -Infinity;
    let spall = 0, freeCount = 0, hot = 293, coherent = 0, attached = 0;
    // RESIDUAL VELOCITY IS THE REMNANT'S, NOT THE CORE'S
    // A capped shot is not one body: the core, the cap and the windscreen
    // exchange momentum through elastic waves for as long as they stay in
    // contact. Quoting the core's own centre-of-mass velocity therefore shows
    // it OSCILLATING - it was measured swinging 877 -> 874.4 -> 875.7 m/s
    // while the assembly as a whole decelerated smoothly from 854 to 821 -
    // and a round crossing a stand-off gap appears to speed up. Nothing is
    // gaining energy; momentum is sloshing between parts that are still
    // touching. The reported figure is the whole coherent remnant, which is
    // also what "residual velocity" means in the literature: the mass that
    // emerges, not one component of it.
    let remM = 0, remVX = 0, remVY = 0;
    let bulge = 0;

    for (let i = 0; i < d.n; i++) {
      if (!d.alive[i]) continue;
      if (d.temp[i] > hot) hot = d.temp[i];
      // PENETRATOR ACCOUNTING
      // Comminuted material has not gone anywhere: a shattered carbide core is
      // still 1.8 kg of dense debris inside the cavity, still being driven
      // forward, still doing work through contact. Counting only *attached*
      // nodes reports a fully comminuted penetrator as "0 mg at 0 m/s", which
      // is not what the solver computed. So the primary figures cover every
      // penetrator node still in the domain, and coherence is reported beside
      // them rather than instead of them.
      if (d.role[i] === ROLE.PENETRATOR) {
        const m = d.mass[i];
        penMass += m;
        if (!(d.flags[i] & 8)) attached += m;
        if (d.damage[i] < 0.5) coherent += m;

        // DEPTH IS A PROPERTY OF THE CHANNEL, NOT OF THE DEBRIS CLOUD.
        // A comminuted penetrator throws material sideways and backwards along
        // the struck face in wide fans. Taking the deepest node over all of it
        // lets one ejected fragment define the penetration depth. Only material
        // still inside the channel - within a couple of penetrator diameters of
        // the shot axis - counts towards depth, velocity and perforation.
        let lat = Math.abs((d.px[i] - d.ox) * d.bx + (d.py[i] - d.oy) * d.by);
        if (pz) lat = Math.hypot(lat, pz[i]);
        if (lat > channelRadius) continue;
        // material spraying back out of the crater is ejecta, not penetration
        if (d.vx[i] * ax + d.vy[i] * ay < -50) continue;

        chanMass += m;
        chanVX += d.vx[i] * m; chanVY += d.vy[i] * m;
        chanKE += 0.5 * m * (d.vx[i] * d.vx[i] + d.vy[i] * d.vy[i]);
        const depth = first.depthAt(d.px[i], d.py[i]);
        const ia = Math.min(NB - 1, Math.max(0, ((depth - aLo) / aStep) | 0));
        histA[ia] += m;
        const dLast = last.depthAt(d.px[i], d.py[i]);
        const ib = Math.min(NB - 1, Math.max(0, ((dLast - bLo) / bStep) | 0));
        histB[ib] += m;
        if (dLast > tL) massThrough += m;
        const dLos = (d.px[i] - ix) * ax + (d.py[i] - iy) * ay;
        if (dLos > deepestLos) deepestLos = dLos;
        for (let k = 0; k < layers.length; k++) {
          const Lk = layers[k];
          const dk = Lk.depthAt(d.px[i], d.py[i]);
          if (dk <= 0) continue;
          if (dk >= Lk.thickness) { pastL[k] += m; continue; }
          histL[k][Math.min(NL - 1, ((dk / Lk.thickness) * NL) | 0)] += m;
        }
        const s = d.px[i], u = d.py[i];
        if (s < sMin) sMin = s; if (s > sMax) sMax = s;
        if (u < uMin) uMin = u; if (u > uMax) uMax = u;
      }
      // Membership must not depend on the free flag. A node crossing the
      // damage threshold is reclassified from "attached" to "free" in one
      // step, and dropping it from the average makes the reported speed JUMP -
      // measured rising by up to 0.9 m/s in mid-gap with nothing touching the
      // round, purely because a slower-than-average node stopped counting.
      // Every rise seen during free flight was of exactly this kind. Comminuted
      // material driven forward in the channel is still part of the remnant and
      // still arrives at the next plate, so it keeps counting.
      // Every surviving piece of projectile, with NO position or velocity
      // weighting. Any weight that depends on where a node is changes as the
      // debris cloud spreads, so the reported speed drifts upward even in free
      // flight - a channel cut, a tapered channel cut and a free-flag test were
      // each measured doing it, by up to 1 m/s between plates with nothing
      // touching the round. Over a set fixed at mesh time the figure is exact:
      // internal forces cancel, so it can only change when something outside
      // the projectile pushes it. Mass times this velocity is the projectile's
      // remaining momentum, which is what the mass readout beside it means.
      if (d.role[i] !== ROLE.ARMOUR && d.role[i] !== ROLE.MODULE) {
        const mm = d.mass[i];
        remM += mm; remVX += d.vx[i] * mm; remVY += d.vy[i] * mm;
      }

      if (d.role[i] === ROLE.ARMOUR) {
        // flag 16 is ERA detonation products - free, but gas rather than
        // spalled plate, so it must not be reported as spall mass
        if ((d.flags[i] & 8) && !(d.flags[i] & 16)) { spall += d.mass[i]; freeCount++; }
        // Back-face bulge: permanent forward motion of rear-face material that
        // is still attached. Detached material is spall, not bulge, so it is
        // excluded - otherwise a scab flying off would be reported as an
        // enormous bulge.
        // Measured in that layer's own frame against its NORMAL thickness,
        // and only outside the channel: material being pushed out through the
        // hole is petalling, not bulging, and would otherwise dominate the
        // figure once the plate is perforated. A bulge is the dishing of the
        // rear face *around* the impact.
        if (d.damage[i] < 0.45 && d.layer[i] === bulgeIdx) {
          let lat = Math.abs((d.rx[i] - d.ox) * d.bx + (d.ry[i] - d.oy) * d.by);
          if (rz) lat = Math.hypot(lat, rz[i]);
          if (lat > channelHalfWidth) {
            const dep = Lb.depthAt(d.px[i], d.py[i]);
            const ref = Lb.depthAt(d.rx[i], d.ry[i]);
            if (ref > tB * 0.82) {
              const move = dep - ref;
              if (move > bulge) bulge = move;
            }
          }
        }
      }
    }

    // read both histograms from the deep end
    // A chemical round has no kinetic penetrator at all, so the threshold must
    // have a floor: with need = 0 the very first histogram bin satisfies it and
    // a HESH round would report perforating a plate it never entered.
    const need = Math.max(this.penetratorMass0() * this.penFraction(), 1e-9);
    let acc = 0;
    for (let k = NB - 1; k >= 0; k--) {
      acc += histA[k];
      if (acc >= need) { deepest = aLo + (k + 1) * aStep; break; }
    }
    acc = 0;
    for (let k = NB - 1; k >= 0; k--) {
      acc += histB[k];
      if (acc >= need) { deepestLast = bLo + (k + 1) * bStep; break; }
    }

    // armour actually defeated, layer by layer, gaps excluded
    let defeated = 0;
    for (let k = 0; k < layers.length; k++) {
      const Lk = layers[k];
      if (pastL[k] >= need) { defeated += Lk.thickness; continue; }
      let a2 = pastL[k];
      for (let j = NL - 1; j >= 0; j--) {
        a2 += histL[k][j];
        if (a2 >= need) { defeated += ((j + 1) / NL) * Lk.thickness; break; }
      }
    }
    st.armourDefeated = Math.max(st.armourDefeated || 0, defeated);

    // DEPTH IS BOUNDED BY THE ARMOUR
    //
    // `deepest` is measured from the struck face along the shot line, and once
    // the remnant is through the back of the array it keeps growing - the
    // number then describes how far debris has FLOWN, not how far it has
    // penetrated. Unbounded, it reports 466 mm of "depth" on a 266 mm array
    // and, worse, it converges to the same value for every variant of a
    // perforating shot, because what it is really measuring is remnant
    // velocity times whatever is left of the resolved window. Two cassettes,
    // live and inert, were measured reporting depth identical to the
    // millimetre for exactly this reason - which reads as "nothing I change
    // makes any difference".
    //
    // So the reported depth is clipped at the back of the array. Past that
    // point the round is through and the figure that still carries
    // information is the residual velocity, which is reported beside it.
    const totalNormal = layers.reduce((s2, L2) => s2 + L2.thickness, 0);
    st.arrayThickness = totalNormal;
    st.maxDepth = Math.min(totalNormal,
      Math.max(st.maxDepth, isFinite(deepest) ? deepest : 0));
    // same bound along the shot line, against the array's line-of-sight total
    const totalLos = layers.reduce(
      (s2, L2) => s2 + L2.thickness / Math.max(0.2, Math.cos((L2.slope || 0) * Math.PI / 180)), 0);
    st.arrayThicknessLOS = totalLos;
    st.maxDepthLOS = Math.min(totalLos,
      Math.max(st.maxDepthLOS || 0, isFinite(deepestLos) ? deepestLos : 0));
    st.residualMass = penMass * SYM;    // penetrator material still in the domain
    st.attachedMass = attached * SYM;   // of that, still bonded into one body
    st.coherentMass = coherent * SYM;   // of that, still largely undamaged
    st.comminutedMass = Math.max(0, penMass - attached) * SYM;
    st.channelMass = chanMass * SYM;
    remM *= SYM; remVX *= SYM; remVY *= SYM;
    // Projectile material retired from the lattice is still projectile
    // material: it is flying on as a ballistic fragment. Leaving it out means
    // the figure ticks upward every time a slow piece is retired, which is the
    // last source of apparent acceleration in free flight.
    for (const fr of this.fragments.list) {
      if (!fr.alive || fr.source !== 'projectile') continue;
      remM += fr.mass; remVX += fr.vx * fr.mass; remVY += fr.vy * fr.mass;
    }
    remM += this.retiredProjM || 0;
    remVX += this.retiredProjPX || 0;
    remVY += this.retiredProjPY || 0;
    st.residualVelocity = remM > 0 ? Math.hypot(remVX / remM, remVY / remM)
      : (chanMass > 0 ? Math.hypot(chanVX / chanMass, chanVY / chanMass) : 0);
    st.remnantMass = remM;
    st.residualLength = isFinite(sMax) ? Math.hypot(sMax - sMin, uMax - uMin) : 0;
    st.residualKE = chanKE * SYM;
    // "lost" means gone from the domain - promoted to a ballistic fragment or
    // retired - not merely fragmented in place
    st.erodedMass = Math.max(0, this.penetratorMass0() - penMass) * SYM;
    st.spallMass = spall * SYM;
    st.spallCount = freeCount * SYM;
    st.fragmentCount = this.fragments.count;
    st.brokenBonds = this.solver.totalBroken;
    st.backfaceBulge = bulge;
    st.peakTemp = hot;

    // through when the deepest coherent node has passed the back face of the
    // last layer, measured along that layer's own normal against its own
    // normal thickness
    // Perforation = a measurable amount of penetrator material got past the
    // back face inside the channel. Testing a single deepest node instead lets
    // one stray fragment call a perforation that did not happen.
    if (!st.perforated && isFinite(deepestLast) && deepestLast > tL) {
      st.perforated = true;
      // freeze the residual state at the moment of break-out: afterwards the
      // remnant simply leaves the meshed corridor and the live counters fall
      st.atPerforation = {
        t: this.simTime, mass: penMass * SYM, velocity: st.residualVelocity,
        ke: chanKE * SYM, length: st.residualLength, through: massThrough * SYM,
        eroded: (this.penetratorMass0() - penMass) * SYM,
        coherent: coherent * SYM, attached: attached * SYM,
        depthNormal: st.maxDepth, depthLOS: st.maxDepthLOS,
      };
      this.log.add(this.simTime, 'perforation',
        `PERFORATION — ${(massThrough * SYM * 1000).toFixed(0)} g through the back face at ` +
        `${st.residualVelocity.toFixed(0)} m/s (${(chanKE * SYM / 1000).toFixed(0)} kJ in the channel)`,
        SEV.CRITICAL, { ...st.atPerforation });
    }
    // ricochet: penetrator turned away and is leaving without perforating.
    // Not a formed shaped-charge jet: what comes back out of its crater is
    // spent jet and slug after the jet has done its work, and a 2-D run
    // headlined a 359 mm jet penetration "Rebound - the shot was stopped and
    // thrown back".
    const spentJet = this.projectile.cfg.type === 'heat' && this.projectile.fuzeState === 'functioned';
    if (!st.perforated && !spentJet && chanMass > 0 && st.residualVelocity > 80) {
      const away = (chanVX / chanMass) * n0[0] + (chanVY / chanMass) * n0[1];
      // A shot thrown back off a face it met nearly square has REBOUNDED; a
      // ricochet is a glance off an angled face. Both are defeats, but calling
      // a bounce off a flat plate a ricochet misdescribes what happened.
      const ob = Math.abs(struck.shotSlope ?? struck.slope ?? 0);
      if (away < -30 && !st.ricochet && !st.rebound) {
        if (ob < 25) {
          st.rebound = true;
          this.log.add(this.simTime, 'rebound',
            `REBOUND — remnant thrown back off the face at ${st.residualVelocity.toFixed(0)} m/s`, SEV.MAJOR);
        } else {
          st.ricochet = true;
          this.log.add(this.simTime, 'ricochet',
            `RICOCHET — remnant deflected at ${st.residualVelocity.toFixed(0)} m/s`, SEV.MAJOR);
        }
      }
    }
    // Debris playback advances world time after the continuum has stopped.
    // Keep that playback duration out of the reported contact-phase clock.
    if (this.state === 'impact' || this.state === 'settle') {
      st.contactTime = this.contactSeen ? this.simTime - this.trueContactTime : 0;
    }
  }

  /**
   * Armour flow strength seen by a ROD relative to the strength seen by a shell
   * (TUNE.plateYield). A shell opens its hole by plugging and shear; a rod by
   * erosion, a regime in which the plane-strain slice over-resists as the rod
   * gets longer (the rod body upsets instead of flowing out of the channel).
   * The factor eases from 1 for a stubby rod to rodTargetYield/plateYield by
   * L/D = 30.
   */
  targetStrengthRatio() {
    const p = this.projectile;
    if (!['apds', 'apfsds'].includes(p.cfg.type)) return 1;
    const d = p.describe();
    const ld = d.length / Math.max(d.penDiameter, 1e-6);
    const k = Math.min(1, Math.max(0, (ld - 6) / 24));
    return 1 + k * (TUNE.rodTargetYield / TUNE.plateYield - 1);
  }

  /**
   * WHAT COUNTS AS "THROUGH" FOR A SUB-CALIBRE ROUND
   * A plane counts as reached once this share of the penetrator's mass is
   * past it. 1 % is right for full-calibre shot, which arrives in one piece,
   * so "1 % through" and "the shot came through" coincide. A long rod erodes
   * as it goes, and 1 % of it is a few grams of debris: the audit measured
   * 3BM15 "perforating" 650 mm of RHA (1.5x the Lanz-Odermatt limit) on 0.6 %
   * of the rod emerging at 87 m/s, and every modern rod read 1.3-1.6x the
   * reference. The perforation limit Lanz-Odermatt is fitted to means a
   * coherent residual comes out - about one rod diameter of rod - so for
   * APFSDS and APDS the threshold is one diameter's worth of the penetrator,
   * 1/(L/D) of its mass. Depth uses the same threshold, so the two still
   * cannot disagree.
   */
  penFraction() {
    const c = this.projectile?.cfg;
    if (!c) return PEN_FRACTION;
    const ld = c.type === 'apfsds' ? c.rodLd : (c.type === 'apds' || c.type === 'apheds') ? c.coreLd : 0;
    return ld > 0 ? clamp(1 / ld, PEN_FRACTION, 0.25) : PEN_FRACTION;
  }

  penetratorMass0() {
    if (this._penMass0 !== undefined && this._penMass0Domain === this.domain) return this._penMass0;
    let m = 0;
    const d = this.domain;
    for (let i = 0; i < d.n; i++) if (d.role[i] === ROLE.PENETRATOR) m += d.mass[i];
    this._penMass0 = m; this._penMass0Domain = this.domain;
    return m;
  }

  snapshotDiagnostics() {
    const s = this.solver;
    const st = this.stats;
    return {
      t: this.simTime, state: this.state,
      residualVelocity: st.residualVelocity, residualMass: st.residualMass,
      depth: st.maxDepth, broken: st.brokenBonds,
      ke: s ? s.kinetic() : (this.projectile ? this.projectile.ke : 0),
      plastic: s ? s.energy.plastic : 0,
      fracture: s ? s.energy.fracture : 0,
      spall: st.spallMass, frags: this.fragments.count,
      bulge: st.backfaceBulge, peakTemp: st.peakTemp,
      audit: s ? s.energyAudit() : null,
    };
  }

  finish(reason) {
    if (this.state === 'done') return;
    this.state = 'done';
    this.finishReason = reason;
    if (this.domain) this.updateStats();
    if (this.domain && this.blastAt) this.stats.blast = this.blastOutcome();
    this.noteUnfiredFuze();
    const verdict = this.verdict();
    this.log.add(this.simTime, 'end', `Result: ${verdict.headline}`, SEV.MAJOR, verdict);
    this.bus.emit('finished', verdict);
  }

  /**
   * A FUZE STILL RUNNING AT THE END
   * Naval base fuzes run for 10-40 ms (the Yamato's for 400 ms); the resolved
   * window is a few milliseconds. Such a shell is still armed when the run
   * ends, and its burst would come a long way past the plate - outside
   * anything simulated. Rather than end silently, say where it would be.
   */
  noteUnfiredFuze() {
    const p = this.projectile;
    if (!p || p.detonated || p.fuzeState !== 'armed') return;
    const delay = p.cfg.fuzeDelay ?? p.type.fuze?.delay ?? 0;
    // The fuze is only run while the continuum is resolved, so measure from
    // the end of that window: that is where the burst left the simulation.
    const tEnd = this.debrisStart > 0 ? Math.min(this.simTime, this.debrisStart) : this.simTime;
    const left = delay - (tEnd - (p.fuzeTimer ?? tEnd));
    if (!(left > 0)) return;
    const st = this.stats;
    const v = st.atPerforation ? st.atPerforation.velocity : st.residualVelocity;
    const dist = Math.max(0, v) * left;
    st.pendingBurst = { remaining: left, distance: dist, velocity: v };
    const where = !st.perforated && v < 30
      ? 'where the shell came to rest, against or in the plate'
      : `about ${dist >= 10 ? dist.toFixed(0) : dist.toFixed(1)} m further on${st.perforated ? ' behind the plate' : ''} at ${v.toFixed(0)} m/s`;
    this.log.add(this.simTime, 'fuze-pending',
      `Base fuze still running: ${(left * 1000).toFixed(left < 0.01 ? 1 : 0)} ms of its ${(delay * 1000).toFixed(delay < 0.01 ? 1 : 0)} ms delay left. `
      + `The shell would burst ${where} — outside the simulated region, so the burst is not simulated.`, SEV.NOTE);
  }

  /**
   * WHAT A BLAST DID TO THE PLATE
   * HE and HESH have no penetrator, so the penetrator-mass test behind
   * "perforated" can never fire for them, and a plate blown clean through used
   * to be reported as "No penetration". The struck layer is instead split into
   * what is still connected to the plate around it (the clamped rows standing
   * in for the hull) and what has come away. A run of the footprint with no
   * connected plate left in it is a hole; detached material that started in
   * the rear half of the plate is the scab.
   */
  blastOutcome() {
    const d = this.domain, b = this.blastAt;
    const L = this.scene.activeLayers()[b.layer];
    if (!L) return null;
    const T = L.thickness;
    const parent = new Int32Array(d.n);
    for (let i = 0; i < d.n; i++) parent[i] = i;
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    for (let k = 0; k < d.nb; k++) {
      if (d.bstate[k] !== BOND.INTACT) continue;
      const i = d.bi[k], j = d.bj[k];
      if (d.layer[i] !== b.layer || d.layer[j] !== b.layer) continue;
      const a = find(i), c = find(j);
      if (a !== c) parent[a] = c;
    }
    // the plate is whatever is still joined to its held edges
    const anchored = new Set();
    for (let i = 0; i < d.n; i++) {
      if (d.layer[i] === b.layer && d.alive[i] && (d.flags[i] & 4)) anchored.add(find(i));
    }
    const [tx, ty] = L.tangent;
    const reach = b.footR + 2 * T;
    const nBin = Math.max(4, Math.ceil((2 * reach) / d.dx));
    const held = new Uint8Array(nBin), seen = new Uint8Array(nBin);
    let scab = 0, detached = 0;
    // 3-D: the hole is measured across the section through its middle (the
    // symmetry plane); the masses are of the whole plate
    const d3 = d.dim === 3, SYM = d.sym || 1, zCut = 1.25 * d.dx;
    for (let i = 0; i < d.n; i++) {
      if (d.layer[i] !== b.layer) continue;
      const u = (d.rx[i] - b.cx) * tx + (d.ry[i] - b.cy) * ty;
      const k = Math.floor(((u + reach) / (2 * reach)) * nBin);
      const inBin = k >= 0 && k < nBin && !(d3 && d.rz[i] > zCut);
      if (inBin) seen[k] = 1;
      const joined = d.alive[i] && d.damage[i] < 0.9 && anchored.has(find(i));
      if (joined) { if (inBin) held[k] = 1; continue; }
      if (!d.alive[i]) continue;
      detached += d.mass[i];
      if (L.depthAt(d.rx[i], d.ry[i]) > 0.5 * T && L.depthAt(d.px[i], d.py[i]) > T) scab += d.mass[i];
    }
    let run = 0, hole = 0;
    for (let k = 0; k < nBin; k++) {
      if (seen[k] && !held[k]) { run++; hole = Math.max(hole, run); } else run = 0;
    }
    const holeWidth = hole * ((2 * reach) / nBin);
    return { breached: hole >= 2 && holeWidth >= 0.25 * Math.min(T, b.footR), holeWidth, scabMass: scab * SYM, detachedMass: detached * SYM, layer: b.layer };
  }

  verdict() {
    const st = this.stats;
    const kill = this.internals.summary();
    let headline;
    const bl = st.blast;
    if (this.finishReason === 'miss') headline = 'No contact';
    else if (bl && bl.breached) {
      // in an array, say WHICH plate: a blown-through screen with the main
      // armour intact behind it is the spaced-armour defeat of HESH, not a kill
      const layers = this.scene.activeLayers();
      const L = layers[bl.layer];
      const which = layers.length > 1 ? `${L?.label || L?.mat?.name || 'Plate'} (layer ${bl.layer + 1} of ${layers.length})` : 'Plate';
      headline = `${which} breached by the blast — ${(bl.holeWidth * 1000).toFixed(0)} mm hole`;
    }
    else if (bl && bl.scabMass > 0.02) headline = `No perforation — ${(bl.scabMass * 1000).toFixed(0)} g scab torn from the inside face`;
    else if (bl) headline = st.backfaceBulge > 0.002
      ? `No perforation — plate dished ${(st.backfaceBulge * 1000).toFixed(0)} mm` : 'No perforation — blast defeated';
    else if (st.perforated) headline = `Perforation — ${(st.atPerforation.velocity).toFixed(0)} m/s residual`;
    else if (st.ricochet) headline = 'Ricochet — armour defeated the attack';
    else if (st.rebound) headline = 'Rebound — the shot was stopped and thrown back';
    else if (st.armourDefeated > 0) headline = `Partial penetration — ${(st.armourDefeated * 1000).toFixed(0)} mm of armour defeated`;
    else headline = 'No penetration';
    return {
      headline, perforated: st.perforated || !!(bl && bl.breached), ricochet: st.ricochet, rebound: !!st.rebound, blast: bl || null,
      depth: st.maxDepth, depthLOS: st.maxDepthLOS, armourDefeated: st.armourDefeated,
      residualVelocity: st.atPerforation ? st.atPerforation.velocity : st.residualVelocity,
      residualMass: st.atPerforation ? st.atPerforation.mass : st.residualMass,
      erodedMass: st.atPerforation ? st.atPerforation.eroded : st.erodedMass,
      incomplete: !!(st.truncated || st.debrisTruncated),
      spallMass: st.spallMass, fragments: st.fragmentCount,
      bulge: st.backfaceBulge, kill: kill.kill, modules: kill,
      energy: this.solver ? { ...this.solver.energy } : null,
      audit: this.solver ? this.solver.energyAudit() : null,
      contactTime: st.contactTime,
    };
  }

  // ---------------------------------------------------------- save / load

  toJSON() {
    return {
      version: 1,
      name: this.scene.name,
      projectile: this.projectileCfg,
      scene: this.scene.toJSON(),
      settings: { ...this.settings },
    };
  }

  loadJSON(j) {
    if (!j || !j.projectile) throw new Error('not a ballistics scenario file');
    this.setScene(Scene.fromJSON(j.scene || { layers: [] }));
    Object.assign(this.settings, j.settings || {});
    this.setProjectile(Object.assign(
      makeProjectileConfig(j.projectile.type || 'apcbc'), j.projectile,
    ));
    this.scene.name = j.name || 'Scenario';
    return this;
  }
}

export { PROJECTILE_TYPES };
