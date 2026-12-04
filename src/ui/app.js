/**
 * UI LAYER
 * ========
 *
 * Builds the panels, binds them to the simulation, and reads state back out
 * for the readouts. The UI writes *configuration*; it never writes simulation
 * state while a run is in progress, and it never computes a physical result —
 * every number it shows was produced by the solver or by one of the clearly
 * labelled analytic cross-check models.
 */

import { el, panel, row, num, select, slider, toggle, kv, clear, panelState } from './dom.js';
import { PRESETS, PRESET_ORDER, PRESET_GROUP_OF } from './presets.js';
import { flightBody, strikingConditions } from '../sim/exterior.js';
import { Projectile } from '../sim/projectile.js';
import { AMMO, AMMO_ORDER, ammoLabel, ammoGroup } from './ammo.js';
import { MATERIALS, ARMOUR_KEYS, materialGroup, gradeText, keysFor, describeMaterial, PENETRATOR_KEYS, getMaterial, registerMaterial } from '../materials/database.js';

import { PROJECTILE_TYPES, TYPE_ORDER, makeProjectileConfig } from '../sim/projectileTypes.js';
import { Scene, makeLayer, makeModule, expandEra, MODULE_TYPES } from '../sim/scene.js';
import { CONSEQUENCE } from '../sim/internals.js';
import { QUALITY } from '../sim/world.js';
import { QUALITY3, TIER_QUALITY3 } from '../sim/world3.js';
import { FIELD_MODES, RAMP_DAMAGE, RAMP_PLASTIC, RAMP_TEMP, RAMP_VELOCITY, RAMP_STRESS, rgb } from '../render/palette.js';
import * as U from '../core/units.js';
import { ROLE } from '../sim/pd/domain.js';
import { TIERS, TIER_ORDER } from '../core/device.js';

/** The three sections of the setup column. */
const SETUP_TABS = [
  { key: 'threat', label: 'Threat', sub: 'the round' },
  { key: 'target', label: 'Target', sub: 'armour · interior' },
  { key: 'run', label: 'Run', sub: 'solver · view' },
];

const FIELDS = {
  velocity: { label: 'Impact velocity', unit: 'm/s', dp: 0, step: 10 },
  caliber: { label: 'Calibre', unit: 'mm', scale: 1000, dp: 1, step: 1 },
  mass: { label: 'Mass (total)', unit: 'kg', dp: 3, step: 0.1 },
  ld: { label: 'Length / calibre', dp: 2, step: 0.1 },
  rodD: { label: 'Rod diameter', unit: 'mm', scale: 1000, dp: 1, step: 0.5 },
  rodLd: { label: 'Rod L/D', dp: 1, step: 1 },
  coreD: { label: 'Core diameter', unit: 'mm', scale: 1000, dp: 1, step: 0.5 },
  coreLd: { label: 'Core L/D', dp: 2, step: 0.1 },
  coreFrac: { label: 'Core dia / calibre', dp: 2, step: 0.02 },
  noseFrac: { label: 'Nose length fraction', dp: 2, step: 0.02 },
  capFrac: { label: 'Cap length fraction', dp: 2, step: 0.02 },
  fillFrac: { label: 'Filler fraction', dp: 2, step: 0.02 },
  fuzeDelay: { label: 'Fuze delay', unit: 'µs', scale: 1e6, dp: 0, step: 10 },
  coneAngle: { label: 'Liner cone angle', unit: '°', dp: 0, step: 5 },
  jetTip: { label: 'Jet tip velocity', unit: 'm/s', dp: 0, step: 100 },
  jetTail: { label: 'Jet tail velocity', unit: 'm/s', dp: 0, step: 100 },
  standoff: { label: 'Launch standoff', unit: 'm', dp: 2, step: 0.1 },
  sabotRange: { label: 'Sabot discard range', unit: 'm', dp: 2, step: 0.1 },
  yaw: { label: 'Body yaw', unit: '°', dp: 1, step: 1 },
  attack: { label: 'Aim elevation', unit: '°', dp: 1, step: 0.5 },
  aimY: { label: 'Aim height', unit: 'mm', scale: 1000, dp: 0, step: 10 },
};

const MAT_FIELDS = {
  core: ['Core material', PENETRATOR_KEYS],
  cap: ['Cap material', keysFor('cap')],
  body: ['Body material', keysFor('body')],
  shell: ['Casing material', keysFor('shell')],
  filler: ['Filler', ['compb', 'tnt', 'octol', 'hesh']],
  liner: ['Liner material', keysFor('liner')],
  sabot: ['Sabot material', keysFor('sabot')],
};

/** Where a material's numbers come from: data grade, then the references. */
function dataLine(m) {
  const refs = (m.refs && m.refs.length) ? m.refs.join(' · ') : (m.source || '');
  return `Data: ${gradeText(m)}${refs ? ` — ${refs}` : ''}`;
}

export class App {
  constructor(world, renderer, camera, renderer3 = null) {
    this.world = world; this.renderer = renderer; this.cam = camera;
    this.r3 = renderer3 && renderer3.ok ? renderer3 : null;
    this.view = '2d';
    try { if (this.r3 && localStorage.getItem('tb.view') === '3d') this.view = '3d'; } catch (e) { /* storage unavailable */ }
    // the setup section last used, so a reload lands where the user was working
    this.setupTab = 'threat';
    try { this.setupTab = localStorage.getItem('tb.setupTab') || 'threat'; } catch (e) { /* storage unavailable */ }
    // quick setup: target preset, catalogue round, range, side angle
    this.quick = { target: '', round: '', range: 0, side: 0 };
    try { Object.assign(this.quick, JSON.parse(localStorage.getItem('tb.quick') || '{}')); } catch (e) { /* storage unavailable */ }
    this.left = document.getElementById('left');
    this.right = document.getElementById('right');
    this.scrub = document.getElementById('scrub');
    this.tlabel = document.getElementById('tlabel');
    this.hud = document.getElementById('hud');
    this.legend = document.getElementById('legend');
    this.scrubbing = false;
    this.openLayer = null;
    this.buildLeft();
    this.buildRight();
    this.bindTop();
    this.bindViewport();
    this.bindViewport3();
    this.bindKeys();
    this.setView(this.view, true);
    this.world.bus.on('fired', () => this.refreshRight());
    this.world.bus.on('finished', () => this.refreshRight());
    this.world.bus.on('reset', () => this.refreshRight());
    this.world.bus.on('impact-begin', (info) => {
      // pull in to a scale where the deformation is actually legible
      if (this.cam.follow !== 'off') this.cam.setZoom(Math.min(this.cam.w, this.cam.h) / info.span);
      if (this.r3 && this.follow3 !== false) {
        const c = this.r3.cam;
        c.target = [info.x + this.world.scene.losTotal * 0.5, info.y, 0];
        c.dist = Math.min(c.dist, info.span * 1.9 / Math.tan(c.fov / 2) * 0.5);
      }
    });
    this.lastPanelRefresh = 0;
  }

  // ==================================================================== left

  // SETUP lives entirely in the left column, results entirely in the right.
  // The armour array and the internal components used to sit in the RIGHT
  // column with the report and the log, so on a phone - where each column is
  // a tab - editing the target meant going to "Results". Worse, the right
  // column is rebuilt every 500 ms during a run to keep the numbers live, so
  // every layer editor (each with its 81-entry material list) was torn down
  // and rebuilt twice a second mid-simulation, under the user's finger.
  // The setup column is split into three sections so a phone screen holds one
  // job at a time: what is fired, what it hits, and how the run is done.
  buildLeft() {
    const L = clear(this.left);
    L.appendChild(this.panelQuick());
    L.appendChild(this.panelScenario());
    const tab = SETUP_TABS.some((t) => t.key === this.setupTab) ? this.setupTab : 'threat';
    const seg = el('div', { class: 'seg', role: 'tablist' });
    for (const t of SETUP_TABS) {
      seg.appendChild(el('button', {
        class: t.key === tab ? 'on' : '', role: 'tab', 'aria-selected': t.key === tab ? 'true' : 'false',
        onclick: () => {
          this.setupTab = t.key;
          try { localStorage.setItem('tb.setupTab', t.key); } catch (e) { /* storage unavailable */ }
          this.refreshLeft();
          this.left.scrollTop = 0;
        },
      }, el('b', {}, t.label), el('small', {}, t.sub)));
    }
    L.appendChild(seg);
    if (tab === 'threat') {
      L.appendChild(this.panelProjectile());
    } else if (tab === 'target') {
      L.appendChild(this.panelArray());
      L.appendChild(this.panelInternals());
    } else {
      L.appendChild(this.panelSim());
      L.appendChild(this.panelView());
    }
  }

  /** Setup edits change both columns: the editor itself, and the results it invalidates. */
  refreshBoth() { this.refreshLeft(); this.refreshRight(); }

  refreshLeft() {
    const scroll = this.left.scrollTop;
    this.buildLeft();
    this.left.scrollTop = scroll;
  }

  // ============================================================ quick setup

  /**
   * QUICK SETUP
   * Four choices and a button: what is shot at, what shoots it, from how far,
   * and how the target is turned. The range is turned into a striking velocity
   * and an angle of fall by the exterior-ballistics estimate (sim/exterior.js)
   * instead of every round arriving at its muzzle velocity.
   */
  panelQuick() {
    const w = this.world, q = this.quick;
    const p = panel('Quick setup', { tag: w.is3D ? '3D' : '2D' });
    const save = () => { try { localStorage.setItem('tb.quick', JSON.stringify(q)); } catch (e) { /* storage unavailable */ } };

    p.body.appendChild(row('Target', select(
      [{ value: '', label: '— choose a target —' }, ...PRESET_ORDER.map((k) => ({ value: k, label: PRESETS[k].name, group: PRESET_GROUP_OF[k] }))],
      q.target, (k) => {
        q.target = k; save();
        if (!k) return;
        // the preset's own round comes with it unless a round has been picked here
        if (!q.round && PRESETS[k].ammo) q.round = PRESETS[k].ammo;
        this.applyQuick({ scene: true, round: true });
      },
    )));
    // a round edited in the Threat section is no longer the catalogue round
    const edited = this.quickSig && JSON.stringify(w.projectileCfg) !== this.quickSig;
    p.body.appendChild(row('Round', select(
      [...(edited ? [{ value: '__edited', label: '— edited in Threat (pick a round to reset) —' }] : []),
        { value: '', label: '— the target\'s own round —' },
        ...AMMO_ORDER.map((k) => ({ value: k, label: ammoLabel(k), group: ammoGroup(k) }))],
      edited ? '__edited' : q.round, (k) => {
        if (k === '__edited') return;
        q.round = k; save();
        if (!k && q.target && PRESETS[q.target].ammo) q.round = PRESETS[q.target].ammo;
        this.applyQuick({ round: true });
      },
    )));

    const naval = this.quickRound()?.group === 'naval';
    const RANGES = naval
      ? [0, 2000, 5000, 8000, 10000, 13000, 16000, 18000, 20000, 23000, 25000, 28000, 30000]
      : [0, 100, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000];
    if (!RANGES.includes(q.range)) q.range = RANGES.reduce((a, b) => (Math.abs(b - q.range) < Math.abs(a - q.range) ? b : a), 0);
    p.body.appendChild(row('Range', select(
      RANGES.map((r) => ({ value: String(r), label: r === 0 ? 'point blank (muzzle velocity)' : r >= 1000 ? `${(r / 1000).toLocaleString()} km` : `${r} m` })),
      String(q.range), (v) => { q.range = +v; save(); this.applyQuick({ round: true }); },
    )));
    const sc = this.quickStrike;
    const fixedShot = !!(q.target && PRESETS[q.target]?.shot && Object.keys(PRESETS[q.target].shot).length);
    if (fixedShot) {
      p.body.appendChild(el('div', { class: 'hint' },
        `This target sets its own striking conditions (${PRESETS[q.target].shot.velocity ?? w.projectileCfg.velocity} m/s, with the plunge in the plate's angle); range does not apply.`));
    } else if (sc) {
      p.body.appendChild(el('div', { class: 'hint' }, sc.reachable
        ? (q.range > 0
          ? `Strikes at ${sc.velocity.toFixed(0)} m/s (muzzle ${sc.muzzle.toFixed(0)}), falling at ${sc.fall.toFixed(1)}°, after ${sc.time.toFixed(sc.time < 10 ? 2 : 1)} s of flight.`
          : `Muzzle velocity ${sc.muzzle.toFixed(0)} m/s, no drop.`)
        : 'Out of range for this round on level ground.'));
    }

    const side = slider(-60, 60, q.side, 5, (v) => { q.side = v; save(); }, (v) => `${v}°`);
    side.range.addEventListener('change', () => this.applyQuick({ scene: true }));
    p.body.appendChild(el('div', { class: 'row' }, el('label', {}, 'Target turned'), side.out, side.range));
    if (q.target) {
      const los = w.scene.losTotal, norm = w.scene.activeLayers().reduce((a, L) => a + L.thickness, 0);
      p.body.appendChild(el('div', { class: 'hint' },
        `${(norm * 1000).toFixed(0)} mm of plate, ${(los * 1000).toFixed(0)} mm along the line of sight`
        + (q.side ? ` with the target turned ${Math.abs(q.side)}° (each plate's angle combines with the turn: cos θ = cos slope · cos turn).` : '.')));
    } else {
      p.body.appendChild(el('div', { class: 'hint' }, 'Turning applies to a target chosen here.'));
    }

    // solver and speed in one place
    const engSeg = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Solver' });
    for (const [key, label, sub] of [['3d', '3D', 'real geometry'], ['2d', '2D', 'fast slice']]) {
      const on = (w.is3D ? '3d' : '2d') === key;
      engSeg.appendChild(el('button', {
        class: on ? 'on' : '', role: 'radio', 'aria-checked': on ? 'true' : 'false',
        onclick: () => this.setEngine(key),
      }, el('b', {}, label), el('small', {}, sub)));
    }
    const SPEEDS = [['fast', 'Fast', 1000, 10000], ['std', 'Standard', 4000, 60000], ['slow', 'Slow-mo', 4000, 150000]];
    const curI = Math.round(1 / w.settings.impactTimeScale);
    for (const [key, label, flight, impact] of SPEEDS) {
      const on = curI === impact;
      engSeg.appendChild(el('button', {
        class: on ? 'on' : '', 'aria-pressed': on ? 'true' : 'false',
        onclick: () => {
          w.settings.timeScale = 1 / flight; w.settings.impactTimeScale = 1 / impact; w.settings.autoSlow = true;
          this.refreshLeft();
        },
      }, el('b', {}, label), el('small', {}, `1:${impact / 1000}k`)));
    }
    engSeg.style.gridTemplateColumns = 'repeat(5,1fr)';
    p.body.appendChild(engSeg);
    p.body.appendChild(el('button', {
      class: 'fire', style: 'width:100%;margin-top:4px;padding:12px 0;font-size:16px;letter-spacing:.12em',
      onclick: () => document.getElementById('btnFire').click(),
    }, 'FIRE'));
    return p;
  }

  /** The catalogue entry the quick setup is firing, if any. */
  quickRound() {
    const k = this.quick.round || (this.quick.target && PRESETS[this.quick.target]?.ammo);
    return k ? AMMO[k] : null;
  }

  /**
   * Rebuild the scene and/or round from the quick-setup choices. `scene`
   * reloads the target preset with the turn applied; `round` reloads the
   * round and applies the range.
   */
  applyQuick({ scene = false, round = false } = {}) {
    const w = this.world, q = this.quick;
    if (w.state !== 'idle') w.reset();
    if (scene && q.target && PRESETS[q.target]) {
      const pr = PRESETS[q.target];
      const j = structuredClone(pr.scene);
      const ct = Math.cos(q.side * Math.PI / 180);
      if (q.side) {
        for (const Ly of j.layers) {
          const sl = (Ly.slope || 0) * Math.PI / 180;
          const eff = Math.acos(Math.min(1, Math.cos(sl) * ct)) * 180 / Math.PI;
          Ly.slope = (Ly.slope || 0) < 0 ? -eff : eff;
          if (Ly.gap) Ly.gap /= Math.max(ct, 0.3);
        }
      }
      w.setScene(Scene.fromJSON(j));
      w.scene.name = q.side ? `${pr.name} (turned ${Math.abs(q.side)}°)` : pr.name;
      round = true;
    }
    if (round) {
      const a = this.quickRound();
      let cfg;
      if (a) { cfg = makeProjectileConfig(a.type, a.cfg); this.ammoKey = q.round || PRESETS[q.target]?.ammo || ''; }
      else if (q.target && PRESETS[q.target]) cfg = makeProjectileConfig(PRESETS[q.target].projectile.type, PRESETS[q.target].projectile);
      else cfg = { ...w.projectileCfg };
      // preset-specific striking conditions (a plunging deck hit) are part of
      // the target, not of the range
      if (!q.round && q.target && PRESETS[q.target]?.shot) Object.assign(cfg, PRESETS[q.target].shot);
      const muzzle = cfg.velocity;
      const probe = new Projectile(cfg);
      const sc = strikingConditions(flightBody(probe), muzzle, q.range);
      this.quickStrike = { ...sc, muzzle };
      // A target that carries its own striking conditions (a deck under a
      // plunging shell: the plunge is the plate's angle) takes no range.
      const fixedShot = !!(q.target && PRESETS[q.target]?.shot && Object.keys(PRESETS[q.target].shot).length);
      if (q.range > 0 && sc.reachable && !fixedShot) {
        cfg.velocity = Math.round(sc.velocity);
        // a falling shot: it meets a glacis (top leaning away) more squarely
        // and an outward-inclined belt more obliquely
        cfg.attack = (cfg.attack || 0) - sc.fall;
      }
      w.setProjectile(cfg);
      this.quickSig = JSON.stringify(w.projectileCfg);
    }
    this.openLayer = null;
    this.renderer.selection = null;
    this.buildLeft(); this.buildRight();
    this.frameScene();
  }

  setEngine(key) {
    if (this.world.state === 'impact' || this.world.state === 'settle') this.world.reset();
    this.world.setEngine(key);
    try { localStorage.setItem('tb.engine', key); } catch (e) { /* storage unavailable */ }
    this.setView(this.view, true);
    this.refreshLeft(); this.refreshRight();
  }

  panelScenario() {
    const p = panel('Scenario');
    const w = this.world;
    p.body.appendChild(row('Preset', select(
      [{ value: '', label: '— choose —' }, ...PRESET_ORDER.map((k) => ({ value: k, label: PRESETS[k].name, group: PRESET_GROUP_OF[k] }))],
      '', (k) => { if (k) this.loadPreset(k); },
    )));
    const noteEl = el('div', { class: 'note' }, w.scene.name || '');
    p.body.appendChild(noteEl);
    p.body.appendChild(el('div', { class: 'grid3' },
      el('button', { class: 'mini', onclick: () => this.exportScenario() }, 'Export'),
      el('button', { class: 'mini', onclick: () => this.importScenario() }, 'Import'),
      el('button', { class: 'mini', onclick: () => this.saveLocal() }, 'Save slot'),
    ));
    const slots = Object.keys(localStorage).filter((k) => k.startsWith('tbs:'));
    if (slots.length) {
      p.body.appendChild(row('Saved', select(
        [{ value: '', label: `${slots.length} saved` }, ...slots.map((s) => ({ value: s, label: s.slice(4) }))],
        '', (k) => { if (k) this.loadLocal(k); },
      )));
    }
    return p;
  }

  panelProjectile() {
    const w = this.world, cfg = w.projectileCfg;
    const t = PROJECTILE_TYPES[cfg.type];
    const p = panel('Projectile', { tag: t.family });
    p.body.appendChild(row('Type', select(
      TYPE_ORDER.map((k) => ({ value: k, label: PROJECTILE_TYPES[k].name.split(' — ')[0] })),
      cfg.type, (k) => {
        this.ammoKey = '';
        w.setProjectile(makeProjectileConfig(k));
        this.refreshLeft(); this.refreshRight();
      },
    )));
    p.body.appendChild(el('div', { class: 'note' }, t.mechanism));

    // HISTORIC ROUNDS
    // Separate from the scenario presets on purpose: this replaces the
    // projectile and leaves the armour alone, so the same target can be shot
    // with a 1942 capped shot and a modern long rod back to back.
    p.body.appendChild(row('Historic round', select(
      [{ value: '', label: '— pick a service round —' },
        ...AMMO_ORDER.map((k) => ({ value: k, label: ammoLabel(k), group: ammoGroup(k) }))],
      this.ammoKey || '',
      (k) => {
        if (!k) { this.ammoKey = ''; return; }
        const a = AMMO[k];
        this.ammoKey = k;
        w.setProjectile(makeProjectileConfig(a.type, a.cfg));
        Object.assign(this.quick, { round: k, range: 0 });
        this.quickStrike = null;
        this.quickSig = JSON.stringify(w.projectileCfg);
        this.refreshLeft(); this.refreshRight();
      },
    )));
    if (this.ammoKey && AMMO[this.ammoKey]) {
      const entry = AMMO[this.ammoKey];
      p.body.appendChild(el('div', { class: 'note' }, entry.note));
      if (entry.approximate) {
        p.body.appendChild(el('div', { class: 'hint' }, 'Historical name; generic game settings. Calibre, mass, velocity and internal geometry below are the type defaults, not specifications for this service round.'));
        for (const source of entry.sources || []) p.body.appendChild(el('div', {class:'hint'},
          el('a', {href:source.url,target:'_blank',rel:'noopener noreferrer'},source.title),
          source.locator ? ` — ${source.locator}` : ''));
      } else p.body.appendChild(el('div', { class: 'hint' },
        'Muzzle velocity is used as the STRIKING velocity — there is no exterior '
        + 'ballistics here, so every round arrives as if fired at point blank. Rod '
        + 'dimensions for sub-calibre rounds are reconstructed to match the published '
        + 'mass where the real ones are not public; see src/ui/ammo.js.'));
    }
    if (['aphe', 'apbc', 'sapc', 'apheds'].includes(cfg.type) && (cfg.type !== 'apbc' || cfg.fillFrac > 0.01)) p.body.appendChild(el('div',{class:'hint'},'Shells with a charge always show a cutaway with casing, filler, driving band and base fuze. Interior hardware is illustrative; impact damage uses the simulated material.'));

    const set = (key, v) => {
      const next = { ...w.projectileCfg, [key]: v };
      w.setProjectile(next);
      // hand-editing a parameter means this is no longer that service round
      this.ammoKey = '';
      this.refreshLeft(); this.refreshRight();
    };

    for (const key of Object.keys(FIELDS)) {
      if (!(key in cfg)) continue;
      const f = FIELDS[key];
      const sc = f.scale || 1;
      // A long rod's mass is DERIVED from its diameter and L/D (see
      // Projectile: rod geometry is authoritative). Showing cfg.mass here
      // would display a number the simulation is not using - catalogue masses
      // are quoted with the sabot. So the field shows the real flight mass
      // (rod + tip + fins, sabot discarded), and typing a mass re-solves the
      // L/D to hit it. Flight mass is exactly linear in rod length, because
      // the rod, its tip and the fin block all scale with L, so one ratio
      // lands it.
      if (key === 'mass' && w.projectile.geometryAuthoritative) {
        const mFlight = w.projectile.massNoSabot;
        p.body.appendChild(row('Flight mass, rod + fins (kg)',
          num(mFlight, { dp: f.dp, step: f.step, onchange: (v) => {
            if (!(v > 0) || !(mFlight > 0)) return;
            set('rodLd', cfg.rodLd * (v / mFlight));
          } })));
        continue;
      }
      p.body.appendChild(row(f.unit ? `${f.label} (${f.unit})` : f.label,
        num(cfg[key] * sc, { dp: f.dp, step: f.step, onchange: (v) => set(key, v / sc) })));
    }
    for (const [key, [label, opts]] of Object.entries(MAT_FIELDS)) {
      if (!(key in cfg)) continue;
      p.body.appendChild(row(label, select(
        opts.map((k) => ({ value: k, label: MATERIALS[k].name, group: materialGroup(k) })), cfg[key], (v) => set(key, v),
      )));
      // same descriptor the armour layers get, so a core is not just a name
      const pm = MATERIALS[cfg[key]];
      if (pm) {
        p.body.appendChild(el('div', { class: 'hint' }, describeMaterial(pm)));
        if (pm.notes) p.body.appendChild(el('div', { class: 'note' }, pm.notes));
        p.body.appendChild(el('div', { class: 'hint' }, dataLine(pm)));
      }
    }

    const d = w.projectile.describe();
    p.body.appendChild(kv([
      ['Meshed mass', U.mass(w.projectile.mass0)],
      ['Penetrator Ø', U.len(d.penDiameter)],
      ['Overall length', U.len(d.length)],
      ['L / D', d.ld.toFixed(2)],
      ['Sectional density', `${d.sectionalDensity.toFixed(0)} kg/m²`],
      ['Muzzle energy', U.energy(w.projectile.ke), 'hi'],
      ['Slab depth (2.5-D)', U.len(w.projectile.slab)],
    ]));
    p.body.appendChild(el('div', { class: 'hint' },
      'Mass is achieved by scaling the body length, so density stays a real material property. '
      + 'The slab depth is chosen to preserve the true projectile mass in the plane-strain slice.'));
    return p;
  }

  panelSim() {
    const w = this.world;
    const p = panel('Simulation');

    if (w.device) {
      p.body.appendChild(row('Device profile', select(
        TIER_ORDER.map((k) => ({ value: k, label: TIERS[k].label })),
        w.device.tier,
        (v) => {
          w.governor.setTier(v);
          w.settings.quality = TIERS[v].quality;
          w.settings.quality3 = TIER_QUALITY3[v] || 'low';
          this.renderer.setPixelRatio(w.governor.pixelRatio());
          this.refreshLeft();
        },
      )));
      p.body.appendChild(el('div', { class: 'hint' }, TIERS[w.device.tier].note));
    }

    // ENGINE. The same peridynamic model on two lattices: a full 3-D lattice
    // (half of it, mirrored about the shot plane) or a 2-D slice through it.
    const engSeg = el('div', { class: 'seg choices', role: 'radiogroup', 'aria-label': 'Solver' });
    for (const [key, label, sub] of [['3d', '3D lattice', 'real geometry'], ['2d', '2D slice', 'finer, faster']]) {
      const on = (w.is3D ? '3d' : '2d') === key;
      engSeg.appendChild(el('button', {
        class: on ? 'on' : '', role: 'radio', 'aria-checked': on ? 'true' : 'false',
        onclick: () => this.setEngine(key),
      }, el('b', {}, label), el('small', {}, sub)));
    }
    p.body.appendChild(el('div', { class: 'row stack' }, el('label', {}, 'Solver'), engSeg));
    p.body.appendChild(el('div', { class: 'hint' }, w.is3D
      ? 'Projectile and armour are meshed as solids: a shell is a body of revolution with its real mass, '
        + 'a plug is held all round its edge. Coarser than the 2D slice for the same device, and slower. '
        + 'Either solver can be looked at in the 2D section or the 3D view.'
      : 'A plane-strain slice through the shot: fine resolution and fast, but depth is represented by '
        + 'calibrated factors rather than simulated. Either solver can be looked at in the 2D section or the 3D view.'));

    const QT = w.is3D ? QUALITY3 : QUALITY;
    const qKey = w.is3D ? 'quality3' : 'quality';
    p.body.appendChild(row('Discretisation', select(
      Object.keys(QT).map((k) => ({ value: k, label: QT[k].label })),
      w.settings[qKey] || w.settings.quality, (v) => { w.settings[qKey] = v; this.refreshRight(); },
    )));

    // PLAYBACK PRESETS. One tap sets how slowly the impact plays and how
    // fast the approach and the flying debris go. The default impact rate,
    // 1:60,000, turns a 600 us impact into 36 s of watching, which is right
    // for studying it and far too slow for trying shots out.
    const PLAYBACK = [
      { key: 'slow', label: 'Slow-mo', flight: 4000, impact: 150000 },
      { key: 'std', label: 'Standard', flight: 4000, impact: 60000 },
      { key: 'fast', label: 'Fast', flight: 1000, impact: 10000 },
      { key: 'faster', label: 'Faster', flight: 500, impact: 2000 },
      { key: 'max', label: 'Fastest', flight: 500, impact: 500 },
    ];
    const curF = Math.round(1 / w.settings.timeScale), curI = Math.round(1 / w.settings.impactTimeScale);
    const seg = el('div', { class: 'seg choices', role: 'radiogroup', 'aria-label': 'Playback speed' });
    for (const pb of PLAYBACK) {
      const on = pb.flight === curF && pb.impact === curI;
      seg.appendChild(el('button', {
        class: on ? 'on' : '', role: 'radio', 'aria-checked': on ? 'true' : 'false',
        onclick: () => {
          w.settings.timeScale = 1 / pb.flight;
          w.settings.impactTimeScale = 1 / pb.impact;
          w.settings.autoSlow = true;
          this.refreshLeft();
        },
      }, el('b', {}, pb.label), el('small', {}, `1:${pb.impact >= 1000 ? `${pb.impact / 1000}k` : pb.impact}`)));
    }
    p.body.appendChild(el('div', { class: 'row stack' }, el('label', {}, 'Playback speed'), seg));

    const tsVals = [500, 1000, 2000, 4000, 10000, 40000];
    p.body.appendChild(row('Flight time scale', select(
      tsVals.map((v) => ({ value: String(v), label: `1 : ${v.toLocaleString()}` })),
      String(Math.round(1 / w.settings.timeScale)), (v) => { w.settings.timeScale = 1 / +v; },
    )));
    const isVals = [500, 1000, 2000, 5000, 10000, 30000, 60000, 150000, 400000];
    p.body.appendChild(row('Impact time scale', select(
      isVals.map((v) => ({ value: String(v), label: `1 : ${v.toLocaleString()}${v < 10000 ? ' (fast)' : ''}` })),
      String(Math.round(1 / w.settings.impactTimeScale)), (v) => { w.settings.impactTimeScale = 1 / +v; },
    )));
    p.body.appendChild(el('div', { class: 'hint' },
      'Faster than 1:10,000 the solver runs as many steps per frame as the device can manage at about '
      + '30 fps, so on Ultra or with a large deformable zone the impact may play slower than the scale '
      + 'chosen; the timeline shows the speed it is really playing at. The physics is the same at every speed.'));
    p.body.appendChild(el('div', { class: 'row' },
      el('label', {}, 'Auto slow-motion at contact'),
      toggle(w.settings.autoSlow ? 'ON' : 'AUTO', w.settings.autoSlow, (v) => { w.settings.autoSlow = v; })));

    const ev = slider(50, 3000, w.settings.maxEventTime * 1e6, 25,
      (v) => { w.settings.maxEventTime = v * 1e-6; }, (v) => `${v} µs`);
    p.body.appendChild(el('div', { class: 'row' }, el('label', {}, 'Resolved window'), ev.out, ev.range));
    p.body.appendChild(el('div', { class: 'hint' },
      'How long the impact is simulated as deformable continuum before the run is allowed to '
      + 'settle. Raise it to watch a penetration finish, a plug finally separate or spall keep '
      + 'developing; the run still ends early once the plate goes quiet, so a longer window '
      + 'costs nothing on impacts that are already over.'));

    // The hint is rewritten in place rather than by rebuilding the panel: the
    // slider fires on every drag tick, and a rebuild would tear the control
    // out from under the finger mid-drag.
    const frHint = el('div', { class: 'hint' });
    const frText = () => {
      const cap = w.frameCapacity();
      const want = w.settings.recordedFrames ?? 600;
      frHint.textContent =
        `Frames kept for stepping back through the impact — ${(w.bytesPerFrame() / 1e3).toFixed(0)} kB `
        + `each at this discretisation, so the next run will keep ${cap} of them `
        + `(about ${((cap * w.bytesPerFrame()) / 1e6).toFixed(0)} MB)`
        + (cap < want ? ', fewer than asked for because this device profile\u2019s memory ceiling was reached.' : '.')
        + ' The recorder keeps the most recent frames, so if a run outlasts the buffer it is the '
        + 'earliest part of the impact that is dropped.';
    };
    const fr = slider(120, 3000, w.settings.recordedFrames ?? 600, 20,
      (v) => { w.settings.recordedFrames = v; frText(); }, (v) => `${v}`);
    p.body.appendChild(el('div', { class: 'row' }, el('label', {}, 'Recorded frames'), fr.out, fr.range));
    frText();
    p.body.appendChild(frHint);

    const cw = slider(0.6, 4, w.settings.corridorScale ?? 1, 0.1,
      (v) => { w.settings.corridorScale = v; w.reset(); }, (v) => `${v.toFixed(1)}×`);
    p.body.appendChild(el('div', { class: 'row' }, el('label', {}, 'Deformable zone width'), cw.out, cw.range));
    p.body.appendChild(el('div', { class: 'hint' },
      'How much of the plate is meshed as deformable continuum. Everything outside it is '
      + 'static geometry. Widening it enlarges the region that can crater, crack and spall — '
      + 'but at a fixed node budget it also coarsens the lattice, so raise Discretisation '
      + 'alongside it if the device can afford to.'));

    p.body.appendChild(el('h3', { style: 'background:none;padding:8px 0 2px;position:static' }, 'Model parameters'));
    const mk = (label, get, set, min, max, step, fmt2) => {
      const s = slider(min, max, get(), step, set, fmt2);
      p.body.appendChild(el('div', { class: 'row' }, el('label', {}, label), s.out, s.range));
    };
    mk('Out-of-plane confinement', () => (w.solver ? w.solver.confinement : 1.8),
      (v) => { w.confinementOverride = v; if (w.solver) w.solver.confinement = v; }, 1.0, 3.0, 0.05, (v) => v.toFixed(2));
    mk('Contact friction µ', () => (w.solver ? w.solver.friction : 0.15),
      (v) => { w.frictionOverride = v; if (w.solver) w.solver.friction = v; }, 0, 0.6, 0.01, (v) => v.toFixed(2));
    mk('Bond viscosity', () => (w.solver ? w.solver.dampLin : 0.2),
      (v) => { w.dampOverride = v; if (w.solver) w.solver.dampLin = v; }, 0.02, 1.0, 0.02, (v) => v.toFixed(2));
    p.body.appendChild(el('div', { class: 'hint' },
      'These are the calibration knobs of the continuum model, exposed rather than hidden. '
      + 'Confinement is the 2-D→3-D cavity-expansion correction; bond viscosity is numerical damping '
      + 'and should be as low as the run tolerates. See MODEL for what each one does.'));
    return p;
  }

  panelView() {
    const p = panel('View');
    const o = this.renderer.opts;
    p.body.appendChild(row('Field', select(
      FIELD_MODES.map((f) => ({ value: f.key, label: f.label })), o.field,
      (v) => { o.field = v; this.updateLegend(); },
    )));
    const tg = el('div', { class: 'grid2' });
    const t = (label, key) => tg.appendChild(toggle(label, o[key], (v) => { o[key] = v; }));
    t('Grid', 'showGrid'); t('2.5-D depth', 'extrude');
    t('Smooth surface', 'smooth');
    t('Fragments', 'showFragments'); t('Trails', 'showTrails');
    t('Velocity vectors', 'showVectors'); t('Domain bounds', 'showCorridor');
    p.body.appendChild(tg);
    const g = slider(0.6, 1.8, o.nodeGain, 0.05, (v) => { o.nodeGain = v; }, (v) => `${v.toFixed(2)}×`);
    p.body.appendChild(el('div', { class: 'row' }, el('label', {}, 'Node size'), g.out, g.range));
    return p;
  }

  // =================================================================== right

  buildRight() {
    const R = clear(this.right);
    R.appendChild(this.panelReport());
    R.appendChild(this.panelAnalytics());
    R.appendChild(this.panelInspector());
    R.appendChild(this.panelDiagnostics());
    R.appendChild(this.panelLog());
  }

  refreshRight() {
    // never rebuild under the user's cursor: an input being edited would lose
    // focus and the half-typed value with it
    if (this.right.contains(document.activeElement) && document.activeElement !== document.body) return;
    const scroll = this.right.scrollTop;
    this.buildRight();
    this.right.scrollTop = scroll;
  }

  panelArray() {
    const w = this.world, sc = w.scene;
    const p = panel('Armour array', { tag: `${sc.activeLayers().length} layer${sc.activeLayers().length === 1 ? "" : "s"}` });
    // The scene rebuild and the world reset are cheap and have to happen at
    // once - anything reading the scene on the next frame depends on them. The
    // PANEL rebuild is not urgent: it only re-renders totals that are already
    // correct in the underlying data. Coalescing it into the next animation
    // frame lets the browser paint an in-place edit - a description, a colour
    // swatch - before it spends time recreating several hundred DOM nodes,
    // including the <select> that was just used. That ordering is what made
    // switching material feel laggy: the text was queued behind its own
    // rebuild.
    let pendingRefresh = 0;
    const changed = () => {
      sc.rebuild();
      w.reset();
      if (pendingRefresh) return;
      pendingRefresh = requestAnimationFrame(() => {
        pendingRefresh = 0;
        this.refreshBoth();
      });
    };

    sc.layers.forEach((Lr, idx) => {
      const m = getMaterial(Lr.material);
      const open = this.openLayer === Lr.id;
      const box = el('div', { class: `layer${open ? ' open' : ''}${this.renderer.selection && this.renderer.selection.id === Lr.id ? ' sel' : ''}` });
      const swatchEl = el('span', { class: 'sw', style: `background:${m.color}` });
      const nameEl = el('span', { class: 'nm' }, Lr.label || m.name);
      const head = el('div', { class: 'lh', onclick: () => { this.openLayer = open ? null : Lr.id; this.renderer.selection = { kind: 'layer', id: Lr.id, obj: Lr }; this.refreshBoth(); } },
        swatchEl, nameEl,
        el('span', { class: 'th' }, `${(Lr.thickness * 1000).toFixed(0)}mm ${Lr.slope ? `@${Lr.slope}°` : ''}`
          + `${Lr.curve ? ` ${Lr.shape === 'convex' ? '◠' : '◡'}R${(Lr.radius * 1000).toFixed(0)}` : ''}`));
      const b = el('div', { class: 'lb' });
      // What this material IS, right under the picker rather than buried below
      // the geometry fields. The first line is generated from the material's
      // own constants (see describeMaterial); the second is its role.
      const hintEl = el('div', { class: 'hint' }, describeMaterial(m));
      const noteEl = el('div', { class: 'note' }, m.notes || '');
      const dataEl = el('div', { class: 'hint' }, dataLine(m));
      // The charge of an ERA cassette is chosen from fillers, not from armour
      // plate: an armour list does not contain the explosive at all, so the
      // picker used to show the first plate in the list for a live cassette.
      // The inert fillers are there as the control experiment: same geometry
      // and mass, nothing to detonate.
      const pickKeys = Lr.eraPart === 'charge' ? keysFor('eracharge') : ARMOUR_KEYS;
      b.appendChild(row(Lr.eraPart === 'charge' ? 'Charge' : 'Material', select(
        pickKeys.map((k) => ({
          value: k, label: MATERIALS[k].name + (MATERIALS[k].detVel ? '' : (Lr.eraPart === 'charge' ? ' (inert control)' : '')),
          group: Lr.eraPart === 'charge' ? (MATERIALS[k].detVel ? 'Explosive filler' : 'Inert filler') : materialGroup(k),
        })), Lr.material,
        (v) => {
          Lr.material = v;
          // REPAINT THE DESCRIPTION FIRST, THEN DO THE WORK.
          //
          // changed() rebuilds this whole panel, which destroys and recreates
          // the <select> that was just used and only then re-renders the text
          // underneath it. Everything the reader is looking at therefore waited
          // behind a scene rebuild, a world reset and a full panel rebuild -
          // and on a phone that is also competing with the render loop. Writing
          // the new text in place makes the description update on the same tick
          // as the choice, whatever the rebuild costs afterwards.
          const nm = getMaterial(v);
          hintEl.textContent = describeMaterial(nm);
          noteEl.textContent = nm.notes || '';
          noteEl.style.display = nm.notes ? '' : 'none';
          dataEl.textContent = dataLine(nm);
          swatchEl.style.background = nm.color;
          if (!Lr.label) nameEl.textContent = nm.name;
          changed();
        })));
      b.appendChild(hintEl);
      b.appendChild(noteEl);
      b.appendChild(dataEl);
      if (!m.notes) noteEl.style.display = 'none';
      b.appendChild(row('Thickness (mm)', num(Lr.thickness * 1000, { dp: 1, step: 1, onchange: (v) => { Lr.thickness = Math.max(0.0005, v / 1000); changed(); } })));
      b.appendChild(row('Slope (°)', num(Lr.slope, { dp: 1, step: 5, onchange: (v) => {
        if (Lr.eraId !== undefined) sc.layers.forEach((q) => { if (q.eraId === Lr.eraId) q.slope = v; });
        else Lr.slope = v;
        changed();
      } })));
      b.appendChild(row('Air gap in front (mm)', num(Lr.gap * 1000, { dp: 0, step: 10, onchange: (v) => { Lr.gap = Math.max(0, v / 1000); changed(); } })));
      b.appendChild(row('Height (mm)', num(Lr.height * 1000, { dp: 0, step: 50, onchange: (v) => {
        const h = Math.max(0.05, v / 1000);
        if (Lr.eraId !== undefined) sc.layers.forEach((q) => { if (q.eraId === Lr.eraId) q.height = h; });
        else Lr.height = h;
        changed();
      } })));
      // SHAPE. An ERA cassette stays flat: its detonation throws each plate
      // along one normal (sim/era.js), which a curved cassette does not have.
      if (Lr.eraId === undefined) {
        b.appendChild(row('Shape', select([
          { value: 'flat', label: 'Flat plate' },
          { value: 'convex', label: 'Curved — convex (bulges toward the round)' },
          { value: 'concave', label: 'Curved — concave (dished away)' },
        ], Lr.shape || 'flat', (v) => { Lr.shape = v; changed(); })));
        if (Lr.shape === 'convex' || Lr.shape === 'concave') {
          b.appendChild(row('Curve radius (mm)', num((Lr.radius || 1.2) * 1000, { dp: 0, step: 50, onchange: (v) => {
            Lr.radius = Math.max(Lr.thickness * 1.05, v / 1000); changed();
          } })));
          b.appendChild(el('div', { class: 'hint' },
            'Slope sets the face angle where the nominal shot line meets the plate; '
            + 'the face curves away from there. Aim off-centre and the round meets a '
            + 'steeper face — the local angle is computed from the shape and shown in '
            + 'the impact report. A turret front is typically 0.6–1.5 m, a gun mantlet '
            + '0.3–0.6 m. Height is measured along the curve.'));
        }
      }
      b.appendChild(row('Shift along face (mm)', num((Lr.offset || 0) * 1000, { dp: 0, step: 25, onchange: (v) => {
        const o = v / 1000;
        if (Lr.eraId !== undefined) sc.layers.forEach((q) => { if (q.eraId === Lr.eraId) q.offset = o; });
        else Lr.offset = o;
        changed();
      } })));
      b.appendChild(row('Label', el('input', { type: 'text', value: Lr.label || '', onchange: (e) => { Lr.label = e.target.value; changed(); } })));
      // An ERA cassette is three layers that only make sense together, so its
      // geometry edits and its delete act on all three. Deleting one plate and
      // leaving a bare charge behind would be a cassette that cannot function.
      const eraSibs = Lr.eraId === undefined ? null
        : sc.layers.filter((q) => q.eraId === Lr.eraId);
      if (eraSibs) {
        const applyAll = (fn) => { eraSibs.forEach(fn); changed(); };
        b.appendChild(el('div', { class: 'note' },
          'Part of an ERA cassette. Slope, height and enable apply to the whole '
          + 'cassette; thickness is per plate. The charge functions only when the '
          + 'simulated shock passes its initiation threshold.'));
        b.appendChild(el('div', { class: 'grid3' },
          toggle('Enabled', Lr.enabled, (v) => applyAll((q) => { q.enabled = v; })),
          el('button', { class: 'mini', onclick: () => {
            const keep = sc.layers.filter((q) => q.eraId !== Lr.eraId);
            sc.layers = keep; changed();
          } }, 'Delete cassette')));
      } else {
        b.appendChild(el('div', { class: 'grid2' },
          toggle('Bonded', Lr.bonded, (v) => { Lr.bonded = v; changed(); }),
          toggle('Enabled', Lr.enabled, (v) => { Lr.enabled = v; changed(); })));
        // Reorder and duplicate. A cassette is three layers that must stay
        // together, so moving a plate past one jumps the whole cassette rather
        // than landing between its charge and its plates.
        const move = (dir) => {
          const i = sc.layers.indexOf(Lr);
          let j = i + dir;
          if (j < 0 || j >= sc.layers.length) return;
          const nb = sc.layers[j];
          if (nb.eraId !== undefined) {
            const block = sc.layers.map((q, k) => (q.eraId === nb.eraId ? k : -1)).filter((k) => k >= 0);
            j = dir < 0 ? block[0] : block[block.length - 1];
          }
          sc.layers.splice(i, 1);
          sc.layers.splice(j, 0, Lr);
          changed();
        };
        const pos = sc.layers.indexOf(Lr);
        b.appendChild(el('div', { class: 'grid4' },
          el('button', { class: 'mini', disabled: pos === 0, title: 'Move toward the round', onclick: () => move(-1) }, '↑ Up'),
          el('button', { class: 'mini', disabled: pos === sc.layers.length - 1, title: 'Move away from the round', onclick: () => move(1) }, '↓ Down'),
          el('button', { class: 'mini', onclick: () => {
            // everything the user set; not the id (makeLayer issues a fresh one -
            // passing id: undefined would overwrite it) and not the derived
            // geometry, which rebuild() recomputes
            const { id: _id, poly: _p, curve: _c, depthAt: _d, ...settings } = Lr;
            const copy = makeLayer({ ...settings, label: Lr.label ? `${Lr.label} (copy)` : '' });
            sc.layers.splice(sc.layers.indexOf(Lr) + 1, 0, copy);
            this.openLayer = copy.id;
            changed();
          } }, 'Duplicate'),
          el('button', { class: 'mini danger', onclick: () => { sc.layers.splice(sc.layers.indexOf(Lr), 1); changed(); } }, 'Delete')));
      }
      b.appendChild(kv([
        ['Density', `${m.rho} kg/m³`],
        ['Yield', U.pressure(m.Y)],
        ['Failure strain', `${(m.epsF * 100).toFixed(1)} %`],
        ['Hardness', `${m.BHN} BHN`],
        ['LOS thickness', U.len(Lr.losThickness || Lr.thickness)],
        ['Areal mass', `${(Lr.thickness * m.rho).toFixed(0)} kg/m²`],
      ]));
      box.appendChild(head); box.appendChild(b);
      p.body.appendChild(box);
    });

    const addEra = (spec) => {
      const slope = sc.layers.length ? sc.layers[sc.layers.length - 1].slope : 0;
      const height = sc.layers.length ? sc.layers[sc.layers.length - 1].height : 0.6;
      sc.layers.unshift(...expandEra({ ...spec, slope, height, gap: 0 }));
      changed();
    };
    p.body.appendChild(el('div', { class: 'grid2' },
      el('button', { class: 'mini', onclick: () => { sc.layers.push(makeLayer({ material: 'rha', thickness: 0.02, gap: 0.05 })); changed(); } }, '+ Layer'),
      el('button', { class: 'mini', onclick: () => this.customMaterial() }, '+ Material')));
    p.body.appendChild(el('div', { class: 'grid2' },
      el('button', { class: 'mini', onclick: () => addEra({
        label: 'Light ERA', plate: 'hha', frontThickness: 0.003, chargeThickness: 0.006, backThickness: 0.003,
      }) }, '+ Light ERA'),
      el('button', { class: 'mini', onclick: () => addEra({
        label: 'Heavy ERA', plate: 'hha', frontThickness: 0.015, chargeThickness: 0.010, backThickness: 0.005,
      }) }, '+ Heavy ERA')));
    p.body.appendChild(el('div', { class: 'hint' },
      'A cassette is added in front of the array as three bonded layers: front plate, '
      + 'charge, back plate. It is meshed as ordinary deformable material and only '
      + 'functions if the impact shocks the charge past its initiation threshold — a '
      + 'splinter or a slow strike will not set it off. Light ERA is sized against shaped '
      + 'charges; heavy ERA carries a front plate thick enough to matter against long rods.'));

    p.body.appendChild(kv([
      ['Line-of-sight total', U.len(sc.losTotal)],
      ['Normal thickness', U.len(sc.normalTotal)],
      ['Areal mass', `${sc.activeLayers().reduce((a, L) => a + L.thickness * L.mat.rho, 0).toFixed(0)} kg/m²`],
      w.analytics ? ['RHAe (indicative)', U.len(w.analytics.arrayRHAe || 0)] : null,
    ]));
    return p;
  }

  panelInternals() {
    const w = this.world, sc = w.scene;
    const p = panel('Internal components', { tag: `${sc.modules.length}`, collapsed: sc.modules.length === 0 });
    const changed = () => { w.reset(); this.refreshBoth(); };
    sc.modules.forEach((m, idx) => {
      const spec = MODULE_TYPES[m.type];
      const open = this.openLayer === m.id;
      const box = el('div', { class: `layer${open ? ' open' : ''}` });
      const stateCol = m.state === 'destroyed' ? 'var(--danger)' : m.state === 'damaged' ? 'var(--warn)' : 'var(--ink2)';
      box.appendChild(el('div', { class: 'lh', onclick: () => { this.openLayer = open ? null : m.id; this.renderer.selection = { kind: 'module', id: m.id, obj: m }; this.refreshBoth(); } },
        el('span', { class: 'sw', style: `background:${spec.color}` }),
        el('span', { class: 'nm' }, m.label || spec.label),
        el('span', { class: 'th', style: `color:${stateCol}` }, m.state)));
      const b = el('div', { class: 'lb' });
      b.appendChild(row('Type', select(Object.keys(MODULE_TYPES).map((k) => ({ value: k, label: MODULE_TYPES[k].label })), m.type, (v) => { m.type = v; changed(); })));
      b.appendChild(row('x (mm)', num(m.x * 1000, { dp: 0, step: 20, onchange: (v) => { m.x = v / 1000; changed(); } })));
      b.appendChild(row('y (mm)', num(m.y * 1000, { dp: 0, step: 20, onchange: (v) => { m.y = v / 1000; changed(); } })));
      b.appendChild(row('width (mm)', num(m.w * 1000, { dp: 0, step: 20, onchange: (v) => { m.w = Math.max(0.02, v / 1000); changed(); } })));
      b.appendChild(row('height (mm)', num(m.h * 1000, { dp: 0, step: 20, onchange: (v) => { m.h = Math.max(0.02, v / 1000); changed(); } })));
      b.appendChild(row('Casing (mm)', num(m.casing * 1000, { dp: 1, step: 1, onchange: (v) => { m.casing = Math.max(0, v / 1000); changed(); } })));
      b.appendChild(row('Label', el('input', { type: 'text', value: m.label || '', onchange: (e) => { m.label = e.target.value; changed(); } })));
      b.appendChild(el('button', { class: 'mini', onclick: () => { sc.modules.splice(idx, 1); changed(); } }, 'Delete'));
      // the two numbers that decide this component's fate, editable
      const cq = CONSEQUENCE[m.type];
      if (m.type !== 'void') {
        b.appendChild(row('Toughness (J)', num(m.tough ?? spec.tough, { dp: 0, step: 50,
          onchange: (v) => { m.tough = Math.max(1, v); changed(); } })));
        if (cq?.perHit) b.appendChild(row('Single-strike limit (J)', num(m.perHit ?? cq.perHit, { dp: 0, step: 10,
          onchange: (v) => { m.perHit = Math.max(1, v); changed(); } })));
      }
      if (m.hits.length) {
        b.appendChild(kv([
          ['Integrity', U.pct(m.integrity)],
          ['Strikes', String(m.hits.length)],
          ['Largest strike', U.energy(m.peakHit || 0)],
          ['Energy absorbed', U.energy(m.hits.reduce((a, h) => a + h.energy, 0))],
          m.effect ? ['Effect', { K: 'catastrophic', F: 'firepower kill', 'F-': 'turret drive lost', M: 'mobility kill',
            crew: 'casualty', fire: 'fire', power: 'power degraded' }[m.effect] || m.effect] : null,
        ]));
      }
      if (spec.note) b.appendChild(el('div', { class: 'note' }, spec.note));
      box.appendChild(b);
      p.body.appendChild(box);
    });
    p.body.appendChild(el('button', {
      class: 'mini',
      // a crew position is a life-size seated figure (0.70 x 1.20 m)
      onclick: () => { sc.modules.push(makeModule({ x: 0.75 + sc.depth, y: -0.2, w: 0.7, h: 1.2, type: 'crew' })); changed(); },
    }, '+ Component'));
    p.body.appendChild(el('div', { class: 'hint' },
      'Components are resolved analytically: a striker must beat the casing (plugging-work model), '
      + 'then what survives wears the component down against its toughness, and a single strike over '
      + 'its single-strike limit (crew ~80 J, ammunition, fuel) takes it out at once. Each consequence '
      + 'counts once and rolls up into K (catastrophic), F (firepower) and M (mobility) kills. These '
      + 'numbers are engineering placeholders, not validated vulnerability data.'));
    return p;
  }

  /** One line for the component effect of a finished shot. */
  killText(v) {
    const notes = v.modules?.notes?.length ? ` · ${v.modules.notes.join(' · ')}` : '';
    if (v.kill === 'none') return `No component effect${notes}`;
    if (v.kill === 'partial') return `Components damaged, no kill${notes}`;
    if (v.kill === 'casualties') return `Assessed effect: crew casualties${notes}`;
    return `Assessed effect: ${v.kill} kill${notes}`;
  }

  panelReport() {
    const w = this.world, s = w.stats;
    const p = panel('Impact report');
    const v = w.state === 'done' ? w.verdict() : null;
    if (v) {
      const cls = v.perforated ? 'pen' : (v.ricochet || v.rebound || v.depth === 0) ? 'stop' : '';
      p.body.appendChild(el('div', { class: `verdict ${cls}` },
        el('h4', {}, v.headline),
        el('p', {}, this.killText(v))));
      if (v.incomplete) p.body.appendChild(el('div', {class:'note'},
        'Incomplete run: a simulation time budget was reached. Moving material or later interactions may remain; these results are provisional.'));
      // PIN AND COMPARE. Most questions here are comparisons - centre against
      // off-centre on a curved plate, one round against another, with and
      // without a layer - so a finished shot can be pinned and the next one
      // set beside it.
      const snap = this.resultSnapshot(v);
      p.body.appendChild(el('div', { class: 'grid2', style: 'margin:6px 0' },
        el('button', { class: 'mini', onclick: () => { this.pinned = snap; this.refreshRight(); } },
          this.pinned ? 'Pin this shot instead' : 'Pin for comparison'),
        this.pinned ? el('button', { class: 'mini', onclick: () => { this.pinned = null; this.refreshRight(); } }, 'Clear pin') : null));
      if (this.pinned && this.pinned.key !== snap.key) {
        const A = this.pinned, B = snap;
        const t = el('table', { class: 'kv cmp' },
          el('tr', {}, el('td', {}, ''), el('td', {}, 'Pinned'), el('td', {}, 'This shot')));
        const line = (label, a, b, better) => t.appendChild(el('tr', {},
          el('td', {}, label), el('td', {}, a),
          el('td', { class: better === undefined ? '' : better ? 'up' : 'down' }, b)));
        line('Setup', A.what, B.what);
        line('Result', A.headline, B.headline);
        line('Armour defeated', U.len(A.defeated), U.len(B.defeated),
          B.defeated === A.defeated ? undefined : B.defeated > A.defeated);
        // Speed only means "further through" when both rounds came out the
        // back. A stopped or ricocheting round's residual speed says nothing
        // about penetration - a fast ricochet is a defeat - so it is not coloured.
        line(A.perf && B.perf ? 'Exit velocity' : 'Residual velocity', U.vel(A.vres), U.vel(B.vres),
          !(A.perf && B.perf) || Math.abs(B.vres - A.vres) < 1 ? undefined : B.vres > A.vres);
        line('Face angle met', `${A.face.toFixed(1)}°`, `${B.face.toFixed(1)}°`);
        p.body.appendChild(t);
        p.body.appendChild(el('div', { class: 'hint' },
          'Red: this shot got further through the armour than the pinned one. '
          + 'Green: it was stopped sooner. As elsewhere in the report, colour takes '
          + 'the armour’s side. Differences under about ±25 m/s are within the '
          + 'lattice noise of a single run.'));
      }
    } else if (w.state === 'idle') {
      p.body.appendChild(el('div', { class: 'note' }, 'Press FIRE. The projectile flies, contacts the array, and the continuum solver takes over at the struck face.'));
    }
    if (w.projectile.type.fuze) {
      const state = w.projectile.fuzeState;
      p.body.appendChild(kv([['Shell event', state === 'dud' ? 'unavailable / dud' : state]]));
      if (w.projectile.cfg.type === 'heat') p.body.appendChild(el('div',{class:'hint'},
        'HEAT uses an imposed liner-formation approximation. The event status reports whether liner nodes were available; it does not validate real ammunition performance.'));
    }
    // ERA state, when the array has any. Worth its own block: whether a
    // cassette functioned, and how fast its plates left, is the single thing
    // that decides whether the rest of the numbers mean anything.
    if (w.cassettes && w.cassettes.length) {
      for (const c of w.cassettes) {
        const done = c.firedColumns >= c.columns.length;
        // "inert" was the wrong word for a cassette that was struck below its
        // threshold: it is a live charge that did not go off. Functioning is the
        // defender's good outcome, so it is not drawn in the warning colour.
        p.body.appendChild(kv([
          [`${c.label}`, c.initiated ? (done ? 'functioned' : 'detonating') : 'did not function',
            c.initiated ? 'good' : 'hi'],
          ['— initiation v\u00b2d', `${c.peakHeld.toFixed(0)} of ${c.heldV2d} (km/s)\u00b2\u00b7mm`],
          c.initiated ? ['— initiated at', `${(c.initT * 1e6).toFixed(0)} \u00b5s`] : null,
          c.initiated ? ['— front plate', U.vel(c.vFront)] : null,
          c.initiated ? ['— back plate', U.vel(c.vBack)] : null,
          c.initiated ? ['— plate driven', U.mass(c.drivenMass)] : null,
          c.initiated ? ['— charge consumed', `${c.firedColumns} / ${c.columns.length} slices`] : null,
        ]));
      }
      if (w.cassettes.every((c) => !c.initiated) && w.state === 'done') {
        p.body.appendChild(el('div', { class: 'note' },
          'The cassette did not function: the shock never reached its initiation '
          + 'threshold. An ERA filler is insensitive by design, so this is a result, '
          + 'not a failure to simulate.'));
      }
    }

    // Before anything has been fired the stats are all zero, and twenty rows of
    // "0 µm" and "0.0 mg" read as a result. Show only what the setup already
    // determines; the full table appears with the shot.
    if (w.state === 'idle') {
      p.body.appendChild(kv([
        ['Array — normal / LOS', `${U.len(w.scene.normalTotal)} / ${U.len(w.scene.losTotal)}`],
        ['Layers', String(w.scene.activeLayers().length)],
        ['Round', `${w.projectile.type.name.split(' — ')[0]} · ${U.vel(w.projectile.speed)}`],
      ]));
      return p;
    }

    const at = s.atPerforation;
    p.body.appendChild(kv([
      ['Armour defeated', U.len(s.armourDefeated || 0), s.perforated ? 'bad' : 'hi'],
      ['Array — normal / LOS', `${U.len(w.scene.normalTotal)} / ${U.len(w.scene.losTotal)}`],
      ['Depth from struck face', U.len(s.maxDepth)],
      ['— along shot line', U.len(s.maxDepthLOS || 0)],
      ['Perforated', s.perforated ? 'YES' : 'no', s.perforated ? 'bad' : 'good'],
      ['Ricochet', s.ricochet ? 'YES' : s.rebound ? 'no (rebound)' : 'no'],
      // On a curved plate the face angle depends on where it was struck; show
      // the one the round actually met (Scene.aimAt), not the nominal slope.
      ...w.scene.activeLayers().filter((Lc) => Lc.curve && w.domain).map((Lc) => [
        `Face angle met — ${Lc.label || Lc.mat.name}`,
        `${Math.abs(Lc.shotSlope ?? Lc.slope).toFixed(1)}° (nominal ${Math.abs(Lc.slope).toFixed(0)}°)`]),
      at ? ['Residual mass in target', U.mass(at.mass)] : ['Penetrator mass in target', U.mass(s.residualMass)],
      ['— in the channel', U.mass(s.channelMass || 0)],
      ['— still one body', U.mass(at ? at.attached : (s.attachedMass || 0))],
      ['— comminuted debris', U.mass(s.comminutedMass || 0)],
      ['— largely undamaged', U.mass(at ? at.coherent : (s.coherentMass || 0))],
      at ? ['Residual velocity', U.vel(at.velocity)] : ['Penetrator velocity', U.vel(s.residualVelocity)],
      at ? ['Residual energy', U.energy(at.ke)] : null,
      at && at.through ? ['Mass through back face', U.mass(at.through)] : null,
      ['Mass lost from domain', U.mass(at ? at.eroded : s.erodedMass)],
      ['Back-face bulge', U.len(s.backfaceBulge)],
      ['Spall mass (detached)', U.mass(s.spallMass)],
      ['Fragments transported', String(s.fragmentCount)],
      ['Failed bonds', s.brokenBonds.toLocaleString()],
      ['Peak node temperature', s.peakTemp ? U.temp(s.peakTemp) : '—'],
      ['Contact duration', s.contactTime ? U.time(s.contactTime) : '—'],
    ]));
    if (v && v.modules && (v.modules.destroyed.length || v.modules.damaged.length)) {
      p.body.appendChild(el('div', { class: 'hint' }, 'Components affected'));
      p.body.appendChild(kv([
        ...v.modules.destroyed.map((m) => [m.label || MODULE_TYPES[m.type].label, 'destroyed', 'bad']),
        ...v.modules.damaged.map((m) => [m.label || MODULE_TYPES[m.type].label, 'damaged', 'hi']),
      ]));
    }
    return p;
  }

  panelAnalytics() {
    const w = this.world;
    const p = panel('Analytic cross-checks', { collapsed: false });
    if (!w.analytics) {
      p.body.appendChild(el('div', { class: 'note' }, 'Computed when the shot is fired.'));
      return p;
    }
    p.body.appendChild(el('div', { class: 'hint' },
      'Independent closed-form models, computed from the same inputs but not used to drive the simulation. '
      + 'Large disagreement is information, not a failure.'));
    p.body.appendChild(kv(w.analytics.models.map((m) => [m.name, U.len(m.value), 'hi'])));
    for (const m of w.analytics.models) {
      p.body.appendChild(el('div', { class: 'note' }, `${m.name}: ${m.note}`));
    }
    p.body.appendChild(kv([
      ['Simulated armour defeated', U.len(w.stats.armourDefeated || 0)],
      ['Array LOS', U.len(w.analytics.arrayLOS || 0)],
      ['Array areal mass', `${(w.analytics.arealMass || 0).toFixed(0)} kg/m²`],
    ]));
    return p;
  }

  panelInspector() {
    const p = panel('Inspector', { collapsed: !this.renderer.selection });
    const sel = this.renderer.selection;
    const w = this.world;
    if (!sel) {
      p.body.appendChild(el('div', { class: 'note' }, 'Click the viewport to inspect a plate, a component or an individual continuum node.'));
      return p;
    }
    if (sel.kind === 'node' && w.domain) {
      const d = w.domain, i = sel.id;
      const mt = d.matTable[d.matIndex[i]];
      p.body.appendChild(kv([
        ['Node', `#${i}`],
        ['Material', mt.mat.name],
        ['Role', ['armour', 'penetrator', 'projectile part', 'filler', 'component'][d.role[i]]],
        ['Position', `${(d.px[i] * 1000).toFixed(1)}, ${(d.py[i] * 1000).toFixed(1)} mm`],
        ['Displacement', U.len(Math.hypot(d.px[i] - d.rx[i], d.py[i] - d.ry[i]))],
        ['Velocity', U.vel(Math.hypot(d.vx[i], d.vy[i]), 1)],
        ['Mass', U.mass(d.mass[i])],
        ['Damage φ', `${d.damage[i].toFixed(3)} (${d.nBroken[i]}/${d.nBond0[i]} bonds)`],
        ['Plastic strain', d.plStrain[i].toFixed(4)],
        ['Temperature', U.temp(d.temp[i])],
        ['Virial stress', U.pressure(d.virial[i])],
        ['Dilatation θ', d.theta[i].toFixed(5)],
        ['Detached', (d.flags[i] & 8) ? 'yes' : 'no'],
        ['Boundary', (d.flags[i] & 4) ? 'clamped' : (d.flags[i] & 2) ? 'absorbing' : '—'],
      ]));
    } else if (sel.kind === 'layer') {
      const L = sel.obj, m = L.mat;
      p.body.appendChild(kv([
        ['Layer', L.label || m.name],
        ['Material', m.name],
        ['Thickness', U.len(L.thickness)],
        ['LOS thickness', U.len(L.losThickness)],
        ['Slope', `${L.slope}°`],
        ['Density', `${m.rho} kg/m³`],
        ["Young's modulus", U.pressure(m.E)],
        ['Yield strength', U.pressure(m.Y)],
        ['Ultimate strength', U.pressure(m.UTS)],
        ['Failure strain', `${(m.epsF * 100).toFixed(1)} %`],
        ['Fracture energy', `${(m.G0 / 1000).toFixed(1)} kJ/m²`],
        ['Hardness', `${m.BHN} BHN`],
        ['Fragment strikes', String(L.fragHits || 0)],
      ]));
      p.body.appendChild(el('div', { class: 'hint' }, describeMaterial(m)));
      if (m.notes) p.body.appendChild(el('div', { class: 'note' }, m.notes));
      if (m.source) p.body.appendChild(el('div', { class: 'note' }, `Source: ${m.source}`));
    } else if (sel.kind === 'module') {
      const m = sel.obj, spec = MODULE_TYPES[m.type];
      p.body.appendChild(kv([
        ['Component', m.label || spec.label],
        ['State', m.state, m.state === 'destroyed' ? 'bad' : m.state === 'ok' ? 'good' : 'hi'],
        ['Integrity', U.pct(m.integrity)],
        ['Casing', U.len(m.casing)],
        ['Toughness scale', `${(m.tough ?? spec.tough)} J`],
        ['Strikes', String(m.hits.length)],
        ['Energy absorbed', U.energy(m.hits.reduce((a, h) => a + h.energy, 0))],
      ]));
    }
    return p;
  }

  panelDiagnostics() {
    const w = this.world;
    const p = panel('Solver diagnostics', { collapsed: true });
    const mi = w.meshInfo;
    if (mi) {
      p.body.appendChild(kv([
        ['Nodes', mi.particles.toLocaleString()],
        ['Bonds', mi.bonds.toLocaleString()],
        ['Lattice spacing Δ', U.len(mi.dx, 2)],
        ['Horizon δ', U.len(mi.delta, 2)],
        ['Slab depth h', U.len(mi.slab)],
        ['Time step', U.time(mi.dt)],
        ['Nodes across penetrator', mi.acrossPenetrator.toFixed(1)],
        ['Nodes through plate', mi.throughThickness.map((x) => x.toFixed(0)).join(' / ')],
        ['Corridor', `${U.len(mi.width)} × ${U.len(mi.length)}`],
      ]));
    }
    if (w.solver) {
      const a = w.solver.energyAudit();
      const bad = Math.abs(a.drift) > 0.5;
      p.body.appendChild(el('div', { class: 'hint' }, 'Energy budget'));
      p.body.appendChild(kv([
        ['Initial E₀', U.energy(a.E0)],
        ['Kinetic now', U.energy(a.kinetic)],
        ['Elastic stored', U.energy(a.strain)],
        ['Plastic work', U.energy(a.plastic)],
        ['Fracture work', U.energy(a.fracture)],
        ['Viscous damping', U.energy(a.damping)],
        ['Into the plate beyond the window', U.energy(a.boundary || 0)],
        ['Carried off by debris', U.energy(a.exported || 0)],
        ['Closure drift', U.pct(a.drift, 1), bad ? 'bad' : 'good'],
      ]));
      p.body.appendChild(el('div', { class: 'note' },
        'An explicit scheme with penalty contact and rate-dependent plasticity does not conserve energy exactly. '
        + 'Energy that leaves the simulated window (into the plate around it, or with debris) is on the books; '
        + 'the drift is what remains. A penetrating shot typically books 30–45 % more plastic and viscous work '
        + 'than the motion it loses, rising with speed - a known excess of this lattice that the calibration '
        + 'against firings absorbs. Beyond roughly ±50 % treat the run as qualitative only.'));
    }
    p.body.appendChild(el('div', { class: 'hint' }, 'Runtime'));
    const g = w.governor ? w.governor.describe() : null;
    p.body.appendChild(kv([
      ['Solver ms / frame', w.perf.msLastFrame.toFixed(2)],
      ['Steps / frame', String(w.perf.stepsLastFrame)],
      g ? ['Frame rate', `${g.fps.toFixed(0)} fps`, g.fps < 30 ? 'bad' : 'good'] : null,
      ['Render backend', this.renderer.backend, this.renderer.backend === 'Canvas 2D' ? 'hi' : 'good'],
      g ? ['Pixel ratio', g.dpr.toFixed(2)] : null,
      w.device ? ['Device tier', w.device.tier] : null,
      w.device ? ['Benchmark', `${w.device.score.toFixed(0)} M it/s`] : null,
      w.device && w.device.glRenderer !== 'unknown' ? ['GPU', String(w.device.glRenderer).slice(0, 28)] : null,
      ['Recorded frames', `${w.recorder.length} / ${w.recorder.maxFrames}`],
      ['Recorder memory', `${(w.recorder.memoryBytes() / 1e6).toFixed(1)} MB`],
    ]));
    p.body.appendChild(el('div', { class: 'note' },
      'The device tier sets the node budget only. The solver, the constitutive model and '
      + 'the time step are identical at every tier — a lower tier resolves less detail, it '
      + 'does not simulate less. The governor trims pixel ratio and sub-steps per frame, '
      + 'never the physics.'));
    return p;
  }

  panelLog() {
    const w = this.world;
    const p = panel('Event log', { tag: `${w.log.entries.length}` });
    const box = el('div', { id: 'log' });
    for (const e of w.log.entries.slice(-160)) {
      box.appendChild(el('div', { class: `s${e.severity}` },
        el('span', { class: 't' }, U.time(e.t)),
        el('span', {}, e.text)));
    }
    p.body.appendChild(box);
    box.scrollTop = box.scrollHeight;
    return p;
  }

  // ================================================================ controls

  bindTop() {
    const w = this.world;
    const $ = (id) => document.getElementById(id);
    $('btnFire').onclick = () => {
      w.fire(); this.renderer.frameOverride = null; this.refreshRight();
      // On a phone the setup and the viewport are separate tabs, so firing from
      // the setup tab would run the shot somewhere the user cannot see it.
      this.showTab('none');
    };
    $('btnReset').onclick = () => { w.reset(); this.renderer.frameOverride = null; this.refreshRight(); };
    this.btnPlay = $('btnPlay');
    this.btnPlay.onclick = () => this.togglePlay();
    $('btnStepF').onclick = () => this.stepFrame(1);
    $('btnStepB').onclick = () => this.stepFrame(-1);
    $('btnStep10').onclick = () => { this.goLive(); w.paused = true; w.requestSteps(10); this.syncPlayBtn(); };
    $('btnDocs').onclick = () => window.open('./docs/model.html', '_blank');

    $('btnZoomIn').onclick = () => (this.view === '3d' && this.r3 ? this.r3.cam.zoom(1.4) : this.cam.setZoom(this.cam.targetScale * 1.4));
    $('btnZoomOut').onclick = () => (this.view === '3d' && this.r3 ? this.r3.cam.zoom(1 / 1.4) : this.cam.setZoom(this.cam.targetScale / 1.4));
    $('btnView2d').onclick = () => this.setView('2d');
    $('btnView3d').onclick = () => this.setView('3d');
    $('btnCut').onclick = () => {
      if (!this.r3) return;
      this.r3.opts.whole = !this.r3.opts.whole;
      this.setView(this.view, true);
    };
    $('btnFit').onclick = () => this.fit();
    this.btnFollow = $('btnFollow');
    this.btnFollow.classList.add('on');
    this.btnFollow.onclick = () => {
      const order = ['auto', 'projectile', 'impact', 'off'];
      const i = (order.indexOf(this.cam.follow) + 1) % order.length;
      this.cam.follow = order[i];
      this.btnFollow.classList.toggle('on', this.cam.follow !== 'off');
      this.btnFollow.title = `Camera follow: ${this.cam.follow}`;
    };
    $('btnLive').onclick = () => this.goLive();

    this.scrub.addEventListener('input', () => {
      this.scrubbing = true;
      w.paused = true;
      const f = w.recorder.frame(+this.scrub.value);
      this.renderer.frameOverride = f;
      this.syncPlayBtn();
      this.updateScrubLabel();
    });

    for (const b of document.querySelectorAll('#tabs button')) {
      b.onclick = () => this.showTab(b.dataset.panel);
    }
    // The markup marks "Setup" active, but nothing showed the setup column
    // until a tab was tapped - so a phone opened on the viewport with the
    // Setup tab highlighted. Make what is shown agree with what is marked.
    const marked = document.querySelector('#tabs button.on');
    this.showTab(marked ? marked.dataset.panel : 'left');
  }

  /** The few numbers a pinned comparison sets side by side, for a finished run. */
  resultSnapshot(v) {
    const w = this.world, s = w.stats, cfg = w.projectileCfg;
    const struck = w.scene.activeLayers()[0];
    const round = this.ammoKey && AMMO[this.ammoKey] ? AMMO[this.ammoKey].name
      : w.projectile.type.name.split(' — ')[0];
    const aim = (cfg.aimY || 0) !== 0 ? ` · aim ${(cfg.aimY * 1000).toFixed(0)} mm` : '';
    const vres = s.perforated && s.atPerforation ? s.atPerforation.velocity : s.residualVelocity;
    const snap = {
      what: `${round}${aim}`,
      headline: v.headline,
      defeated: s.armourDefeated || 0,
      vres: vres || 0,
      perf: !!s.perforated,
      face: struck ? Math.abs(struck.shotSlope ?? struck.slope ?? 0) : 0,
    };
    snap.key = JSON.stringify([snap.what, snap.headline, snap.defeated, snap.vres, w.simTime]);
    return snap;
  }

  /** Narrow layout: show one of setup ('left'), results ('right') or the viewport ('none'). */
  showTab(panel) {
    const tabs = document.getElementById('tabs');
    // on a wide screen all three columns are visible and there is nothing to switch
    if (!tabs || getComputedStyle(tabs).display === 'none') return;
    for (const x of tabs.querySelectorAll('button')) x.classList.toggle('on', x.dataset.panel === panel);
    this.left.classList.toggle('show', panel === 'left');
    this.right.classList.toggle('show', panel === 'right');
  }

  togglePlay() {
    const w = this.world;
    if (this.renderer.frameOverride) {
      // resume from the scrubbed position: restore the nearest key frame and
      // re-run forward. The solver is deterministic, so this is exact.
      const idx = +this.scrub.value;
      const k = w.recorder.keyAtOrBefore(idx);
      if (k >= 0 && w.domain && w.recorder.restoreKey(w, k)) {
        w.recorder.truncate(k);
      }
      this.renderer.frameOverride = null;
      this.scrubbing = false;
    }
    w.paused = !w.paused;
    this.syncPlayBtn();
  }

  syncPlayBtn() {
    const paused = this.world.paused || !!this.renderer.frameOverride;
    this.btnPlay.textContent = paused ? '▶' : '⏸';
    this.btnPlay.classList.toggle('on', !paused);
  }

  stepFrame(dir) {
    const w = this.world;
    if (dir > 0 && !this.renderer.frameOverride) {
      w.paused = true; w.requestSteps(1); this.syncPlayBtn(); return;
    }
    const i = Math.max(0, Math.min(w.recorder.length - 1, (+this.scrub.value) + dir));
    this.scrub.value = String(i);
    this.renderer.frameOverride = w.recorder.frame(i);
    w.paused = true;
    this.scrubbing = true;
    this.syncPlayBtn();
    this.updateScrubLabel();
  }

  goLive() {
    this.renderer.frameOverride = null;
    this.scrubbing = false;
    this.scrub.value = String(Math.max(0, this.world.recorder.length - 1));
    this.updateScrubLabel();
    this.syncPlayBtn();
  }

  /** Frame the whole target. Called by the user, so it stops the camera following. */
  fit() {
    this.frameScene();
    this.cam.follow = 'off';
    if (this.btnFollow) this.btnFollow.classList.remove('on');
  }

  /** Frame the target without changing the follow mode. */
  frameScene() {
    this.cam.frame(this.world.scene.bounds());
    if (this.r3) {
      // the 3-D view frames the round as well as the target: it is a solid
      // object in the scene, not a marker on a section
      const b = { ...this.world.scene.bounds() };
      const p = this.world.projectile;
      if (p && this.world.state !== 'done') {
        const L = p.geom.length;
        b.x0 = Math.min(b.x0, p.x - L); b.x1 = Math.max(b.x1, p.x + L);
        b.y0 = Math.min(b.y0, p.y - L * 0.5); b.y1 = Math.max(b.y1, p.y + L * 0.5);
      }
      this.r3.resize();
      this.r3.cam.frame(b); this.follow3 = true;
    }
  }

  /**
   * Switch between the section view and the perspective view. They are two
   * renderers over the same state, so this can be done at any time, including
   * in the middle of a run or while scrubbing a recording.
   */
  setView(v, quiet = false) {
    if (v === '3d' && !this.r3) v = '2d';
    this.view = v;
    try { localStorage.setItem('tb.view', v); } catch (e) { /* storage unavailable */ }
    const $ = (id) => document.getElementById(id);
    $('view').classList.toggle('v3d', v === '3d');
    $('btnView2d').classList.toggle('on', v === '2d');
    $('btnView3d').classList.toggle('on', v === '3d');
    $('btnView3d').disabled = !this.r3;
    $('btnCut').style.display = v === '3d' ? '' : 'none';
    $('btnCut').classList.toggle('on', !!(this.r3 && this.r3.opts.whole));
    $('btnCut').title = this.r3 && this.r3.opts.whole ? 'Showing the whole object — tap for cutaway' : 'Cutaway — tap to show the whole object';
    $('btnCut').textContent = this.r3 && this.r3.opts.whole ? 'Whole' : 'Cut';
    const hint = $('viewhint');
    if (v === '3d') {
      const eng = this.world.is3D ? '' : ' · 2D engine: one layer of nodes';
      hint.textContent = `drag to orbit · pinch to zoom · two fingers to pan${eng}`;
    } else {
      hint.textContent = this.world.is3D ? 'section through the shot plane' : '';
    }
    if (!quiet) this.refreshLeft();
  }

  bindViewport3() {
    const c = document.getElementById('viewport3d');
    if (!c || !this.r3) return;
    const cam = this.r3.cam;
    const pointers = new Map();
    let pinch = 0, mid = null;
    c.addEventListener('pointerdown', (e) => {
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* non-fatal */ }
      pointers.set(e.pointerId, [e.clientX, e.clientY, e.button, e.shiftKey]);
      pinch = 0; mid = null;
    });
    c.addEventListener('pointermove', (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      pointers.set(e.pointerId, [e.clientX, e.clientY, prev[2], prev[3]]);
      const dpr = this.r3.pixelRatio;
      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (pinch > 0) cam.zoom(d / pinch);
        if (mid) cam.pan((m[0] - mid[0]) * dpr, (m[1] - mid[1]) * dpr);
        pinch = d; mid = m;
        this.follow3 = false;
        return;
      }
      if (prev[2] === 2 || prev[2] === 1 || prev[3]) { cam.pan(dx * dpr, dy * dpr); this.follow3 = false; }
      else cam.orbit(dx, dy);
    });
    const up = (e) => { pointers.delete(e.pointerId); pinch = 0; mid = null; };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => { e.preventDefault(); cam.zoom(Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
  }

  bindViewport() {
    const c = this.renderer.canvas;
    let dragging = false, lastX = 0, lastY = 0, moved = 0;
    const pointers = new Map();
    let pinchDist = 0;

    c.addEventListener('pointerdown', (e) => {
      // Pointer capture is an optimisation, not a requirement: it keeps a drag
      // alive if the finger leaves the canvas. It can throw (a pointer that is
      // already gone, or a synthetic event), and if it does the gesture must
      // still work — so it must never be the first thing that can fail.
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* non-fatal */ }
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      dragging = true; moved = 0;
      lastX = e.clientX; lastY = e.clientY;
    });
    c.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinchDist > 0) {
          const r = c.getBoundingClientRect();
          this.cam.zoomAt(((a[0] + b[0]) / 2 - r.left) * this.renderer.dpr,
            ((a[1] + b[1]) / 2 - r.top) * this.renderer.dpr, d / pinchDist);
        }
        pinchDist = d;
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      lastX = e.clientX; lastY = e.clientY;
      this.cam.panPixels(dx * this.renderer.dpr, dy * this.renderer.dpr);
      this.btnFollow.classList.remove('on');
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchDist = 0;
      if (dragging && moved < 5) {
        const r = c.getBoundingClientRect();
        const hit = this.renderer.pick(this.world,
          (e.clientX - r.left) * this.renderer.dpr, (e.clientY - r.top) * this.renderer.dpr);
        this.renderer.selection = hit;
        this.refreshRight();
      }
      dragging = false;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      this.cam.zoomAt((e.clientX - r.left) * this.renderer.dpr, (e.clientY - r.top) * this.renderer.dpr,
        Math.exp(-e.deltaY * 0.0016));
    }, { passive: false });
  }

  bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      switch (e.key) {
        case ' ': e.preventDefault(); this.togglePlay(); break;
        case 'f': case 'F': this.world.fire(); this.renderer.frameOverride = null; this.refreshRight(); break;
        case 'r': case 'R': this.world.reset(); this.renderer.frameOverride = null; this.refreshRight(); break;
        case '.': this.stepFrame(1); break;
        case ',': this.stepFrame(-1); break;
        case '=': case '+': this.cam.setZoom(this.cam.targetScale * 1.3); break;
        case '-': this.cam.setZoom(this.cam.targetScale / 1.3); break;
        case '0': this.fit(); break;
        default: {
          const i = '123456'.indexOf(e.key);
          if (i >= 0) { this.renderer.opts.field = FIELD_MODES[i].key; this.updateLegend(); this.refreshLeft(); }
        }
      }
    });
  }

  // ================================================================= per-frame

  tick() {
    const w = this.world;
    const $ = (id) => document.getElementById(id);
    $('roState').textContent = w.state + (w.coastMode ? ' ·coast' : '');
    $('roTime').textContent = U.time(w.simTime);
    $('roDepth').textContent = w.stats.maxDepth ? U.len(w.stats.maxDepth) : '—';
    $('roVres').textContent = w.stats.residualVelocity ? U.vel(w.stats.residualVelocity) : '—';
    $('roNodes').textContent = w.domain ? `${w.domain.n} / ${w.domain.nb}` : '—';
    $('roPerf').textContent = `${w.perf.msLastFrame.toFixed(1)}`;

    if (!this.scrubbing) {
      const n = w.recorder.length;
      this.scrub.max = String(Math.max(0, n - 1));
      if (!this.renderer.frameOverride) this.scrub.value = String(Math.max(0, n - 1));
      this.updateScrubLabel();
    }
    this.updateHud();
    // Redraw the legend when the colouring mode OR the materials change. Keyed
    // on the mode alone, it kept listing the start-up scene's RHA after a
    // preset or a material change had replaced it.
    const legendSig = this.renderer.opts.field + '|'
      + w.scene.activeLayers().map((Lr) => Lr.material).join(',');
    if (legendSig !== this.legendSig) { this.legendSig = legendSig; this.updateLegend(); }

    // keep the numeric panels live while a run is in progress
    const now = performance.now();
    const running = w.state !== 'idle';
    if (w.state === 'done' && this.lastState !== 'done') { this.refreshRight(); this.lastPanelRefresh = now; }
    else if (running && now - this.lastPanelRefresh > 500) { this.refreshRight(); this.lastPanelRefresh = now; }
    this.lastState = w.state;
  }

  updateScrubLabel() {
    const w = this.world;
    const i = +this.scrub.value;
    const f = w.recorder.frame(i);
    const rate = (w.state === 'impact' || w.state === 'settle') && !w.paused && w.perf.playRate > 0
      ? `  ·  playing 1:${Math.round(1 / w.perf.playRate).toLocaleString()}` : '';
    this.tlabel.textContent = `frame ${i} / ${Math.max(0, w.recorder.length - 1)}`
      + (f ? `  ·  ${U.time(f.t)}` : '') + rate;
  }

  updateHud() {
    const w = this.world;
    const rows = [];
    const push = (h, alert) => rows.push({ h, alert });
    if (w.state === 'flight' && w.projectile) {
      push(`<b>flight</b> ${U.vel(w.projectile.speed)} · ${U.energy(w.projectile.ke)} · ${w.projectile.distance.toFixed(2)} m`);
    }
    if (w.domain) {
      const s = w.stats;
      push(`<b>armour defeated</b> ${U.len(s.armourDefeated || 0)} of ${U.len(w.scene.normalTotal)}`
        + `  ·  tip ${U.len(s.maxDepth)} from the struck face`);
      // After break-out the remnant leaves the meshed zone and flies on as
      // fragments, so the live "still in the mesh" figures fall to nothing.
      // What the round was when it came through is the meaningful number.
      const ap = s.atPerforation;
      if (ap) {
        push(`<b>penetrator</b> ${U.mass(ap.mass)} @ ${U.vel(ap.velocity)} at break-out`
          + `  ·  ${U.mass(ap.attached || 0)} in one piece  ·  ${U.mass(ap.eroded || 0)} shed`);
      } else {
        push(`<b>penetrator</b> ${U.mass(s.residualMass)} @ ${U.vel(s.residualVelocity)}`
          + `  ·  ${U.mass(s.attachedMass || 0)} in one piece  ·  ${U.mass(s.erodedMass)} shed`);
      }
      push(`<b>armour</b> ${s.brokenBonds.toLocaleString()} failed bonds · spall ${U.mass(s.spallMass)} · bulge ${U.len(s.backfaceBulge)}`);
      if (s.perforated) push('<b>PERFORATED</b>', true);
      if (s.ricochet) push('<b>RICOCHET</b>', true);
      else if (s.rebound) push('<b>REBOUND</b>', true);
    }
    if (this.renderer.frameOverride) push('<b>scrubbing</b> — recorded frame, solver held');
    const hud = this.hud;
    clear(hud);
    for (const r of rows) hud.appendChild(el('div', { class: `chip${r.alert ? ' alert' : ''}`, html: r.h }));
  }

  updateLegend() {
    const mode = this.renderer.opts.field;
    this.legendMode = mode;
    const spec = FIELD_MODES.find((f) => f.key === mode);
    const L = clear(this.legend);
    L.appendChild(el('div', {}, el('b', {}, spec.label)));
    if (mode === 'material') {
      const seen = new Set();
      const list = el('div', {});
      for (const Lr of this.world.scene.activeLayers()) {
        if (seen.has(Lr.material)) continue;
        seen.add(Lr.material);
        list.appendChild(el('div', { style: 'display:flex;gap:5px;align-items:center;margin-top:2px' },
          el('span', { style: `width:10px;height:10px;border-radius:2px;background:${Lr.mat.color}` }),
          el('span', {}, Lr.mat.name)));
      }
      L.appendChild(list);
    } else {
      const ramp = { damage: RAMP_DAMAGE, plastic: RAMP_PLASTIC, temp: RAMP_TEMP, velocity: RAMP_VELOCITY, stress: RAMP_STRESS }[mode];
      const bar = el('div', { class: 'bar' });
      for (let i = 0; i < 5; i++) bar.style.setProperty(`--l${i}`, rgb(ramp(i / 4)));
      L.appendChild(bar);
      const ends = { damage: ['intact', 'failed'], plastic: ['0', '3 εf'], temp: ['20 °C', '1200 °C'], velocity: ['0', `${this.renderer.opts.velScale} m/s`], stress: ['compression', 'tension'] }[mode];
      L.appendChild(el('div', { class: 'ends' }, el('span', {}, ends[0]), el('span', {}, ends[1])));
    }
    L.appendChild(el('div', { style: 'color:var(--dim);margin-top:4px;line-height:1.4' }, spec.legend));
  }

  // ============================================================ scenario I/O

  loadPreset(key) {
    const p = PRESETS[key];
    const w = this.world;
    w.setScene(Scene.fromJSON(p.scene));
    w.scene.name = p.name;
    w.setProjectile(makeProjectileConfig(p.projectile.type, p.projectile));
    // the quick setup follows: this target, its own round, at the muzzle
    Object.assign(this.quick, { target: key, round: '', range: 0, side: 0 });
    try { localStorage.setItem('tb.quick', JSON.stringify(this.quick)); } catch (e) { /* storage unavailable */ }
    this.ammoKey = p.ammo || '';
    this.quickStrike = null;
    this.quickSig = JSON.stringify(w.projectileCfg);
    this.openLayer = null;
    this.renderer.selection = null;
    this.buildLeft(); this.buildRight();
    this.frameScene();
  }

  exportScenario() {
    const j = JSON.stringify(this.world.toJSON(), null, 2);
    const blob = new Blob([j], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `${(this.world.scene.name || 'scenario').replace(/\W+/g, '-')}.tbs.json` });
    document.body.appendChild(a); a.click(); a.remove();
  }

  importScenario() {
    const inp = el('input', { type: 'file', accept: '.json,application/json' });
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return;
      try {
        this.world.loadJSON(JSON.parse(await f.text()));
        this.buildLeft(); this.buildRight(); this.fit();
      } catch (err) { alert(`Could not load scenario: ${err.message}`); }
    };
    inp.click();
  }

  saveLocal() {
    const name = prompt('Save scenario as', this.world.scene.name || 'scenario');
    if (!name) return;
    localStorage.setItem(`tbs:${name}`, JSON.stringify(this.world.toJSON()));
    this.refreshLeft();
  }

  loadLocal(key) {
    try {
      this.world.loadJSON(JSON.parse(localStorage.getItem(key)));
      this.buildLeft(); this.buildRight(); this.fit();
    } catch (err) { alert(`Could not load: ${err.message}`); }
  }

  customMaterial() {
    const base = prompt('Clone which material? (key)', 'rha');
    if (!base || !MATERIALS[base]) return;
    const name = prompt('New material name', `${MATERIALS[base].name} variant`);
    if (!name) return;
    const key = `custom_${Date.now().toString(36)}`;
    registerMaterial({ ...MATERIALS[base], key, name, custom: true });
    ARMOUR_KEYS.push(key);
    this.world.scene.layers.push(makeLayer({ material: key, thickness: 0.02, gap: 0.02 }));
    this.world.scene.rebuild();
    this.world.reset();
    this.refreshRight();
  }
}

export { ROLE };
