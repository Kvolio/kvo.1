/**
 * HISTORIC AMMUNITION
 * ===================
 *
 * A catalogue of real tank rounds, WW2 to modern, as projectile configurations.
 * Selecting one replaces the projectile and leaves the armour array alone, so
 * the same target can be shot with a 1942 capped shot and a modern long rod
 * back to back. This is deliberately separate from the scenario presets, which
 * replace the whole scene.
 *
 * WHAT THE NUMBERS ARE
 * --------------------
 * Older entries carry reconstructed configurations. New entries marked
 * `approximate` supply sourced historical names with GENERIC TYPE DEFAULTS,
 * including generic calibre, mass and velocity. Their source metadata does
 * not validate the simulation settings. No classified characteristics are
 * inferred.
 *
 *   - Muzzle velocity is used as the STRIKING velocity. There is no exterior
 *     ballistics here, so every round is being fired at point blank. A round
 *     quoted at 1700 m/s does not arrive at 1700 m/s at 2000 m.
 *   - Sub-calibre rod dimensions (`rodD`, `rodLd`) are rarely published for
 *     anything modern; most here are reconstructions, not the real rod. For a
 *     long rod THE GEOMETRY IS WHAT IS SIMULATED: the rod is meshed at exactly
 *     rodD x rodLd and its mass follows from the core density.
 *   - The `mass` on an APFSDS entry is the quoted projectile mass, which in
 *     open sources includes the sabot. It is kept as a record and is NOT used
 *     to size the rod. It used to be: the builder matched it against the mass
 *     WITHOUT the sabot by stretching the rod, so the sabot's share became
 *     extra rod - simulated L/D was off by -34 % to +170 % (3BM6's 360 mm
 *     steel rod was meshed 971 mm long), and long-rod penetration with it.
 *     Measured against the Lanz-Odermatt perforation equation, the specified
 *     geometry lands at a consistent 0.75-1.0x the rough open-source
 *     penetration figures; the stretched geometry scattered from 0.6x to 1.6x.
 *   - Core materials are the usual class for the round's generation - steel,
 *     tungsten carbide, tungsten heavy alloy, depleted uranium - not a
 *     specific alloy specification.
 *
 * So this is a catalogue of plausible reconstructions with correct velocity
 * and, for full-calibre shot, correct mass - not a data table. Penetration figures the simulation produces from
 * them should be read the same way.
 */

/**
 * @typedef {object} AmmoEntry
 * @property {string} name    what to show in the list
 * @property {string} [vehicle] verified vehicle association, when available
 * @property {number} [year] verified year, when available
 * @property {string} type    projectile type key
 * @property {object} cfg     overrides passed to makeProjectileConfig
 * @property {string} [note]  what is interesting about it
 * @property {boolean} [approximate] historical name with generic game settings
 * @property {{title:string,url:string,locator?:string}[]} [sources] identity references, not performance validation
 */

import { PROJECTILE_TYPES } from '../sim/projectileTypes.js';

const SOURCES = {
  armyProduction: {title:'US Army Center of Military History — The Army and Economic Mobilization', url:'https://www.govinfo.gov/content/pkg/GOVPUB-D114-PURL-gpo122003/pdf/GOVPUB-D114-PURL-gpo122003.pdf', locator:'Table PR-8, light field, tank and antitank ammunition'},
  armyDevelopment: {title:'US Army Center of Military History — The Ordnance Department: Planning Munitions for War', url:'https://history.army.mil/portals/143/Images/Publications/catalog/10-9.pdf', locator:'90-mm HVAP M304 standardization'},
  fstc: {title:'US Army Foreign Science and Technology Center — FSTC-CW-07-100-73 (archival scan)', url:'https://www.bulletpicker.com/pdf/FSTC-CW-07-100-73.pdf', locator:'MD-10 entry, p. 2-51: BR-350B, BR-365K and BR-471B'},
  armyArmor: {title:'US Army — ARMOR, March–April 1977', url:'https://mcoecbamcoepwprd01.blob.core.usgovcloudapi.net/library/CavalryArmorJournal/1970s/1977Jan-Dec.pdf', locator:'p. 20: HESH L35 series designation'},
  ukStrategy: {title:'UK Ministry of Defence — Defence Industrial Strategy, Cm 6697 (2005)', url:'https://www.gov.uk/government/uploads/system/uploads/attachment_data/file/272203/6697.pdf', locator:'B6.10: L31A7 HESH designation'},
  italyCatalog: {title:'Italian Ministry of Defence — TER.I-92-00-MATERIALI-001-R002 (2024)', url:'https://www.difesa.it/assets/allegati/57026/ter_i_92_00_materiali_001_r002.pdf', locator:'Annex A, p. 5: 105MM L52 APDST'},
};

/** Attach identity references to an entry. They identify the round; they do not validate its numbers. */
function sourced(entry, ...keys) {
  return { ...entry, sources: keys.map((k) => ({ ...SOURCES[k] })) };
}

/** Stand-off is a simulation staging distance, not a range. */
const KE = 1.4;      // full-calibre shot: mesh a little before contact
const SAB = 2.4;     // sabot rounds need room to discard first

export const AMMO = {
  // CATALOGUE DESIGNATIONS WITH IDENTITY REFERENCES
  // These twelve used to be loaded with the type's generic defaults whatever
  // their name said, so "37 mm M51 APC" was simulated as a 6.8 kg, 75 mm shell
  // and "120 mm L31A7 HESH" as a 105 mm one. They now carry the calibre, mass
  // and muzzle velocity published for the round. The sources identify the
  // designation; they do not validate the simulated penetration.
  'm51-apc-game': sourced({
    name: '37 mm M51 APC', vehicle: 'M3 / M5 Stuart', era: 'ww2', type: 'apc',
    cfg: { caliber: 0.037, mass: 0.87, velocity: 884, standoff: KE },
    note: 'The Stuart\'s capped shot. Adequate against early-war Axis tanks at short range; a light tank\'s round in a medium tank\'s war by 1943.',
  }, 'armyProduction'),
  'm72-ap-game': sourced({
    name: '75 mm M72 AP', vehicle: 'M4 Sherman (M3 gun)', era: 'ww2', type: 'ap',
    cfg: { caliber: 0.075, mass: 6.79, velocity: 619, ld: 3.4, standoff: KE },
    note: 'Uncapped solid shot, issued alongside M61 APCBC. Compare the two on face-hardened plate: same gun, same weight, very different fate.',
  }, 'armyProduction'),
  'm48-he-game': sourced({
    name: '75 mm M48 HE', vehicle: 'M4 Sherman (M3 gun)', era: 'ww2', type: 'he',
    cfg: { caliber: 0.075, mass: 6.62, velocity: 463, filler: 'tnt', standoff: KE },
    note: 'The Sherman\'s general-purpose shell (normal charge). About two-thirds of a kilogram of TNT: dangerous to anything soft, a dent in anything armoured.',
  }, 'armyProduction'),
  'm42a1-he-game': sourced({
    name: '76 mm M42A1 HE', vehicle: 'M4A1(76)W / M18', era: 'ww2', type: 'he',
    cfg: { caliber: 0.0762, mass: 5.84, velocity: 823, filler: 'tnt', fillFrac: 0.66, standoff: KE },
    note: 'The high-velocity 76 mm gun\'s HE shell carried a much smaller charge than the 75 mm M48 - the price of a gun built for armour piercing.',
  }, 'armyProduction'),
  'm71-he-game': sourced({
    name: '90 mm M71 HE', vehicle: 'M26 Pershing / M36', era: 'ww2', type: 'he',
    cfg: { caliber: 0.09, mass: 10.55, velocity: 823, filler: 'tnt', fillFrac: 0.72, standoff: KE },
    note: 'Heavy-gun HE: about a kilogram of TNT. Try it against a thin hull side and against a glacis.',
  }, 'armyProduction'),
  'm304-hvap-game': sourced({
    name: '90 mm M304 HVAP', vehicle: 'M26 Pershing / M36', era: 'ww2', type: 'apcr',
    cfg: { caliber: 0.09, mass: 7.62, velocity: 1021, standoff: KE },
    note: 'Tungsten-carbide core in a light alloy body. Very fast and very short-lived: the light body sheds velocity quickly with range, and the brittle core shatters on steeply sloped plate.',
  }, 'armyDevelopment'),
  'br350b-aphe-game': sourced({
    name: '76 mm BR-350B APBC-HE', vehicle: 'T-34 / KV-1 (F-34, ZiS-5)', era: 'ww2', type: 'apbc',
    cfg: { caliber: 0.0762, mass: 6.5, velocity: 662, fillFrac: 0.3, standoff: KE },
    note: 'Blunt-headed shell under a ballistic cap, with a small charge and a base fuze; a simplified successor to BR-350A. The blunt head bites on sloped plate where a pointed shot would glance.',
  }, 'fstc'),
  'br365k-aphe-game': sourced({
    name: '85 mm BR-365K APHE', vehicle: 'T-34-85 (ZiS-S-53)', era: 'ww2', type: 'aphe',
    cfg: { caliber: 0.085, mass: 9.2, velocity: 792, capFrac: 0, fillFrac: 0.22, noseFrac: 0.4, standoff: KE },
    note: 'Sharp-nosed and uncapped: simpler to make than the blunt BR-365. Try it against face-hardened plate and against the same plate in RHA.',
  }, 'fstc'),
  'br471b-aphe-game': sourced({
    name: '122 mm BR-471B APBC-HE', vehicle: 'IS-2 (D-25T)', era: 'ww2', type: 'apbc',
    cfg: { caliber: 0.122, mass: 25.0, velocity: 795, fillFrac: 0.28, standoff: 1.8 },
    note: 'The blunt-nosed successor to BR-471 for the IS-2. Blunt heads bite into steeply sloped plate, which is exactly what the German heavy tanks presented.',
  }, 'fstc'),
  'l35-hesh-game': sourced({
    name: '105 mm L35 HESH', vehicle: 'Centurion / Chieftain-era L7 guns', era: 'coldwar', type: 'hesh',
    cfg: { caliber: 0.105, mass: 11.3, velocity: 730, standoff: KE },
    note: 'British squash head for the L7. Defeats plate by scabbing the inside face rather than by penetrating it.',
  }, 'armyArmor'),
  'l31a7-hesh-game': sourced({
    name: '120 mm L31A7 HESH', vehicle: 'Chieftain / Challenger 1-2 (L11, L30)', era: 'modern', type: 'hesh',
    cfg: { caliber: 0.12, mass: 17.1, velocity: 670, standoff: KE },
    note: 'The last HESH round in front-line tank service, kept because a rifled 120 mm gun could fire it and because it is a very good demolition and bunker round.',
  }, 'ukStrategy'),
  'l52-apds-game': sourced({
    name: '105 mm L52 APDS-T', vehicle: 'L7 / M68 105 mm guns', era: 'coldwar', type: 'apds',
    cfg: { caliber: 0.105, coreD: 0.037, coreLd: 4.3, mass: 3.9, velocity: 1478, standoff: SAB },
    note: 'Improved APDS for the L7; the core dimensions here are reconstructed in the same way as the L28 entry, not taken from a drawing.',
  }, 'italyCatalog'),
  // ------------------------------------------------------------ WW2, 1939-45
  'qf2pdr-ap': {
    name: '2-pdr AP shot', vehicle: 'Matilda II / Crusader', year: 1939, type: 'ap',
    cfg: { caliber: 0.040, mass: 1.08, velocity: 792, ld: 3.2, standoff: KE },
    note: 'Uncapped solid shot. Adequate in 1940 and obsolete by 1942; try it against anything face-hardened and watch it shatter.',
  },
  'kwk40-pzgr39': {
    name: '7.5 cm PzGr. 39 (KwK 40)', vehicle: 'Panzer IV Ausf. F2-J', year: 1942, type: 'apcbc',
    cfg: { caliber: 0.075, mass: 6.8, velocity: 790, standoff: KE },
    note: 'Capped, ballistic-capped shot: the standard German medium-velocity AP round of the middle war.',
  },
  'm61-apcbc': {
    name: '75 mm M61 APCBC', vehicle: 'M4 Sherman', year: 1942, type: 'apcbc',
    cfg: { caliber: 0.075, mass: 6.79, velocity: 618, standoff: KE },
    note: 'Low velocity by 1944 standards. The cap is doing a lot of work here — compare with the uncapped 2-pdr on face-hardened plate.',
  },
  'br350a': {
    name: '76 mm BR-350A APBC-HE', vehicle: 'T-34 (F-34 gun)', year: 1941, type: 'apbc',
    cfg: { caliber: 0.0762, mass: 6.3, velocity: 655, fillFrac: 0.32, standoff: KE },
    note: 'Blunt-headed shell under a ballistic cap, with a small charge and a base fuze. The blunt head is why it bites at obliquity where a pointed shot would glance. (It used to be modelled here as a soft-capped APC shot, which it was not.)',
  },
  'kwk36-pzgr39': {
    name: '8.8 cm PzGr. 39 (KwK 36)', vehicle: 'Tiger I', year: 1942, type: 'apcbc',
    cfg: { caliber: 0.088, mass: 10.2, velocity: 773, standoff: KE },
    note: 'The Tiger I round. Heavy, well-capped, and accurate; not especially fast.',
  },
  'kwk42-pzgr39': {
    name: '7.5 cm PzGr. 39/42 (KwK 42)', vehicle: 'Panther', year: 1943, type: 'apcbc',
    cfg: { caliber: 0.075, mass: 6.8, velocity: 935, standoff: KE },
    note: 'Same shell weight as the KwK 40 round, 145 m/s faster. Velocity, not mass, is what made the Panther gun.',
  },
  'br365': {
    name: '85 mm BR-365 APBC-HE', vehicle: 'T-34-85 / SU-85', year: 1943, type: 'apbc',
    cfg: { caliber: 0.085, mass: 9.2, velocity: 792, fillFrac: 0.28, standoff: KE },
    note: 'The round that let a T-34 fight a Panther frontally, if not comfortably.',
  },
  'm62-apcbc': {
    name: '76 mm M62 APCBC', vehicle: 'M4A3(76)W Sherman', year: 1944, type: 'apcbc',
    cfg: { caliber: 0.076, mass: 7.0, velocity: 792, standoff: KE },
    note: 'The up-gunned Sherman round. Still not enough against a Panther glacis; try it and see.',
  },
  'm93-hvap': {
    name: '76 mm M93 HVAP', vehicle: 'M4A3(76)W Sherman', year: 1944, type: 'apcr',
    cfg: { caliber: 0.076, mass: 4.26, velocity: 1036, standoff: KE },
    note: 'Tungsten-carbide core in a light body. Very fast, very good up close, and it sheds velocity and bites badly at obliquity.',
  },
  '17pdr-apcbc': {
    name: '17-pdr APCBC', vehicle: 'Sherman Firefly / Challenger', year: 1944, type: 'apcbc',
    cfg: { caliber: 0.0765, mass: 7.65, velocity: 884, standoff: KE },
    note: 'The best Allied full-calibre shot of the war.',
  },
  '17pdr-apds': {
    name: '17-pdr APDS', vehicle: 'Sherman Firefly / Challenger', year: 1944, type: 'apds',
    cfg: { caliber: 0.0765, coreD: 0.0305, coreLd: 4.0, mass: 1.90, velocity: 1203, standoff: SAB },
    note: 'The first service discarding-sabot round. Enormous penetration for 1944 and famously inaccurate.',
  },
  'kwk43-pzgr39': {
    name: '8.8 cm PzGr. 39/43 (KwK 43)', vehicle: 'Tiger II / Jagdpanther', year: 1944, type: 'apcbc',
    cfg: { caliber: 0.088, mass: 10.16, velocity: 1000, standoff: KE },
    note: 'The heaviest-hitting full-calibre AP round to see service in the war.',
  },
  '6pdr-apcbc': {
    name: 'QF 6-pdr APCBC', vehicle: 'Churchill / Valentine', year: 1943, type: 'apcbc',
    cfg: { caliber: 0.057, mass: 3.23, velocity: 831, standoff: KE },
    note: 'A light, fast capped shot. Compare it with the 75 mm M61 on the same plate: half the mass, a third more velocity.',
  },
  'kwk40-pzgr40': {
    name: '7.5 cm PzGr. 40 APCR (KwK 40)', vehicle: 'Panzer IV Ausf. H-J', year: 1942, type: 'apcr',
    cfg: { caliber: 0.075, mass: 4.1, velocity: 990, standoff: KE },
    note: 'Tungsten-carbide core in a light body, issued in small numbers. Faster and harder-hitting than PzGr. 39 up close; try both on a sloped plate to see where the light round loses out.',
  },
  'kwk43-pzgr40-43': {
    name: '8.8 cm PzGr. 40/43 APCR (KwK 43)', vehicle: 'Tiger II / Jagdpanther', year: 1944, type: 'apcr',
    cfg: { caliber: 0.088, mass: 7.3, velocity: 1130, standoff: KE },
    note: 'The rare tungsten-cored round for the long 8.8. Scarcity of tungsten, not performance, kept it out of the ready racks.',
  },
  'm82-apcbc': {
    name: '90 mm M82 APC', vehicle: 'M26 Pershing / M36', year: 1944, type: 'apcbc',
    cfg: { caliber: 0.090, mass: 10.94, velocity: 853, standoff: KE },
    note: 'The Pershing’s standard shot: close to the Tiger I’s 8.8 in mass and speed. Try it on the Tiger II and Panther presets.',
  },
  'br540': {
    name: '152 mm BR-540', vehicle: 'ISU-152', year: 1944, type: 'aphe',
    cfg: { caliber: 0.152, mass: 48.78, velocity: 600, standoff: 1.8 },
    note: 'Nearly 49 kg of capped shot with a bursting charge. Slow, but nothing else in the war hit a plate this hard, and the burst behind it does the rest.',
  },
  'pak44-pzgr43': {
    name: '12.8 cm PzGr. 43 (PaK 44 / KwK 44)', vehicle: 'Jagdtiger / Maus', year: 1944, type: 'apcbc',
    cfg: { caliber: 0.128, mass: 28.3, velocity: 920, standoff: 1.8 },
    note: 'The heaviest German anti-tank round to see service: 28 kg at 920 m/s, about two and a half times the energy of the Tiger II’s 8.8 cm. Try it on the IS-2 and Pershing presets.',
  },
  'pak44-sprgr': {
    name: '12.8 cm Sprgr. HE (PaK 44 / KwK 44)', vehicle: 'Jagdtiger / Maus', year: 1944, type: 'he',
    cfg: { caliber: 0.128, mass: 28.0, velocity: 750, standoff: KE },
    note: 'The 12.8 cm high-explosive shell, about 3.7 kg of filler as drawn here. Against a thin plate it blows a hole; against a heavy tank’s front it does not, which is why the armour-piercing round existed.',
  },
  'br471': {
    name: '122 mm BR-471 APHE', vehicle: 'IS-2', year: 1944, type: 'aphe',
    cfg: { caliber: 0.122, mass: 25.0, velocity: 795, capFrac: 0, fillFrac: 0.24, noseFrac: 0.4, standoff: 1.8 },
    note: '25 kg of sharp-nosed, uncapped shell. Its virtue is momentum rather than velocity: it defeats armour by breaking it up as much as by piercing it. The blunt BR-471B replaced it.',
  },

  // -------------------------------------------------------- Cold War, 1950-79
  'br412d': {
    name: '100 mm BR-412D APCBC', vehicle: 'T-54 / T-55', year: 1953, type: 'apcbc',
    cfg: { caliber: 0.100, mass: 15.88, velocity: 895, standoff: 1.6 },
    note: 'The standard Soviet full-calibre AP round of the 1950s and 60s.',
  },
  'l28-apds': {
    name: '105 mm L28 APDS', vehicle: 'Centurion / M60 (L7 gun)', year: 1959, type: 'apds',
    cfg: { caliber: 0.105, coreD: 0.036, coreLd: 4.2, mass: 3.8, velocity: 1478, standoff: SAB },
    note: 'The round the L7 gun was built around, and the reason every Western tank carried that gun for twenty years.',
  },
  'l15-apds': {
    name: '120 mm L15 APDS', vehicle: 'Chieftain', year: 1966, type: 'apds',
    cfg: { caliber: 0.120, coreD: 0.038, coreLd: 4.2, mass: 6.5, velocity: 1370, core: 'wha', standoff: SAB },
    note: 'The Chieftain’s rifled-gun sabot round, the last of the big APDS designs before the long rod took over. Core dimensions are a reconstruction.',
  },
  '3bk12-heat': {
    name: '125 mm 3BK12 HEAT-FS', vehicle: 'T-64A / T-72', year: 1968, type: 'heat',
    cfg: { caliber: 0.125, mass: 19.0, velocity: 905, standoff: 0.9 },
    note: 'The early smoothbore 125 mm shaped charge. Heavier and slower than a Western HEAT round; the jet does not care. Try it on the T-72 and T-90A presets, with and without the cassette.',
  },
  '3bm6': {
    name: '115 mm 3BM6 APFSDS', vehicle: 'T-62', year: 1962, type: 'apfsds',
    cfg: { caliber: 0.115, rodD: 0.030, rodLd: 12, mass: 5.5, velocity: 1615, core: 'apsteel', standoff: SAB },
    note: 'The first service fin-stabilised long rod. Steel, short and stubby by modern standards, but it started the line every rod since belongs to.',
  },
  'm456-heat': {
    name: '105 mm M456 HEAT-T', vehicle: 'M60 / Centurion', year: 1962, type: 'heat',
    cfg: { caliber: 0.105, mass: 10.5, velocity: 1173, standoff: 0.8 },
    note: 'Chemical energy, so its penetration barely depends on impact velocity. The counter is spaced or reactive armour, not thicker steel.',
  },
  '3bm15': {
    name: '125 mm 3BM15 APFSDS', vehicle: 'T-72 Ural', year: 1972, type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.022, rodLd: 20, mass: 3.9, velocity: 1780, core: 'wha', standoff: SAB },
    note: 'Tungsten-cored rod with a steel body. The armour it was meant to beat is in the T-72 and Chieftain presets.',
  },
  'm735': {
    name: '105 mm M735 APFSDS', vehicle: 'M60A3 / M1 Abrams', year: 1978, type: 'apfsds',
    cfg: { caliber: 0.105, rodD: 0.024, rodLd: 15, mass: 3.7, velocity: 1501, core: 'wha', standoff: SAB },
    note: 'The first US long rod in service, and the round that made the 105 mm gun competitive again.',
  },

  // ----------------------------------------------------------- Modern, 1980-
  'm111-hetz': {
    name: '105 mm M111 Hetz', vehicle: 'Merkava / M60', year: 1979, type: 'apfsds',
    cfg: { caliber: 0.105, rodD: 0.026, rodLd: 13, mass: 3.7, velocity: 1455, core: 'wha', standoff: SAB },
    note: 'The Israeli round whose performance against T-72 glacis prompted the move to the 3BM22 and to reactive armour.',
  },
  'm833': {
    name: '105 mm M833 APFSDS (DU)', vehicle: 'M60A3 / M1', year: 1983, type: 'apfsds',
    cfg: { caliber: 0.105, rodD: 0.023, rodLd: 20, mass: 3.7, velocity: 1494, core: 'du', standoff: SAB },
    note: 'First US depleted-uranium rod. Watch the nose: DU sheds material in shear bands instead of mushrooming, so it stays sharp.',
  },
  '3bm42-mango': {
    name: '125 mm 3BM42 Mango', vehicle: 'T-72B / T-80U / T-90', year: 1986, type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.021, rodLd: 22, mass: 4.85, velocity: 1700, core: 'wha', standoff: SAB },
    note: 'Two tungsten slugs in a steel body. Designed for the era when everything it faced had reactive armour on the front.',
  },
  'm829': {
    name: '120 mm M829 APFSDS (DU)', vehicle: 'M1A1 Abrams', year: 1985, type: 'apfsds',
    cfg: { caliber: 0.120, rodD: 0.027, rodLd: 20, mass: 4.3, velocity: 1670, core: 'du', standoff: SAB },
    note: 'The first 120 mm US uranium rod, and the round the M1A1\u2019s smoothbore was adopted to fire. Shorter than the A1 that replaced it; compare the two on the same plate.',
  },
  'm830-heat': {
    name: '120 mm M830 HEAT-MP-T', vehicle: 'M1A1 Abrams', year: 1985, type: 'heat',
    cfg: { caliber: 0.120, mass: 13.5, velocity: 1140, standoff: 0.9 },
    note: 'The original 120 mm multipurpose shaped charge, heavier and slower than the M830A1 that followed it.',
  },
  '3bm32-vant': {
    name: '125 mm 3BM32 Vant', vehicle: 'T-80B / T-72A', year: 1985, type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.027, rodLd: 18, mass: 4.85, velocity: 1700, core: 'du', standoff: SAB },
    note: 'The first Soviet one-piece uranium rod. Short by Western standards: the carousel autoloader limits how long a 125 mm round can be.',
  },
  'dm33': {
    name: '120 mm DM33 APFSDS', vehicle: 'Leopard 2A4', year: 1987, type: 'apfsds',
    cfg: { caliber: 0.120, rodD: 0.025, rodLd: 20, mass: 7.3, velocity: 1650, core: 'wha', standoff: SAB },
    note: 'The Leopard 2\u2019s tungsten rod of the late Cold War, and the ancestor of DM53. Rod dimensions are a reconstruction.',
  },
  'm900': {
    name: '105 mm M900 APFSDS (DU)', vehicle: 'M60A3 / M1', year: 1989, type: 'apfsds',
    cfg: { caliber: 0.105, rodD: 0.0235, rodLd: 30, mass: 3.6, velocity: 1505, core: 'du', standoff: SAB },
    note: 'The last and longest US 105 mm rod: what the old gun could still do with a modern penetrator. Rod dimensions are a reconstruction.',
  },
  'm919': {
    name: '25 mm M919 APFSDS-T (DU)', vehicle: 'M2/M3 Bradley', year: 1990, type: 'apfsds',
    cfg: { caliber: 0.025, rodD: 0.008, rodLd: 10, mass: 0.134, velocity: 1390, core: 'du', standoff: SAB },
    note: 'An autocannon long rod: a tank round in miniature, built for infantry fighting vehicles and light armour. Try it on the ERA-under-fragment preset - it should not set the cassette off - and on thin aluminium or steel.',
  },
  'l27a1-charm3': {
    name: '120 mm L27A1 CHARM 3 (DU)', vehicle: 'Challenger 2', year: 1999, type: 'apfsds',
    cfg: { caliber: 0.120, rodD: 0.024, rodLd: 28, mass: 8.5, velocity: 1650, core: 'du', standoff: SAB },
    note: 'Fired from the rifled L30 gun with a separate propellant charge. Rod dimensions are a reconstruction.',
  },
  'm829a4': {
    name: '120 mm M829A4 APFSDS (DU)', vehicle: 'M1A2 SEPv3 Abrams', year: 2016, type: 'apfsds',
    cfg: { caliber: 0.120, rodD: 0.025, rodLd: 33, mass: 10.0, velocity: 1650, core: 'du', standoff: SAB },
    note: 'The current US rod, a development of the A3 for the newest reactive and composite armour. Its rod is not published; this one is a reconstruction at A3 proportions.',
  },
  '3bm59-svinets1': {
    name: '125 mm 3BM59 Svinets-1 (DU)', vehicle: 'T-90M / T-72B3M', year: 2016, type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.022, rodLd: 33, mass: 4.6, velocity: 1700, core: 'du', standoff: SAB },
    note: 'The uranium sibling of 3BM60. Same reconstructed rod; compare the two to see what the core material alone is worth.',
  },
  'm829a1': {
    name: '120 mm M829A1 APFSDS (DU)', vehicle: 'M1A1 Abrams', year: 1988, type: 'apfsds',
    cfg: { caliber: 0.120, rodD: 0.027, rodLd: 24, mass: 4.6, velocity: 1575, core: 'du', standoff: SAB },
    note: 'The "silver bullet". A long DU rod at high velocity is the reference threat every modern array is designed against.',
  },
  'dm53': {
    name: '120 mm DM53 APFSDS', vehicle: 'Leopard 2A6 (L55)', year: 2000, type: 'apfsds',
    cfg: { caliber: 0.120, rodD: 0.022, rodLd: 30, mass: 5.0, velocity: 1750, core: 'wha', standoff: SAB },
    note: 'Tungsten rather than uranium, and very long: it makes up in L/D and muzzle velocity what it gives away in density.',
  },
  '3bm46-svinets': {
    name: '125 mm 3BM46 Svinets', vehicle: 'T-80U / T-90A', year: 1991, type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.022, rodLd: 27, mass: 4.85, velocity: 1700, core: 'du', standoff: SAB },
    note: 'Longer rod than Mango, uranium core, sized to the full length of the autoloader carousel.',
  },
  '3bm60-svinets2': {
    name: '125 mm 3BM60 Svinets-2', vehicle: 'T-90M / T-72B3M', year: 2016, type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.022, rodLd: 33, mass: 4.6, velocity: 1700, core: 'wha', standoff: SAB },
    note: 'A tungsten rod sized to the longer autoloader of the late T-72/T-90 tanks. The rod here is a reconstruction from the published overall length, not a measured drawing.',
  },
  'm829a3': {
    name: '120 mm M829A3 APFSDS (DU)', vehicle: 'M1A2 Abrams', year: 2003, type: 'apfsds',
    cfg: { caliber: 0.120, rodD: 0.025, rodLd: 32, mass: 10.0, velocity: 1555, core: 'du', standoff: SAB },
    note: 'Heavier and longer than the A1, and specifically shaped to get through heavy reactive armour before the main array. Try it on the T-90 preset with and without the cassette.',
  },
  'm830a1-heat': {
    name: '120 mm M830A1 HEAT-MP', vehicle: 'M1A1 / M1A2 Abrams', year: 1994, type: 'heat',
    cfg: { caliber: 0.120, mass: 11.4, velocity: 1410, standoff: 0.9 },
    note: 'Multipurpose shaped charge. Against a modern frontal array it is the wrong tool, which is the point of trying it on one.',
  },

  // ------------------------------------------------------- more WW2 rounds
  '37mm-pzgr-pak36': {
    name: '3.7 cm PzGr. (PaK 36 / KwK 36)', vehicle: 'PaK 36 / Panzer III Ausf. E-G', year: 1936, type: 'aphe',
    cfg: { caliber: 0.037, mass: 0.685, velocity: 745, capFrac: 0, fillFrac: 0.22, standoff: KE },
    note: 'The "door knocker". Fine against 1939 tanks, famously useless against a T-34 or a Matilda; try it on both.',
  },
  '37mm-pzgr40': {
    name: '3.7 cm PzGr. 40 APCR (PaK 36)', vehicle: 'PaK 36', year: 1940, type: 'apcr',
    cfg: { caliber: 0.037, mass: 0.368, velocity: 1020, standoff: KE },
    note: 'Tungsten-carbide core: faster and harder-hitting at point blank than the standard shot, and scarce because tungsten was.',
  },
  '5cm-pzgr39-kwk39': {
    name: '5 cm PzGr. 39 (KwK 39)', vehicle: 'Panzer III Ausf. J-M', year: 1941, type: 'apcbc',
    cfg: { caliber: 0.05, mass: 2.06, velocity: 835, standoff: KE },
    note: 'The long 5 cm gun\'s capped shot. The Panzer III\'s best answer to the T-34, and not a very good one.',
  },
  '5cm-pzgr40-kwk39': {
    name: '5 cm PzGr. 40 APCR (KwK 39)', vehicle: 'Panzer III Ausf. J-M', year: 1941, type: 'apcr',
    cfg: { caliber: 0.05, mass: 0.925, velocity: 1180, standoff: KE },
    note: 'Light, very fast, carbide-cored: the round a Panzer III crew kept back for a T-34.',
  },
  '7.5cm-pzgr40-42': {
    name: '7.5 cm PzGr. 40/42 APCR (KwK 42)', vehicle: 'Panther', year: 1943, type: 'apcr',
    cfg: { caliber: 0.075, mass: 4.75, velocity: 1120, standoff: KE },
    note: 'The Panther gun\'s tungsten round. Faster than the 39/42 shot and markedly worse on sloped plate.',
  },
  '8.8cm-pzgr40-kwk36': {
    name: '8.8 cm PzGr. 40 APCR (KwK 36)', vehicle: 'Tiger I', year: 1942, type: 'apcr',
    cfg: { caliber: 0.088, mass: 7.3, velocity: 930, standoff: KE },
    note: 'The Tiger I\'s carbide-cored round, rarely issued. Compare it with the PzGr. 39 on a sloped plate.',
  },
  '45mm-br240': {
    name: '45 mm BR-240 APHE (20-K)', vehicle: 'T-26 / BT-7 / T-70', era: 'ww2', type: 'aphe',
    cfg: { caliber: 0.045, mass: 1.43, velocity: 760, capFrac: 0, fillFrac: 0.22, standoff: KE },
    note: 'The standard Soviet light-tank and anti-tank round of 1941.',
  },
  '45mm-br240p': {
    name: '45 mm BR-240P APCR', vehicle: 'T-70 / 45 mm anti-tank guns', era: 'ww2', type: 'apcr',
    cfg: { caliber: 0.045, mass: 0.85, velocity: 985, standoff: KE },
    note: 'The sub-calibre answer to German side armour at short range.',
  },
  '57mm-br271': {
    name: '57 mm BR-271 AP (ZiS-2)', vehicle: 'ZiS-2 / T-34-57', era: 'ww2', type: 'ap',
    cfg: { caliber: 0.057, mass: 3.14, velocity: 990, ld: 3.6, standoff: KE },
    note: 'A small, very fast shot from a long gun. On flat plate it out-penetrates the 76 mm guns; the question is what it does on a slope.',
  },
  '76mm-br350p': {
    name: '76 mm BR-350P APCR', vehicle: 'T-34 / SU-76', year: 1943, type: 'apcr',
    cfg: { caliber: 0.0762, mass: 3.02, velocity: 950, standoff: KE },
    note: 'The "coil" round: a carbide core in a light body, issued to give the 76 mm gun a chance against Tiger side armour.',
  },
  '85mm-br365p': {
    name: '85 mm BR-365P APCR', vehicle: 'T-34-85 / SU-85', year: 1944, type: 'apcr',
    cfg: { caliber: 0.085, mass: 4.99, velocity: 1050, standoff: KE },
    note: 'The 85 mm gun\'s sub-calibre round.',
  },
  '100mm-br412': {
    name: '100 mm BR-412 APHE (D-10S)', vehicle: 'SU-100', year: 1944, type: 'aphe',
    cfg: { caliber: 0.1, mass: 15.88, velocity: 895, capFrac: 0, fillFrac: 0.22, noseFrac: 0.4, standoff: 1.6 },
    note: 'Sharp-nosed APHE for the SU-100\'s naval-derived gun. Heavy, fast and uncapped: it hits hard and breaks up on hard faces.',
  },
  '122mm-of471': {
    name: '122 mm OF-471 HE (D-25T)', vehicle: 'IS-2', era: 'ww2', type: 'he',
    cfg: { caliber: 0.122, mass: 25.0, velocity: 800, filler: 'tnt', fillFrac: 0.62, standoff: 1.8 },
    note: 'The IS-2 fired HE at tanks as often as AP: 3.6 kg of TNT at the right place wrecks running gear, optics and crews even when it does not get through.',
  },
  '152mm-of540': {
    name: '152 mm OF-540 HE (ML-20S)', vehicle: 'SU-152 / ISU-152', era: 'ww2', type: 'he',
    cfg: { caliber: 0.152, mass: 43.56, velocity: 600, filler: 'tnt', fillFrac: 0.62, standoff: 1.8 },
    note: 'The "animal killer" round. Against thin armour the plate is torn open; against thick armour it is shock and spall that do the damage.',
  },
  '2pdr-apcbc': {
    name: 'QF 2-pdr APCBC', vehicle: 'Valentine / Crusader / Matilda II', era: 'ww2', type: 'apcbc',
    cfg: { caliber: 0.04, mass: 1.22, velocity: 792, standoff: KE },
    note: 'The capped late-war 2-pdr round: the same gun as the plain AP shot, and much better on face-hardened plate.',
  },
  '6pdr-apds': {
    name: 'QF 6-pdr APDS', vehicle: 'Churchill / Cromwell (6-pdr) / 6-pdr anti-tank gun', year: 1944, type: 'apds',
    cfg: { caliber: 0.057, coreD: 0.025, coreLd: 4.0, mass: 0.73, velocity: 1234, standoff: SAB },
    note: 'The first APDS round in service. Core dimensions are a reconstruction.',
  },
  '76mm-m79-ap': {
    name: '3-inch M79 AP', vehicle: 'M10 tank destroyer', year: 1942, type: 'ap',
    cfg: { caliber: 0.0762, mass: 6.8, velocity: 792, ld: 3.6, standoff: KE },
    note: 'Uncapped solid shot from the M10\'s 3-inch gun.',
  },
  '90mm-m77-ap': {
    name: '90 mm M77 AP', vehicle: 'M36 / M26 Pershing', year: 1944, type: 'ap',
    cfg: { caliber: 0.09, mass: 10.9, velocity: 822, ld: 3.5, standoff: KE },
    note: 'Uncapped 90 mm shot, issued alongside the M82 capped round.',
  },
  '47mm-type1-ap': {
    name: '47 mm Type 1 APHE', vehicle: 'Type 97 Shinhoto Chi-Ha / Type 1 Chi-He', era: 'ww2', type: 'aphe',
    cfg: { caliber: 0.047, mass: 1.53, velocity: 823, capFrac: 0, fillFrac: 0.2, standoff: KE },
    note: 'Japan\'s standard tank and anti-tank round from 1942: enough for a Stuart, not for a Sherman from the front.',
  },

  // ---------------------------------------------------- more Cold War rounds
  '20pdr-apds': {
    name: '84 mm 20-pdr APDS', vehicle: 'Centurion Mk 3', era: 'coldwar', type: 'apds',
    cfg: { caliber: 0.084, coreD: 0.034, coreLd: 4.2, mass: 2.6, velocity: 1465, standoff: SAB },
    note: 'The Centurion\'s round before the L7. Core dimensions are a reconstruction.',
  },
  '100mm-3bm8': {
    name: '100 mm 3BM8 APDS', vehicle: 'T-54 / T-55 (D-10T)', era: 'coldwar', type: 'apds',
    cfg: { caliber: 0.1, coreD: 0.036, coreLd: 4.4, mass: 3.8, velocity: 1415, standoff: SAB },
    note: 'The T-55\'s first sub-calibre round. Core dimensions are a reconstruction.',
  },
  '125mm-3bm9': {
    name: '125 mm 3BM9 APFSDS (steel)', vehicle: 'T-64A', era: 'coldwar', type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.04, rodLd: 11, mass: 5.67, velocity: 1800, core: 'maraging', standoff: SAB },
    note: 'An all-steel rod: short and fat by later standards. Compare it with a tungsten or uranium rod of the same length. Rod dimensions are a reconstruction.',
  },
  '105mm-m392a2': {
    name: '105 mm M392A2 APDS', vehicle: 'M60 / M48A5 (M68 gun)', era: 'coldwar', type: 'apds',
    cfg: { caliber: 0.105, coreD: 0.037, coreLd: 4.3, mass: 3.9, velocity: 1478, standoff: SAB },
    note: 'The American-made counterpart of the L52. Core dimensions are a reconstruction.',
  },
  '90mm-m431-heat': {
    name: '90 mm M431 HEAT', vehicle: 'M48 Patton', era: 'coldwar', type: 'heat',
    cfg: { caliber: 0.09, mass: 7.3, velocity: 853, standoff: 0.75 },
    note: 'Spin-stabilised HEAT for the M48\'s 90 mm gun. Spin costs a shaped charge some of its jet, which the model does not represent.',
  },

  // ------------------------------------------------------ more modern rounds
  '105mm-m774': {
    name: '105 mm M774 APFSDS (DU)', vehicle: 'M60A3 / M1 (M68)', year: 1980, type: 'apfsds',
    cfg: { caliber: 0.105, rodD: 0.026, rodLd: 14, mass: 3.4, velocity: 1508, core: 'du', standoff: SAB },
    note: 'The first American uranium rod for the 105 mm gun. Rod dimensions are a reconstruction.',
  },
  '120mm-m829a2': {
    name: '120 mm M829A2 APFSDS (DU)', vehicle: 'M1A1 / M1A2 Abrams', year: 1994, type: 'apfsds',
    cfg: { caliber: 0.12, rodD: 0.025, rodLd: 27, mass: 4.7, velocity: 1680, core: 'du', standoff: SAB },
    note: 'A1 rod, lighter composite sabot, more velocity. Rod dimensions are a reconstruction.',
  },
  '120mm-dm63': {
    name: '120 mm DM63 APFSDS', vehicle: 'Leopard 2A6 / 2A7 (L55)', year: 2005, type: 'apfsds',
    cfg: { caliber: 0.12, rodD: 0.022, rodLd: 30, mass: 5.0, velocity: 1720, core: 'wha', standoff: SAB },
    note: 'DM53\'s penetrator with a propellant whose performance barely changes with temperature. Rod dimensions are a reconstruction.',
  },
  '120mm-ofl-f1': {
    name: '120 mm OFL 120 F1 APFSDS', vehicle: 'Leclerc', year: 1992, type: 'apfsds',
    cfg: { caliber: 0.12, rodD: 0.024, rodLd: 25, mass: 6.2, velocity: 1790, core: 'wha', standoff: SAB },
    note: 'The French tungsten rod. Rod dimensions are a reconstruction.',
  },
  '120mm-l23a1': {
    name: '120 mm L23A1 APFSDS (rifled)', vehicle: 'Chieftain / Challenger 1 (L11)', year: 1985, type: 'apfsds',
    cfg: { caliber: 0.12, rodD: 0.028, rodLd: 15, mass: 7.3, velocity: 1534, core: 'wha', standoff: SAB },
    note: 'A fin-stabilised rod fired from a rifled gun through a slipping driving band. Rod dimensions are a reconstruction.',
  },
  '125mm-3bm22': {
    name: '125 mm 3BM22 Zakolka', vehicle: 'T-64B / T-72A / T-80', year: 1976, type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.036, rodLd: 13, mass: 4.8, velocity: 1760, core: 'steel300m', standoff: SAB },
    note: 'A steel rod with a small tungsten-carbide nose insert; modelled here as the steel body alone. Rod dimensions are a reconstruction.',
  },
  '30mm-pgu14': {
    name: '30 mm PGU-14/B API (DU)', vehicle: 'A-10 (GAU-8)', year: 1977, type: 'apcr',
    cfg: { caliber: 0.03, mass: 0.425, velocity: 1013, core: 'du', body: 'al7075', coreFrac: 0.52, standoff: KE },
    note: 'A uranium core in a light alloy body, the same layout as WW2 APCR. Against the top and rear of a tank, not the front.',
  },
  '25mm-m791': {
    name: '25 mm M791 APDS-T', vehicle: 'M2 Bradley (M242)', year: 1981, type: 'apds',
    cfg: { caliber: 0.025, coreD: 0.0125, coreLd: 4.6, mass: 0.095, velocity: 1345, core: 'wha', standoff: SAB },
    note: 'Light-armour piercing round of the Bradley. Core dimensions are a reconstruction.',
  },
  '30mm-3ubr8': {
    name: '30 mm 3UBR8 APDS', vehicle: 'BMP-2 / BMD-2 (2A42)', era: 'modern', type: 'apds',
    cfg: { caliber: 0.03, coreD: 0.0135, coreLd: 4.4, mass: 0.11, velocity: 1120, core: 'wc', standoff: SAB },
    note: 'Sub-calibre round of the 2A42 cannon. Core dimensions are a reconstruction.',
  },

  // ---------------------------------------------- experimental, never in service
  // NOTIONAL. These guns were built and fired, but their ammunition was never
  // issued and its dimensions were not published. The rods below are scaled
  // from the bore and from public statements about the programmes; they are
  // illustrations of what a bigger gun buys, not data.
  '140mm-ftma': {
    name: '140 mm APFSDS (notional)', vehicle: 'Future Tank Main Armament trials, 1990s', group: 'experimental', type: 'apfsds',
    cfg: { caliber: 0.14, rodD: 0.03, rodLd: 32, mass: 11.0, velocity: 1750, core: 'wha', standoff: 2.8 },
    note: 'The four-nation 140 mm programme was cancelled when the Cold War ended. A rod of roughly a metre - longer than any 120 mm cartridge can hold.',
  },
  '140mm-ftma-du': {
    name: '140 mm APFSDS, uranium (notional)', vehicle: 'XM291 ATACS test gun', group: 'experimental', type: 'apfsds',
    cfg: { caliber: 0.14, rodD: 0.03, rodLd: 32, mass: 11.0, velocity: 1700, core: 'du', standoff: 2.8 },
    note: 'The same notional rod in depleted uranium, as the American 140 mm work would have used.',
  },
  '130mm-rh130': {
    name: '130 mm APFSDS (notional)', vehicle: 'Rheinmetall 130 mm Future Gun System', group: 'experimental', type: 'apfsds',
    cfg: { caliber: 0.13, rodD: 0.026, rodLd: 34, mass: 9.0, velocity: 1800, core: 'wha', standoff: 2.8 },
    note: 'A demonstrator gun shown from 2016 onwards; its ammunition has not been described in detail.',
  },
  '152mm-2a83': {
    name: '152 mm 2A83 APFSDS (notional)', vehicle: 'Object 195 (T-95) prototype', group: 'experimental', type: 'apfsds',
    cfg: { caliber: 0.152, rodD: 0.032, rodLd: 28, mass: 12.0, velocity: 1980, core: 'du', standoff: 2.8 },
    note: 'The Soviet-then-Russian answer to the 140 mm programmes. Velocity is the publicly claimed figure; the rod is illustrative.',
  },
  '125mm-3bm69': {
    name: '125 mm 3BM69 Vacuum-1 (notional)', vehicle: 'T-14 Armata (2A82-1M)', group: 'experimental', type: 'apfsds',
    cfg: { caliber: 0.125, rodD: 0.0245, rodLd: 37, mass: 7.0, velocity: 1800, core: 'du', standoff: SAB },
    note: 'A very long uranium rod for the 2A82-1M\'s longer cartridge. The rod length follows the public descriptions; the rest is illustrative.',
  },
  '120mm-etc': {
    name: '120 mm electrothermal-chemical gun APFSDS (notional)', vehicle: 'ETC gun research, 1990s-2000s', group: 'experimental', type: 'apfsds',
    cfg: { caliber: 0.12, rodD: 0.022, rodLd: 32, mass: 5.0, velocity: 2100, core: 'wha', standoff: SAB },
    note: 'A plasma-assisted propellant ignition pushes the same rod past 2 km/s. Above that speed even a tungsten rod erodes almost hydrodynamically - see how much of the extra speed turns into depth.',
  },
  '105mm-apheds': {
    name: '105 mm APHEDS (notional)', vehicle: 'concept round', group: 'experimental', type: 'apheds',
    cfg: { caliber: 0.105, coreD: 0.06, coreLd: 4.2, mass: 4.6, velocity: 1250, standoff: SAB },
    note: 'A sub-calibre APHE shell in a discarding sabot. Faster than a full-calibre APHE shell from the same gun, with a smaller charge.',
  },
  '120mm-apheds': {
    name: '120 mm APHEDS (notional)', vehicle: 'concept round', group: 'experimental', type: 'apheds',
    cfg: { caliber: 0.12, coreD: 0.07, coreLd: 4.2, mass: 7.4, velocity: 1300, standoff: SAB },
    note: 'The same idea scaled to a 120 mm bore.',
  },

  // ----------------------------------------------------------------- naval
  // Battleship and cruiser shells. Fuze delays are the real ones and are long:
  // a shell that gets through bursts metres behind the plate, outside the
  // resolved region, and the log says where. The stand-off clears the shell's
  // own length (a 16-inch shell is 1.8 m long).
  '46cm-type91': {
    name: '46 cm Type 91 AP', vehicle: 'Yamato class', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.46, mass: 1460, velocity: 780, ld: 4.2, fillFrac: 0.42, filler: 'tnt', fuzeDelay: 0.4, standoff: 4.0 },
    note: 'The heaviest naval shell ever fired. The cap was shaped to dive on striking water short of the target, and the 0.4 s fuze delay was set for underwater hits.',
  },
  '16in-mk8': {
    name: '16-inch/50 Mk 8 AP', vehicle: 'Iowa class', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.406, mass: 1225, velocity: 762, ld: 4.5, fillFrac: 0.32, filler: 'tnt', fuzeDelay: 0.033, standoff: 3.8 },
    note: 'The American "super-heavy" shell: 1,225 kg at 762 m/s. Fire it at the Yamato belt preset and at the Iowa\'s own.',
  },
  '16in-mk5': {
    name: '16-inch/45 Mk 5 AP', vehicle: 'Colorado / North Carolina classes', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.406, mass: 1016, velocity: 768, ld: 4.2, fillFrac: 0.34, filler: 'tnt', fuzeDelay: 0.033, standoff: 3.8 },
    note: 'The lighter 16-inch shell of the inter-war battleships.',
  },
  '15in-mk17b': {
    name: '15-inch Mk XVIIB APC', vehicle: 'Queen Elizabeth class / Hood', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.381, mass: 879, velocity: 732, ld: 4.2, fillFrac: 0.44, filler: 'tnt', fuzeDelay: 0.025, standoff: 3.6 },
    note: 'The Royal Navy\'s inter-war 15-inch shell, much improved over the brittle shells of Jutland.',
  },
  '38cm-psgr': {
    name: '38 cm Psgr. L/4.4 m. Bdz.', vehicle: 'Bismarck class', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.38, mass: 800, velocity: 820, ld: 4.4, fillFrac: 0.42, filler: 'tnt', fuzeDelay: 0.035, standoff: 3.6 },
    note: 'Lighter and faster than the British and American shells: flatter trajectory, more belt penetration at short range.',
  },
  '14in-mk7b': {
    name: '14-inch Mk VIIB APC', vehicle: 'King George V class', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.356, mass: 721, velocity: 757, ld: 4.2, fillFrac: 0.43, filler: 'tnt', fuzeDelay: 0.025, standoff: 3.4 },
    note: 'The KGV\'s shell: a smaller gun than its contemporaries, a good shell.',
  },
  '12in-mk18': {
    name: '12-inch/50 Mk 18 AP', vehicle: 'Alaska class', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.305, mass: 517, velocity: 762, ld: 4.4, fillFrac: 0.32, filler: 'tnt', fuzeDelay: 0.033, standoff: 3.0 },
    note: 'A super-heavy shell for the Alaska "large cruisers" - nearly a battleship round.',
  },
  '28cm-psgr': {
    name: '28 cm Psgr. L/4.4', vehicle: 'Scharnhorst class', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.283, mass: 330, velocity: 890, ld: 4.4, fillFrac: 0.42, filler: 'tnt', fuzeDelay: 0.035, standoff: 3.0 },
    note: 'A light, very fast shell from a small-calibre battleship gun.',
  },
  '8in-mk21': {
    name: '8-inch/55 Mk 21 AP', vehicle: 'Baltimore / Des Moines classes', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.203, mass: 152, velocity: 762, ld: 4.5, fillFrac: 0.32, filler: 'tnt', fuzeDelay: 0.02, standoff: 2.4 },
    note: 'The super-heavy heavy-cruiser shell.',
  },
  '6in-mk35': {
    name: '6-inch/47 Mk 35 AP', vehicle: 'Brooklyn / Cleveland classes', group: 'naval', type: 'aphe',
    cfg: { caliber: 0.152, mass: 59, velocity: 762, ld: 4.4, fillFrac: 0.32, filler: 'tnt', fuzeDelay: 0.02, standoff: 2.0 },
    note: 'Light-cruiser AP. Try it against a destroyer\'s hull and against a heavy cruiser\'s belt.',
  },
  '6in-mk27-sap': {
    name: '6-inch/47 Mk 27 SAP', vehicle: 'Brooklyn / Cleveland classes', group: 'naval', type: 'sapc',
    cfg: { caliber: 0.152, mass: 47.6, velocity: 812, fillFrac: 0.5, fuzeDelay: 0.01, standoff: 2.0 },
    note: 'Common (semi-AP) shell: a bigger charge in a thinner wall, for plating rather than armour.',
  },
  '16in-mk13-hc': {
    name: '16-inch/50 Mk 13 HC', vehicle: 'Iowa class', group: 'naval', type: 'he',
    cfg: { caliber: 0.406, mass: 862, velocity: 820, filler: 'tnt', fillFrac: 0.62, standoff: 3.8 },
    note: 'High-capacity shore-bombardment shell: about 70 kg of explosive.',
  },
  '5in-aac': {
    name: '5-inch/38 AAC', vehicle: 'US destroyers and secondary batteries', group: 'naval', type: 'he',
    cfg: { caliber: 0.127, mass: 25, velocity: 792, filler: 'tnt', fillFrac: 0.62, standoff: 1.8 },
    note: 'The dual-purpose shell of the US fleet. Against a destroyer\'s plating it is decisive; against armour it is noise.',
  },
};

/**
 * Picker headings. Service rounds are grouped by era, oldest first within each,
 * so the list reads as a history of the problem; experimental and naval
 * rounds have their own headings at the end.
 */
export const AMMO_GROUPS = [
  ['ww2', 'Second World War'],
  ['coldwar', 'Cold War'],
  ['modern', 'Modern'],
  ['experimental', 'Experimental and notional (never in service)'],
  ['naval', 'Naval (battleship and cruiser guns)'],
];
const GROUP_RANK = Object.fromEntries(AMMO_GROUPS.map(([k], i) => [k, i]));
const GROUP_NAME = Object.fromEntries(AMMO_GROUPS);

/** Group key of an entry: explicit group, else the era of its year, else its era tag. */
export function ammoGroupKey(key) {
  const a = AMMO[key];
  if (a.group) return a.group;
  if (a.year != null) return a.year <= 1945 ? 'ww2' : a.year < 1980 ? 'coldwar' : 'modern';
  return a.era || 'modern';
}

/** Heading for the picker. */
export function ammoGroup(key) {
  return GROUP_NAME[ammoGroupKey(key)];
}

export const AMMO_ORDER = Object.keys(AMMO).sort((a, b) =>
  GROUP_RANK[ammoGroupKey(a)] - GROUP_RANK[ammoGroupKey(b)]
  // dated entries oldest first; undated ones after them in their era
  || (AMMO[a].year ?? Infinity) - (AMMO[b].year ?? Infinity)
  // naval and experimental: biggest gun first
  || (AMMO[b].cfg.caliber ?? 0) - (AMMO[a].cfg.caliber ?? 0)
  || AMMO[a].name.localeCompare(AMMO[b].name));

/** Label for the picker: year (when known), vehicle, round. */
export function ammoLabel(key) {
  const a = AMMO[key];
  return `${a.year != null ? `${a.year}  ` : ''}${a.vehicle ? `${a.vehicle} — ` : ''}${a.name}`;
}

/** Calibre stated in a round's name, in metres (null when the name has none). */
export function nameCalibre(name) {
  let m = name.match(/(\d+(?:\.\d+)?)\s*mm\b/);
  if (m) return +m[1] / 1000;
  m = name.match(/(\d+(?:\.\d+)?)\s*cm\b/);
  if (m) return +m[1] / 100;
  m = name.match(/(\d+(?:\.\d+)?)-inch\b/);
  if (m) return +m[1] * 0.0254;
  return null;
}
