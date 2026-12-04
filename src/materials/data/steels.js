/**
 * STEELS — armour plate, naval and structural steels, penetrator steels
 *
 * Property meanings and units are documented in ../database.js; the grading
 * of the data (A / B / C) and the group taxonomy are in ../schema.js.
 * Each entry's `refs` lists what its numbers rest on.
 */
import { mat } from '../schema.js';

export const STEELS = [
  // ---------------------------------------------------------------- steel-rha
  mat({
    key: 'rha',
    name: 'RHA (rolled homogeneous armour)',
    class: 'metal', group: 'steel-rha', uses: ['armour', 'penetrator', 'cap', 'shell'], grade: 'B',
    refs: [
      'MIL-DTL-12560K class 1 (wrought RHA)',
      'Johnson & Cook (1983): 4340-type constants for rate and thermal terms',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 9.5e8, UTS: 1.2e9, epsF: 0.17, G0: 48000, BHN: 340, jcC: 0.014,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0.05, weibull: 28, compFail: false, erosionResist: 1,
    color: '#7d8798', color2: '#4b525f',
    notes: 'The reference armour. All "RHAe" figures in the report are relative to this entry. Y and UTS are class-1 plate values; thin plate is harder than this, thick plate softer. The solver works at the strain-hardened flow stress between them (see materials/derive.js).',
  }),
  mat({
    key: 'rha240',
    name: 'WWII rolled test plate (240 BHN)',
    class: 'metal', group: 'steel-rha', uses: ['armour'], grade: 'C',
    refs: [
      'US WWII rolled homogeneous test plate of ~240 BHN: the plate behind Bird & Livingston (2001) penetration tables',
      'UTS ~3.45 x BHN MPa; tough, ductile quenched-and-tempered Ni-Cr-Mo plate',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 7.0e8, UTS: 8.3e8, epsF: 0.17, G0: 48000, BHN: 240, jcC: 0.015,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0.03, weibull: 28, compFail: false, erosionResist: 0.95,
    color: '#808a99', color2: '#4d5461',
    notes: 'Softer and tougher than modern RHA: the plate the wartime penetration tables were fired against. Most rolled tank armour of the period was 240-300 BHN; modern class-1 RHA here is 340.',
  }),
  mat({
    key: 'cast',
    name: 'Cast homogeneous armour',
    class: 'metal', group: 'steel-rha', uses: ['armour', 'shell'], grade: 'C',
    refs: ['Typical cast armour steel; ~0.85-0.95 x RHA mass efficiency (open literature)'],
    rho: 7800, E: 2e11, nu: 0.29, Y: 8.8e8, UTS: 1e9, epsF: 0.13, G0: 33000, BHN: 260, jcC: 0.014,
    Tm: 1780, cp: 477, jcM: 1.03, brittle: 0.15, weibull: 14, compFail: false, erosionResist: 0.9,
    color: '#77808e', color2: '#464c58',
    notes: 'Porosity and coarse grain modelled as a low Weibull modulus: more scatter in local strength.',
  }),

  // ---------------------------------------------------------------- steel-hard
  mat({
    key: 'rhalate',
    name: 'Late-war German rolled armour (brittle)',
    class: 'metal', group: 'steel-rha', uses: ['armour'], grade: 'C',
    refs: [
      'Allied metallurgical examinations of captured 1944-45 German armour: molybdenum replaced by vanadium/chromium, high hardness, low impact toughness',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 1.0e9, UTS: 1.22e9, epsF: 0.09, G0: 15000, BHN: 330, jcC: 0.013,
    Tm: 1793, cp: 477, jcM: 1.02, brittle: 0.3, weibull: 13, compFail: false, erosionResist: 0.98,
    color: '#7f8796', color2: '#4c525e',
    notes: 'Alloy shortages from 1944 left German plate as hard as before but much less tough. Hit by a shell it could not stop, it cracked and threw spall where earlier plate dented; Allied reports describe Panther glacis plates cracking around hits. Compare with RHA at the same thickness.',
  }),
  mat({
    key: 'armox440',
    name: 'Armox 440T',
    class: 'metal', group: 'steel-hard', uses: ['armour'], grade: 'A',
    refs: [
      'SSAB Armox 440T datasheet: 420-480 HBW, Rp0.2 >= 1100 MPa, Rm 1250-1550 MPa, A5 >= 10 %',
    ],
    rho: 7850, E: 2.05e11, nu: 0.29, Y: 1.2e9, UTS: 1.4e9, epsF: 0.12, G0: 34000, BHN: 450, jcC: 0.013,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.18, weibull: 21, compFail: false, erosionResist: 1.09,
    color: '#96a0ac', color2: '#5a616e',
    notes: 'The formable, weldable grade: bendable enough to make structure from. Lowest protection of the Armox family and the easiest to build with.',
  }),
  mat({
    key: 'hha',
    name: 'High-hardness armour steel (MIL-DTL-46100, ~500 HB)',
    class: 'metal', group: 'steel-hard', uses: ['armour', 'penetrator'], grade: 'A',
    refs: [
      'Industeel MARS 500 datasheet: 477-534 HBW (typ. 500), Rp0.2 >= 1150 (typ. 1250) MPa, Rm >= 1500 (typ. 1700) MPa, A5 typ. 12 %',
      'MIL-DTL-46100 hardness band',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 1.25e9, UTS: 1.7e9, epsF: 0.12, G0: 19000, BHN: 500, jcC: 0.012,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.3, weibull: 20, compFail: false, erosionResist: 1.15,
    color: '#98a0ad', color2: '#5b6270',
    notes: 'Higher resistance to plastic flow, markedly lower ductility than RHA: prone to plugging and rear-face cracking. Industeel MARS 240 and Ramor 500 are products in the same 500 HB class and load as this entry.',
  }),
  mat({
    key: 'armox500',
    name: 'Armox 500T',
    class: 'metal', group: 'steel-hard', uses: ['armour'], grade: 'A',
    refs: [
      'SSAB Armox 500T datasheet: 480-540 HBW, Rp0.2 >= 1250 MPa, Rm 1450-1800 MPa, A5 >= 8 %',
    ],
    rho: 7850, E: 2.05e11, nu: 0.29, Y: 1.3e9, UTS: 1.62e9, epsF: 0.1, G0: 22000, BHN: 510, jcC: 0.012,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.28, weibull: 20, compFail: false, erosionResist: 1.15,
    color: '#99a3b0', color2: '#5c6371',
    notes: 'The workhorse commercial armour plate, and probably the most-tested armour steel in the open literature.',
  }),
  mat({
    key: 'armox600',
    name: 'Armox 600T',
    class: 'metal', group: 'steel-hard', uses: ['armour'], grade: 'B',
    refs: [
      'SSAB Armox 600T datasheet: 570-640 HBW (hardness verified)',
      'strengths are typical values for the 600 HB class',
    ],
    rho: 7850, E: 2.05e11, nu: 0.29, Y: 1.55e9, UTS: 2e9, epsF: 0.07, G0: 12000, BHN: 605, jcC: 0.01,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.45, weibull: 17, compFail: false, erosionResist: 1.26,
    color: '#8d97a4', color2: '#545b68',
    notes: 'The hardest plate SSAB sells. Excellent stopping power per millimetre; it cannot be bent to any useful radius and it cracks if you weld it carelessly.',
  }),
  mat({
    key: 'uhh600',
    name: 'Ultra-high-hardness armour steel (~600 HB)',
    class: 'metal', group: 'steel-hard', uses: ['armour'], grade: 'C',
    refs: [
      'Ultra-high-hardness class, cf. Armox 600T (570-640 HBW) and Industeel MARS 300 (620 HB)',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 1.92e9, UTS: 2.25e9, epsF: 0.055, G0: 11000, BHN: 600,
    jcC: 0.01, Tm: 1793, cp: 477, jcM: 1, brittle: 0.48, weibull: 16, compFail: false,
    erosionResist: 1.26, color: '#8c94a1', color2: '#515865',
    notes: 'About as hard as a steel plate usefully gets. Excellent at shattering small-calibre AP, brittle enough that a heavy hit can crack it through.',
  }),

  // ---------------------------------------------------------------- steel-graded
  mat({
    key: 'fha',
    name: 'Face-hardened armour (graded)',
    class: 'metal', group: 'steel-graded', uses: ['armour'], grade: 'C',
    refs: [
      'Krupp-type cemented plate, carburised case ~30-40 % of thickness (historical literature)',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 1.35e9, UTS: 1.6e9, epsF: 0.11, G0: 26000, BHN: 430, jcC: 0.013,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.35, weibull: 18, compFail: false, erosionResist: 1.1,
    gradient: {
      Y: [[0,1.55],[0.35,1.25],[1,0.72]],
      epsF: [[0,0.45],[0.35,0.8],[1,1.6]],
      brittle: [[0,2.2],[0.35,1.2],[1,0.25]],
    },
    color: '#a6adba', color2: '#5f6673',
    notes: 'Hard brittle case over a tough back. Shatters uncapped projectiles; the soft back resists the resulting plug.',
  }),
  mat({
    key: 'dhs',
    name: 'Dual-hardness steel (DHS)',
    class: 'metal', group: 'steel-graded', uses: ['armour'], grade: 'C',
    refs: ['Roll-bonded hard-face / tough-back laminate, cf. MIL-DTL-46099'],
    rho: 7850, E: 2.08e11, nu: 0.29, Y: 1.7e9, UTS: 2e9, epsF: 0.075, G0: 14000, BHN: 600, jcC: 0.011,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.4, weibull: 18, compFail: false, erosionResist: 1.24,
    gradient: {
      Y: [[0,1],[0.45,1],[0.55,0.72],[1,0.7]],
      UTS: [[0,1],[0.45,1],[0.55,0.76],[1,0.74]],
      epsF: [[0,1],[0.45,1],[0.55,1.9],[1,2]],
      G0: [[0,1],[0.45,1],[0.55,2.6],[1,2.8]],
      brittle: [[0,1],[0.45,1],[0.55,0.4],[1,0.35]],
    },
    color: '#9ba3b0', color2: '#565d6a',
    notes: 'Two steels roll-bonded into one plate: a ~600 BHN face to break the projectile and a tougher, softer back to catch what is left without cracking. The gradient is applied through the thickness, so the struck face and the rear face genuinely respond differently.',
  }),

  // ------------------------------------------------------------ steel-warship
  // Battleship and cruiser armour of 1910-1945. These plates are far thicker
  // than tank armour (150-650 mm) and were made to a different balance: a
  // naval plate has to survive many hits without cracking through, so the
  // homogeneous grades are softer and much tougher than tank RHA, and the
  // face-hardened grades put a very hard, thin face on a soft, tough back.
  // The figures are class-representative (grade C): naval acceptance data
  // was quoted as ballistic limits against a reference shell, not as the
  // tensile properties a continuum model wants, and individual makers and
  // years varied widely. Relative quality follows the open-literature
  // comparisons (N. Okun, "Table of armour types", navweaps.com), which put
  // the 1930s-40s cemented grades within +-15 % of each other and the
  // Japanese Vickers grades somewhat below.
  mat({
    key: 'kca',
    name: 'Krupp cemented / Class A face-hardened naval armour',
    class: 'metal', group: 'steel-warship', uses: ['armour'], grade: 'C',
    refs: [
      'Krupp cemented (KC) and US Class A practice: carburised face ~650 BHN, chilled layer to ~30-40 % of thickness, back ~220-240 BHN',
      'N. Okun, Table of armour types (navweaps.com), quality ratings relative to US Class A',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 1.15e9, UTS: 1.4e9, epsF: 0.1, G0: 30000, BHN: 430, jcC: 0.013,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.32, weibull: 18, compFail: false, erosionResist: 1.1,
    gradient: {
      Y: [[0, 1.6], [0.3, 1.25], [0.4, 0.6], [1, 0.52]],
      UTS: [[0, 1.5], [0.3, 1.2], [0.4, 0.62], [1, 0.58]],
      epsF: [[0, 0.35], [0.3, 0.7], [0.4, 2.0], [1, 2.4]],
      G0: [[0, 0.5], [0.3, 0.8], [0.4, 2.2], [1, 2.6]],
      brittle: [[0, 2.4], [0.3, 1.3], [0.4, 0.15], [1, 0.1]],
    },
    color: '#9da5b2', color2: '#59606c',
    notes: 'The battleship belt and turret-face plate of both world wars: Krupp cemented (KC, KC n/A), Class A in US service. A carburised, chilled face breaks up or decaps an attacking shell; the thick soft back absorbs what gets through without cracking. Against a shell much smaller than the plate is thick the face does most of the work; against a shell that overmatches the plate the face cracks and the back is pushed out as a plug.',
  }),
  mat({
    key: 'vh',
    name: 'Vickers hardened (VH) face-hardened naval armour',
    class: 'metal', group: 'steel-warship', uses: ['armour'], grade: 'C',
    refs: [
      'Japanese VH plate (Yamato class belt and turret faces): face-hardened without carburising, deep hard face',
      'N. Okun, Table of armour types (navweaps.com): VH rated below contemporary KC and Class A, with brittle failure in thick plates',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 1.1e9, UTS: 1.32e9, epsF: 0.085, G0: 21000, BHN: 420, jcC: 0.013,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.38, weibull: 14, compFail: false, erosionResist: 1.06,
    gradient: {
      Y: [[0, 1.45], [0.25, 1.2], [0.35, 0.6], [1, 0.55]],
      UTS: [[0, 1.4], [0.25, 1.18], [0.35, 0.66], [1, 0.62]],
      epsF: [[0, 0.4], [0.3, 0.75], [0.4, 1.7], [1, 1.9]],
      G0: [[0, 0.6], [0.3, 0.8], [0.4, 1.8], [1, 2.0]],
      brittle: [[0, 2.2], [0.35, 1.2], [0.45, 0.35], [1, 0.3]],
    },
    color: '#98a0ad', color2: '#575e6a',
    notes: 'The 410 mm belt and 650 mm turret faces of the Yamato class. A deep-hardened face without the carburised skin of Krupp plate; very thick VH plates were prone to through-cracking, and the low Weibull modulus here gives them more scatter than cemented plate.',
  }),
  mat({
    key: 'sts',
    name: 'Special Treatment Steel (STS) / Class B naval armour',
    class: 'metal', group: 'steel-warship', uses: ['armour'], grade: 'C',
    refs: [
      'US Navy STS and Class B: homogeneous Ni-Cr-Mo armour, ~220-250 BHN, high elongation',
      'N. Okun, Table of armour types (navweaps.com)',
    ],
    rho: 7850, E: 2.07e11, nu: 0.29, Y: 6.4e8, UTS: 8.4e8, epsF: 0.24, G0: 95000, BHN: 240, jcC: 0.014,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0, weibull: 26, compFail: false, erosionResist: 0.88,
    color: '#7f8896', color2: '#4c535f',
    notes: 'Homogeneous naval armour: armour decks, turret tops and backing plates, and the structural splinter protection of US warships. Softer than tank RHA and far tougher - it dishes and tears rather than cracking - which is what a deck that must stay watertight after a hit needs.',
  }),
  mat({
    key: 'wotan',
    name: 'Wotan hart (Wh) homogeneous naval armour',
    class: 'metal', group: 'steel-warship', uses: ['armour'], grade: 'C',
    refs: [
      'Krupp Wotan hart: homogeneous Ni-Cr-Mo armour, UTS ~85-95 kg/mm2, elongation ~20 %',
      'N. Okun, Table of armour types (navweaps.com)',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 7.0e8, UTS: 9.0e8, epsF: 0.2, G0: 80000, BHN: 260, jcC: 0.014,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0, weibull: 26, compFail: false, erosionResist: 0.92,
    color: '#7e8795', color2: '#4b525e',
    notes: 'The German homogeneous armour of the Bismarck and Scharnhorst classes: armour decks, the sloped turtleback behind the belt, and turret roofs. A little harder than US Class B.',
  }),
  mat({
    key: 'nvnc',
    name: 'New Vickers non-cemented (NVNC / MNC) naval armour',
    class: 'metal', group: 'steel-warship', uses: ['armour'], grade: 'C',
    refs: [
      'Japanese homogeneous naval armour (NVNC, later MNC Cu-alloyed), Class B equivalent',
      'N. Okun, Table of armour types (navweaps.com)',
    ],
    rho: 7850, E: 2.07e11, nu: 0.29, Y: 6.2e8, UTS: 8.2e8, epsF: 0.21, G0: 80000, BHN: 235, jcC: 0.014,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0.03, weibull: 24, compFail: false, erosionResist: 0.87,
    color: '#7d8694', color2: '#4a515d',
    notes: 'Japanese homogeneous armour for decks, barbettes and lower belts; MNC was the copper-alloyed wartime variant. Broadly comparable with US Class B.',
  }),
  mat({
    key: 'ducol',
    name: 'High-tensile construction steel (Ducol / HTS)',
    class: 'metal', group: 'steel-warship', uses: ['armour'], grade: 'C',
    refs: [
      'Ducol (D-quality) and US high-tensile steel (HTS) of the 1930s-40s: Y ~350-420 MPa, UTS ~600-650 MPa',
    ],
    rho: 7850, E: 2.07e11, nu: 0.29, Y: 3.9e8, UTS: 6.2e8, epsF: 0.26, G0: 110000, BHN: 180, jcC: 0.016,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0, weibull: 26, compFail: false, erosionResist: 0.75,
    color: '#7a828f', color2: '#484f5a',
    notes: 'Hull and bulkhead plating of cruisers and destroyers, and the "splinter protection" of lightly built ships. Structural steel, not armour: it keeps out blast and small fragments and little else.',
  }),

  // ---------------------------------------------------------------- steel-naval
  mat({
    key: 'mild',
    name: 'Mild steel (AISI 1020, normalised)',
    class: 'metal', group: 'steel-naval',
    uses: ['armour', 'penetrator', 'cap', 'body', 'shell', 'sabot', 'liner'], grade: 'B',
    refs: ['ASM Handbook vol. 1: AISI 1020 normalised, Y 345 MPa, UTS 440 MPa, A 36 %'],
    rho: 7850, E: 2e11, nu: 0.3, Y: 3.45e8, UTS: 4.4e8, epsF: 0.36, G0: 98000, BHN: 131, jcC: 0.022,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0, weibull: 30, compFail: false, erosionResist: 0.55,
    // CALIBRATION, not a property. The soft-metal compression (TUNE.softMetalExp)
    // was fitted when mild steel was stored at Y 0.26 / UTS 0.42 GPa with the
    // solver working at Y. The library audit then corrected it to the honest
    // Y 0.345 / UTS 0.44 and moved the solver to Y + 0.4 (UTS - Y), but the
    // calibration was not re-run: mild steel's effective plate strength rose
    // to 1.03 GPa (66 % of RHA's) while keeping twice RHA's failure strain, and
    // it came out AS GOOD AS RHA - ME 1.01 against a published band of
    // 0.65-0.95 (tools/validate-materials.mjs), and better than RHA once
    // overmatched. Bisected: 0.65 gives ME 0.80, the centre of the band; 0.75
    // gives 0.86. Cast steel and aluminium sit inside their bands at the shared
    // setting, so this is corrected here rather than in the shared exponent.
    plateScale: 0.65,
    color: '#6c757f', color2: '#3f454d',
    notes: 'Structural, not armour. Deforms and petals rather than plugs.',
  }),
  mat({
    key: 'hy80',
    name: 'HY-80 naval steel',
    class: 'metal', group: 'steel-naval', uses: ['armour'], grade: 'B',
    refs: [
      'MIL-S-16216 HY-80: Y >= 80 ksi (552 MPa)',
      'density 7.75 g/cm3, E 207 GPa, nu 0.30 (open literature)',
    ],
    rho: 7750, E: 2.07e11, nu: 0.3, Y: 6e8, UTS: 7.2e8, epsF: 0.2, G0: 109000, BHN: 235, jcC: 0.014,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0, weibull: 26, erosionResist: 0.8, color: '#7c8592',
    color2: '#4a515c',
    notes: 'The US Navy hull and submarine steel. Soft and extremely tough: it stretches and tears rather than plugging, which is why it is used where a plate has to survive a hit and stay watertight rather than stop it outright.',
  }),
  mat({
    key: 'hy100',
    name: 'HY-100 naval steel',
    class: 'metal', group: 'steel-naval', uses: ['armour'], grade: 'B',
    refs: ['MIL-S-16216 HY-100: Y >= 100 ksi (690 MPa)'],
    rho: 7750, E: 2.07e11, nu: 0.3, Y: 7.2e8, UTS: 8e8, epsF: 0.18, G0: 95000, BHN: 265, jcC: 0.014,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0.02, weibull: 26, erosionResist: 0.85, color: '#7e8794',
    color2: '#4c535e',
    notes: 'The higher-strength cousin of HY-80, used for surface-ship and submarine structure where weight matters.',
  }),
  mat({
    key: 'hy130',
    name: 'HY-130 naval steel',
    class: 'metal', group: 'steel-naval', uses: ['armour'], grade: 'B',
    refs: ['HY-130: Y >= 130 ksi (900 MPa)'],
    rho: 7850, E: 2.07e11, nu: 0.3, Y: 9.2e8, UTS: 1.03e9, epsF: 0.15, G0: 70000, BHN: 320, jcC: 0.013,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.08, weibull: 24, erosionResist: 0.95, color: '#808996',
    color2: '#4e5560',
    notes: 'The strongest of the HY family that is still weldable in thick section. Tougher than any armour steel of the same yield, softer than any of them in hardness.',
  }),
  mat({
    key: 'steel4340',
    name: 'AISI 4340 steel (tempered, ~30 HRC)',
    class: 'metal', group: 'steel-naval', uses: ['armour', 'penetrator'], grade: 'B',
    refs: [
      'Johnson & Cook (1983): 4340 steel at 30 HRC, A = 792 MPa, C = 0.014, m = 1.03, rho 7830, cp 477, Tm 1793 K',
    ],
    rho: 7830, E: 2.05e11, nu: 0.29, Y: 7.9e8, UTS: 9.5e8, epsF: 0.2, G0: 49000, BHN: 285, jcC: 0.014,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0.05, weibull: 24, erosionResist: 0.95, color: '#7f8895',
    color2: '#4d545f',
    notes: 'The steel most Johnson-Cook constants were fitted to, and a common test-plate and penetrator-body steel. Close to RHA in hardness and a little weaker.',
  }),
  mat({
    key: 'hadfield',
    name: 'Hadfield manganese steel (austenitic, 12-13 % Mn)',
    class: 'metal', group: 'steel-naval', uses: ['armour'], grade: 'C',
    refs: [
      'Water-toughened Hadfield steel: ~200-220 HB, UTS 0.35-0.9 GPa, A 18-65 % (rises with work hardening)',
    ],
    rho: 7800, E: 2e11, nu: 0.3, Y: 3.8e8, UTS: 8.5e8, epsF: 0.4, G0: 72000, BHN: 210, jcC: 0.02,
    Tm: 1700, cp: 500, jcM: 1, brittle: 0, weibull: 18, erosionResist: 0.8, color: '#757c86',
    color2: '#464b53',
    notes: 'Soft when struck gently and work-hardening to over 500 HB under impact, so it is used for track links and crusher jaws. The work hardening is NOT modelled: the entry behaves as the soft starting state.',
  }),
  mat({
    key: 'ss304',
    name: 'Austenitic stainless steel (304)',
    class: 'metal', group: 'steel-naval', uses: ['armour'], grade: 'B',
    refs: ['ASM Handbook vol. 1: 304 annealed, Y 215, UTS 505 MPa, A 70 %'],
    rho: 8000, E: 1.93e11, nu: 0.29, Y: 2.15e8, UTS: 5.05e8, epsF: 0.5, G0: 207000, BHN: 123,
    jcC: 0.02, Tm: 1673, cp: 500, jcM: 1, brittle: 0, weibull: 30, erosionResist: 0.6,
    color: '#a9afb6', color2: '#686e75',
    notes: 'Soft, very ductile and tough. Not an armour material; it is here as the stuff exhaust shrouds, tanks and fittings are made of.',
  }),
  mat({
    key: 'ph174',
    name: '17-4 PH stainless steel',
    class: 'metal', group: 'steel-naval', uses: ['armour'], grade: 'B',
    refs: ['AMS 5643, H900 condition: Rp0.2 >= 1170 MPa, Rm >= 1310 MPa'],
    rho: 7800, E: 1.97e11, nu: 0.27, Y: 1.17e9, UTS: 1.31e9, epsF: 0.12, G0: 30000, BHN: 400,
    jcC: 0.013, Tm: 1713, cp: 460, jcM: 1, brittle: 0.2, weibull: 21, compFail: false,
    erosionResist: 1.05, color: '#a5adb6', color2: '#646b73',
    notes: 'Precipitation-hardening stainless. Strong and corrosion-resistant rather than optimised for armour; usual role is fittings and mounts inside an array.',
  }),

  // ---------------------------------------------------------------- steel-special
  mat({
    key: 'maraging',
    name: 'Maraging steel (18Ni-350)',
    class: 'metal', group: 'steel-special', uses: ['armour'], grade: 'B',
    refs: [
      '18Ni(350) maraging grade, aged: UTS ~2.4 GPa at ~6-7 % elongation (ASM Handbook vol. 1)',
    ],
    rho: 8080, E: 1.9e11, nu: 0.3, Y: 2.35e9, UTS: 2.45e9, epsF: 0.06, G0: 22000, BHN: 600, jcC: 0.01,
    Tm: 1685, cp: 420, jcM: 0.9, brittle: 0.35, weibull: 22, compFail: false, erosionResist: 1.3,
    color: '#a6a2ad', color2: '#5f5c66',
    notes: 'Roughly twice the yield of RHA at a similar density, bought with ductility. Resists penetration well and cracks readily; a poor choice where spall behind the plate matters.',
  }),
  mat({
    key: 'steel300m',
    name: '300M ultra-high-strength steel',
    class: 'metal', group: 'steel-special', uses: ['armour', 'penetrator'], grade: 'B',
    refs: ['AMS 6417, tempered at ~300 C: Y ~1.6, UTS ~1.97 GPa, A ~10 %, ~53 HRC'],
    rho: 7830, E: 2e11, nu: 0.29, Y: 1.6e9, UTS: 1.97e9, epsF: 0.1, G0: 21000, BHN: 520, jcC: 0.011,
    Tm: 1793, cp: 477, jcM: 1, brittle: 0.3, weibull: 20, erosionResist: 1.2, color: '#939ba7',
    color2: '#555c68',
    notes: 'Landing-gear and penetrator-body steel: about as strong as steel gets while keeping some toughness. Harder than most armour plate.',
  }),
  mat({
    key: 'apsteel',
    name: 'Hardened AP core steel',
    class: 'metal', group: 'steel-special', uses: ['penetrator'], grade: 'C',
    refs: [
      'AP shot steel, ~60 HRC class at the nose',
      'Differential hardening of WWII AP shot: hard nose, body tempered back to ~40-45 HRC for toughness',
    ],
    rho: 7850, E: 2.1e11, nu: 0.29, Y: 1.95e9, UTS: 2.15e9, epsF: 0.045, G0: 12000, BHN: 620,
    jcC: 0.01, Tm: 1793, cp: 477, jcM: 1, brittle: 0.55, weibull: 16, compFail: false,
    erosionResist: 1.25, color: '#9ea3a8', color2: '#5c6064',
    // DIFFERENTIALLY HARDENED, along the round (0 = nose tip, 1 = base): the
    // nose at the record's ~620 BHN, the body behind the shoulder tempered back
    // to ~400 BHN (Y ~1.2 GPa, ~11 % elongation). Shot was made this way so the
    // body would upset rather than shatter. Meshed through-hardened, an
    // uncapped shot went through 75 mm of RHA with 98 % of its mass and read
    // 1.34x de Marre (2-pdr) while capped shot, whose nose the cap protects,
    // read 0.93-1.10.
    gradient: {
      Y: [[0, 1], [0.28, 1], [0.45, 0.64], [1, 0.62]],
      UTS: [[0, 1], [0.28, 1], [0.45, 0.68], [1, 0.66]],
      epsF: [[0, 1], [0.28, 1], [0.45, 2.4], [1, 2.6]],
      G0: [[0, 1], [0.28, 1], [0.45, 3], [1, 3.2]],
      brittle: [[0, 1], [0.28, 1], [0.45, 0.45], [1, 0.4]],
      BHN: [[0, 1], [0.28, 1], [0.45, 0.67], [1, 0.65]],
    },
    notes: 'A hard nose to defeat plate on a tougher body that upsets rather than breaks. The nose is brittle enough to shatter on face-hardened armour above the shatter-gap velocity. That behaviour is emergent here, not scripted.',
  }),
  mat({
    key: 'softcap',
    name: 'Penetrating cap steel (soft)',
    class: 'metal', group: 'steel-special', uses: ['cap'], grade: 'C',
    refs: ['Soft penetrating-cap steel (APC rounds)'],
    rho: 7850, E: 2.05e11, nu: 0.29, Y: 5.5e8, UTS: 7.5e8, epsF: 0.3, G0: 90000, BHN: 200, jcC: 0.018,
    Tm: 1793, cp: 477, jcM: 1.03, brittle: 0, weibull: 28, compFail: false, erosionResist: 0.7,
    color: '#8b8577', color2: '#524e46',
    notes: 'Spreads and delays the shock reaching the hard core, which is why an APC round survives a face-hardened plate that shatters an uncapped AP round.',
  }),
  mat({
    key: 'boxsteel',
    name: 'Component casing steel',
    class: 'metal', group: 'steel-special', uses: ['casing'], grade: 'C',
    refs: ['Generic mild-steel housing stock'],
    rho: 7850, E: 2e11, nu: 0.3, Y: 3.5e8, UTS: 5e8, epsF: 0.3, G0: 90000, BHN: 150, jcC: 0.014,
    Tm: 1800, cp: 477, jcM: 1.03, brittle: 0, weibull: 28, compFail: false, erosionResist: 0.6,
    color: '#606771', color2: '#383d44',
    notes: 'Not armour. It is what a gearbox, an ammunition box or a fuel cell wall is made of, so a fragment reaching the inside of the vehicle still has something to get through.',
  }),
];
