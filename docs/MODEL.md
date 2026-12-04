# Model description, assumptions and limitations

This document is the honest account of what the simulator computes, what it
approximates, and where it should not be trusted. It is written so that a
reader can decide whether a given result is meaningful before quoting it.

**Nothing in this simulator has been validated against firing trials.** The
material data are representative open-literature values for a *class* of
material, not certified lot data, and the constitutive model is a deliberately
simplified continuum model chosen to run at interactive rates in a browser.
Treat every number as the output of a transparent model, not as a measurement.

---

## 1. What is actually simulated

The core is a **bond-based peridynamic continuum solver**. It runs either on
a **three-dimensional lattice** (the default; §1a) or on a **plane-strain
cross-section** of the target and the projectile (the 2-D slice, §2). Both bodies are
discretised into nodes connected by bonds; the bonds carry an
elastic–perfectly-plastic force with rate hardening, adiabatic thermal
softening, and a failure criterion. Everything the user sees — crater growth,
material displaced around the entry, channel walls, back-face bulging, spall,
projectile erosion, ricochet, plugging — is a consequence of integrating that
system forward in time. There is no scripted outcome anywhere in the code, no
"penetration = true" branch, and no prebuilt hole geometry.

Peridynamics was chosen over a mesh-based finite element formulation because
its governing equation is an integral rather than a differential one: it does
not require spatial derivatives of displacement, so discontinuities (cracks,
fragments, free surfaces created mid-run) are admissible solutions rather than
singularities that need remeshing or element deletion.

**Primary references for the formulation**

- Silling, S.A. (2000). *Reformulation of elasticity theory for discontinuities
  and long-range forces.* J. Mech. Phys. Solids 48, 175–209.
- Silling, S.A. & Askari, E. (2005). *A meshfree method based on the
  peridynamic model of solid mechanics.* Computers & Structures 83, 1526–1535.
- Ha, Y.D. & Bobaru, F. (2010). *Studies of dynamic crack propagation and crack
  branching with peridynamics.* Int. J. Fracture 162, 229–244.
- Johnson, G.R. & Cook, W.H. (1983). *A constitutive model and data for metals
  subjected to large strains, high strain rates and high temperatures.* Proc.
  7th Int. Symp. Ballistics.

---

## 1a. Two engines: the 3-D lattice and the 2-D slice

The same constitutive model (§3) runs on two lattices. The user chooses the
solver (Setup → Run → Solver, or the quick setup) and, independently, how to
look at the result: the 2-D section view or a 3-D perspective view with an
orbit camera. Either solver can be looked at either way; a 2-D run seen in 3-D
is drawn as what it is, a single layer of nodes.

**3-D lattice (default).** A cubic lattice with a fixed 32-neighbour bond
stencil whose per-shell weights are chosen so the lattice is elastically
isotropic (C11 = 3 C12, the bond-based value). Only the half of the problem
with z > 0 is meshed: the shot line lies in the symmetry plane z = 0, bonds
that cross it act on mirror images, and every reported mass, momentum and
energy is doubled back. A shell is a body of revolution with its real mass
(no slab factors), a plug is held all round its edge, a plate bends as a
plate, and none of the slice's out-of-plane corrections (§2.3, §3.6, §3.6a)
apply. Three constants are fitted against outside references, all on bond
failure stretch: `TUNE3.failMetal` (1.5× the handbook elongation) for the
projectile's metals, `TUNE3.plateDuctility` (0.65 of that for armour) and
`TUNE3.shotDuctility` (2× for a full-calibre round's core), set against the
corrected de Marre reference on the 8.8 cm PzGr. 39 and its trend from 618 to
1000 m/s (§7c). A fourth, `TUNE3.blastDuctility`, is fitted to the slice,
not to firings (§7b). Cost goes as dx⁻⁴, so the 3-D lattice is coarser
than the slice for the same node budget: 7–14 nodes across a full-calibre
body, 4–6 across a long rod (`QUALITY3` in `sim/world3.js`).

Chemical-energy rounds use the same loading models as the slice (§5.2, §5.3)
with their geometry made three-dimensional: the casing is driven radially in
all three directions, a blast loads a disc (not a strip) of the plate and so
needs none of the slice's strip-to-disc reduction, a reactive cassette fires
column by column over the plate's area, and a shaped-charge liner is meshed
already collapsed onto its axis (a cone of lattice nodes converged onto a line
collides and scatters instead of forming a jet), as a rod one lattice spacing
in radius. None of these is calibrated against firings in 3-D; see §7b for
how the two engines compare.

**2-D slice.** A plane-strain section, finer and several times faster, with
calibrated out-of-plane factors (§2.3–§3.6a). Its obliquity treatment was
revised in December 2026 (§7b).

---

## 2. Geometry and dimensionality

### 2.1 Plane-strain cross-section

The simulation is two-dimensional: a slice through the target along the shot
line, of out-of-plane depth `h` (the "slab depth"). This is the standard
reduction for an armour-array study and it is what makes the model tractable in
real time. Its consequences are real and are listed in §7.

### 2.2 Domain of interest

Only a **corridor** around the shot line is discretised — typically 5–6
calibres wide for a kinetic round. Armour outside the corridor is drawn as
static geometry and enters the mechanics only through the corridor's lateral
boundary treatment (§4.4). This is the single largest performance decision in
the model. It is sound as long as the corridor is wide compared with the
disturbed region; the "Domain bounds" view toggle draws the corridor so the
user can check that by eye.

### 2.3 Out-of-plane mass correction

A plate is prismatic, so a slice of it carries the correct mass with no
correction. A projectile is a body of revolution, so a slice of width `2r(x)`
does not. Each projectile part therefore receives a scale factor

```
scale = (π/4) · d_part / h ,        h = (π/4) · d_penetrator
```

applied to **both** its density and its micromodulus. That choice preserves the
part's true mass *and* its true axial force per unit slab, and leaves the bar
wave speed `√(E/ρ)` unchanged. The slab depth is anchored to the penetrator so
that the object doing the work has exactly its real mass; a full-calibre
component around a sub-calibre core is then correct in mass but its
*out-of-plane* flow is still not resolved.

### 2.4 Projectile mass

The user sets a target mass. The build scales the body **length** until the
measured mass matches, so density remains a real material property rather than
a fudge factor. Mass is measured by sampling the assembly on a fine grid using
the same first-match priority rule the mesher uses, so the quoted mass is
exactly the mass that gets discretised, cavities included.

**Except for a long rod with an explicit L/D.** There the rod geometry is
authoritative and the mass is derived from it. A long rod's penetration is set
by its length, and matching a mass by stretching it silently replaced the
dimensions the user sees: catalogue masses are quoted *with* the sabot, the
match excluded it, so the sabot's share became extra rod. Measured across the
catalogue, simulated L/D was off by −34 % to +170 % (3BM6's 360 mm steel rod
was meshed 971 mm long). The UI now shows a rod's real flight mass (rod + tip +
fins), and typing a mass re-solves the L/D to reach it — flight mass is exactly
linear in rod length, so the displayed L/D is always the simulated one.

**Nor for an HE or HESH shell.** Stretching the body stretches the explosive
with it. The 105 mm HESH shell is drawn with a thin casing, so it measured
light, and matching 16.1 kg meshed it 1.08 m long (L/D 10) with 10.5 kg of
explosive — three times the real charge. The shell keeps its drawn shape and
filler; the difference goes into the casing (the base, fuze and driving band
the outline does not draw) as extra *mass only*, so the casing does not also
become stronger. The HESH default is now the projectile mass, 11.3 kg, not the
16.1 kg of a complete round, and its filler is ~3.4 kg against the ~3 kg of a
real 105 mm HESH/HEP. The HE shell's nose used to be solid steel ahead of a
rectangular cavity — 2.7 kg of it — and that, thrown into the plate at
1.6 km/s by the burst, was what punched through 50 mm plate. Its cavity now
follows the outer profile inset by a realistic wall and runs up to a nose fuze:
~1.2 kg of filler in the 88 mm default. *Filler fraction* in the UI now sets the
cavity length of HE and HESH shells; it was shown and ignored before.

**Lattice aliasing.** A body only a few lattice spacings across gets whatever
number of rows happens to fall inside its outline: a 22 mm rod on a 5 mm
lattice gets 4 rows or 5, a 12 % mass error that is fixed for one setup and
different for the next. The same rod meshed as 3.73 kg in one scenario and
4.22 kg in another, so two shots meant to differ only in their armour also
differed in the threat. Each projectile part's meshed site count is now
compared with the area it owns (supersampled with the mesher's priority rule)
and its nodes' out-of-plane scale corrected by the ratio, which scales mass and
bond stiffness together: the body carries its true mass and strength with its
wave speed unchanged. Across the ERA comparison meshes the rod now comes out at
4.0–4.17 kg every time.

### 2.5 Curved plates

A layer can be flat, **convex** (bulging toward the shooter — a cast turret
front, a mantlet) or **concave**. A curved layer is an arc band whose front
face passes through the point where the nominal shot line meets it and is
*tangent there* to the flat plate its `slope` describes; so `slope` keeps its
meaning (the face angle at the aim point) and a centred shot meets exactly
the obliquity of the equivalent flat plate. Height is arc length along the
front face, and the band is capped at ±83° of arc so it cannot fold back on
itself.

Two things follow from the geometry rather than from any rule:

- **Where it is struck matters.** When a shot is meshed, each curved layer is
  re-framed at the point the real line of fire meets it (`Scene.aimAt`): a
  shot 300 mm high on a 0.9 m-radius face meets it at asin(0.3/0.9) = 19.5°.
  Depth, perforation and bulge are measured radially through the thickness,
  and the per-layer obliquity calibration (§3.6a) reads the *local* angle. The
  report shows the face angle actually met.
- **The physics responds.** On a 2.4 m convex cast plate, 80 mm thick, an
  88 mm APCBC at 800 m/s exits at 232 m/s dead centre and 69 m/s where it
  meets the face at 30°. On a shorter plate a hit ~150 mm from the edge comes
  through *faster* than at centre — a free edge weakens a plate, which is a
  real effect, not a fault.

Flat layers are measured exactly as before: their depth function is the same
plane expression in the same arithmetic order, and every flat result in the
suite reproduces bit for bit.

**Limits.** This is a 2D section, so a curved layer is a cylindrical shell —
curved in the plane of the cut, straight out of it. A real cast turret is
doubly curved, and that second curvature is not represented. Castings also
vary in thickness and radius around the curve; a layer here holds both
constant. An ERA cassette is always flat, because its detonation throws each
plate along a single normal. A concave layer's edges reach back toward the
shooter, so give it an air gap if it would otherwise overlap the layer in
front. Run-to-run lattice noise is about ±25 m/s in exit velocity, so compare
off-centre shots with that in mind.

**Discretisation still moves a thin rod's mass.** A 22 mm rod on a ~5 mm
lattice is four or five nodes across depending on how it aliases onto the grid,
and the meshed mass of one specified 2.94 kg rod was measured at 2.45–2.88 kg
across four plate thicknesses (up to −17 %). See §7a.

---

## 3. Constitutive model

### 3.1 Elastic response

Bond micromodulus, 2-D plane-stress calibration:

```
c  = 9 E / (π h δ³)
```

with `δ` the horizon and `h` the slab depth. The 3-D counterpart
`c = 18K/(πδ⁴)` is given by Silling & Askari (2005); the 2-D reduction above is
the standard plane-stress form. Bonds crossing the horizon boundary get the
usual partial-volume correction.

### 3.2 Poisson's ratio — a hard limitation

Bond-based peridynamics is **locked to ν = 1/3 in 2-D** (ν = 1/4 in 3-D). This
is a structural property of the formulation: a central-force pairwise
interaction cannot represent an independent shear modulus. The database stores
each material's real Poisson ratio and uses it in the analytic cross-check
models and the UI, but the bond constants are calibrated at the bond-based
value. Materials whose real ν is far from 1/3 (ceramics at ~0.16–0.22, tungsten
alloys at ~0.28) therefore have a bulk-to-shear stiffness ratio that is off by
a meaningful amount. Removing this would require an ordinary state-based
formulation, which the modular layout permits (see §9).

### 3.3 Plasticity — volumetric/deviatoric split

Each bond's stretch is split into an isotropic part and a deviatoric part:

```
s_iso = ½ (θ_i + θ_j) ,     θ_i = (1 / N⁰_i) Σ_{intact bonds} s
s_dev = s - s_iso
```

Only `s_dev` can yield. **This is not a refinement, it is a requirement.** If
the whole bond stretch is capped at yield, the material also loses its bulk
modulus above the yield stress: under an impact shock of 10–20 GPa it behaves
like a pressure-limited fluid, dissipates the entire shock as spurious
"plastic work", heats itself past its melting point through the adiabatic
coupling, and disintegrates. With the split, hydrostatic compression stays
elastic and only shear flows — which is what real metals do.

`θ` is evaluated in the same step as the forces, not lagged.

Two details of this split are load-bearing, and getting either wrong turns the
model into an energy source rather than a constitutive law.

**`s_dev` is measured against the raw dilatation.** The tension cap (§3.3.1)
and the confinement factor (§3.6) both modify the isotropic *force*, and
neither may be folded into `s_iso` before `s_dev = s - s_iso` is taken. If
they are, part of a purely hydrostatic strain is relabelled as deviatoric and
then flows plastically: at 2 % uniform compression the confinement factor
alone manufactured a deviatoric stretch of six times yield, which heated and
softened material that was never being sheared.

**`θ` is normalised by the node's original bond count `N⁰_i`, not by the
number still intact.** Re-averaging over the survivors makes `θ` jump every
time a bond fails — the failing bond is by definition the most stretched of
the set, so removing it rescales the mean discontinuously and every other bond
on that node sees its isotropic force step. Integrated explicitly, those steps
are work done with no displacement. A fixed denominator also states the right
physics: a node that has lost most of its bonds is comminuted, and its ability
to carry hydrostatic stress should fall with the damage rather than persist
undiminished down to the last surviving bond.

**The force is the gradient of a potential.** Because `s_iso` is a *node*
average, bond (i,j)'s force depends on the stretch of every other bond at i
and j, and the reaction terms are not optional. The model integrates

```
U = Σ_b r₀ c [ ½ s_iso² + ½ s_e² + φ(s_iso) ]
```

with `φ' ` carrying the tension cap and the confinement factor, and takes the
force as `∂U/∂s` with `∂θ_i/∂s_b = 1/N⁰_i` carried through — giving a per-node
reaction term added to every bond. Differentiating only the direct path (the
obvious reading of the formula above) yields a force field that is not the
gradient of anything: it is path-dependent and does net work around a closed
loop. That defect contributed **+6.9 MJ of bond work on a 1.27 MJ impact** for
a blunt-capped AP round, throwing armour nodes out at four times the striking
velocity. The current force law is verified against a finite-difference
gradient of `U` (agreement to 0.1 %) and conserves kinetic energy to 1 % on
impacts that previously gained 150 %.

### 3.4 Failure — an explicit departure from textbook peridynamics

The classical criterion is the critical stretch
`s₀ = √(4πG₀ / (9Eδ))`. It is **horizon dependent**: `s₀ ∝ δ^(-1/2)`. At the
lattice spacings that run at interactive rates (δ ≈ 5–15 mm) it predicts
`s₀ ≈ 0.005` for RHA — barely above the yield stretch `Y/E`, and two orders of
magnitude below RHA's measured ~17 % failure strain. Used directly it makes
every metal behave like glass and the plate falls apart under the first stress
wave. This was observed directly during development.

The model therefore fails bonds at the material's **measured failure strain**,
which is resolution independent:

```
tension            s     ≥ ε_f
shear/compression  |s_p| ≥ 4 ε_f       (accumulated plastic stretch)
```

The brittle and ductile regimes then separate on their own, from the material
data rather than from a switch:

- a ceramic has `ε_f ≈ 0.001`, far *below* its yield stretch, so it fails
  elastically — brittle cleavage with no plastic flow;
- a steel has `ε_f ≈ 0.17`, far *above* its yield stretch, so it yields, flows,
  heats and only then tears.

`s₀` is still computed from `G₀` and reported, so the discrepancy stays
visible. If the lattice is ever refined into the sub-millimetre range, `s₀`
becomes the better criterion and should be switched back on.

Because compression is harder to fail than tension, a ceramic survives the
compressive pulse and disintegrates under the tensile release — the mechanism
that makes ceramic armour work — without any ceramic-specific code.

### 3.5 Rate and temperature

Yield stretch is modified by a Johnson–Cook form:

```
s_y = (Y/E) · (1 + C ln ε̇) · (1 - T*^m) ,    T* = (T-T₀)/(T_m-T₀)
```

`T` rises adiabatically from the plastic work done in each bond. This coupling
is what produces adiabatic shear localisation: plugging in titanium and
high-hardness steel, and the tendency of depleted uranium (low `m`) to shed
material from the nose flanks instead of mushrooming. None of that is
special-cased.

Strain hardening (`A + Bεⁿ`) is folded into the bond's yield, which is perfectly
plastic. The database stores the honest quasi-static yield `Y` and ultimate
strength `UTS`; the solver's yield stretch is built from the **flow stress**

```
Y_flow = Y + h · (UTS - Y)         h = TUNE.hardening = 0.4   (metals only)
```

the share of the yield-to-ultimate interval a steel has hardened through at the
5–10 % strains of penetration. Ceramics, which have no tensile hardening, are
used as stored. (Before this the database `Y` values were quietly inflated to
stand in for hardening, so the numbers in the Inspector were not the numbers
in the handbook.)

### 3.6 Out-of-plane confinement — a calibration factor

Opening a cavity in a plane-strain slice only requires material to flow
sideways *in the plane*. Opening the same cavity in a real plate requires
radial flow in two directions against the surrounding hoop stress, which costs
more work. Without a correction, a 2-D section systematically under-predicts
the resistance of a deep channel.

A factor (default **1.8**) multiplies the isotropic stretch **in compression
only**, so it stiffens cavity expansion without touching the tensile/spall
response. It is a calibration constant, not a derivation. It is exposed in the
Simulation panel precisely so that it is visible rather than buried.

### 3.6a Sloped plates, ductile failure and the free zone — calibration notes

All of these live in `src/materials/tuning.js`, each with its reasoning.

* **Metal failure stretch (`failMetal` = 3).** The handbook elongation (17 % for
  RHA) is a gauge-length average. The strain a small volume reaches before it
  separates is the true fracture strain, several times larger. At 1.0 the plug
  and the hole rim dissolve into loose nodes ("snapping like pasta"); at 3.0 the
  plug stays a coherent, sheared body.
* **Free zone (`freeZoneD`, `freeZoneT`).** Armour beyond ~1.2 penetrator
  diameters + 0.5 line-of-sight thicknesses from the shot line is held. Left
  free across the whole corridor the slice is a 400 mm strap that dishes,
  tears from its clamps and flaps open. Ballistic limits at normal incidence
  moved by less than 5 % when this was introduced; the plate simply stays flat.
* **Corridor end faces.** A sloped plate runs out through the front/rear faces
  of the corridor, not only the sides. Those cut ends are now clamped like the
  side walls; before, they were free and the plate swung up as a cantilever.
* **Sloped-layer depth (`obliqueDepth` = 1.4).** A 2-D slab has one cut line
  and no out-of-plane participation, so beyond ~35 deg it offered little more
  than its normal thickness. A sloped layer's slab depth (mass and force
  capacity) is scaled by sec(slope)^1.4. Measured against de Marre this moved
  implied ballistic limits at 30–60 deg from 0.56–0.89x to 0.93–1.01x, and the
  T-34's 76 mm BR-350A no longer defeats the Panther 80 mm / 55 deg glacis.
* **End of the resolved window.** The run used to close after 4 us of contact
  silence; a glancing first touch on a sloped plate tripped it with the round
  still in flight ("No penetration, depth 0"). The silence must now last for
  the round to cross three lattice spacings at its own speed.
* **Flow stress (`hardening` = 0.4).** The database holds the honest handbook
  yield `Y` and tensile strength `UTS`; the plastic bond works at
  `Y_flow = Y + 0.4 (UTS - Y)`, the share of the hardening interval a metal has
  delivered at ballistic strains. RHA (950 MPa / 1.2 GPa) flows at 1.05 GPa, the
  value the earlier calibration used, so the plate and shell calibrations carried
  over; the many materials whose `Y` was a made-up flow figure now carry their
  real strengths. Ceramics are not touched (their `Y` is already a confined
  compressive flow stress), and rods use the handbook yield (`rodHardening` = 0).
* **Plate strength (`plateYield` = 1.5, `softMetalExp` = 0.42).** Cylindrical
  cavity expansion in a plane-strain slice needs less pressure than a real hole,
  so armour metal's effective flow strength is raised 1.5x. Soft metals are
  pulled towards RHA (Y_eff ~ Y^0.42): their rate hardening is stronger, so mild
  steel's limit against AP is ~0.7 of RHA, not the 0.45 its static yield implies.
  Titanium carries `plateScale` 0.75 (adiabatic-shear plugging). Checked with
  `tools/validate-materials.mjs` (75 mm KwK 40 APCBC at 790 m/s, normal incidence, mass
  efficiency relative to RHA; bands are published ranges, not point values):
  mild 0.67, cast 0.90, HHA 1.24, 300M 1.39, UHH 1.07, FHA 1.31, HY-80 0.83,
  HY-100 0.98, 4340 0.90, Hadfield 0.80, 304 0.63, Al 5083 1.33, Al 7075 1.58,
  Al 2519 1.32, Mg AZ31B 1.78, Ti-6Al-4V 1.25, UHMWPE 2.4, GRP 0.84, aramid
  1.34, all inside their bands. Known misses: ARMOX 500 and 600 come out equal
  (both 1.07) because above ~500 HB the shell is the limit, not the plate;
  tungsten heavy alloys read 0.45-0.54 against a 0.6-1.2 band (sintered WHA is
  dense but weak and brittle, so per kilogramme it is poor armour; the band is
  generous). The 4 mm plates the validator once started from are a single
  lattice node thick at `low` quality and are not meaningful.
  De Marre ratios of the shell catalogue (`tools/validate.mjs`, tolerance
  +/-25 %): 0.82-1.20 across 17 rounds, all inside.
* **Ceramics (`ceramicYield` = 1.8, per-ceramic `plateScale`).** Ceramic-faced
  panels at equal areal density: alumina 1.55, SiC 1.74, B4C 1.73 against RHA
  (`tools/validate-ceramics.mjs`; published bands are 1.3-2.5 / 1.5-3.0 /
  1.5-3.2). SiC and B4C now come out level (they differ by 10-20 % in the references)
  and below the older figures; the ordering against alumina is right, and the bands themselves are wide.
* **Long rods.** The corridor width is capped at ten penetrator diameters of
  plate; an 850 mm plate used to give a 0.8 m corridor and a lattice only two
  nodes across the rod. The rod's failure stretch is raised (`rodDuctility` 3)
  so it flows instead of shattering, and a long rod sees less armour strength
  than a shell does (`rodTargetYield`, easing in from L/D 6 to 30) because in the
  slice a long rod upsets into a blob where in 3-D it erodes out of its channel.
  `tools/validate-rods.mjs` compares depth into thick RHA with Tate
  (R_t = 5 GPa). The spread is wide, 0.3-1.6, and small input changes move a
  round between the ends of it: a rod either keeps eroding through the plate or
  stalls, and the slice cannot reproduce radial erosion flow. The tall modern
  rods (DM53, 3BM42, 3BM46) sit at 0.3-0.6 and are low; this was already so at
  the previous commit. Carbide-cored APDS (17-pdr, L28) over-penetrate on the
  ballistic-limit test (L28: 1.0 m of RHA against 0.36 m by Tate) because the
  comminuted carbide keeps ploughing through the plate as rigid debris. Neither
  is tuned here: that needs a better erosion model, not another knob.

### 3.7 Local strength scatter

Failure strain is scaled per node by a Weibull-distributed factor whose modulus
is a material property (low for cast armour and ceramics, high for wrought
steel). This is a *modelled material property* — flaw density — evaluated from
a seeded generator so that a scenario replays bit-identically. It is not used
to decide outcomes.

---

## 4. Numerics

### 4.1 Integration

Explicit velocity-Verlet. Time step from the peridynamic stability condition
(Silling & Askari 2005, eq. 30):

```
dt < √( 2ρ_i / Σ_j (c V_j / |ξ_ij|) )
```

evaluated per node in the reference configuration, with a safety factor of
0.32, further limited by the contact stiffness. Typical resulting step:
100–200 ns.

### 4.1a Reproducibility

The number of solver sub-steps per rendered frame is chosen from measured
wall-clock time, so that a phone keeps a usable frame rate. That makes a run
depend on the machine it ran on: identical scenarios were measured ending at
2501, 2505 and 2504 µs with different surviving masses, and a comparison
between two configurations could come out either way. For anything that has to
reproduce — a regression check, a replay, a like-for-like comparison — set
`deterministic` in the simulation settings. It fixes the sub-step count and
disables the performance re-tiering, so the result depends only on the inputs.
The headless check suite sets it; the interactive app does not.

### 4.2 Contact

Two disjoint mechanisms, so no pair is ever counted twice:

1. **Broken bonds** become contact pairs. They carry no tension but still
   resist interpenetration and transmit friction — this is how channel walls,
   crater lips and comminuted ceramic keep pushing on the penetrator after the
   material has failed. Retaining broken bonds rather than deleting them is
   both cheaper and more correct.
2. **A spatial hash** handles pairs that were never reference neighbours
   (projectile against plate, fragments against anything). Pairs whose
   reference separation is inside the horizon are skipped by an O(1) test.

Contact stiffness per node is `k = E·h` — the equivalent axial spring of a node
chain at spacing Δ carrying cross-section Δ·h — and a pair uses the two in
series. A softer contact (an arbitrary penalty constant) lets the struck faces
interpenetrate by a large fraction of a lattice spacing before force builds,
and the shock never forms properly. Coulomb friction µ = 0.15 by default.

**The bond-to-contact transition must be continuous.** A bond that fails in
compression is already at a separation below the contact distance, so handing
it to the shared penalty law would apply `k_c (d_c − r)` as a step change —
measured at 200× the force the bond was carrying, worst case 358×, and
delivered to a whole row of pairs in the same step when the impactor is
blunt-nosed. Each failed pair therefore latches its own contact distance to
the separation at the moment of failure: the pair is already compacted, and
contact's job is to resist *further* approach rather than to violently undo
the compaction. Pairs that fail while still separated keep the nominal `d_c`.

The contact bound is evaluated **per node against its own stiffness**, not by
pairing the lightest node in the domain with the stiffest. A pair's contact
spring is two node springs in series, so it can never be stiffer than twice the
softer node's, and the effective mass never exceeds the lighter node's; bounding
each node by its own `m_i / 2k_i` is therefore still conservative and reduces to
`Δ/c_wave`, the same Courant condition the bond bound obeys. Worst-against-worst
was not merely pessimistic but wrong, and it was expensive: any array containing
something soft next to steel — an ERA charge, a polymer backing, a rubber
interlayer — ran at a step three times shorter than the same mesh in plain
steel, for no gain in accuracy.

### 4.3 Viscosity

A small linear Kelvin–Voigt term (≈ 1 % of critical by default) plus a
compression-only quadratic term in the von Neumann–Richtmyer spirit, scaled so
it reaches 0.6 × critical when the relative normal velocity equals the bar wave
speed. The linear term is numerical housekeeping and is deliberately kept low:
at 5 % of critical it was found to dissipate a comparable amount of energy to
the entire impact. It is exposed in the UI.

### 4.4 Boundaries

Corridor edges that cut through material the plate continues past get an
absorbing band (velocity decay ramping quadratically towards the edge) with the
outermost rows clamped. This emulates continuation into the surrounding plate
and suppresses reflection of outgoing stress waves. Corridor edges that
coincide with a real free surface are left free.

### 4.5 Energy audit

An explicit scheme with penalty contact and rate-dependent plasticity is not
exactly conservative. Rather than hide that, the solver measures

```
drift = (KE + U_elastic + W_plastic + W_fracture + W_damping
         + E_edge + E_debris) / E₀ - 1
```

every step and reports it in the Solver diagnostics panel. `E_edge` is the
kinetic energy the absorbing and clamped rows take out of the window (it goes
into the plate beyond it) and `E_debris` the kinetic energy of nodes retired
from the lattice (debris handed to the fragment transport, slow pieces put to
rest). Until December 2026 both were left off the books, so energy that had
simply left the window read as a loss and partly cancelled the scheme's own
error; the 3-D figures were also the meshed half's, half the real ones. They
are now whole-round figures.

What the drift measures now is the scheme's own error, and it is not small:

| shot | engine | drift |
|---|---|---|
| 8.8 cm PzGr. 39 through 100 mm | 3-D / slice | +39 % / +43 % |
| 125 mm 3BM15 into 400 mm | 3-D / slice | +45 % / +60 % |
| 105 mm HESH on 120 mm | 3-D | −10 % |
| two elastic blocks colliding (check) | slice | < 1 % |

A penetrating shot books 30–60 % more plastic and viscous work than the
motion it loses, and the excess grows with impact speed (the same shot into
the same plate: −50 % at 100 m/s, where almost everything leaves as elastic
waves, +30 % at 300 m/s, +43 % at 500 m/s). Elastic contact alone conserves
energy, so the excess is in the lattice's plastic and viscous response at
high strain rate, not in contact. It is one reason the model is calibrated
against firings (de Marre, Lanz–Odermatt) rather than trusted from first
principles: the calibration absorbs it. Beyond roughly ±50 % read a run as
qualitative.

### 4.6 Coast fast-forward

Crossing a standoff gap or an air gap in a spaced array is free flight. When
the smallest clearance between any moving node and any solid is comfortably
larger than the lattice spacing, and the plate is quiet and nothing is
breaking, the moving material is advanced ballistically in a single step sized
so it cannot cross that clearance. As soon as the gap closes to a few lattice
spacings, every step is resolved again.

### 4.7 Resolved window

The continuum phase used to be hard-bounded by a fixed clock after first
contact, on the reasoning that the mechanics deciding the outcome are over
within a few hundred microseconds. That reasoning is right for a full-calibre
shot against a single plate and wrong for everything deep, and measurement
showed the cap was ending **essentially every run**: a 120 mm long rod fired
at 600 mm of RHA was cut off 400 mm in, still travelling at about 1000 m/s,
and reported as "did not perforate, residual 1000 m/s".

That is not a result. It is a stopwatch expiring mid-event, and it reads
exactly like a round that never slows down.

Penetration time scales with depth — a rod eating through half a metre of
steel at a penetration velocity of order 1 km/s genuinely needs milliseconds —
so the window now closes on the physics instead:

- **progress stalls.** Progress is `armourDefeated`, which is bounded by the
  plate, so it stops growing the moment the round is through, stopped, or
  consumed. Depth is *not* used for this, because depth keeps growing as
  debris flies on. When no progress has been made for `stallTime` (80 µs) and
  the minimum window has elapsed, the event is over.
- **backstop.** A much larger absolute bound (`maxEventTimeHard`, 6 ms)
  catches pathological runs. When it fires the result is flagged
  `stats.truncated` and a WARN entry is written saying the reported depth and
  residual velocity are a **lower bound, not a final state** — rather than
  silently reporting a moving round as a stopped one.

`maxEventTime` survives as the *minimum* window, so short events still get
their full resolved period.

Runs are correspondingly longer now, which is the cost of not truncating them.
The same rod against 600 mm now resolves over 1.1–1.3 ms and perforates, with
residual velocity falling to 264–665 m/s depending on discretisation, instead
of stopping the clock at 998 m/s.

---

## 5. Projectile behaviours

### 5.1 What differs between types

Each type is a geometry + per-part materials + assembly interfaces + in-flight
behaviour. Erosion, shatter, ricochet and plugging are **not** properties of
the type; they are outcomes the solver produces. Specifically:

- **AP** — monobloc hard steel. Shatter on hard plate emerges from the core
  material's low failure strain.
- **APC** — a soft cap bonded to the core with a weak interface. It spreads the
  initial shock and confines the nose; the core consequently survives impacts
  that break uncapped shot.
- **APCBC** — adds a light windscreen. It crushes away in the first
  microseconds and contributes essentially nothing, which is visible rather
  than asserted.
- **APCR/HVAP** — dense carbide core in a light alloy sleeve, joined by a weak
  interface, so the sleeve strips off on impact.
- **APDS / APFSDS** — sabot released in flight at a set range; only the core or
  rod is meshed at the target.
- **APHE** — base fuze arms on impact setback and functions after a delay
  (§5.2).
- **HE / HESH** — casing plus explosive fill (§5.2).
- **HEAT** — shaped charge (§5.3).

### 5.1a Explosive reactive armour

A cassette is authored as one entry and meshed as **three ordinary bonded
layers** — steel front plate, insensitive explosive, steel back plate. The
plates are ordinary deformable armour and the charge is ordinary deformable
material; `sim/era.js` only decides *whether and when* the charge functions and
applies the resulting impulse. Everything that makes ERA work — the plates
sweeping across the jet, cutting it, and the residue arriving at the main
array disturbed — is left entirely to the contact solver. No defeat mechanism
is modelled, tabulated or asserted anywhere.

**What works.** The cassette initiates from the simulated insult, the
detonation propagates, the charge is consumed, the plates leave at Gurney
velocities with their momenta balanced, and nothing joins the two plates across
the charge once it has gone. Every step of the mechanism is checked.

**Whether it helps the armour is NOT reproduced.** Once runs were made
reproducible (§4.1a) the live-versus-inert comparison came out mixed, and the
sign depends on geometry rather than on anything defensible:

| cassette | obliquity | jet surviving, live | inert | live better? |
|---|---|---|---|---|
| light | 60° | 44.7 g | 35.7 g | no |
| light | 30° | 15.7 g | 25.0 g | yes |
| heavy | 60° | 28.3 g | 56.5 g | yes |
| heavy | 30° | 29.7 g | 29.7 g | no difference |

Earlier revisions of this document claimed the benefit *was* reproduced, on the
strength of a measurement that turned out not to be repeatable: the sub-step
count was chosen from wall-clock timing, so the same scenario advanced
different amounts of simulated time on different runs and the comparison could
come out either way. That is fixed, and the corrected answer is the table
above. **Do not use this model to argue that ERA does or does not defeat a
given threat.** The mechanism is simulated honestly; the net outcome is not
yet trustworthy.

**Two defects had to be fixed before any of that was true**, and both are worth
recording because each looked like "ERA just doesn't do much":

1. *The plates were bonded to each other through the charge.* The horizon is
   about three lattice spacings and a cassette's charge is thinner than that,
   so front-plate and back-plate nodes fell inside each other's horizons and
   were bonded directly — 339 such bonds on a light cassette, against only 237
   holding the front plate to itself. Removing the charge did nothing to them,
   so the detonation was trying to throw two plates that were still stitched
   together. They are now cut when the column they belong to fires.
2. *Initiation keyed on intensity alone*, so a full-calibre AP shot — slow but
   wide — never set the cassette off. See the initiation note above.

**The charge no longer vanishes when it detonates.** It used to be deleted
outright, and that is a larger distortion than it looks. Ten millimetres of
4S20-type filler is about 16 kg/m2 of areal mass; a 3 mm HHA flyer plate is
23.5 kg/m2. So annihilating the charge handed the threat very nearly a whole
flyer plate's worth of free path, at the exact moment the cassette was supposed
to start helping — an artefact the same size as the effect being measured, and
worst where the charge is a large fraction of the cassette, which is precisely
the light-ERA case.

Real detonation products are a dense gas: no strength, but full inertia, and a
jet or rod crossing them still has to displace that mass. The charge nodes now
stay in the lattice, keep their mass, lose every bond (gas has no strength),
and receive Gurney's linear velocity profile — zero at the charge mid-plane
rising to the adjacent plate's velocity at each face. That profile carries no
net momentum for a symmetric sandwich, so the plate velocities remain the
momentum-balanced Gurney result and nothing is double-counted.

Measured against the empty-cassette control below, this moved the charge's
contribution from negative to positive in seven of eight cases, including all
four shaped-charge cases — the 68° jet case went from −72 to +258 m/s. It also
stopped the front plate being blown bodily downrange: its centroid displacement
over the event fell from 264 mm to 26 mm, because the plate now has products
behind it to work against rather than vacuum.

This is a fix to a modelling defect, not a calibration to make ERA look better.
The magnitudes are still wild (+11 to +1017 m/s) and one case, a long rod at
60°, is still negative, so the conclusion below is unchanged.

**Live-versus-inert is the wrong control, and the table above uses it.**
Detonation deletes the charge nodes, so a live cassette does not merely throw
its plates — it also removes ~10 mm of material from the threat's path that the
inert cassette still has to be chewed through. The comparison therefore
confounds "the explosive worked" with "the explosive got out of the way", and
the thinner the plates are relative to the charge the more the second effect
dominates. That is consistent with the sign flipping between light cassettes
(3 mm plates, 10 mm charge) and heavy ones (15 mm plates).

The defensible control is an **empty cassette** — the same two plates at the
same spacing with no charge between them. Measured that way, the charge is
worth between −72 and +984 m/s of residual velocity depending on threat and
obliquity. That spread is not a result either; it is a statement that the net
effect is not currently reproducible, which is the same conclusion by a better
route. The CI check deliberately asserts only that the comparison produces
finite numbers, and **not** its direction.

**Read residual velocity carefully, and read depth carefully too.** The two
measures fail in opposite regimes:

- *If the shot does not perforate*, depth is the meaningful figure.
- *If it does perforate*, depth is clipped at the back of the array (§6.1) and
  therefore cannot discriminate at all — every perforating variant reports the
  array total. Use residual velocity and surviving penetrator mass instead.
- *But* a functioning cassette can legitimately **raise** residual velocity:
  the plates chew up the slow tail of a jet and leave the fast tip, so less
  material arrives and what does arrive is faster. Against jets, surviving mass
  is the more honest measure of the two.

There is no single number here that answers "did the ERA help". That is a real
property of the problem, not a reporting shortcut.

**Heavy cassettes are not currently a win against shaped charges** in this
model, though they are marginally better than inert against long rods. A
Kontakt-5 style cassette carries a thick front plate against a thin back plate,
and the momentum-balanced Gurney split gives that heavy plate only ~230 m/s
against the back plate's ~690. The sweep it buys does not pay for the 10 mm of
filler the detonation removes from the jet's path. The suspect is the
asymmetric split itself — the interpolation used here forces M₁V₁ = M₂V₂
exactly, which ignores the momentum carried by the products and so
over-penalises the heavy plate relative to Kennedy's full asymmetric-sandwich
solution. That is the thing to fix next, and it is a fix in `era.js`, not a
limitation of the solver.

An earlier version of this section blamed the shaped-charge jet for being too
compact in time to be swept. That was **wrong** and is recorded here so it is
not repeated: the jet arrives over 247 µs, the cassette initiates 4.3 µs after
the jet first reaches it, and the plates sweep ~147 mm laterally in that
window — far more than the 6 mm jet diameter. There was never a timing problem;
the plates were tied together.

Light cassettes carry a further problem of their own: see the resolution note
below.

**Initiation.** The criterion is a critical shock pressure evaluated on the
filler's linear shock Hugoniot, `Us = c₀ + s·u_p`, `P = ρ₀·Us·u_p`, with the
particle velocity taken as half the local material speed of the charge.

The obvious implementation — integrating the solver's own nodal stress,
Walker–Wasley `P²τ` style — was written first, measured, and **discarded
because it does not discriminate**. Every threat from a 12.7 mm AP bullet to a
shaped-charge jet produced 3.4–4.1 GPa of nodal stress in the charge, and the
jet scored *lowest* on the integral, because the integral is dominated by how
long a soft filler stays crushed rather than by how hard it was hit. The cause
is limitation 6 below: the volumetric response is linear elastic with no
equation of state, so the bulk model cannot generate the tens of GPa that
impedance matching says a jet drives into a low-impedance filler. Particle
velocity, by contrast, the solver resolves well and monotonically. Measured
peak charge speeds:

| threat | peak charge speed | shock on the Hugoniot | functions |
|---|---|---|---|
| 20 mm AP at 200 m/s | 361 m/s | 0.7 GPa | no |
| 76 mm APCBC at 800 m/s | 1146 m/s | 3.1 GPa | no |
| 12.7 mm AP at 900 m/s | 1400 m/s | 4.1 GPa | no |
| 14.5 mm AP at 1000 m/s | 1544 m/s | 4.8 GPa | no |
| 30 mm AP at 1100 m/s | 1694 m/s | 5.5 GPa | no |
| APDS at 1200 m/s | 2235 m/s | 7.1 GPa | yes |
| APFSDS at 1650 m/s | 3245 m/s | 7.5 GPa | yes |
| shaped-charge jet | 8293 m/s | 9.8 GPa | yes |

The 7 GPa threshold is where insensitive plastic-bonded compositions sit, and
it lands in the gap: the cassette functions against the threats ERA exists for
and stays inert under machine-gun and autocannon fire, which is its design
spec. It is a material property, editable, and stated with its provenance.

**Propagation.** The charge does not go off at once. Detonation spreads from
wherever it initiated at the filler's detonation velocity, so a cassette struck
near one edge throws that end of its plates first; across a 300 mm cassette at
7000 m/s that is ~43 µs of skew, the same order as the whole event.

**Flyer velocity.** Gurney sandwich, `V = √(2E)·(M̄/C + 1/3)^(-1/2)`, with the
pair split so that `M₁V₁ = M₂V₂` exactly — heavy ERA is asymmetric, and giving
both plates the same speed would create net momentum and push the cassette
bodily downrange. A single efficiency factor (default 0.45, exposed in the UI)
covers the gap between the plane-wave fully-confined Gurney result and a real
cassette, where the detonation runs *along* the sandwich and the products
escape sideways from a thin unconfined slab. It is a calibration constant, not
a derivation; the resulting flyer velocity is logged so it can be checked
against the 500–900 m/s that light ERA plates are usually quoted at.

**Does it work? Measured against a fair control (November 2026).** Earlier
live-versus-"empty" comparisons were confounded: replacing the charge by a gap
changes the thinnest layer, hence the lattice and the corridor, hence the
projectile's discretised mass (a rod came out 3.73 kg in one mesh and 4.22 kg
in the other). The control is now the same cassette with an *inert* copy of the
filler (identical mesh), and projectile mass is corrected for lattice aliasing
(§2.4). Main-plate depth, 250 mm RHA at 60°, 100 mm behind the cassette:

| threat | cassette | quality | inert | live |
|---|---|---|---|---|
| 125 mm DU rod, 1700 m/s | heavy (15/10/15 mm) | Normal | 223 mm | **172 mm** |
| 120 mm HEAT jet | light (3/6/3 mm) | Normal | 90 mm | 133 mm |
| 120 mm HEAT jet | light (3/6/3 mm) | Ultra | perforated (250) | **176 mm** |

Against the rod the heavy cassette works at the ordinary resolution: 23 % less
penetration than inert. Against the jet it works only once the lattice is fine
enough. At the Normal budget (4.2 mm) the light cassette's 3 mm plates are
sub-lattice, the jet is a single-file stream of nodes, and the hole it tears in
the plates is ~80 mm wide; the plates fly off carrying the hole with them and
the jet passes through it for most of its length, while an inert cassette's
torn lips stay in the jet's path. At Ultra (2.9 mm) the plates meet the jet and
the live cassette stops it well short of where the inert one lets it through.
**A shaped charge facing a live cassette is therefore always meshed at the
Ultra node budget**, whatever the quality setting, and the run log says so.

**Resolution.** A layer needs a few nodes through its thickness before it
behaves as a plate rather than as a line of loosely connected points. The
mesher now takes the thinnest layer in the array into account when choosing the
lattice spacing, and narrows the deformable corridor before coarsening the
lattice — meshing 300 mm of plate that mostly sits still is worth less than
resolving the few millimetres doing the work. Even so, a **light cassette's
3 mm plates reach only 1.6 nodes through thickness at the finest
discretisation**, so they are not resolved and cannot be expected to behave as
plates at all. The run log says so explicitly whenever any layer falls below
two nodes. Heavy cassettes (15 mm front plate) resolve at about four nodes and
are the only ERA geometry this model represents honestly.

**What is not modelled.** The products are removed rather than expanded as gas,
so there is no blast loading on the surrounding structure and no drive on
anything but the two plates. Sympathetic initiation of neighbouring cassettes
is absent. Side confinement, cassette walls and mounting are absent — the
cassette is a flat sandwich, so edge effects on a real bolted box are not
represented.

### 5.2 Detonation

Filler nodes are removed (they have become gas) and the surrounding metal is
given an impulsive velocity field from the **Gurney energy model** (Gurney,
BRL-405, 1943):

```
cylindrical casing   V = √(2E) · (M/C + 1/2)^(-1/2)
symmetric sandwich   V = √(2E) · (M/C + 1/3)^(-1/2)
```

with `√(2E)` the explosive's tabulated Gurney velocity. Near-field attenuation
falls off geometrically beyond the charge radius.

**A cylinder bursts sideways.** Gurney's cylindrical result drives the casing
outward from the charge's *axis*, and a shell's fragments do fly out broadside.
The casing used to be driven outward from the charge's centre point instead,
which sends the whole forward third of a long shell straight ahead: an HE burst
threw its nose into the plate at Gurney speed, and that, not the explosive,
punched out 50 mm plates. A node beside the charge is now driven perpendicular
to the shell axis, and only the end caps beyond the charge are driven forward
or back, each from the nearest point of the charge's axial segment. This
applies to HE, HESH and APHE.

**Fragmentation is not scripted.** The imposed expansion field stretches the
casing bonds past their failure strain and the casing breaks up on its own,
with the fragment size distribution set by the material's failure strain and
local strength scatter — the mechanism Mott's fragmentation theory describes,
arrived at by simulation rather than by a fitted distribution.

**Armour is a target, not a casing.** For HE and HESH the plate used to be
driven exactly like the shell casing: every plate node within 3.2 charge radii
pushed radially at the Gurney velocity, uniformly through its thickness. That
launched a 50 mm plate section at ~1300 m/s into the compartment behind it, and
because the whole thickness moved together no shock ever crossed the plate to
reflect from its back face — which is the entire HESH mechanism. Armour now
takes no Gurney drive. The struck layer's face is loaded with the momentum the
blast actually delivers there, and the solver carries the pulse:

* **HESH** squashes into a pancake about two calibres across, in contact: the
  planar contact result, `J = (8/27)·C·D`.
* **HE** is nose-fuzed and bursts with the front of its charge more than a
  calibre off the plate, so it is not a contact charge. The plate takes the
  share of the products' momentum heading its way, `J = ¼·C·√(2E)` (half the
  products, at a mean obliquity of 60°), spread over a patch as wide as the
  measured stand-off plus the charge. The nose fragments the burst throws are
  meshed and strike the plate on their own.
* **From the round to the slice.** The charge mass is the real one (the
  body-of-revolution correction sees to that) but in 3-D it loads a disc of
  radius `r` while the section loads a strip `2r` wide and one slab deep. What
  must match is impulse per unit area of plate, so the strip takes
  `J·2r·slab/(πr²)`.
* **Depth.** The momentum arrives as a pulse no stronger than the explosive's
  Chapman–Jouguet pressure, `p ≈ ρD²/4`; a pulse of specific impulse `i` at
  peak pressure `p` occupies `c·i/p` of plate, so the load is laid in to that
  depth, decaying linearly from the face (at least two lattice spacings, at
  most 0.6 of the plate).
* Energy is capped at a quarter of the charge's Gurney energy.

The scab that comes off the rear face appears where the reflected tensile wave
exceeds the local bond strength. Nothing is placed there.

**The section depth for HESH.** The slab is normally `π/4·d` deep, so the
strip a body of diameter `d` loads has the body's real area. A HESH shell does
not load its own diameter: it squashes into a pancake about two calibres across,
and its own momentum (8 kN·s for a 105 mm shell at 730 m/s, as much as the
explosive delivers), its casing and its blast all land on that disc. At `π/4·d`
the strip under the pancake carried half the disc's plate mass, so every one of
those loads met half the steel a real plate puts in their way. A HESH section is
therefore cut `π/2·r` deep, which makes the strip's area `2r × slab` equal the
disc's `πr²`; projectile masses are unaffected (the per-part out-of-plane
correction preserves them). Measured on a 105 mm HESH against RHA, before → after:
120 mm, full footprint blown out → 49 mm dish, no breach; 200 mm, 80 mm dish →
13 mm dish.

**Support.** A blast footprint is wider than a calibre, and the deformable
corridor used to be 1.7 calibres wide — the loaded patch *was* the corridor,
held only at its two edges, and HE and HESH also had no lateral hold at all, so
the meshed strip of plate was shoved backwards as a free body (a 50 mm plate
section ended up 200 mm inside the compartment). The corridor now reaches past
a free zone of footprint + one plate thickness, beyond which the plate is held
as the hull holds it. A 2-D section is a strip clamped along two edges, which
bends and plugs far more easily than the disc a real plate presents (half the
shear perimeter per unit loaded area), so blast dishing in particular is
over-predicted; the free zone is kept local to limit that, and this is a
calibration choice, not a derivation.

**Reporting.** A blast round has no penetrator, so the penetrator-mass test
behind "perforated" can never fire, and a plate blown clean through used to be
reported as "No penetration". The struck layer is now split by bond
connectivity into what is still joined to its held edges and what has come
away: a run of the footprint with no joined plate in it is reported as a
breach with its width, and detached material that started in the rear half of
the plate is reported as the scab.

### 5.3 Shaped charge — the largest single approximation

**Liner collapse is not simulated.** The liner is meshed as a cone, and at fuze
function each liner node is given the axial velocity gradient predicted by the
PER (Pugh–Eichelberger–Rostoker, 1952) collapse model plus a radial collapse
component. The peridynamic solver then stretches that into a jet, so jet
break-up, standoff sensitivity and spaced-armour defeat do emerge from the
simulation — but the jet's velocity distribution is imposed, not derived. The
lattice is also far too coarse to resolve a real jet diameter (a few
millimetres); HEAT results should be read as illustrative of the *mechanism*,
not as penetration predictions.

---

## 6. Fragments and internal components

Fragments are never spawned decoratively. Every fragment was promoted from the
peridynamic solution: a node whose bonds all failed and which then left the
meshed corridor, carrying the mass, velocity and energy it had at that moment.
Inside the corridor, spall is simply peridynamic material and can still collide
with the penetrator and the channel walls.

**What leaves the window.** The corridor is a cut-out of a bigger plate, so its
side walls are not free space: clamped and absorbing boundary rows stand in for
the plate beyond them and are never debris, and material that runs into the
plate beside the window is stopped by it and retired. That applies to material
still bonded together too: a piece of a HESH-struck screen used to tear off as
one bonded chunk, leave through the side of the window, and — being "still
attached to its neighbours" — stay in the continuum, where nothing was meshed
out there to stop it, so it flew through the main plate behind and into the
ammunition. Past a side wall, bonded or not, material is now stopped by any
plate it is inside or flown as fragments. Only material that
emerges into open space (the front and rear faces) becomes a fragment.
Detonation products and loose explosive are gas, not shrapnel, and are retired
with their mass accounted for: a functioning reactive cassette used to "fire"
hundreds of grams of fake steel-like fragments into the hull.

**What a fragment is.** The 2-D slab gives a node a mass but no depth, so the
drawn square is not the size of the piece. Drag area and plug diameter use the
diameter of a compact body of that mass and material, `d = (6m/πρ)^⅓`, about
twice the lattice spacing for steel.

**Motion.** Quadratic drag has a closed form, `v(t) = v₀/(1 + k v₀ t)`, so a
frame's step is integrated exactly; one explicit Euler step reverses the
velocity of a light fragment at large `k·dt`. Gravity is applied alongside.

**Hits are swept.** A frame moves a kilometre-per-second fragment several
millimetres, more than a thin plate or a casing is thick, so testing only the
end points let it step over the plate. Each step is a segment clipped against
every (convex) plate and component, and the crossings are resolved in order.

**After the continuum.** When the penetrator and the plate stop interacting the
run no longer freezes: the loose, moving material is handed to this ballistic
transport and flown until it has stopped or left, so spall and remnant pieces
reach the crew compartment, the ammunition or the next layer of an array a
metre behind. The verdict is issued after that. Pieces below 5 J, or already
past everything in the scene and heading away, do not hold the run open.

A fragment striking a plate or a component casing is resolved with a
plugging-work model rather than a fresh continuum run:

```
E_perf = k · π · d · t² · τ                (shear-out of a plug, τ ≈ 0.6 UTS)
v_bl   = √(2 E_perf / m)
v_r    = m/(m + m_plug) · √(v² - v_bl²)    (Recht & Ipson 1963)
```

`t` is the length of the chord the fragment actually cuts, so a fragment
crossing a sloped plate obliquely sees the longer path. The plug leaves as a
separate piece; mass and momentum are conserved.

Components are resolved analytically: the striker must beat the casing, then
what survives is compared with the component's vulnerability data. There are
two ways to lose a component:

* **a single strike** over its *single-strike limit*: crew ~80 J (the classical
  58 ft·lbf fragment incapacitation criterion, used as a threshold, not a
  probability), ammunition 1.4 kJ, fuel 2.5 kJ;
* **accumulated damage**: integrity is the product over strikes of
  `exp(−E/toughness)`, and machinery stops when enough of it is wrecked.

The old model had only the second, with a 250 J crew scale, so a crew position
needed about a kilojoule in total before it counted as lost while the log
reported a "crew casualty" for every 120 J strike — the run said a man was hit
thirty times and the verdict said he was fine. It also re-logged a consequence
on every later hit. Each consequence now applies **once**, and they roll up
into the usual categories: **K** (catastrophic — ammunition reaction),
**F** (firepower — breech, main sight or fire control lost; a severed
hydraulic line is noted as loss of powered traverse), **M** (mobility —
powerpack or transmission), plus crew casualties counted per crew component
and notes for a likely fuel fire or lost electrical power.

**Strike counting.** Peridynamic material inside a component's outline used to
score a hit on every check. A node still bonded to the plate is pulled back up
to speed by its neighbours after each velocity cut, so it re-scored every step:
121 plate nodes behind an *unperforated* 50 mm plate registered 16,953 hits on
a crew position and killed it. Each piece of material now delivers its energy
to a component once, on arrival.

**All of these numbers are engineering placeholders, not validated
vulnerability data.** Toughness and single-strike limits are editable per
component in the UI so that whatever is driving a verdict is visible.

---

## 6.1 Reported depths — two different measures

Penetration is reported two ways, and they are not interchangeable:

- **Normal depth** — distance through the plate along the plate's *own normal*.
  This is "how much plate thickness has been defeated" and is the figure that
  compares directly against a plate's quoted thickness. The perforation test
  uses it against the last layer's normal thickness.
- **Line-of-sight depth** — distance travelled along the shot line. On a plate
  sloped at theta it is longer by `1/cos(theta)`: 120 mm of plate at 60 deg is
  240 mm of line of sight.

Both are read as a **mass percentile, not as the deepest single node**: depth
is the deepest plane that at least 1 % of the original penetrator mass has
reached, accumulated from the deep end of a histogram over the channel. A
comminuted penetrator has a cloud for a tip and its foremost node is noise. The
perforation test reads the *same* measure against the last layer's back face,
so "the depth exceeds the plate" and "perforated" cannot disagree — they are
one number against one threshold.

Only material inside the channel counts — within about two penetrator diameters
of the shot axis, and not moving backwards out of the crater. Material thrown
sideways along the struck face is ejecta; letting it set the depth would report
a penetration that never happened.

**Both depths are clipped at the back of the array.** Once the remnant is
through, the raw measure keeps growing — but what it is then describing is how
far debris has *flown*, not how far it has penetrated. Left unbounded it
reported 466 mm of "depth" on a 266 mm array, and, far worse, it converged to
the same value for every variant of a perforating shot, because the quantity it
was really measuring was remnant velocity times whatever remained of the
resolved window. Two cassettes, one live and one inert, were measured reporting
depth **identical to the millimetre** for exactly this reason — which presents
to the user as "nothing I change makes any difference".

Past the back face the figure that still carries information is the residual
velocity, which is reported beside it. When a shot perforates, compare residual
velocities, not depths: depth is saturated by construction and cannot
discriminate.

The back-face bulge is measured in the last layer's own frame, and only for
material more than about one penetrator diameter off the shot axis. Material
pushed out through the hole is petalling, not bulging, and would otherwise
dominate the figure the moment the plate is perforated.

---

## 7. Known limitations

### 7.0 Obliquity below the ricochet threshold — resolved

This section used to record that a sloped plate below the ricochet angle
behaved as though only its normal thickness counted: an 88 mm APCBC at 800 m/s
exited 70 mm of flat RHA at 399 m/s and 70 mm at 60° at 416 m/s. The later
sloped-armour work (§3.6a: corridor face clamping, the free zone, sloped-layer
depth sec^1.0) changed that. Re-measured on the current code in the accuracy
audit (§7a):

| plate | result |
|---|---|
| 70 mm flat | perforated, exit 252 m/s |
| 70 mm at 60° | **defeated** — shot turned away, 31 mm of plate defeated |
| 140 mm flat (= the 60° plate's line of sight) | defeated, rebounds at 45 m/s |

So obliquity now pays for its line of sight. The 100 mm obliquity check stays
where it is; it no longer has anything to hide.

One reporting oddity remains: the 140 mm *flat* case is flagged `ricochet`.
At normal incidence a stopped shot that comes back is a rebound, not a
ricochet, and the label overstates what happened.


1. **Not validated.** No comparison against firing trials has been performed.
2. **Energy drift** of tens of per cent on violent impacts (§4.5). The
   *creation* of energy has been eliminated — kinetic energy no longer grows
   over the course of an impact for any projectile type, and the bond force is
   verified against a finite-difference gradient of its potential (§3.3) — but
   the audit does not yet close. What remains is bookkeeping rather than a
   blow-up: the broken-bond contact branch records neither its damping nor its
   friction work, so dissipation goes unattributed, and fracture releases a
   bond's whole potential while its neighbours' dilatational energy shifts
   unaccounted at the same instant. Read the reported drift as the width of the
   error bar on the energy breakdown, not as a statement that the run is
   diverging.
3. **Poisson's ratio locked to 1/3** by the bond-based formulation (§3.2).
4. **Plane strain.** Radial flow, hoop stress and out-of-plane confinement are
   represented by a single scalar calibration factor (§3.6). Anything whose
   physics is genuinely three-dimensional — rod yaw out of plane, asymmetric
   ricochet, spall cone geometry — is not captured.
5. **Coarse discretisation.** Typically 8–20 nodes across the penetrator and
   20–60 through the plate. Features smaller than a few lattice spacings —
   adiabatic shear band width, real jet diameter, fine fragment size — are
   below resolution. The lattice spacing and node counts are reported in
   Solver diagnostics for exactly this reason.
6. **No equation of state.** The volumetric response is linear elastic. Above
   roughly 20–30 GPa a real material's Hugoniot stiffens substantially; the
   model does not.
7. **No erosion of the lattice.** Failed material is retained as contacting
   debris rather than removed, which is more faithful but does mean a heavily
   comminuted region carries more inertia than a real one that has been ejected.
8. **Empirical constants are fits.** The de Marre constant is fitted to two
   documented data points and is displayed as such. RHA-equivalence figures are
   coarse scalings from density/hardness/toughness and are labelled indicative.
9. **Comminuted material has no pressure-dependent strength.** This is the
    most consequential gap for brittle penetrators and ceramic armour. Once a
    region's bonds have failed, load transfer is by short-range contact with a
    single Coulomb friction coefficient. Real comminuted ceramic and carbide
    retain substantial strength under confining pressure — that is the entire
    basis of the Johnson-Holmquist family of models, which carry separate
    intact and failed strength surfaces with the failed surface rising with
    pressure. Without it, a tungsten-carbide core that shatters on impact
    (which it correctly does — WC fails at ~0.4 % strain, and lateral Poisson
    expansion under a 50+ GPa shock reaches several times that) then does less
    work than it should as a confined granular slug. Expect this model to
    under-predict for APCR and APDS, and for ceramic arrays, more than for
    monolithic steel. Adding a JH-style failed-strength surface in
    `materials/derive.js` and `sim/pd/solver.js` is the single highest-value
    improvement available.
10. **Ceramic strength collapse** at very high impact stress (the
    Wilkins/Curran "failed ceramic" regime) is not modelled.
11. **Fragment count is capped** (1400) for performance; retired mass is
    accounted but not transported.

---

## 7b. December 2026: the 3-D engine, obliquity and the catalogue

### Spurious ricochets in the 2-D slice — fixed

A battery of shots that should perforate (well inside the round's capability
on a sloped plate) and shots that should not, run on both engines:

| round | plate | should | 2-D before | 2-D now | 3-D |
|---|---|---|---|---|---|
| 8.8 cm KwK 36 PzGr. 39 | 60 mm at 45° | perforate | perforates | perforates | perforates |
| 8.8 cm KwK 36 PzGr. 39 | 50 mm at 60° | marginal | ricochet | perforates | perforates |
| 8.8 cm KwK 43 PzGr. 39/43 | 80 mm at 55° | perforate | **ricochet** | perforates | perforates |
| 17-pdr APCBC | 60 mm at 55° | perforate | **ricochet** | perforates | perforates |
| 17-pdr APDS | 80 mm at 55° | perforate | **ricochet** | perforates | perforates |
| 76 mm BR-350B | 45 mm at 55° | marginal | ricochet | perforates | perforates |
| 75 mm M61, 76 mm M62, BR-350A, KwK 36, KwK 40, 17-pdr APCBC | 80 mm at 55° (Panther glacis) | be defeated | defeated | defeated | defeated |
| 3BM42, M829A1 | 80 mm at 68°, 150 mm at 60° | perforate | perforate | perforate | perforate |

The cause was the slice's obliquity closure: a sloped layer's out-of-plane
depth was scaled by sec(slope), and at 55° the plate pushed back hard enough
to turn rounds that should bite. `TUNE.obliqueDepth` is now 0.5 (√sec); every
case above comes out as it should. A level plate is unaffected. The 3-D engine
needs no closure and got every case right as built.

### The 3-D engine against the references (quality Low)

*(Superseded by §7c: the de Marre reference below was 15 % low, and the 3-D
engine has been recalibrated against the corrected one.)*

Bisected ballistic limits at normal incidence, quality Low (`node tools/validate.mjs --engine 3d <keys>`); bisection resolution about ±6 %.

| round | type | v m/s | 3-D sim mm | reference mm | sim/ref | reference |
|---|---|---|---|---|---|---|
| 2-pdr AP | AP | 792 | 80 | 60 | 1.34 | de Marre |
| 5 cm PzGr. 39 (KwK 39) | APCBC | 835 | 83 | 81 | 1.02 | de Marre |
| 75 mm M61 | APCBC | 618 | 87 | 80 | 1.10 | de Marre |
| 76 mm BR-350A | APBC-HE | 655 | 88 | 81 | 1.10 | de Marre |
| 17-pdr | APCBC | 884 | 148 | 142 | 1.05 | de Marre |
| 7.5 cm PzGr. 39/42 (KwK 42) | APCBC | 935 | 140 | 144 | 0.97 | de Marre |
| 8.8 cm PzGr. 39 (KwK 36) | APCBC | 773 | 125 | 124 | 1.01 | de Marre |
| 8.8 cm PzGr. 39/43 (KwK 43) | APCBC | 1000 | 166 | 178 | 0.93 | de Marre |
| 122 mm BR-471 | APHE, uncapped | 795 | 199 | 172 | 1.16 | de Marre |
| 12.8 cm PzGr. 43 | APCBC | 920 | 229 | 220 | 1.04 | de Marre |
| 76 mm M93 HVAP | APCR | 1036 | 165 | 176 | 0.93 | de Marre on the core |
| 125 mm 3BM15 | APFSDS | 1780 | 378 | 426 | 0.89 | Lanz–Odermatt |
| 120 mm M829A1 | APFSDS (DU) | 1575 | 591 | 551 | 1.07 | Lanz–Odermatt |
| 120 mm DM53 | APFSDS (WHA) | 1750 | 501 | 591 | 0.85 | Lanz–Odermatt |
| 76 mm BR-350B | APBC-HE | 662 | 92 | 84 | 1.10 | de Marre |
Full-calibre shot lands at 0.93–1.16 of de Marre from 50 to 128 mm, against
0.82–0.86 on the slice; long rods at 0.85–1.07 of Lanz–Odermatt, against
1.24–1.47 on the slice. The 2-pdr is the outlier at 1.34; de Marre is known to
under-rate small-calibre shot (British figures for this round at the muzzle
are about 70–75 mm, which would put the simulation at ~1.1). No constant was
changed to obtain these: the only fitted 3-D constant is still the failure
stretch set on the 8.8 cm PzGr. 39.

### Chemical-energy rounds in 3-D

The blast, jet and reactive-cassette models are the slice's (§5.1a–§5.3)
made three-dimensional. Neither engine is calibrated against firings for
these rounds; what was fixed in December 2026 is that the two engines
disagreed, for reasons that were faults of the 3-D lattice, not of the loads.

- **HESH.** The 3-D lattice tore the whole loaded footprint out of plate
  the slice only dished: the 105 mm HESH holed 120 mm RHA at Low, Normal and
  High. The load was not the cause. With the explosive impulse switched off
  entirely, the shell's body alone still holed the plate, and with the
  slice's metal ductility the same plate held. `TUNE3.failMetal` (1.5) was
  fitted on shot, where the lattice has to break bonds to let a penetrator
  through; a squash head lies on the plate and loads a disc a calibre or two
  across, and the shear band round it is one lattice spacing wide (15 mm at
  Low), too brittle at that failure stretch. Metal armour struck by a HESH
  round now has its failure stretch doubled (`TUNE3.blastDuctility` = 2,
  which is the slice's 3.0). This constant is fitted to agree with the
  slice, not to firings:

  | 105 mm HESH vs RHA | slice (Normal) | 3-D before | 3-D now (Low / Normal / High) |
  |---|---|---|---|
  | 60 mm | breached | breached | breached |
  | 120 mm | dished 51 mm | 90–120 mm hole | dished 42 / 34 / 37 mm |
  | 200 mm | dished 22 mm | dished 10 mm | dished 12 mm (Low) |

  Neither engine throws much of a scab off thick plate: the stress pulse is
  a few spacings long at these resolutions.
- **HE** keeps the shot-fitted ductility. A burst at stand-off loads a wider
  patch and tears thin plate as a membrane; with the doubled failure stretch
  the 3-D lattice stopped breaching 20 and 30 mm plates that the slice
  breaches. Without it both engines breach 15–30 mm and dish 50 mm, but the
  slice tears holes 200–270 mm across where 3-D opens 15–125 mm, and the
  slice dishes 50 mm plate 89 mm where 3-D dishes it 17 mm (a strip bends
  and tears more easily than a disc). Read blast results in either engine as
  qualitative. Both engines also report an energy closure
  of −20 % to −40 % on blast runs; that is the share of the blast's energy
  that the books do not track (contact and boundary losses), and it is
  reported, not hidden.
- **HEAT.** The 3-D jet penetrated about 25 % less than the slice's
  (230–260 mm against 330–440 mm for the default 100 mm round). A real jet
  thins as it stretches. Lattice nodes cannot, so a slug meshed at its own
  collapsed radius (four or five nodes across) stretched into a sparse cloud
  of the same width, at a fraction of the jet's density. The collapsed liner
  is now meshed as a rod of the same volume, one lattice spacing in radius
  (`TUNE3.jetRadius`). This is not a fitted factor: one spacing is the
  thinnest rod the lattice holds at its full mass. The engines now agree at
  each quality:

  | default HEAT into 600 mm RHA | Low | Normal | High |
  |---|---|---|---|
  | slice | 359 mm | 328 mm | 441 mm |
  | 3-D, fat slug (before) | 263 mm | 263 mm | 232 mm |
  | 3-D, thin rod (now) | 328 mm | 319 mm | 413 mm |

  After the §7c recalibration of armour (plateDuctility) the 3-D jet reaches
  309 mm at Low, 0.84 of the slice's 366. Both engines go deeper at High,
  because the lattice jet is thinner there.
  Neither is converged with resolution, and both are an imposed formation
  (§5.3), not a simulated collapse. A 2-D jet stopped in the block was also
  being headlined "Rebound — the shot was stopped and thrown back", because
  spent jet coming back out of the crater looked like a bouncing shot. A
  formed jet is no longer classed as a rebound or ricochet.
- **ERA** fires column by column over the cassette's area, as in the slice;
  its effect on rods and jets has not been re-measured in 3-D.

### Rounds that were modelled as the wrong thing

- **Twelve catalogue designations** (37 mm M51, 75 mm M72 and M48, 76 mm
  M42A1, 90 mm M71 and M304, BR-350B, BR-365K, BR-471B, L35, L31A7, L52) were
  loaded with the generic defaults of their type whatever their name said: the
  "37 mm" round was a 6.8 kg, 75 mm shell, the "120 mm" HESH a 105 mm one.
  They now carry their published calibre, mass and muzzle velocity, and a
  check fails if any round's simulated calibre differs from the calibre in its
  name.
- **BR-350A and BR-365** were soft-capped APC/APCBC; they are blunt-headed
  APBC-HE (now type `apbc`). **BR-471** was capped; it is a sharp-nosed,
  uncapped APHE (BR-471B is the blunt one).
- **APCR reference.** The de Marre cross-check for APCR used the whole
  round's mass on the core's diameter (315 mm for M93 HVAP); it now uses the
  core's own mass (≈184 mm), since the light body is stripped at the face.

### New round types

- **APBC / APBC-HE** (`apbc`): a blunt, flattened head under a windscreen,
  with an optional small charge and base fuze (filler fraction 0 = solid
  shot). The blunt head turns into a sloped plate rather than glancing.
- **SAP / CPC** (`sapc`): the naval "common" shell — capped, thinner-walled
  and with a larger charge than AP.
- **APHEDS** (`apheds`, notional): a capped sub-calibre APHE shell in a
  discarding sabot. No service round of exactly this layout is documented.
- **APHE** may now be uncapped (`capFrac` 0), as many Soviet and early-war
  shells were.

### Range and striking conditions

The quick setup turns a range into a striking velocity and an angle of fall
(`sim/exterior.js`): a point mass under gravity and quadratic drag in an
exponential atmosphere, at the lower of the two elevations that reach the
range. The drag coefficient is a value per type at Mach 2 scaled with Mach
number by the standard G7 curve, so a shell slowing toward Mach 1.5 late in a
long flight sees its drag rise as it should. Against the US range tables for
the 16-inch Mk 8 the striking velocity is within ~2 % from 10,000 to 30,000
yards and the gun elevation within half a degree (20,000 yd: 520 m/s, gun at
11.9°, against roughly 514–530 m/s and 12°); the angle of fall comes out
1–2° shallow (15.3° against about 17°), the known limit of a point-mass model
with no yaw of repose. Over 1 km a long rod loses ~45–50 m/s, a capped shell
~75, an APDS core ~80 and a light HVAP body ~210. Wind, the fall of
temperature with height and the earth's rotation are ignored. A target turned sideways combines each plate's
slope with the turn (cos θ = cos slope · cos turn) and lengthens air gaps by
1/cos turn.

**Slope convention — corrected.** The code had always built a positive slope
with the plate's top leaning *toward* the shooter, while its own comment said
the opposite, so every glacis preset was drawn as the mirror image of the real
plate. For a level shot a plate and its mirror image are the same problem and
the results were unaffected, but the 3-D view showed it plainly, and a falling
shell (from the range setting) met a glacis more obliquely instead of more
squarely. A positive slope now leans the top *away* from the shooter, as a
glacis does; the outward-inclined battleship belts (Iowa, Yamato, Hood and the
cruisers) have negative slopes, top outboard. Scenario files saved earlier
load mirrored, with the same result for a level shot.

### Plates too thin for the lattice

The lattice spacing is set by the round: a 16-inch shell is meshed several
centimetres coarse, so a 38 mm deck or outer hull in front of the main armour
would be one row of nodes — not a plate at all. A plate is treated as
*sub-resolution* when its normal thickness is under two lattice spacings (the
spacing the engine can afford for that round within its node budget) and
under 0.15 of the round's diameter, and it stands in front of thicker armour
(not a reactive cassette, not part of a bonded laminate). It is then not
meshed. When the round reaches it in flight, its passage is computed with the
plugging model the fragment transport already uses (`fragments.js
perforate`): the work to shear out a plug of the round's diameter through the
plate's line of sight, then the momentum shared with the plug. The plug flies
on as debris, the plate is drawn with its hole in both views, and the
continuum resolves the armour behind. A plate this thick relative to the
shell also strips its caps — the windscreen from about 0.03 calibre along the
line of sight, the penetrating cap from about 0.08 — which is how a
"decapping" outer hull such as the Iowa's was meant to work. Example: the
Yamato's 46 cm shell through the Iowa's 38 mm outer hull loses ~27 m/s,
punches out a 50 kg plug and loses its cap before reaching the belt.

What this does not capture: the yaw a thin plate induces, and any thin plate
*behind* the main armour (it is inside the simulated region and is meshed,
under-resolved). Single thin plates with nothing thicker behind (a destroyer's
side) are still meshed, coarsely, so that the shot is simulated at all.

### Naval targets and fuzes

Battleship and cruiser belts, turret faces and decks are in their own preset
groups, with the historical armour grades (Krupp cemented / Class A, Vickers
hardened, STS / Class B, Wotan hart, NVNC, HT construction steel, teak
backing). Their properties are class-representative (grade C): naval plate was
accepted on ballistic limits against a reference shell, not on the tensile
data a continuum model wants. Naval base fuzes run for 10–40 ms (the Type 91's
for 400 ms) and the resolved window is a few milliseconds, so a shell that is
still armed at the end gets a log entry saying where it would burst — usually
metres beyond the plate — instead of a simulated burst. Plates hundreds of
millimetres thick are meshed at the same node budget as tank armour, so they
are resolved about as finely in calibres; the lattice does not know that very
thick plates of the period were of lower quality than thin ones. Thin plating
in front of the armour is handled as described above.

## 7c. December 2026, second audit: the reference was 15 % low

### The de Marre constant had been fitted to 30-degree figures

`DEMARRE_K` (analytics.js) is fitted to two points: the 8.8 cm PzGr. 39
defeating ~120 mm at ~800 m/s and the 76 mm M79 defeating ~109 mm at 792 m/s.
Both are figures for plate laid back **30 degrees** from vertical (the German
penetration table, and Hunnicutt's US table at 500 yd), and the fit treated
them as normal impact. Refitted with the formula's own obliquity term
(normal thickness = T₀ cos 30°), K falls from 66 000 to 59 700 and the
normal-impact reference rises 15 %: the 8.8 cm PzGr. 39 at 773 m/s from 124
to 143 mm. Two independent checks agree. The KwK 43's own German table gives
233 mm vertical against 202 mm at 30° at 100 m (the same 1.15). Bird &
Livingston's (2001) calculated normal-impact tables, against US 240 BHN test
plate, sit 0.94–1.13× the corrected value for the rounds both cover (8.8 cm
KwK 36 162 mm, KwK 43 232, 7.5 cm KwK 42 185, 17-pdr APCBC 174, 76 mm M62
124, 75 mm M61 88), which is what softer plate should do.

Both engines had been calibrated to the low figure, so every full-calibre
result was about 15 % short of normal-impact reality.

Two further references were wrong in the validator:

- **Uncapped solid shot** is now compared with de Marre × 1.15. de Marre is
  fitted on capped rounds, and a cap costs penetration square-on against soft
  plate (it is there for face-hardened plate and obliquity): Bird &
  Livingston give the 17-pdr's AP shot 200 mm against its APCBC's 174 from
  the same gun.
- **APDS** was compared with Tate at a fixed R_t of 5 GPa, which put the
  17-pdr APDS at 160 mm where Bird & Livingston have 275. A carbide core is
  now compared like an APCR core (de Marre on the core alone: 252 mm), a
  tungsten-alloy or uranium core of L/D ≥ 4 with Lanz–Odermatt.

### The 3-D engine, recalibrated

`failMetal` alone could not be moved to the new reference. The lattice's
plate resists too much from the front and gives way too easily from the
rear: fired into a thick block the 8.8 cm shot reaches only ~55 mm, yet it
perforates 125 mm plate by shearing out the back. Lowering the failure
stretch raises the limit only to a flat top (0.6 of failMetal → 138 mm); below
it the limit FALLS, because broken plate piles up in front of the shot. And
the hard core broke up so readily that penetration grew too slowly with
speed: the KwK 43 at 1000 m/s lost half its shot in a thick block, and its
limit was 1.27× the KwK 36's where the tables have 1.43×. Three changes:

- `TUNE3.plateDuctility` = 0.65: armour's own failure stretch, on the flat top.
- `TUNE3.shotDuctility` = 2.0: a full-calibre round's core (not its cap: a
  cap that cannot tear away blunts the round, as in life). The KwK 43 rises
  7 % against the KwK 36, restoring most of the speed trend.
- **Differentially hardened AP steel.** `apsteel` was ~620 BHN throughout; it
  is now graded along the round, the nose at 620 BHN and the body behind the
  shoulder tempered back to ~400 BHN, as wartime shot was made. Through-
  hardened, the 2-pdr's uncapped shot went through 75 mm with 98 % of its
  mass.

Bisected ballistic limits, quality Low, normal impact (`node tools/validate.mjs
--engine 3d <keys>`, about ±4 %):

| round | type | v m/s | before: sim / old ref | now: sim mm | corrected ref mm | sim/ref |
|---|---|---|---|---|---|---|
| 2-pdr AP | AP | 792 | 80 / 60 (1.34) | 84 | 80 (×1.15) | 1.06 |
| 75 mm M72 | AP | 619 | — | 116 | 106 (×1.15) | 1.09 |
| 90 mm M77 | AP | 822 | 173 / 138 (1.25) | 185 | 183 (×1.15) | 1.01 |
| 5 cm PzGr. 39 (KwK 39) | APCBC | 835 | 83 / 81 (1.02) | 88 | 93 | 0.95 |
| 75 mm M61 | APCBC | 618 | 87 / 80 (1.10) | 87 | 92 | 0.95 |
| 76 mm M62 | APCBC | 792 | 112 / 114 (0.98) | 124 | 132 | 0.94 |
| 6-pdr | APCBC | 831 | 105 / 96 (1.09) | 113 | 111 | 1.01 |
| 17-pdr | APCBC | 884 | 148 / 142 (1.05) | 153 | 164 | 0.93 |
| 8.8 cm PzGr. 39 (KwK 36) | APCBC | 773 | 125 / 124 (1.01) | 139 | 143 | 0.97 |
| 7.5 cm PzGr. 39/42 (KwK 42) | APCBC | 935 | 140 / 144 (0.97) | 155 | 166 | 0.93 |
| 8.8 cm PzGr. 39/43 (KwK 43) | APCBC | 1000 | 166 / 178 (0.93) | 191 | 206 | 0.93 |
| 12.8 cm PzGr. 43 | APCBC | 920 | 229 / 220 (1.04) | 245 | 254 | 0.97 |
| 76 mm BR-350A | APBC | 655 | 88 / 81 (1.10) | 95 | 93 | 1.02 |
| 76 mm BR-350B | APBC | 662 | 92 / 84 (1.10) | 102 | 97 | 1.05 |
| 122 mm BR-471 | APHE, uncapped | 795 | 199 / 172 (1.16) | 229 | 199 | 1.15 |
| 15-inch Mk XVIIB | naval APC | 732 | 401 / 574 (0.70) | 661 | 663 | 1.00 |
| 16-inch Mk 8 | naval APC | 762 | — | 766 | 831 | 0.92 |
| 76 mm M93 HVAP | APCR | 1036 | 165 / 176 (0.93) | 174 | 204 (core) | 0.86 |
| 7.5 cm PzGr. 40 | APCR | 990 | 152 / 163 (0.93) | 169 | 188 (core) | 0.89 |
| 17-pdr APDS | APDS | 1203 | 162 / 167 Tate | 187 | 252 (core) | 0.74 |
| 125 mm 3BM15 | APFSDS | 1780 | 378 / 426 (0.89) | 409 | 426 | 0.96 |
| 120 mm M829A1 | APFSDS | 1575 | 591 / 551 (1.07) | 591 | 551 | 1.07 |
| 120 mm DM53 | APFSDS | 1750 | 501 / 591 (0.85) | 501 | 591 | 0.85 |
| 125 mm 3BM42 | APFSDS | 1700 | 386 / 417 (0.92) | 386 | 417 | 0.92 |
| 125 mm 3BM9 (steel) | APFSDS | 1800 | 277 / 325 (0.85) | 313 | 325 | 0.96 |

"Before" is the engine as it was against the old reference; "×1.15" marks the
uncapped-shot reference. The full-calibre rounds are inside 0.92–1.09 of the
corrected reference from 618 to 1000 m/s and 40 to 406 mm; rods 0.85–1.07
(the very long DM53 is the low one). The uncapped
122 mm APHE reads high (Soviet tables put BR-471 lower still than de Marre),
and the carbide-cored rounds read low (below).

### A stopped-shell rule that cut naval penetration short

The resolved window closes when the round has not advanced half a lattice
spacing for 80 µs. A battleship shell is meshed ~54 mm coarse, so it had to
advance faster than 340 m/s or be declared stopped: the 15-inch Mk XVIIB was
cut off 145 mm into its plate at 410 m/s, turned into debris, and the naval
rounds read 0.6 of de Marre. The wait now scales with the spacing (the
penetration rate must fall below ~60 m/s). The 15-inch now perforates 661 mm
against a reference of 663. Tank rounds, at spacings of 4–15 mm, are
unaffected.

### The 2-D slice: one plate strength per class of round

With the corrected reference the slice was 25–30 % short on capped shot and
20–40 % long on HVAP, APDS and long rods, i.e. wrong in both directions at
once. A plane-strain section misrepresents the flow round each nose shape
differently, and no single plate strength serves them all. The slice now
carries a plate-strength factor per class (`TUNE.classPlate`, assigned by
`sliceClass` in world.js), fitted at normal impact, quality Low:

| class | factor | rounds checked | sim / reference |
|---|---|---|---|
| capped (APC, APCBC, capped APHE) | 0.73 | 8.8 cm KwK 36 / 43, 7.5 cm KwK 42, 12.8 cm PaK 44, 17-pdr, 6-pdr, M61, M62 | 0.89–1.01 |
| blunt (APBC) | 0.75 | BR-350A, BR-350B | 0.98–1.06 |
| uncapped solid shot | 0.9 | 2-pdr, 90 mm M77, 75 mm M72 | 0.97–1.06 |
| uncapped APHE | 1.03 | 122 mm BR-471 | 0.93 |
| HVAP / APCR | 1.14 | M93, PzGr. 40, BR-365P | 1.00–1.04 |
| carbide-cored APDS | 0.9 | 17-pdr, 6-pdr | 0.93–1.05 |
| rods (and alloy-cored APDS) | 1.38 | 3BM15, 3BM42, 3BM9, M829A1, M829A3, DM53, L15 | 0.96–1.04 |

Before, the same rounds read 0.69–0.77 (capped), 1.21 (HVAP), 1.32 (17-pdr
APDS) and 1.32–1.39 (rods) against the same references.

**Rods on a slope.** The slice deepens a sloped plate's slab by
sec(slope)^0.5 (`obliqueDepth`, §7b) to stand in for the resistance a 3-D
plate offers a full-calibre shot turning in it. A long rod erodes along its
path instead, and with that deepening the rods read 0.74 of Lanz–Odermatt at
60° (3BM15, M829A1, DM53 alike) while reading 1.00–1.04 square-on. Rods now
keep the slab at its normal depth (`rodObliqueDepth` = 0): 1.00 / 1.00 / 0.96
at 60°. In 3-D, which has no such factor, the same rods read 0.93 (3BM15) and
0.85 (M829A1) at 60°. These are
calibration factors of a 2-D approximation, not material properties, and
they are fitted at normal impact only.

**Battleship shells are not fitted in the slice.** Against plate of half a
metre and more, the slab ahead of the shell shears out as one plug and the
result hardly depends on plate strength: a 15-inch shell went through 700 mm
at 166–185 m/s for every factor from 0.73 to 2.5, and stuck 20 mm into
900 mm. Before the stall fix above, the cut-off happened to hide this. The
slice now logs a warning for shells of 200 mm and up; use the 3-D engine for
naval targets.

### Still not right

- **Carbide cores in 3-D** (HVAP, wartime APDS) shatter at first contact: the
  lattice breaks a tungsten-carbide core at its 0.4 % tensile strain, and the
  rubble does the rest. HVAP reads 0.86–0.89 and the 17-pdr APDS 0.74 of the
  references. Modelled as a hard metal instead, the intact core stopped
  sooner still: the lattice's frontal resistance is too high for a small,
  fast core. Not fixed.
- **Plate hardness** moves the lattice's result less than it should. Its
  resistance is set mostly by bond failure stretch, not by strength: a 240
  BHN plate (`rha240`, given RHA's ductility) is only ~7 % easier than the
  340 BHN reference RHA in 3-D, where firings suggest 15–20 %. The wartime
  presets use the 340 BHN RHA.
- **Speed trend**: the 3-D limit still grows a little too slowly with speed
  (the KwK 43 at 0.93 against the KwK 36 at 0.97).
- **Obliquity** is checked at 30° only. There the German tables show
  normal-impact thickness falling with the cosine of the angle (KwK 43:
  202 mm at 30° against 233 mm vertical, 0.867 = cos 30°), and the 3-D engine
  follows it: KwK 36 1.05, KwK 43 0.93 of the cosine-law reference (the KwK
  43's own 30° limit is 0.87 of its normal-impact one). Steeper angles,
  where real plate does better than the cosine law, have not been
  re-measured since the recalibration; the sloped presets checked (Panther
  glacis turning the 76 mm M62, the Pershing glacis defeated by the KwK 43)
  come out as history has them.
- The energy audit now books energy that leaves the window (§4.5); what it
  shows for a penetrating shot, about +40 %, is the lattice's own excess.

## 7a. Accuracy against independent references (audit, November 2026)

Every number below is a **bisected ballistic limit** at normal incidence,
quality `low` — the thickest RHA plate the round perforates — set beside an
independent reference. Commands: `node tools/validate.mjs <keys>` and
`node tools/validate-materials.mjs <materials>`. Bisection resolution is about
±6 %, so differences smaller than that are noise.

### Full-calibre shot vs de Marre

| round | v m/s | sim mm | de Marre mm | sim/ref |
|---|---|---|---|---|
| 2-pdr AP (uncapped) | 792 | 72 | 60 | 1.20 |
| 75 mm M61 APCBC | 618 | 67 | 80 | 0.84 |
| 88 mm KwK 36 PzGr 39 | 773 | 107 | 124 | 0.86 |
| 17-pdr APCBC | 884 | 122 | 142 | 0.86 |
| 88 mm KwK 43 PzGr 39 | 1000 | 146 | 178 | 0.82 |
| 122 mm BR-471 | 795 | 148 | 172 | 0.86 |

All six inside the ±25 % tolerance. But the capped shot is **0.82–0.86 across
five rounds, 75–122 mm and 618–1000 m/s** — a systematic ~15 % shortfall, not
scatter. de Marre's constant is itself a two-point fit (analytics.js), so this
is recorded rather than tuned away.

### Long rods vs Lanz–Odermatt

The validator's rod reference used to be Tate with a hand-chosen R_t and rod
strength. Tate predicts **semi-infinite depth** but was compared against a
perforation limit, and it read 7–17 % *above* Lanz–Odermatt on 9 of 10
catalogue rods — so it was 15–25 % too generous, and the rods had been
calibrated to it. Lanz–Odermatt (analytics.js) is a perforation-limit fit to
181 firings with a 3 % standard deviation and is now the rod reference.

| round | family | sim mm (before → now) | L–O mm | sim/ref (before → now) |
|---|---|---|---|---|
| 3BM6 | steel | 310 → 310 | 211 | 1.47 → 1.47 |
| 3BM15 | tungsten | 688 → 592 | 426 | 1.62 → 1.39 |
| 3BM42 | tungsten | 674 → 550 | 417 | 1.62 → 1.32 |
| M829A1 | DU | 848 → 725 | 551 | 1.54 → 1.32 |
| M829A3 | DU | 856 → 808 | 651 | 1.32 → 1.24 |
| DM53 | tungsten | 777 → 777 | 591 | 1.32 → 1.32 |

"Before" is after the lattice-aliasing mass correction of §2.4 (3BM15 had
risen from 656 to 688 mm because its rod had been meshed light). "Now" is
with the rod softening confined to the channel (below). Across the rod
catalogue the ratio has gone from 1.32–1.62 to 1.24–1.47.

**Where the excess comes from, measured.** Fired into 560 mm (1.3× its L–O
limit), 3BM15's rear face starts moving when the tip is still 360 mm (16 rod
diameters) away and is out 104 mm at 536 m/s before the tip arrives: the whole
column of plate ahead of the rod shears out as a plug, where a real plate only
does so over the last one or two diameters. Two things feed it:

* *The rod softening applied to the whole plate.* `rodTargetYield` exists to
  stop the rod body upsetting in the channel, but it weakened the entire
  plate, including the rear the plug shears through. It now applies only
  within `rodSoftBand` = 1.5 rod diameters of the shot line, easing back to
  full strength over another 1.5. That is the improvement in the table; it
  costs a little semi-infinite depth (3BM15 into 1000 mm: 374 → 354 mm, 0.88 →
  0.83 of the L–O limit). Narrower bands do not lower the limit further and
  take depth below 0.8.
* *The 2-D section itself.* With no softening at all, depth falls to 321 mm
  and the limit only to 560 mm (1.32×): a plug ahead of a plane-strain rod is
  held along two lines where a real one is held all round, exactly the support
  deficit of §5.2. Calibration cannot remove that.

**Perforation is now judged on a coherent residual** for APFSDS and APDS: one
rod (or core) diameter's worth of mass, 1/(L/D), must be past the back face —
the definition the L–O perforation limit is fitted to — rather than 1 % of the
penetrator. In the current model it changes little (a real piece of rod comes
through at the limit, not a few grams of debris), but it removes the way a
debris plume could call a perforation.

**The rods perforate 1.3–1.5× too much — and the rod physics is not why.**
3BM15 fired into a 1000 mm block stops at **375 mm**: 0.88 of the L–O limit,
which is where semi-infinite depth should sit, just below the perforation
limit. Erosion is right. What is wrong is how a *finite* plate is declared
perforated:

| 3BM15 into | outcome | what emerged at break-out |
|---|---|---|
| 1000 mm | stopped at 375 mm | — |
| 430 mm (1.0× L–O) | perforated | the rod, 599 m/s |
| 560 mm | perforated | 270 m/s |
| 650 mm (1.5× L–O) | "perforated" | 16 g of debris at 87 m/s — 0.6 % of the rod |

Two things combine. The perforation test fires when about 1 % of the
penetrator's mass is past the back face, and eroded rod debris still counts as
penetrator; Lanz–Odermatt and de Marre mean a coherent residual comes through
(about 1–1.5 rod diameters of rod, per Odermatt). And a thick plate in this 2D
section fails from the rear far too early: the 650 mm plate let the rod 275 mm
further than the solid block did, where a real rod gains one or two
diameters. A full-calibre shell does not show this because it stays in one
piece — "1 % through" and "the shot came through" coincide — which is why
capped shot reads *under* de Marre while rods read *over*.

**Do not retune the rods to close this gap.** Their depth is right. The fix
belongs in the perforation criterion (a residual-mass threshold of roughly one
rod diameter of rod, about 5 % of rod mass, which is Odermatt's own
definition) and in the rear-face behaviour of thick plates.

### Materials vs published efficiency bands (75 mm PzGr 39, 790 m/s)

| material | ME measured | band | |
|---|---|---|---|
| mild steel | 1.01 → **0.80** | 0.65–0.95 | corrected (below) |
| cast | 1.01 | 0.85–1.05 | ok |
| HHA | 1.21 | 1.05–1.5 | ok |
| Al 5083 | 1.32 | 0.9–1.5 | ok |

Mild steel was as good as RHA, and better once overmatched — the open
"UHH / RHA / mild" ordering failure in AMMUNITION-AUDIT.md. Cause: the
soft-metal compression (`softMetalExp`) was fitted to mild steel's old stored
properties, then the library audit corrected its yield and moved the solver to
Y + 0.4 (UTS − Y) without re-running the fit. Its effective plate strength
rose to 66 % of RHA's while it kept twice RHA's failure strain. Corrected with
`plateScale: 0.65` on the material (bisected: 0.65 → 0.80, 0.75 → 0.86).
Cast and aluminium sit in band at the shared setting, so the shared exponent
was left alone.

### Open items, in priority order

*(Status at the November audit; see §7b for what changed in December. The 3-D
engine addresses items 1 and 8 by construction: no plane-strain plug support
and no out-of-plane closure.)*

1. **Thick-plate rear face under a rod** (above). Still the largest accuracy
   error: 1.24–1.47× on the long rods after confining the rod softening to the
   channel, and APDS shows the same lean against Tate (1.3–1.5×: 17-pdr, L52,
   L15). What remains is the plane-strain plug support of a 2-D section.
2. **Capped shot ~15 % under de Marre**, systematic across calibre and speed.
3. ~~Thin-rod mass aliasing~~ — **resolved** by the lumped-mass correction of
   §2.4; the same rod now meshes within ±2 % of its mass in every scenario.
4. **Blast against plate in a 2-D section** (§5.2). Breach and no-breach now
   come out in a plausible order — 88 mm HE breaches 15 mm and not 50 mm;
   105 mm HESH breaches 60 mm, dishes 120 mm and 200 mm, and is defeated by a
   10 mm screen 300 mm ahead of an 80 mm plate — but dishing is over-predicted
   (an 88 mm HE dishes 50 mm plate 84 mm) and the HESH scab under-predicted
   (~0.2 kg of spall from 120 mm where a real round tears off kilograms). The
   linear bulk response has no equation of state, so the reflected tension
   that makes a scab is weak (§3, limitation 6).
5. **ERA against shaped charges needs the Ultra node budget** (§5.1a). Below
   it the light cassette makes the jet *worse*; the budget is now enforced for
   that case, at a cost in run time.
6. **Catalogue rod dimensions are reconstructions.** At their specified
   geometry, Lanz–Odermatt lands at about 0.75–1.0× rough open-source
   penetration figures (mean ~0.83). Part of that is the database RHA at
   340 BHN, on the hard side of the 260–340 range the open figures assume.
7. ~~`ricochet` reported for a rebound at normal incidence~~ — **resolved**:
   a remnant thrown back off a face met within 25° of square is reported as a
   *rebound*; ricochet is kept for a glance off an angled face.
8. **Long rods at high obliquity turn in the plate too readily.** The T-62's
   steel 3BM6 rod into 110 mm at 60° (220 mm line of sight) gets 60 mm in,
   turns and is deflected; Lanz–Odermatt with its `cos^m θ` obliquity term puts
   that shot at the margin of perforating (≈246 mm of line of sight). At 45°,
   and against 70 mm at 60°, it perforates. Full-calibre shot shows the same
   lean: the 8.8 cm KwK 43 is turned away by the Pershing's 102 mm at 46°.

## 8. Material data provenance

Every material is one record in `src/materials/data/<family>.js` (steels,
light metals, dense and non-ferrous metals, ceramics/glass/concrete,
composites, polymers, fillers), assembled by `src/materials/database.js`.
Each record carries a family `group`, the `uses` it can play in the simulator
(armour, penetrator, cap, body, shell, sabot, liner, casing, filler), a data
`grade` and its `refs`; the Inspector shows the grade and references under the
material description. Fracture energies are `G₀ = K_IC²/E`.

**Data grades.**

| Grade | Meaning |
|---|---|
| A | taken from a manufacturer datasheet or a published standard (Armox 440T/500T, MARS 500, Hexoloy SA, CoorsTek AD-85/96/995, RBSiC, ZTA, Si₃N₄, AlN, Y-PSZ, ALON) |
| B | handbook / open-literature typical value for the named alloy or ceramic |
| C | class-representative figure for a family with a wide spread (laminates, elastomers, cores, cast products, heat-treated families) |

None of it is certified lot data, and the grade says how firmly the numbers are
pinned, not how good the material is. Real armour plate varies substantially
with heat treatment, thickness and lot. For ceramics `Y` is the effective
**confined compressive flow stress** the solver uses (about 1.2 times the
datasheet compressive strength, between it and the dynamic strength the Hugoniot
elastic limit implies) and is fixed by `TUNE.ceramicYield` and the per-material
`plateScale`; it is a model parameter, not a handbook yield.

### 8.0 Families, merged duplicates and what was corrected

The pick-list is grouped by family, not by an "advanced" tier: steel (rolled and
cast armour; high- and ultra-hard plate; face-hardened and dual-hardness;
naval, structural and stainless; ordnance, maraging and penetrator steels),
aluminium, magnesium, titanium, dense and refractory metals, copper/lead/nickel
superalloys, oxide ceramics, carbide/boride/nitride ceramics, glass and
transparent ceramics, fibre composites, laminates and liners, cores, elastomers,
rigid plastics, concrete and fillers.

An audit against datasheets found and fixed:

- **Industeel MARS 240 is a 500 HB high-hardness steel**, not the soft 240 HB
  steel the database had; it is now the same material as the 500 HB class entry.
- Armox 440T hardness is 420–480 HBW, not 370–430.
- Near-duplicates with no distinguishing data were merged (`mil12560`→RHA,
  `mil46100` and `mars240`→high-hardness 500 HB, `hha430`/`hha550` →Armox
  440T/500T, `mil46177`→RHA, `ths`→dual-hardness, `steel4330v`→4340,
  `whanicu`→90W, `b4chp`→B₄C, `s2advanced`→S-2 glass, `pboepoxy`→PBO). The old
  keys still resolve, so saved scenarios load. `al7075` was defined twice.
- Mis-stated grades: the 93 % tungsten alloy was labelled ASTM B777 class 3 with
  swaged-rod strength; sintered B777 grades (90, 93, 95 %W) are now separate from
  swaged long-rod stock. Tantalum had cold-worked strengths; it is annealed
  now. Composite entries that used unidirectional-tape strengths (UHMWPE,
  S-2 glass, carbon/epoxy) now use cross-ply / woven / quasi-isotropic values.
  B₄C toughness was over-stated (3.0, not 4.3 MPa·m^½); ALON, AlN, ZTA, zirconia,
  AD-85 and silicon carbide now carry the datasheet values.

New: HY-80/100/130, 4340, 300M, Hadfield manganese steel, 304 stainless,
magnesium AZ31B, aluminium 2519, 90 % and 95 % tungsten alloys, lead, AD-96
alumina, reaction-bonded SiC, sapphire, ALON, spinel, float and borosilicate
glass, concrete and UHPFRC, HDPE and nylon 6/6.

The measured efficiency of the armour materials against published bands is
checked by `tools/validate-materials.mjs` and `tools/validate-ceramics.mjs`
(results in §3.6a).

### 8.1 Textolite and the Soviet laminate glacis

`textolite` is a phenolic–cotton laminate of the PTK class, the filler used
between steel plates in Soviet combination glacis armour from the T-64 onward.
It is in the database as a genuinely soft, light, weak material — roughly a
fifth the density of steel and a tenth its tensile strength — because that is
what it is. It does not stop rounds; it is there to add line-of-sight
thickness and disrupt a jet for very little mass.

The `t72-ural-ufp`, `t72b-ufp` and `t90a-ufp` presets use it. Their layer
stacks (80/105/20 mm at 68° for the T-72 Ural, and so on) are **representative
published figures, not measurements**, and the elastic and failure constants
for the laminate are class-typical rather than lot-specific. The geometry is
asserted in CI; the penetration result the model produces from that geometry
is not, and should not be quoted as an armour-performance figure.

### 8.2 The historic ammunition catalogue

`src/ui/ammo.js` holds 46 reconstructed service rounds from 1939 to 2016
(among them the Jagdtiger and Maus 12.8 cm PzGr. 43 and HE shell, the ISU-152's
BR-540, the Pershing's M82, the Chieftain's L15 APDS, modern rods from M829 and
3BM32 to M829A4 and 3BM59/60, CHARM 3, and the Bradley's 25 mm M919) plus 12 historical
catalogue names that carry the generic type settings. They are selectable
independently of the scenario presets so one target can be shot with several
generations of round, and the picker groups them by era. Its header documents
the provenance in full; the three things that matter most:

- **Muzzle velocity is used as the striking velocity.** There is no exterior
  ballistics in this simulation, so every round arrives as though fired at
  point blank. A round quoted at 1700 m/s does not arrive at 1700 m/s at
  2000 m, and the model will happily let you forget that.
- **Sub-calibre rod and core dimensions are reconstructions.** Calibre,
  projectile mass and muzzle velocity are the widely published figures. `rodD`
  and `rodLd` for modern APFSDS, and APDS core sizes, mostly are not; the rod
  geometry is what is simulated (§2.4), so it is chosen to be plausible for
  the round's generation and published overall length, not taken from a
  drawing.
- **Core materials are a class, not a specification** — steel, tungsten
  carbide, tungsten heavy alloy, depleted uranium.

So the catalogue is a set of plausible reconstructions with correct mass and
velocity, not a data table, and the penetration figures it produces inherit
that status. CI asserts that every entry meshes and fires with finite stats,
and that the 1939 and 2003 rounds do not land in the same place. It does not
assert any round's penetration against any plate, because there is nothing
here to validate that against.

---

## 9. Extension points

The layering is deliberate, so a better model can replace a worse one without
touching anything else:

| Subsystem | File | Replaceable with |
|---|---|---|
| Constitutive calibration | `materials/derive.js` | ordinary state-based PD, correspondence models |
| Force integration | `sim/pd/solver.js` | higher-order integrator, GPU/WASM kernel |
| Discretisation | `sim/pd/domain.js` | adaptive refinement, dual-horizon PD |
| Failure | `sim/pd/solver.js` | energy-based criterion once Δ is sub-millimetre |
| Detonation | `sim/explosive.js` | JWL equation of state, programmed burn |
| Fragment transport | `sim/fragments.js` | THOR equations, drag by presented area |
| Component vulnerability | `sim/internals.js` | real vulnerability tables |
| Analytic checks | `sim/analytics.js` | Walker–Anderson, Lanz–Odermatt |

The renderer reads simulation state and never writes it, so none of the above
requires touching the view layer.
