/**
 * CALIBRATION KNOBS
 * =================
 *
 * The handful of numbers that map a continuum material onto the 2-D
 * peridynamic lattice and that are fitted rather than measured. They live in
 * one place so that tools/validate.mjs and tools/bench can move them without
 * editing solver code, and so that every departure from "use the handbook value
 * directly" is visible and explained.
 *
 * The defaults are the CALIBRATED values; see docs/MODEL.md for what each one
 * does and why it is not simply 1.
 */
export const TUNE = {
  /**
   * Strain hardening, folded into the perfectly-plastic bond. A real metal
   * flows at its 0.2 % yield only at the very start; by the 5-10 % strains of
   * penetration it is working at something between yield and ultimate. The
   * database stores the honest yield (Y) and ultimate (UTS), and the solver's
   * bond yield stretch is the flow stress
   *
   *     Y_flow = Y + hardening * (UTS - Y)
   *
   * for metals. 0.4 is the fraction of the Y-to-UTS interval reached at ~5 %
   * strain for a steel with a typical hardening exponent. Ceramics, which have
   * no tensile hardening, are not touched.
   */
  hardening: 0.4,

  /**
   * Multiplier on the failure stretch of metals. The handbook "elongation"
   * (17 % for RHA) is a uniform-plus-necking engineering strain over a 50 mm
   * gauge. The strain a small volume of metal reaches locally before it
   * separates is the TRUE FRACTURE strain, ln(1/(1-RA)), several times larger.
   * Using the elongation as the local limit makes metal tear at a fraction of
   * the strain it really survives.
   */
  failMetal: 3.0,

  /**
   * Shear/compression failure allowance, as a multiple of the tensile failure
   * stretch, applied to the ACCUMULATED PLASTIC stretch of a bond.
   */
  compDuct: 4.0,

  /**
   * Ductile-fracture suppression by pressure. In a Johnson-Cook damage law the
   * strain to failure rises as exp(-D3 * sigma*), sigma* = mean stress / flow
   * stress; under the compressive, confined flow of hole growth that is a large
   * factor, under triaxial tension it is a small one. This is the exponent
   * applied to the compressive triaxiality (0 = off).
   */
  triax: 0.0,
  triaxMax: 6.0,

  /** Extra stiffness against compressive dilatation (2-D -> 3-D confinement). */
  confinement: 1.8,

  /**
   * Obliquity closure. A sloped plate has to be cut along its line of sight, an
   * elliptical hole in three dimensions, and the surrounding plate then
   * carries the load in every direction. The 2-D slab has one cut line and a
   * single strap that can hinge, so beyond ~35 deg it offers little more than
   * its normal thickness and the shot is turned instead of being stopped
   * (measured: implied ballistic limit 0.6 x de Marre at 80 mm / 55 deg, and
   * the T-34's 76 mm round defeating a Panther glacis). The strength of a
   * sloped layer is raised by sec(slope)^obliquity to supply that missing
   * resistance; 0 turns it off.
   */
  obliquity: 0,

  /**
   * Out-of-plane participation of a sloped layer: slab depth, and so mass and
   * force capacity, scaled by sec(slope)^obliqueDepth.
   *
   * At 1.0 (sec slope) the plate pushed back so hard that rounds which should
   * bite were turned: the 8.8 cm KwK 43 shot and the 17-pdr APCBC both
   * "ricocheted" off 80 mm and 60 mm at 55 deg, the 17-pdr APDS off 80 mm at
   * 55, and the 8.8 cm KwK 36 off 50 mm at 60 - all well inside their
   * capability and all perforated by the 3-D engine. At 0.5 all five
   * perforate, while the 75/76 mm rounds, the KwK 36, the KwK 40 and the
   * 17-pdr APCBC are still defeated by 80 mm at 55 deg (a Panther glacis),
   * as they were in service. Level plates are unaffected (sec 0 = 1).
   */
  obliqueDepth: 0.5,
  /**
   * obliqueDepth for a long rod (sliceClass 'rod'). The deeper slab stands in
   * for the 3-D plate's resistance to a full-calibre shot TURNING in a sloped
   * plate; a rod at 1.5-1.8 km/s erodes along its path instead, and Lanz-
   * Odermatt's own obliquity term (the line-of-sight limit at 60 deg only
   * 1.17x the normal one) is met with the slab left at its normal depth.
   * Against Lanz-Odermatt at 60 deg, quality Low: 0.5 -> 3BM15 0.74, M829A1
   * 0.74, DM53 0.74; 0.2 -> 0.82 / 0.85 / 0.93; 0 -> 1.00 / 1.00 / 0.96.
   */
  rodObliqueDepth: 0,

  /**
   * Half-width of the zone around the shot line in which armour may move, as a
   * multiple of the penetrator diameter plus a multiple of the line-of-sight
   * thickness. Armour beyond it is held. A huge value restores the old
   * behaviour of leaving the whole corridor free.
   */
  /**
   * Effective flow strength of armour METAL in the slice, as a multiple of the
   * handbook yield. Cylindrical cavity expansion in plane strain needs less
   * pressure than the spherical expansion of a real hole (about Y*(1+ln(E/3Y))
   * against Y*(2/3)(1+ln(E/3Y)) with a larger confined constant in 3-D), and the
   * slice has no hoop stress to fight. Fitted so that bisected ballistic limits
   * against de Marre at 0 deg land inside +/-25 %.
   */
  plateYield: 1.5,

  /** Exponent compressing the dynamic strength of metals softer than RHA: Y_eff ~ Y^softMetalExp (1 = no compression). */
  softMetalExp: 0.42,

  /** Failure-stretch multiplier on the penetrating rod of APDS/APFSDS rounds; a rod that fails early mushrooms into a blob instead of eroding. */
  rodDuctility: 3.0,

  /** Flow-strength multiplier on the rod of APDS/APFSDS rounds (dynamic strength of WHA/DU at rod strain rates, and plane-strain squash). */
  rodStrength: 1.0,

  /**
   * Share of the Y-to-UTS interval a ROD's material works at (compare `hardening`, which governs plate
   * and shell metal). A long rod sheds its work-hardened nose as it erodes, and a stronger rod penetrates
   * LESS (Tate: Y_p resists the rod's own flow), so the rod calibration (rodDuctility, rodTargetYield)
   * was made at the handbook yield. 0 keeps it there.
   */
  rodHardening: 0.0,

  /** Armour flow strength a very long rod (L/D >= 30) sees, as a multiple of handbook yield; eases from plateYield at L/D = 6. */
  rodTargetYield: 0.7,
  /** Half-width, in rod diameters, of the band either side of the shot line
   *  where rodTargetYield applies; the plate beyond keeps full strength, easing
   *  back over one more band width. Measured on 3BM15: whole plate softened ->
   *  ballistic limit 688 mm (1.62x L-O), 1.5 D -> 592 mm (1.39x) with
   *  semi-infinite depth 374 -> 354 mm; narrower bands do not lower the limit
   *  further and take depth below 0.8 of L-O. */
  rodSoftBand: 1.5,

  /**
   * PLATE STRENGTH BY CLASS OF ROUND (world.js sliceClass), multiplying
   * plateYield. A plane-strain section misrepresents the flow round each nose
   * shape differently, and one plate strength left the slice 25-30 % short on
   * capped shot and 20-40 % long on HVAP, APDS and rods against the same
   * references the 3-D lattice meets without any such factor. Fitted at
   * normal impact, quality Low, against corrected de Marre (x1.15 for
   * uncapped solid shot; on the core for HVAP and carbide-cored APDS) and
   * Lanz-Odermatt for rods (MODEL.md 7c). These are calibration factors of
   * the 2-D approximation, not material properties.
   */
  classPlate: {
    capped: 0.73,       // APC / APCBC / capped APHE / SAPC
    blunt: 0.75,        // APBC
    pointed: 0.9,       // uncapped solid AP shot
    pointedShell: 1.03, // uncapped APHE (thin walls round a charge)
    apcr: 1.14,         // HVAP / APCR (carbide core in a light body)
    apds: 0.9,          // carbide-cored APDS
    rod: 1.38,          // APFSDS, and APDS with a tungsten-alloy or uranium core
    // Battleship and cruiser shells (>= 200 mm) are NOT fitted: in the slice
    // the slab of plate ahead of the shell shears out as one plug, and the
    // result barely depends on plate strength (a 15-inch shell went through
    // 700 mm at 166-185 m/s for every factor from 0.73 to 2.5, then stuck
    // 20 mm into 900 mm). The 3-D engine meets de Marre for these shells;
    // the slice warns (World.beginImpact) and is left neutral.
    naval: 1.0,
  },

  /** Multiplier on the compressive flow limit of ceramics (see plateYield). */
  ceramicYield: 1.8,

  friction: 0.15,

  freeZoneD: 1.2,
  freeZoneT: 0.5,
  /** Free plate beyond a blast footprint, in plate thicknesses (line of
   *  sight). A plate under a local load deforms over the footprint and a
   *  couple of thicknesses around it. In a 2D section the free zone is a
   *  strip clamped along two edges, which bends far more easily than the
   *  disc a real plate presents, so it is kept to that local zone: at 2.5
   *  calibres a 50 mm plate dished 225 mm under an 88 mm HE burst. */
  freeZoneBlast: 1.5,
};

/**
 * 3-D ENGINE CALIBRATION
 * ======================
 *
 * The 3-D lattice needs far fewer fitted numbers than the 2-D slice, because
 * most of the slice's knobs exist to stand in for the missing dimension:
 * out-of-plane confinement, the obliquity closures, the rod-specific plate
 * softening and the free-zone clamps all describe things a 3-D plate simply
 * does. What remains is the mapping from handbook properties to a bond that
 * is elastic-perfectly-plastic:
 */
export const TUNE3 = {
  /**
   * Failure stretch of a formed shaped-charge jet as a multiple of the liner
   * metal's own. A jet stretches to several times its length before it
   * particulates; the bulk tensile elongation of copper does not describe that.
   */
  jetDuctility: 3.0,
  /**
   * Radius, in lattice spacings, of the rod the collapsed liner is meshed as
   * (world3.js heatSlug). Not fitted: the thinnest rod the lattice resolves
   * with its full mass (at 0.75 the volume correction ran out of range and
   * added 12 % to the liner). 3-D penetration of the default 100 mm round
   * against the slice's, Low / Normal / High: 328 / 319 / 413 mm against
   * 359 / 328 / 441 mm; at the fat slug's own radius 263 / 263 / 232 mm.
   */
  jetRadius: 1.0,
  /**
   * Bond failure stretch of metal ARMOUR relative to failMetal (which still
   * sets the projectile's metals). Fitted on the 8.8 cm PzGr. 39 against the
   * corrected de Marre reference (analytics.js: K refitted at the 30 degrees
   * its two source points were measured at, 143 mm at 773 m/s), together
   * with shotDuctility. The lattice's frontal resistance and its rear-face
   * plugging both follow this one stretch, and below about 0.6 the limit FALLS
   * again (broken plate piles up in front of the shot), so the fit sits on
   * the flat top: 0.65 -> 136 mm; 0.75 -> 126; 0.5 -> 124; 1.0 -> ~120.
   */
  plateDuctility: 0.65,
  /**
   * Bond failure stretch of a full-calibre kinetic round's core or body,
   * relative to failMetal (caps and windscreens excluded: a cap that cannot
   * tear away blunts the round, as it does in life). At 1.0 the hard core
   * broke up so readily that penetration grew with speed far too slowly - the
   * KwK 43 at 1000 m/s lost half its shot in a thick block and its limit was
   * only 1.27x the KwK 36's at 773 m/s, against 1.43x in the firing tables.
   * At 2.0: 8.8 cm KwK 36 ~136 mm, KwK 43 ~185, 75 mm M61 ~90 (references
   * 143 / 205 / 92), i.e. 0.90-0.98 from 618 to 1000 m/s.
   */
  shotDuctility: 2.0,
  /**
   * Failure-stretch multiplier on metal armour struck by a HESH round.
   * failMetal was fitted on shot, where the lattice must break bonds to let
   * the penetrator through. A squash head lies on the plate and loads a disc
   * a calibre or two across, and the shear band round it is one spacing wide
   * at the spacings a phone can run: with failMetal alone the 105 mm HESH tore
   * the whole footprint out of 120 mm RHA at Low, Normal and High, and the
   * shell's body alone, with the explosive impulse switched off, still holed
   * it. 2.0 gives the plate the slice's ductility (TUNE.failMetal 3.0); the
   * outcomes then match the slice's at 60, 120 and 200 mm. Not applied to HE:
   * a burst at stand-off loads a wider patch and tears thin plate as a
   * membrane, and with this multiplier 3-D stopped breaching the 20-30 mm
   * plates the slice breaches. Fitted to the slice, not to firings.
   */
  blastDuctility: 2.0,
  /** Share of the Y-to-UTS interval the plastic bond works at (as TUNE.hardening). */
  hardening: 0.4,
  /**
   * Bond failure stretch of a metal as a multiple of its handbook elongation.
   * This is the constant that sets how much work it takes to open a hole: a
   * lattice cannot flow without breaking bonds, so the stretch at which they
   * break decides how far material is dragged before it lets go. Measured on
   * the 8.8 cm PzGr. 39 against de Marre (124 mm): 3.0 -> 79 mm (0.64),
   * 1.5 -> 125 mm (1.01), 1.0 -> 139 mm (1.12). Plate flow stress, by
   * contrast, barely matters (x0.6 moves the limit by 18 %), and shot
   * strength not at all.
   */
  failMetal: 1.5,
  /** Limit on accumulated plastic stretch, as a multiple of the tensile failure stretch. */
  compDuct: 4.0,
  /**
   * Bulk stiffness in compression relative to the bond network's own
   * K = 2E/3. A bond-based solid is locked at Poisson's ratio 1/4; a real
   * steel (nu ~ 0.29) has K = E/(3(1-2nu)) = 0.79 E, i.e. 1.19x the network
   * value. Supplied through the isotropic term so that shock impedance in
   * compression is the material's, not the lattice's.
   */
  confinement: 1.19,
  /**
   * Dynamic flow stress of armour metal as a multiple of the quasi-static
   * flow stress the database gives. With the lattice-sum yield calibration a
   * value of 1 would be "handbook strength"; the remainder is strain-rate
   * hardening at ballistic rates beyond what the Johnson-Cook term in the bond
   * supplies, and is fitted against de Marre.
   */
  plateYield: 1.0,
  /** As plateYield, for ceramics (confined compressive strength). */
  ceramicYield: 1.0,
  /** Exponent compressing the dynamic strength of metals softer than RHA (as TUNE.softMetalExp). */
  softMetalExp: 0.42,
  /** Flow-stress multiplier on projectile bodies (shot, caps, shell walls). */
  shotYield: 1.0,
  /** Flow-stress multiplier on the penetrator of APDS/APFSDS rounds. */
  rodYield: 1.0,
  /** Failure-stretch multiplier on the penetrator of APDS/APFSDS rounds. */
  rodDuctility: 1.0,
  friction: 0.15,
  /** Absorbing/clamped boundary starts this many plate thicknesses (line of sight) plus freeZoneD diameters from the shot line. */
  freeZoneD: 3.0,
  freeZoneT: 1.0,
};
