/**
 * Scenario presets. Each is a complete, loadable scenario file — the same
 * format the save/load system reads and writes — so a preset is nothing more
 * than a scenario that ships with the tool.
 */

import { AMMO } from './ammo.js';

// ------------------------------------------------------------ compact form
// Most vehicle presets are "this plate, that round": `vehicle()` writes one in
// a line or two. `ammo` names an entry in the ammunition catalogue (ammo.js),
// so the round fired at a preset and the round in the picker are the same
// object; `shot` overrides a few of its numbers (a striking velocity at range,
// for instance). Thickness is in millimetres here, metres in the scene.
const L = (material, mm, slope, o = {}) => ({ material, thickness: mm / 1000, slope, height: 1.3, ...o });
/** A seated crewman at life size (the figure's own 0.70 x 1.20 m box). */
const crew = (label, x, y = -0.2) => ({ type: 'crew', x, y, w: 0.7, h: 1.2, label });
const stowage = (label, x, y, w = 0.5, h = 0.4) => ({ type: 'ammo', x, y, w, h, label });
const machinery = (label, x, y, w = 1.2, h = 1.0) => ({ type: 'engine', x, y, w, h, label });
function vehicle(name, note, ammo, layers, modules = [], shot = {}) {
  return { name, note, ammo, shot, scene: { layers, modules } };
}

export const PRESETS = {
  'single-plate': {
    name: 'Single RHA plate — 80 mm at 0°',
    note: 'The reference case. Everything else is a departure from this.',
    projectile: { type: 'apcbc', velocity: 800, standoff: 1.2 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.080, slope: 0, height: 1.2, label: 'plate' }],
      modules: [],
    },
  },
  'sloped-glacis': {
    name: 'Sloped glacis — 80 mm at 55°',
    note: 'Same plate, same round. Line-of-sight thickness and the tendency to ricochet both rise with obliquity.',
    projectile: { type: 'apcbc', velocity: 800, standoff: 1.2 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.080, slope: 55, height: 1.4, label: 'glacis' }],
      modules: [],
    },
  },
  'spaced-array': {
    name: 'Spaced array — thin screen + main plate',
    note: 'The screen costs little mass but starts the projectile deforming and yawing before it reaches the plate behind.',
    projectile: { type: 'apcbc', velocity: 800, standoff: 1.2 },
    scene: {
      layers: [
        { material: 'hha', thickness: 0.010, slope: 30, height: 0.9, label: 'screen' },
        { material: 'rha', thickness: 0.075, slope: 10, gap: 0.30, height: 1.2, label: 'main plate' },
      ],
      modules: [{ type: 'crew', x: 0.84, y: -0.2, w: 0.7, h: 1.2, label: 'gunner' }],
    },
  },
  'ceramic-composite': {
    name: 'Ceramic / composite array',
    note: 'Alumina strike face bonded to an aluminium backing with a UHMWPE catcher. The ceramic works in compression and shatters in tension.',
    projectile: { type: 'apfsds', velocity: 1500, standoff: 2.4, rodD: 0.018, rodLd: 20, mass: 1.9 },
    scene: {
      layers: [
        { material: 'alumina', thickness: 0.020, slope: 0, height: 0.7, label: 'strike face' },
        { material: 'al7039', thickness: 0.035, slope: 0, bonded: true, height: 0.7, label: 'backing' },
        { material: 'uhmwpe', thickness: 0.025, slope: 0, bonded: true, height: 0.7, label: 'catcher' },
      ],
      modules: [],
    },
  },
  'mbt-frontal': {
    name: 'MBT frontal array vs long rod',
    note: 'Layered steel / ceramic / steel with an air gap and a spall liner, and a crew compartment behind it.',
    projectile: { type: 'apfsds', velocity: 1650, standoff: 2.6 },
    scene: {
      layers: [
        { material: 'hha', thickness: 0.050, slope: 20, height: 1.3, label: 'outer plate' },
        { material: 'sic', thickness: 0.045, slope: 20, gap: 0.02, height: 1.2, label: 'ceramic tile' },
        { material: 'rha', thickness: 0.030, slope: 20, bonded: true, height: 1.2, label: 'tile backing' },
        { material: 'rha', thickness: 0.060, slope: 20, gap: 0.09, height: 1.2, label: 'main backing' },
        { material: 'aramid', thickness: 0.012, slope: 20, bonded: true, height: 1.2, label: 'spall liner' },
      ],
      modules: [
        { type: 'crew', x: 0.87, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 0.72, y: -0.34, w: 0.36, h: 0.26, label: 'ready rack' },
        { type: 'hydraulics', x: 0.62, y: -0.42, w: 0.16, h: 0.14 },
      ],
    },
  },
  'nera-sandwich': {
    name: 'NERA sandwich',
    note: 'Steel/elastomer/steel. The bulk-modulus mismatch drives the plates apart during penetration, which is why the array performs better than its mass suggests.',
    projectile: { type: 'heat', velocity: 300, standoff: 1.0 },
    scene: {
      layers: [
        { material: 'hha', thickness: 0.006, slope: 0, height: 0.6, label: 'front flyer' },
        { material: 'rubber', thickness: 0.012, slope: 0, bonded: true, height: 0.6, label: 'interlayer' },
        { material: 'hha', thickness: 0.006, slope: 0, bonded: true, height: 0.6, label: 'rear flyer' },
        { material: 'rha', thickness: 0.060, slope: 0, gap: 0.12, height: 0.9, label: 'main plate' },
      ],
      modules: [],
    },
  },
  'hesh-scab': {
    name: 'HESH against thick plate',
    note: 'No penetration at all: the scab comes off the inside face because the reflected tensile wave beats the armour, not because anything went through it. The 2-D slice shows the scab (about 0.9 kg here); the 3-D lattice, at the spacings a phone can run, mostly dishes the plate and throws little or none.',
    projectile: { type: 'hesh', velocity: 730, standoff: 1.0 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.075, slope: 0, height: 1.1, label: 'plate' }],
      modules: [{ type: 'crew', x: 0.45, y: -0.2, w: 0.7, h: 1.2, label: 'crew' }],
    },
  },
  'aphe-interior': {
    name: 'APHE — penetrate then burst',
    note: 'Watch the base fuze delay: the shell must survive the plate and still be inside the target when it functions.',
    projectile: { type: 'aphe', velocity: 800, standoff: 1.2, fuzeDelay: 300e-6 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.045, slope: 15, height: 1.1, label: 'side plate' }],
      modules: [
        { type: 'crew', x: 0.55, y: -0.2, w: 0.7, h: 1.2, label: 'loader' },
        { type: 'ammo', x: 1.25, y: -0.32, w: 0.5, h: 0.4, label: 'stowage' },
        { type: 'engine', x: 1.85, y: 0.0, w: 0.8, h: 0.7 },
      ],
    },
  },
  'shatter-gap': {
    name: 'Face-hardened plate vs uncapped AP',
    note: 'The hard case attacks the projectile nose. An uncapped shot can shatter on plate it would otherwise defeat — compare with APC on the same array.',
    projectile: { type: 'ap', velocity: 850, standoff: 1.2 },
    scene: {
      layers: [{ material: 'fha', thickness: 0.055, slope: 25, height: 1.0, label: 'face-hardened plate' }],
      modules: [],
    },
  },

  'era-light-heat': {
    name: 'Light ERA vs shaped charge',
    note: 'A Kontakt-1 class cassette over a main plate, struck at 60°. The charge is initiated by the jet itself, and the plates then sweep across the jet path — which is why obliquity matters so much to ERA: at 0° the plates fly along the jet axis and barely interact with it. Compare with the slope set to 0.',
    projectile: { type: 'heat', standoff: 0.6 },
    scene: {
      layers: [
        { kind: 'era', label: 'Kontakt-1 type', plate: 'hha', slope: 60, height: 0.8,
          frontThickness: 0.003, chargeThickness: 0.006, backThickness: 0.003 },
        { material: 'rha', thickness: 0.090, slope: 60, gap: 0.10, height: 1.2, label: 'main plate' },
      ],
      modules: [{ type: 'crew', x: 1.05, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },
  'era-heavy-ke': {
    name: 'Heavy ERA vs long rod',
    note: 'A Kontakt-5 class cassette: the front plate is thick enough to carry real momentum, so the rod is not merely disturbed but bent and yawed before it reaches the main array. The two plates leave at different speeds because they have different masses.',
    projectile: { type: 'apfsds', velocity: 1650, standoff: 2.6 },
    scene: {
      layers: [
        { kind: 'era', label: 'Kontakt-5 type', plate: 'hha', slope: 55, height: 0.9,
          frontThickness: 0.015, chargeThickness: 0.010, backThickness: 0.005 },
        { material: 'hha', thickness: 0.050, slope: 55, gap: 0.08, height: 1.3, label: 'outer plate' },
        { material: 'rha', thickness: 0.070, slope: 55, gap: 0.06, height: 1.3, label: 'main backing' },
      ],
      modules: [{ type: 'crew', x: 1.3, y: -0.2, w: 0.7, h: 1.2, label: 'crew' }],
    },
  },
  'era-insensitive': {
    name: 'ERA under fragment attack',
    note: 'The same cassette hit by something it is designed to shrug off. An ERA filler is deliberately insensitive: it has to survive splinters, small arms and its own vehicle firing. Whether it functions here is decided by Held\u2019s v²d criterion on the filler the strike actually drives (speed squared times width of driven filler), not by what is hitting it.',
    projectile: { type: 'ap', caliber: 0.0145, mass: 0.064, velocity: 1000, standoff: 0.5 },
    scene: {
      layers: [
        { kind: 'era', label: 'Cassette', plate: 'hha', slope: 0, height: 0.6,
          frontThickness: 0.003, chargeThickness: 0.006, backThickness: 0.003 },
        { material: 'rha', thickness: 0.060, slope: 0, gap: 0.10, height: 1.0, label: 'hull side' },
      ],
      modules: [],
    },
  },

  'dense-metals': {
    name: 'Dense metal backing — tungsten vs steel',
    note: 'A tungsten-alloy plate against the same thickness of RHA. Per unit THICKNESS the heavy metal wins comfortably; per unit MASS it loses badly, and the areal figures in the Setup panel are the ones that decide whether a vehicle can carry it. Swap the material and compare.',
    projectile: { type: 'apfsds', velocity: 1650, standoff: 2.4 },
    scene: {
      layers: [
        { material: 'wha', thickness: 0.040, slope: 0, height: 0.9, label: 'tungsten alloy' },
        { material: 'rha', thickness: 0.060, slope: 0, gap: 0.05, height: 1.1, label: 'RHA backing' },
      ],
      modules: [{ type: 'crew', x: 0.85, y: -0.2, w: 0.7, h: 1.2, label: 'crew' }],
    },
  },

  // ---------------------------------------------------------------------
  // POST-WAR COMBINATION GLACIS
  //
  // Soviet "combination armour" is a steel-textolite-steel laminate carried at
  // extreme obliquity. The published layer breakdowns below are the ones that
  // recur in the open literature; they are not measurements, and armour
  // layouts of vehicles still in service are not public. Treat the layer
  // thicknesses as representative of the design idea - a low-density spacer
  // between steel skins, angled hard - rather than as the armour of any
  // particular tank on any particular day.
  //
  // Slope is from the vertical, so a 68 deg glacis is the near-horizontal one.
  // ---------------------------------------------------------------------
  't72-ural-ufp': {
    name: 'T-72 Ural — glacis, 80/105/20 at 68°',
    note: 'The classic combination glacis: high-hardness steel, a thick textolite filler, a thin steel back plate, all at 68°. 205 mm of material becomes about 550 mm of line of sight, and the textolite contributes barely a tenth of the mass of the same thickness of steel. Fired on here by the 105 mm APDS it was designed against.',
    projectile: { type: 'apds', caliber: 0.105, coreD: 0.036, coreLd: 4.2, mass: 3.8, velocity: 1478, standoff: 1.8 },
    scene: {
      layers: [
        { material: 'hha', thickness: 0.080, slope: 68, height: 1.3, label: 'front plate' },
        { material: 'textolite', thickness: 0.105, slope: 68, bonded: true, height: 1.3, label: 'textolite filler' },
        { material: 'rha', thickness: 0.020, slope: 68, bonded: true, height: 1.3, label: 'back plate' },
      ],
      modules: [
        { type: 'crew', x: 1.25, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 1.70, y: -0.28, w: 0.36, h: 0.28, label: 'carousel' },
      ],
    },
  },
  't72b-ufp': {
    name: 'T-72B — glacis with reflecting plates, at 68°',
    note: 'The later laminate trades textolite for thin steel plates separated by a compliant interlayer. Each interface reflects part of the shock and each plate has to be cut separately, which is worth more against a long rod than the same mass of textolite is.',
    projectile: { type: 'apfsds', caliber: 0.125, rodD: 0.022, rodLd: 20, mass: 3.9, velocity: 1700, standoff: 2.4 },
    scene: {
      layers: [
        { material: 'hha', thickness: 0.060, slope: 68, height: 1.3, label: 'front plate' },
        { material: 'rubber', thickness: 0.010, slope: 68, bonded: true, height: 1.3, label: 'interlayer' },
        { material: 'rha', thickness: 0.035, slope: 68, bonded: true, height: 1.3, label: 'reflecting plate' },
        { material: 'rubber', thickness: 0.010, slope: 68, bonded: true, height: 1.3, label: 'interlayer' },
        { material: 'rha', thickness: 0.050, slope: 68, bonded: true, height: 1.3, label: 'back plate' },
      ],
      modules: [
        { type: 'crew', x: 1.3, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 1.75, y: -0.28, w: 0.36, h: 0.28, label: 'carousel' },
      ],
    },
  },
  't90a-ufp': {
    name: 'T-90A — glacis with heavy ERA, at 68°',
    note: 'The T-72B laminate with a Kontakt-5 class cassette on top. The heavy front plate is the point: it is thick enough to carry real momentum against a long rod rather than merely to confine the charge. Compare with the cassette deleted.',
    projectile: { type: 'apfsds', caliber: 0.120, rodD: 0.022, rodLd: 26, mass: 4.6, velocity: 1670, core: 'du', standoff: 2.6 },
    scene: {
      layers: [
        { kind: 'era', label: 'Kontakt-5', plate: 'hha', slope: 68, height: 1.0,
          frontThickness: 0.015, chargeThickness: 0.010, backThickness: 0.005 },
        { material: 'hha', thickness: 0.060, slope: 68, gap: 0.02, height: 1.3, label: 'front plate' },
        { material: 'rubber', thickness: 0.010, slope: 68, bonded: true, height: 1.3, label: 'interlayer' },
        { material: 'rha', thickness: 0.035, slope: 68, bonded: true, height: 1.3, label: 'reflecting plate' },
        { material: 'rha', thickness: 0.050, slope: 68, bonded: true, height: 1.3, label: 'back plate' },
      ],
      modules: [
        { type: 'crew', x: 1.4, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 1.85, y: -0.28, w: 0.36, h: 0.28, label: 'carousel' },
      ],
    },
  },
  't55-ufp': {
    name: 'T-55 — glacis, 100 mm at 60°',
    note: 'Homogeneous steel, no laminate: 200 mm of line of sight from 100 mm of plate. The baseline every post-war combination array was trying to beat without gaining weight.',
    projectile: { type: 'apcbc', caliber: 0.090, mass: 11.0, velocity: 850, standoff: 1.5 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.100, slope: 60, height: 1.3, label: 'glacis' }],
      modules: [{ type: 'crew', x: 0.92, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },

  // ---------------------------------------------------------------------
  // HISTORICAL PLATES
  //
  // Nominal design figures from published armour layouts, not measurements of
  // any particular vehicle. Real plate varied with manufacturer, production
  // batch and late-war material quality, and the hardness of a given plate is
  // not recorded in a thickness table - the material chosen here is the usual
  // classification for that plate, which is itself a judgement.
  //
  // ANGLE CONVENTION: slope is measured from the vertical, i.e. from the plane
  // perpendicular to the shot line. 0 deg is a flat face square to the round.
  // Sources that quote "60 degrees" for a Tiger II glacis are measuring from
  // the horizontal instead; that plate is 50 deg here. Line-of-sight thickness
  // is thickness / cos(slope) and is shown in the Setup panel.
  // ---------------------------------------------------------------------
  'tiger1-ufp': {
    name: 'Tiger I — upper front plate, 100 mm at 9°',
    note: 'The driver\u2019s plate. Thick but almost unsloped, which is the whole argument against the Tiger I\u2019s frontal layout: 100 mm of plate does 101 mm of work. Fired on here by a 17-pounder APCBC.',
    projectile: { type: 'apcbc', caliber: 0.0765, mass: 7.65, velocity: 884, standoff: 1.4 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.100, slope: 9, height: 1.0, label: 'upper front plate' }],
      modules: [
        { type: 'crew', x: 0.55, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 0.80, y: -0.28, w: 0.30, h: 0.24, label: 'hull stowage' },
      ],
    },
  },
  'tiger1-nose': {
    name: 'Tiger I — nose plate, 100 mm at 25°',
    note: 'Same thickness as the driver\u2019s plate but angled, so it is the harder of the two despite being the lower target. Worth running against the same round as the upper plate.',
    projectile: { type: 'apcbc', caliber: 0.0765, mass: 7.65, velocity: 884, standoff: 1.4 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.100, slope: 25, height: 0.9, label: 'nose plate' }],
      modules: [{ type: 'crew', x: 0.6, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },
  'tiger2-ufp': {
    name: 'Tiger II — glacis, 150 mm at 50°',
    note: '233 mm line of sight. Effectively immune to wartime tank guns from the front; the interesting question is what happens to the round, not to the plate.',
    projectile: { type: 'apcbc', caliber: 0.122, mass: 25.0, velocity: 795, standoff: 1.8 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.150, slope: 50, height: 1.5, label: 'glacis' }],
      modules: [{ type: 'crew', x: 1, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },
  'panther-glacis': {
    name: 'Panther — glacis, 80 mm at 55°',
    note: 'The counter-example to the Tiger I: less than half the plate, angled hard, and 139 mm of line of sight for it. Late-war plate quality is the usual caveat and is not modelled.',
    projectile: { type: 'apcbc', caliber: 0.076, mass: 7.0, velocity: 792, standoff: 1.4 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.080, slope: 55, height: 1.4, label: 'glacis' }],
      modules: [{ type: 'crew', x: 0.97, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },
  't34-glacis': {
    name: 'T-34-85 — glacis, 45 mm at 60°',
    note: 'Thin plate carried at extreme obliquity: 90 mm of line of sight from 45 mm of steel, and a strong tendency to deflect. Try lowering the aim height onto the nose plate for the contrast.',
    projectile: { type: 'apcbc', caliber: 0.075, mass: 6.8, velocity: 790, standoff: 1.4 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.045, slope: 60, height: 1.2, label: 'glacis' }],
      modules: [{ type: 'ammo', x: 0.73, y: -0.26, w: 0.32, h: 0.24, label: 'hull ammunition' }],
    },
  },
  'is2-ufp': {
    name: 'IS-2 (1944) — upper front plate, 120 mm at 60°',
    note: '240 mm line of sight from cast and rolled plate. The stepped nose of the earlier hull is not modelled; this is the later straight glacis.',
    projectile: { type: 'apcbc', caliber: 0.088, mass: 10.2, velocity: 1000, standoff: 1.6 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.120, slope: 60, height: 1.4, label: 'upper front plate' }],
      modules: [{ type: 'crew', x: 0.99, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },
  'sherman-glacis': {
    name: 'M4A3 Sherman — glacis, 63.5 mm at 47°',
    note: 'The late one-piece glacis. Thin by 1944 standards and relying on angle; the modules behind it are placed for the wet-stowage hull.',
    projectile: { type: 'apcbc', caliber: 0.075, mass: 6.8, velocity: 790, standoff: 1.4 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.0635, slope: 47, height: 1.3, label: 'glacis' }],
      modules: [
        { type: 'crew', x: 0.87, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 0.88, y: -0.30, w: 0.30, h: 0.22, label: 'wet stowage' },
      ],
    },
  },
  'panzer4-front': {
    name: 'Panzer IV Ausf. H — front plate, 80 mm at 0°',
    note: 'A flat 80 mm slab, the simplest possible target and a useful control: no obliquity, no spacing, nothing to argue about except the plate itself.',
    projectile: { type: 'apcbc', caliber: 0.075, mass: 6.8, velocity: 790, standoff: 1.2 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.080, slope: 0, height: 1.0, label: 'front plate' }],
      modules: [{ type: 'crew', x: 0.5, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },
  'tiger1-side-skirt': {
    name: 'Tiger I — hull side with schürzen',
    note: 'Thin spaced screen ahead of the 80 mm hull side. Against a full-calibre AP shot the screen does very little; the reason it was fitted was Soviet anti-tank rifles and shaped charges. Try it with HEAT.',
    projectile: { type: 'apcbc', caliber: 0.076, mass: 7.0, velocity: 792, standoff: 1.4 },
    scene: {
      layers: [
        { material: 'mild', thickness: 0.005, slope: 0, height: 0.8, label: 'sch\u00fcrzen' },
        { material: 'rha', thickness: 0.080, slope: 0, gap: 0.42, height: 1.0, label: 'hull side' },
      ],
      modules: [
        { type: 'ammo', x: 1.00, y: -0.05, w: 0.34, h: 0.40, label: 'side stowage' },
        { type: 'engine', x: 1.45, y: -0.05, w: 0.45, h: 0.55 },
      ],
    },
  },
  'jagdtiger-casemate': {
    name: 'Jagdtiger — casemate front, 250 mm at 15°',
    note: 'The thickest plate on any vehicle that saw combat: 259 mm along the line of sight. Fired on here by the IS-2’s 25 kg BR-471, which does not come close; the vehicle’s weak points were its weight and its lower hull, not this plate. Its own gun is in the round picker as the 12.8 cm PzGr. 43.',
    projectile: { type: 'apcbc', caliber: 0.122, mass: 25.0, velocity: 795, standoff: 1.8 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.250, slope: 15, height: 1.2, label: 'casemate front' }],
      modules: [
        { type: 'crew', x: 0.75, y: -0.2, w: 0.7, h: 1.2, label: 'gunner' },
        { type: 'ammo', x: 1.15, y: -0.30, w: 0.36, h: 0.26, label: '12.8 cm stowage' },
      ],
    },
  },
  'maus-ufp': {
    name: 'Maus — upper glacis, 200 mm at 55°',
    note: 'A prototype that never fought: 349 mm of line of sight on a 188-tonne vehicle. Fired on by the 100 mm BR-412 of the BS-3 and SU-100, the most powerful Soviet anti-tank gun of 1945. Nothing in service could defeat it from the front, which is the point; whether it could have moved under its own weight is another matter.',
    projectile: { type: 'apcbc', caliber: 0.100, mass: 15.88, velocity: 895, standoff: 1.6 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.200, slope: 55, height: 1.6, label: 'upper glacis' }],
      modules: [{ type: 'crew', x: 1.12, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },
  'is2-vs-128': {
    name: 'IS-2 (1944) vs the 12.8 cm PaK 44',
    note: 'The IS-2’s straight glacis, 120 mm at 60°, against the Jagdtiger’s gun. Compare with the IS-2 preset, which is fired on by the Tiger II’s 8.8 cm: what three times the shot mass does to the same plate.',
    projectile: { type: 'apcbc', caliber: 0.128, mass: 28.3, velocity: 920, standoff: 1.8 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.120, slope: 60, height: 1.4, label: 'upper front plate' }],
      modules: [
        { type: 'crew', x: 0.99, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 1.15, y: -0.28, w: 0.34, h: 0.24, label: 'hull stowage' },
      ],
    },
  },
  'pershing-glacis': {
    name: 'M26 Pershing — glacis, 102 mm at 46°',
    note: '147 mm of line of sight, close to a Tiger I’s frontal protection on a 41-tonne tank. Fired on by the Tiger II’s 8.8 cm PzGr. 39/43 at the muzzle, which defeats it: about 200 mm of normal-impact penetration against 147 mm of line of sight. Use the quick setup to fire it from range and find where the Pershing’s front starts to hold.',
    projectile: { type: 'apcbc', caliber: 0.088, mass: 10.16, velocity: 1000, standoff: 1.4 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.102, slope: 46, height: 1.3, label: 'glacis' }],
      modules: [
        { type: 'crew', x: 0.87, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 0.95, y: -0.30, w: 0.32, h: 0.24, label: 'hull stowage' },
      ],
    },
  },
  'm48-glacis': {
    name: 'M48 Patton — cast glacis, 110 mm at 60°',
    note: 'A one-piece cast hull front: 220 mm of line of sight, which full-calibre shot of the 1950s could not reliably defeat. The T-62’s 115 mm 3BM6 long rod was the Soviet answer, and is what is fired here. At 60° it is right at the edge: the Lanz–Odermatt fit puts the rod at the margin of perforating (MODEL.md §7a). The 3-D engine gets it through with little to spare; the 2-D slice turns it away. Set the slope to 45° and it goes straight through.',
    projectile: { type: 'apfsds', caliber: 0.115, rodD: 0.030, rodLd: 12, mass: 5.5, velocity: 1615, core: 'apsteel', standoff: 2.4 },
    scene: {
      layers: [{ material: 'cast', thickness: 0.110, slope: 60, height: 1.3, label: 'cast glacis' }],
      modules: [{ type: 'crew', x: 0.92, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },
  'centurion-glacis': {
    name: 'Centurion Mk 3 — glacis, 76 mm at 57°',
    note: 'The post-war British compromise: modest plate, well sloped, about 140 mm of line of sight. Fired on by the 100 mm BR-412D of the T-54 and T-55 it was expected to meet.',
    projectile: { type: 'apcbc', caliber: 0.100, mass: 15.88, velocity: 895, standoff: 1.6 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.076, slope: 57, height: 1.3, label: 'glacis' }],
      modules: [
        { type: 'crew', x: 0.93, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 0.95, y: -0.28, w: 0.32, h: 0.24, label: 'hull stowage' },
      ],
    },
  },
  'leopard1-glacis': {
    name: 'Leopard 1 — glacis, 70 mm at 60°',
    note: 'Designed on the argument that no armour of a reasonable weight would stop a contemporary HEAT round, so mobility was bought instead: 140 mm of line of sight. Fired on by the T-62’s 115 mm 3BM6. Try the 125 mm 3BK12 HEAT on it as well.',
    projectile: { type: 'apfsds', caliber: 0.115, rodD: 0.030, rodLd: 12, mass: 5.5, velocity: 1615, core: 'apsteel', standoff: 2.4 },
    scene: {
      layers: [{ material: 'rha', thickness: 0.070, slope: 60, height: 1.2, label: 'glacis' }],
      modules: [
        { type: 'crew', x: 0.6, y: -0.2, w: 0.7, h: 1.2, label: 'driver' },
        { type: 'ammo', x: 0.92, y: -0.28, w: 0.32, h: 0.24, label: 'hull ammunition rack' },
      ],
    },
  },
  // ---------------------------------------------------------- CURVED ARMOUR
  // A curved plate's face angle depends on where it is struck, so these are
  // the presets where the Aim height control matters most. Representative
  // shapes, not surveyed castings: cast turrets and mantlets vary in thickness
  // and radius round the curve, and these hold both constant.
  'cast-turret-front': {
    name: 'Cast turret front — 200 mm cast, convex R 1.0 m',
    note: 'A post-war cast turret is a convex shell: dead-centre the round meets 200 mm at the nominal angle, but aim it high or low and the face it meets leans further back the further off-centre it lands. Try Aim height 0, 300 and 500 mm and watch the "Face angle met" line in the report.',
    projectile: { type: 'apcbc', caliber: 0.100, mass: 15.88, velocity: 895, standoff: 1.4 },
    scene: {
      layers: [{ material: 'cast', thickness: 0.200, slope: 0, height: 2.0, label: 'turret front', shape: 'convex', radius: 1.0 }],
      modules: [{ type: 'crew', x: 0.94, y: -0.2, w: 0.7, h: 1.2, label: 'gunner' }],
    },
  },
  'panther-mantlet': {
    name: 'Panther mantlet — 100 mm cast, convex R 0.35 m',
    note: 'The early rounded "Saukopf" mantlet. Its tight curve means a hit only a little off-centre meets a steeply angled face - which deflected many shots, and is also what made the lower half a notorious shot trap, steering rounds down into the thin hull roof. That roof is not part of this cross-section, so the trap itself is not reproduced; the deflection is.',
    projectile: { type: 'apcbc', caliber: 0.076, mass: 7.0, velocity: 792, standoff: 1.4 },
    scene: {
      layers: [{ material: 'cast', thickness: 0.100, slope: 0, height: 0.9, label: 'gun mantlet', shape: 'convex', radius: 0.35 }],
      modules: [{ type: 'breech', x: 0.55, y: 0.0, w: 0.45, h: 0.30, label: 'gun breech' }],
    },
  },
  'curved-spaced': {
    name: 'Curved appliqué over a flat hull — spaced',
    note: 'A thin convex appliqué standing off a flat hull plate. The curve makes the outer skin present a different angle across its height, so the same round can be turned or let through depending on where it lands.',
    projectile: { type: 'apcbc', standoff: 0.6 },
    scene: {
      layers: [
        { material: 'hha', thickness: 0.020, slope: 20, height: 1.2, label: 'curved appliqué', shape: 'convex', radius: 0.8 },
        { material: 'rha', thickness: 0.060, slope: 20, gap: 0.25, height: 1.4, label: 'hull plate' },
      ],
      modules: [{ type: 'crew', x: 0.9, y: -0.2, w: 0.7, h: 1.2, label: 'driver' }],
    },
  },

  // =================================================================
  // SECOND WORLD WAR - GERMANY
  // =================================================================
  'panzer3-l-front': vehicle('Panzer III Ausf. L — spaced front, 20 + 50 mm',
    'A 20 mm plate hung 100 mm ahead of the 50 mm face-hardened driver’s plate, added in 1942 when the T-34 and KV arrived. Fired on by the T-34’s 76 mm gun.',
    'br350a',
    [L('rha', 20, 9, { label: 'spaced plate', height: 0.7 }), L('fha', 50, 9, { gap: 0.1, label: 'driver’s plate' })],
    [crew('driver', 0.8)]),
  'stug3g-front': vehicle('StuG III Ausf. G — superstructure front, 30 + 50 mm',
    'A 30 mm plate bolted over the 50 mm front: 80 mm in two pieces, which is not the same as 80 mm in one. Fired on by the ZiS-2’s 57 mm shot.',
    '57mm-br271',
    [L('rha', 30, 10, { label: 'bolted appliqué' }), L('fha', 50, 10, { label: 'superstructure front' })],
    [crew('gunner', 0.8)]),
  'pz4h-side-skirt': vehicle('Panzer IV Ausf. H — hull side behind Schürzen, 5 + 30 mm',
    'The 5 mm skirts were hung against anti-tank rifles and shaped charges. Against a 45 mm armour-piercing shell they barely register: the 30 mm side does all the work.',
    '45mm-br240',
    [L('mild', 5, 0, { label: 'Schürzen', height: 1.0 }), L('rha', 30, 0, { gap: 0.38, label: 'hull side' })],
    [crew('radio operator', 1.0)]),
  'pz38t-front': vehicle('Panzer 38(t) — front plate, 25 mm at 17°',
    'A Czech light tank that the Wehrmacht used into 1942. Riveted face-hardened plate, thin by any later standard.',
    '45mm-br240',
    [L('fha', 25, 17, { label: 'front plate', height: 0.9 })],
    [crew('driver', 0.75)]),
  'panther-turret-front': vehicle('Panther — turret front, 100 mm at 11°',
    'The flat turret face beside the mantlet. Compare with the glacis: thicker, barely sloped, and the easier target.',
    'm62-apcbc',
    [L('rha', 100, 11, { label: 'turret front', height: 0.9 })],
    [crew('gunner', 0.85)]),
  'panther-side': vehicle('Panther — upper hull side, 40 mm at 40°',
    'The Panther’s weakness: thin sides. A T-34’s 76 mm gun gets through here at ranges where it has no chance at the front.',
    'br350a',
    [L('rha', 40, 40, { label: 'upper hull side' })],
    [stowage('side sponson stowage', 0.75, -0.05, 0.5, 0.45)]),
  'panther-late-glacis': vehicle('Panther (1944-45) — glacis in brittle late-war plate, 80 mm at 55°',
    'The same plate as the Panther glacis preset, in the harder, less tough steel German mills made once molybdenum ran short. Run both against the same round and compare the cracking and the spall.',
    '17pdr-apcbc',
    [L('rhalate', 80, 55, { label: 'glacis (late-war plate)', height: 1.4 })],
    [crew('driver', 1.0)]),
  'tiger2-turret': vehicle('Tiger II — production turret front, 180 mm at 9°',
    'The thickest plate on the tank, and nearly vertical. Fired on by the IS-2’s blunt 122 mm shell.',
    'br471b-aphe-game',
    [L('rha', 180, 9, { label: 'turret front', height: 1.0 })],
    [crew('gunner', 0.95)]),
  'tiger2-side': vehicle('Tiger II — hull side, 80 mm at 25°',
    'Where a T-34-85 crew was told to aim.',
    'br365',
    [L('rha', 80, 25, { label: 'hull side' })],
    [stowage('hull ammunition', 0.75, -0.05, 0.6, 0.45)]),
  'jagdpanther-glacis': vehicle('Jagdpanther — glacis, 80 mm at 55°',
    'The Panther glacis on a casemate tank destroyer. Fired on by the 76 mm HVAP round, whose carbide core dislikes slopes.',
    'm93-hvap',
    [L('rha', 80, 55, { label: 'glacis', height: 1.4 })],
    [crew('driver', 1.0)]),
  'elefant-front': vehicle('Elefant — hull front, 100 + 100 mm at 12°',
    'A 100 mm plate bolted over a 100 mm face-hardened front: 200 mm that nothing on the Eastern Front could get through in 1943 except the 152 mm guns.',
    'br540',
    [L('rha', 100, 12, { label: 'bolted appliqué' }), L('fha', 100, 12, { label: 'hull front' })],
    [crew('driver', 0.9)]),
  'hetzer-glacis': vehicle('Jagdpanzer 38(t) Hetzer — glacis, 60 mm at 60°',
    'A small tank destroyer whose sharply angled 60 mm glacis does as much work as 120 mm of vertical plate.',
    'm61-apcbc',
    [L('rha', 60, 60, { label: 'glacis', height: 1.2 })],
    [crew('driver', 0.95)]),
  'maus-turret': vehicle('Maus — cast turret front, 240 mm',
    'The prototype super-heavy tank’s curved turret face. The curve means the angle a round meets depends on where it lands.',
    'br471b-aphe-game',
    [L('cast', 240, 0, { label: 'turret front', height: 1.1, shape: 'convex', radius: 1.1 })],
    [crew('gunner', 1.1)]),

  // =================================================================
  // SECOND WORLD WAR - SOVIET UNION
  // =================================================================
  'kv1-front': vehicle('KV-1 (1941) — driver’s plate, 75 mm at 30°',
    'The tank that the German 37 mm gun could not hurt. Fire the "door knocker" at it, then try the 8.8 cm.',
    '37mm-pzgr-pak36',
    [L('rha', 75, 30, { label: 'driver’s plate' })],
    [crew('driver', 0.85)]),
  't34-turret-1942': vehicle('T-34 (1942) — cast turret front, 52 mm',
    'The early cast turret: cheaper to make than the welded one and a little weaker for its thickness.',
    '5cm-pzgr39-kwk39',
    [L('cast', 52, 15, { label: 'turret front', height: 0.9, shape: 'convex', radius: 0.8 })],
    [crew('commander-gunner', 0.75)]),
  't3485-turret': vehicle('T-34-85 — cast turret front, 90 mm',
    'The enlarged three-man turret. Fired on by the Panzer IV’s long 7.5 cm gun.',
    'kwk40-pzgr39',
    [L('cast', 90, 0, { label: 'turret front', height: 0.9, shape: 'convex', radius: 0.9 })],
    [crew('gunner', 0.85)]),
  'su100-front': vehicle('SU-100 — glacis, 75 mm at 50°',
    'A tank destroyer built on the T-34 hull with a thicker glacis. Fired on by the Tiger II’s 8.8 cm.',
    'kwk43-pzgr39',
    [L('rha', 75, 50, { label: 'glacis', height: 1.4 })],
    [crew('driver', 0.95)]),
  'is2-turret': vehicle('IS-2 — cast turret front, 100 mm',
    'The heavy tank’s turret face. The 8.8 cm KwK 43 shot it from distances the IS-2 could not reply at.',
    'kwk43-pzgr39',
    [L('cast', 100, 0, { label: 'turret front', height: 1.0, shape: 'convex', radius: 0.95 })],
    [crew('gunner', 0.9)]),
  'isu152-front': vehicle('ISU-152 — casemate front, 90 mm at 30°',
    'A heavy assault gun on the IS hull. Fired on by the Panther’s 7.5 cm.',
    'kwk42-pzgr39',
    [L('rha', 90, 30, { label: 'casemate front' })],
    [crew('driver', 0.85)]),

  // =================================================================
  // SECOND WORLD WAR - BRITAIN, UNITED STATES, JAPAN
  // =================================================================
  'matilda2-front': vehicle('Matilda II — cast nose, 78 mm',
    'In 1940-41 the Matilda was immune to every German tank and anti-tank gun except the 8.8 cm. Fire the 37 mm at it.',
    '37mm-pzgr-pak36',
    [L('cast', 78, 0, { label: 'nose', height: 0.9 })],
    [crew('driver', 0.75)]),
  'valentine-front': vehicle('Valentine — front plate, 60 mm',
    'Small, slow and well protected for its size.',
    '5cm-pzgr39-kwk39',
    [L('rha', 60, 0, { label: 'front plate', height: 0.9 })],
    [crew('driver', 0.75)]),
  'cromwell-front': vehicle('Cromwell — hull front, 64 mm',
    'A fast cruiser tank with a flat, unangled front plate.',
    'kwk40-pzgr39',
    [L('rha', 64, 0, { label: 'hull front', height: 0.9 })],
    [crew('driver', 0.75)]),
  'churchill7-front': vehicle('Churchill VII — hull front, 152 mm',
    'The most heavily armoured Allied tank in service, achieved with plate thickness alone and no slope.',
    'kwk43-pzgr39',
    [L('rha', 152, 0, { label: 'hull front', height: 1.0 })],
    [crew('driver', 0.85)]),
  'jumbo-glacis': vehicle('M4A3E2 "Jumbo" — glacis, 38 + 64 mm at 47°',
    'An assault Sherman with a 38 mm plate welded over the glacis: 102 mm at 47°, about 150 mm along the line of sight.',
    'kwk42-pzgr39',
    [L('rha', 38, 47, { label: 'appliqué', height: 1.4 }), L('rha', 64, 47, { label: 'glacis', height: 1.4 })],
    [crew('driver', 1.0)]),
  'sherman-side': vehicle('M4 Sherman — hull side, 38 mm',
    'Vertical and thin: the side of a Sherman was within reach of almost every German gun.',
    'kwk40-pzgr39',
    [L('rha', 38, 0, { label: 'hull side' })],
    [stowage('sponson ammunition', 0.55, -0.05, 0.55, 0.5)]),
  'm5-stuart-glacis': vehicle('M5 Stuart — glacis, 29 mm at 48°',
    'A light tank’s glacis: angled, but thin enough that a 47 mm shell can still get through.',
    '47mm-type1-ap',
    [L('rha', 29, 48, { label: 'glacis', height: 1.0 })],
    [crew('driver', 0.85)]),
  'chiha-front': vehicle('Type 97 Chi-Ha — front plate, 25 mm at 10°',
    'Japan’s standard medium tank: armour proof against heavy machine guns, not against anti-tank guns.',
    'm51-apc-game',
    [L('fha', 25, 10, { label: 'front plate', height: 0.8 })],
    [crew('driver', 0.7)]),

  // =================================================================
  // COLD WAR
  // =================================================================
  't62-ufp': vehicle('T-62 — glacis, 100 mm at 60°',
    'The last all-steel Soviet medium-tank glacis. Fired on by the British L28 APDS.',
    'l28-apds',
    [L('rha', 100, 60, { label: 'glacis', height: 1.4 })],
    [crew('driver', 1.05)]),
  't55-turret': vehicle('T-55 — cast turret front, 200 mm',
    'A thick, rounded cast turret. The curve changes the angle of attack across its face.',
    'l52-apds-game',
    [L('cast', 200, 0, { label: 'turret front', height: 1.0, shape: 'convex', radius: 1.0 })],
    [crew('gunner', 1.0)]),
  'm60a1-glacis': vehicle('M60A1 — cast glacis, 109 mm at 65°',
    'About 260 mm along the line of sight from a single thick cast piece. Fired on by the T-62’s steel rod.',
    '3bm6',
    [L('cast', 109, 65, { label: 'glacis', height: 1.4 })],
    [crew('driver', 1.15)]),
  'amx30-glacis': vehicle('AMX-30 — glacis, 79 mm at 68°',
    'A design that traded armour for speed and a small silhouette.',
    '100mm-3bm8',
    [L('rha', 79, 68, { label: 'glacis', height: 1.4 })],
    [crew('driver', 1.15)]),
  'chieftain-glacis': vehicle('Chieftain — glacis, ~85 mm at 72° (approximate)',
    'A very steep glacis: thin plate, long line of sight. The thickness is the commonly quoted approximate figure.',
    '3bm15',
    [L('rha', 85, 72, { label: 'glacis', height: 1.5 })],
    [crew('driver (reclined)', 1.25)]),
  'centurion-turret': vehicle('Centurion — cast turret front, 152 mm',
    'The turret face of the tank that fought from Korea to the Golan.',
    'br412d',
    [L('cast', 152, 0, { label: 'turret front', height: 1.0, shape: 'convex', radius: 1.0 })],
    [crew('gunner', 1.0)]),

  // =================================================================
  // LIGHT ARMOUR
  // =================================================================
  'm113-side': vehicle('M113 — hull side, 44 mm aluminium',
    'An aluminium armoured box: proof against rifle fire and splinters, not against a 30 mm cannon.',
    '30mm-3ubr8',
    [L('al5083', 44, 0, { label: 'hull side', height: 1.0 })],
    [crew('infantryman', 0.6)]),
  'bmp1-lower-front': vehicle('BMP-1 — lower front, 19 mm at 57°',
    'A steel IFV hull. Fired on by the Bradley’s 25 mm APDS.',
    '25mm-m791',
    [L('hha', 19, 57, { label: 'lower front', height: 0.9 })],
    [crew('driver', 0.85)]),
  'bmp2-side': vehicle('BMP-2 — hull side, 16 mm',
    'Vertical, thin, and full of infantry and fuel.',
    '25mm-m791',
    [L('hha', 16, 0, { label: 'hull side', height: 0.9 })],
    [crew('infantryman', 0.55)]),
  'bradley-side': vehicle('M2 Bradley — spaced steel over aluminium',
    'A steel appliqué standing off the aluminium hull: the spacing yaws and breaks up small-calibre rounds before they reach the hull.',
    '30mm-3ubr8',
    [L('hha', 6.35, 0, { label: 'spaced steel', height: 0.9 }), L('al5083', 25.4, 0, { gap: 0.1, label: 'hull side', height: 1.0 })],
    [crew('infantryman', 0.7)]),
  'btr80-side': vehicle('BTR-80 — hull side, 7 mm at 15°',
    'Wheeled APC plate: proof against rifle fire only.',
    '25mm-m791',
    [L('hha', 7, 15, { label: 'hull side', height: 0.9 })],
    [crew('infantryman', 0.55)]),
  'engine-deck-dive': vehicle('Tank engine deck — 20 mm, struck from a 30° dive',
    'The top of a tank is thin. A 30 mm uranium-cored round from a diving aircraft meets it at 60° from the plate normal.',
    '30mm-pgu14',
    [L('rha', 20, 60, { label: 'engine deck', height: 1.4 })],
    [machinery('powerpack', 1.05, -0.1, 1.0, 0.7)]),

  // =================================================================
  // MODERN (NOTIONAL ARRAYS)
  // Modern tank armour is classified. These are illustrative arrays of the
  // published kinds, not the armour of any particular tank.
  // =================================================================
  'notional-ceramic-turret': vehicle('Notional ceramic turret array (Chobham-type)',
    'Steel, a ceramic layer, a rubber interlayer and a thick backing. An illustration of the type, not the armour of any tank.',
    '3bm42-mango',
    [L('hha', 50, 0, { label: 'outer plate', height: 1.0 }), L('alumina', 40, 0, { gap: 0.02, label: 'ceramic', height: 1.0 }),
      L('rha', 20, 0, { bonded: true, label: 'ceramic backing', height: 1.0 }), L('rubber', 10, 0, { bonded: true, label: 'interlayer', height: 1.0 }),
      L('hha', 20, 0, { bonded: true, label: 'flyer plate', height: 1.0 }), L('rha', 60, 0, { gap: 0.05, label: 'backing', height: 1.0 })],
    [crew('gunner', 1.0)]),
  'notional-du-insert': vehicle('Notional uranium-insert array',
    'A dense metal layer inside a steel array: heavy for its thickness, very effective per millimetre. Illustrative.',
    '3bm46-svinets',
    [L('hha', 60, 0, { label: 'outer plate', height: 1.0 }), L('du', 25, 0, { gap: 0.02, label: 'dense insert', height: 1.0 }),
      L('rubber', 8, 0, { bonded: true, label: 'interlayer', height: 1.0 }), L('rha', 25, 0, { bonded: true, label: 'insert backing', height: 1.0 }),
      L('rha', 80, 0, { gap: 0.08, label: 'backing', height: 1.0 })],
    [crew('gunner', 1.0)]),
  'notional-heavy-era-glacis': vehicle('Notional heavy ERA over a steel-textolite glacis',
    'A heavy reactive cassette in front of a T-72-style 80 + 105 + 20 mm glacis. Fired on by a long uranium rod.',
    'm829a1',
    [{ kind: 'era', label: 'heavy cassette', plate: 'hha', slope: 68, height: 1.2, frontThickness: 0.015, chargeThickness: 0.010, backThickness: 0.005 },
      L('rha', 80, 68, { gap: 0.04, label: 'outer steel', height: 1.5 }), L('textolite', 105, 68, { bonded: true, label: 'textolite', height: 1.5 }),
      L('rha', 20, 68, { bonded: true, label: 'inner steel', height: 1.5 })],
    [crew('driver', 1.4)]),

  // =================================================================
  // NAVAL - BATTLESHIPS
  // Belts are 3-4 m tall; only the region round the hit is simulated. The
  // magazines and machinery behind them are drawn a few metres in, where
  // they were. Angles are from the vertical, as everywhere here; an inclined
  // belt leans its top OUT, toward the shooter, so its slope is negative (a
  // falling shell meets it more obliquely, which is what the inclination was
  // for). A deck hit by a shell falling at 25 degrees is at 65 degrees.
  // =================================================================
  'iowa-belt': vehicle('Iowa — inclined internal belt, 307 mm Class A at 19°',
    'A 38 mm STS outer hull, then 0.6 m inboard the 307 mm Class A belt leaning out at 19°. Fired on by the Yamato’s 46 cm shell at point blank. The outer hull is too thin for the lattice a 46 cm shell needs, so the shell’s passage through it is computed in flight - including whether it strips the caps, which is what the outer hull was there for. The belt’s 22 mm backing is left out for the same reason.',
    '46cm-type91',
    [L('sts', 38, 0, { label: 'outer hull (STS)', height: 3.0 }), L('kca', 307, -19, { gap: 0.6, label: 'belt (Class A)', height: 3.0 })],
    [stowage('powder magazine', 2.6, -0.2, 1.6, 1.4)]),
  'iowa-turret-face': vehicle('Iowa — turret face, 432 mm Class B on 64 mm STS at 36°',
    'The thickest armour on the ship is homogeneous, not face-hardened: at this thickness a hard face cracked through rather than helping.',
    '46cm-type91',
    [L('sts', 496, 36, { label: 'face plate: 432 mm Class B + 64 mm STS backing', height: 2.6 })],
    [crew('gun crew', 2.0)]),
  'iowa-deck': vehicle('Iowa — bomb deck and armour deck under a plunging 16-inch shell',
    'A 38 mm bomb deck, 2.4 m of air, then the main armour deck: 121 mm Class B on 32 mm STS (one 153 mm plate here), struck by a shell falling at 25° (65° from the deck normal) at the reduced speed of a long-range hit. The bomb deck is too thin for the lattice a 16-inch shell needs, so its effect is computed in flight; the armour deck is simulated.',
    '16in-mk8',
    [L('sts', 38, 65, { label: 'bomb deck (STS)', height: 2.6 }), L('sts', 153, 65, { gap: 2.4, label: 'armour deck (Class B on STS)', height: 2.6 })],
    [machinery('machinery space', 4.9, -0.2, 2.0, 1.6)], { velocity: 500 }),
  'yamato-belt': vehicle('Yamato — main belt, 410 mm VH at 20°',
    'The belt of the largest battleship built. Fired on by the Iowa’s super-heavy shell at point blank; try it at a reduced striking velocity too.',
    '16in-mk8',
    [L('vh', 410, -20, { label: 'belt (VH)', height: 3.4 })],
    [stowage('magazine', 2.8, -0.2, 1.6, 1.4)]),
  'yamato-turret-face': vehicle('Yamato — turret face, 650 mm VH at 45°',
    'The thickest armour plate ever fitted to a ship: more than 900 mm along the line of sight.',
    '16in-mk8',
    [L('vh', 650, 45, { label: 'turret face (VH)', height: 2.8 })],
    [crew('gun crew', 2.4)]),
  'yamato-deck': vehicle('Yamato — armour deck, 200 mm NVNC under a plunging shell',
    'A thick homogeneous deck struck at 65° by a 16-inch shell at long-range speed.',
    '16in-mk8',
    [L('nvnc', 200, 65, { label: 'armour deck (NVNC)', height: 2.6 })],
    [machinery('machinery space', 2.6, -0.2, 2.0, 1.6)], { velocity: 480 }),
  'bismarck-belt': vehicle('Bismarck — 320 mm belt and 110 mm turtleback',
    'A vertical KC belt with a sloped Wotan deck behind it: a shell that gets through the belt still has to cross the slope at a steep angle. Fired on by a British 15-inch shell.',
    '15in-mk17b',
    [L('kca', 320, 0, { label: 'main belt (KC n/A)', height: 3.0 }), L('wotan', 110, 68, { gap: 1.4, label: 'turtleback slope (Wh)', height: 2.4 })],
    [machinery('machinery space', 4.2, -0.3, 2.0, 1.6)]),
  'kgv-belt': vehicle('King George V — main belt, 374 mm cemented',
    'A thick vertical belt. Fired on by the Bismarck’s 38 cm shell.',
    '38cm-psgr',
    [L('kca', 374, 0, { label: 'belt (cemented)', height: 3.2 })],
    [stowage('magazine', 2.6, -0.2, 1.6, 1.4)]),
  'scharnhorst-belt': vehicle('Scharnhorst — 350 mm belt and 105 mm slope',
    'The North Cape match-up: Duke of York’s 14-inch shell against the Scharnhorst’s belt and the sloped deck behind it.',
    '14in-mk7b',
    [L('kca', 350, 0, { label: 'main belt (KC n/A)', height: 3.0 }), L('wotan', 105, 68, { gap: 1.4, label: 'slope (Wh)', height: 2.4 })],
    [machinery('boiler room', 4.0, -0.3, 2.0, 1.6)]),
  'qe-belt': vehicle('Queen Elizabeth class — 330 mm KC belt on teak (approximate)',
    'A First World War belt: cemented plate bolted over a timber backing. The teak thickness is approximate, and the ~25 mm hull plating behind it is left out (thinner than the lattice a 38 cm shell needs).',
    '38cm-psgr',
    [L('kca', 330, 0, { label: 'belt (KC)', height: 3.0 }), L('teak', 150, 0, { label: 'teak backing', height: 3.0 })],
    [stowage('magazine', 2.6, -0.2, 1.6, 1.4)]),
  'hood-belt': vehicle('Hood — main belt, 305 mm at 12°',
    'A battlecruiser’s belt: thinner than a contemporary battleship’s, inclined to make up some of the difference.',
    '38cm-psgr',
    [L('kca', 305, -12, { label: 'belt (cemented)', height: 3.0 })],
    [stowage('magazine', 2.6, -0.2, 1.6, 1.4)]),

  // =================================================================
  // NAVAL - CRUISERS AND DESTROYERS
  // =================================================================
  'baltimore-belt': vehicle('Baltimore class — belt, 152 mm Class A at 10°',
    'A heavy cruiser’s belt against a heavy cruiser’s super-heavy shell.',
    '8in-mk21',
    [L('kca', 152, -10, { label: 'belt (Class A)', height: 2.4 })],
    [machinery('machinery space', 2.0, -0.2, 1.6, 1.4)]),
  'cleveland-belt': vehicle('Cleveland class — belt, 127 mm Class A',
    'A light cruiser’s belt: proof against destroyer guns, not against cruiser AP at short range.',
    '6in-mk35',
    [L('kca', 127, 0, { label: 'belt (Class A)', height: 2.2 })],
    [machinery('machinery space', 1.8, -0.2, 1.6, 1.4)]),
  'takao-belt': vehicle('Takao class — belt, 102 mm NVNC at 12°',
    'A Japanese heavy cruiser’s belt against an American 8-inch shell.',
    '8in-mk21',
    [L('nvnc', 102, -12, { label: 'belt (NVNC)', height: 2.2 })],
    [machinery('machinery space', 1.8, -0.2, 1.6, 1.4)]),
  'hipper-belt': vehicle('Admiral Hipper — belt, 80 mm Wh at 12.5°',
    'A thin cruiser belt against light-cruiser AP.',
    '6in-mk35',
    [L('wotan', 80, -12.5, { label: 'belt (Wh)', height: 2.2 })],
    [machinery('machinery space', 1.8, -0.2, 1.6, 1.4)]),
  'fletcher-side': vehicle('Fletcher class destroyer — side over the machinery, 19 mm STS',
    'Splinter protection, not armour. A semi-armour-piercing shell gets through and bursts inside.',
    '6in-mk27-sap',
    [L('sts', 19, 0, { label: 'side plating (STS)', height: 2.0 })],
    [machinery('engine room', 1.6, -0.2, 1.6, 1.2)]),
  'frigate-hull': vehicle('Modern frigate — 10 mm hull plating',
    'Modern warships carry almost no armour. A 5-inch shell meets structural steel only.',
    '5in-aac',
    [L('ducol', 10, 0, { label: 'hull plating', height: 2.0 })],
    [machinery('machinery space', 1.6, -0.2, 1.6, 1.2)]),
};

/**
 * The picker groups presets by what they are for, and the vehicle plates by
 * era, oldest first within each - so the list reads as a history of tank
 * armour rather than as a flat list of thirty-odd names.
 */
export const PRESET_GROUPS = [
  ['Basics', ['single-plate', 'sloped-glacis', 'spaced-array', 'shatter-gap']],
  ['Mechanisms', ['ceramic-composite', 'mbt-frontal', 'nera-sandwich', 'hesh-scab', 'aphe-interior', 'dense-metals']],
  ['Reactive armour', ['era-light-heat', 'era-heavy-ke', 'era-insensitive']],
  ['WW2 — Germany', [
    'pz38t-front', 'panzer3-l-front', 'panzer4-front', 'pz4h-side-skirt', 'stug3g-front', 'hetzer-glacis',
    'tiger1-ufp', 'tiger1-nose', 'tiger1-side-skirt', 'panther-glacis', 'panther-late-glacis',
    'panther-turret-front', 'panther-side', 'jagdpanther-glacis', 'elefant-front',
    'tiger2-ufp', 'tiger2-turret', 'tiger2-side', 'jagdtiger-casemate', 'maus-ufp', 'maus-turret',
  ]],
  ['WW2 — Soviet Union', [
    'kv1-front', 't34-glacis', 't34-turret-1942', 't3485-turret', 'su100-front',
    'is2-ufp', 'is2-turret', 'is2-vs-128', 'isu152-front',
  ]],
  ['WW2 — Britain, United States, Japan', [
    'chiha-front', 'matilda2-front', 'valentine-front', 'cromwell-front', 'churchill7-front',
    'm5-stuart-glacis', 'sherman-glacis', 'sherman-side', 'jumbo-glacis', 'pershing-glacis',
  ]],
  ['Cold War', ['centurion-glacis', 'centurion-turret', 'm48-glacis', 't55-ufp', 't55-turret', 't62-ufp',
    'm60a1-glacis', 'amx30-glacis', 'leopard1-glacis', 'chieftain-glacis', 't72-ural-ufp']],
  ['Modern', ['t72b-ufp', 't90a-ufp', 'notional-ceramic-turret', 'notional-du-insert', 'notional-heavy-era-glacis']],
  ['Light armour (IFV, APC)', ['m113-side', 'btr80-side', 'bmp1-lower-front', 'bmp2-side', 'bradley-side', 'engine-deck-dive']],
  ['Naval — battleships', ['qe-belt', 'hood-belt', 'kgv-belt', 'bismarck-belt', 'scharnhorst-belt',
    'iowa-belt', 'iowa-turret-face', 'iowa-deck', 'yamato-belt', 'yamato-turret-face', 'yamato-deck']],
  ['Naval — cruisers and destroyers', ['hipper-belt', 'takao-belt', 'cleveland-belt', 'baltimore-belt', 'fletcher-side', 'frigate-hull']],
  ['Curved armour', ['cast-turret-front', 'panther-mantlet', 'curved-spaced']],
];

// Resolve the compact form: a preset that names a catalogue round gets that
// round's configuration (plus its own overrides) as its projectile.
for (const p of Object.values(PRESETS)) {
  if (!p.ammo) continue;
  const a = AMMO[p.ammo];
  if (!a) throw new Error(`preset ${p.name}: unknown round ${p.ammo}`);
  p.projectile = { type: a.type, ...structuredClone(a.cfg), ...(p.shot || {}) };
}

export const PRESET_ORDER = PRESET_GROUPS.flatMap(([, keys]) => keys);

/** Group label for a preset key (for the picker's <optgroup>s). */
export const PRESET_GROUP_OF = Object.fromEntries(
  PRESET_GROUPS.flatMap(([g, keys]) => keys.map((k) => [k, g])));
