/**
 * RENDERER
 * ========
 *
 * Strictly a view. It reads the simulation state (or a recorded frame of it)
 * and draws it. It never decides an outcome, never moves a node and never
 * substitutes an effect for something the solver did not compute.
 *
 * The 2.5-D presentation is an extrusion of the simulated cross-section along
 * the out-of-plane slab depth: every solid is drawn as a back face, a swept
 * side and a lit front face. The geometry of all three comes from the same
 * simulated outline, so the "3-D" look cannot drift away from the physics.
 *
 * Drawing order
 *   1  background, scale grid
 *   2  far-field armour outside the meshed corridor (static, undeformed)
 *   3  internal components
 *   4  peridynamic nodes: extruded shadow pass, then the lit field pass
 *   5  ballistic fragments and their trails
 *   6  the rigid projectile while it is still in flight
 *   7  overlays: shot line, corridor bounds, measurements, selection
 */

import { UI, RAMP_DAMAGE, RAMP_PLASTIC, RAMP_TEMP, RAMP_VELOCITY, RAMP_STRESS, FIELD_SCALES, rgb, shade, hexToRgb } from './palette.js';
import { NodeGL, kernelLatticeSum } from './nodegl.js';
import { clamp, DEG, polyBounds } from '../core/math.js';
import { modulePoly, MODULE_TYPES } from '../sim/scene.js';
import { worldPrims } from '../sim/modules.js';
import { ROLE } from '../sim/pd/domain.js';

const apheModels = new WeakMap();

/** Decorative section details, fitted to the actual shell and cavity bounds.
 * These are a generic game illustration, never meshed or used as fuze data.
 * The body/cap silhouette and the full filler boundary still come from p.parts.
 */
/** Keep the part of a polygon on the side nx*x + ny*y >= off. */
export function keepSide(poly, nx, ny, off) {
  const out = [];
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const x0 = poly[i * 2], y0 = poly[i * 2 + 1];
    const j = (i + 1) % n, x1 = poly[j * 2], y1 = poly[j * 2 + 1];
    const d0 = nx * x0 + ny * y0 - off, d1 = nx * x1 + ny * y1 - off;
    if (d0 >= 0) out.push(x0, y0);
    if ((d0 >= 0) !== (d1 >= 0)) { const t = d0 / (d0 - d1); out.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); }
  }
  return out;
}

/** A plate perforated in flight, as the pieces either side of its hole. */
export function holedPieces(L) {
  const poly = Array.from(L.poly);
  const h = L.hole;
  if (!h) return [poly];
  const [tx, ty] = L.tangent;
  const c = tx * h.x + ty * h.y;
  return [keepSide(poly, tx, ty, c + h.half), keepSide(poly, -tx, -ty, -(c - h.half))].filter((q) => q.length >= 6);
}

/** Out-of-plane centre of a shape primitive, for drawing order. */
function primZ(q) {
  if (q.k === 'cap') return 0.5 * (q.a[2] + q.b[2]);
  return q.c ? q.c[2] : 0;
}

/** Kinetic shells with a charge are always drawn as a cutaway (see drawProjectile). */
export const CUTAWAY_TYPES = new Set(['aphe', 'apbc', 'sapc', 'apheds']);

export function apheSectionDetails(p) {
  if (apheModels.has(p)) return apheModels.get(p);
  const body = p.parts.find(q => q.role === 1), filler = p.parts.find(q => q.role === 3);
  if (!body || !filler) return [];
  const b = polyBounds(body.poly), f = polyBounds(filler.poly);
  const L = b.x1 - b.x0, R = (b.y1 - b.y0) / 2, C = f.x1 - f.x0;
  const details = [];
  const add = (label, pts, color, dark = color) => details.push({label, poly:Float64Array.from(pts), color, dark});
  const rect = (label, x0, x1, y0, y1, color, dark) => add(label,[x0,y0,x1,y0,x1,y1,x0,y1],color,dark);
  // A copper driving band appears as two exposed edges in longitudinal section.
  for (const side of [-1, 1]) {
    rect('driving band',b.x0+L*.13,b.x0+L*.20,side*R*.78,side*R*.99,'#d9a068','#714529');
    rect('band groove',b.x0+L*.157,b.x0+L*.167,side*R*.80,side*R*.99,'#815032');
    // Sparse diagonal cut-face marks on the thick rear casing wall.
    for (let i=0;i<7;i++) {
      const x=b.x0+L*(.24+i*.052);
      add('steel section hatch',[x,side*R*.70,x+L*.012,side*R*.70,x+L*.036,side*R*.94,x+L*.024,side*R*.94],'#82909b');
    }
  }
  // A bevel follows the existing rectangular cavity; the colored charge remains
  // visible inside it. Rounded corners are surface shading, not a new void.
  const inset=Math.min(C*.05,R*.07), r=R*.08;
  add('cavity bevel',[f.x0,f.y0,f.x1-r,f.y0,f.x1,f.y0+r,f.x1,f.y1-r,f.x1-r,f.y1,f.x0,f.y1], '#61717c','#29343e');
  add('exposed filler',[f.x0+inset,f.y0+inset,f.x1-r,f.y0+inset,f.x1-inset,f.y0+r,f.x1-inset,f.y1-r,f.x1-r,f.y1-inset,f.x0+inset,f.y1-inset],filler.mat.color,filler.mat.color2||filler.mat.color);
  // Stylized base plug, fuze housing and short booster, drawn inside the casing.
  const plugX=b.x0+L*.018, neckX=f.x0+C*.08, endX=f.x0+C*.23;
  rect('base plug',plugX,b.x0+L*.085,-R*.52,R*.52,'#a5afb5','#45515b');
  add('base fuze housing',[plugX,-R*.30,f.x0,-R*.30,neckX,-R*.20,neckX,R*.20,f.x0,R*.30,plugX,R*.30],'#c4aa72','#6b5738');
  rect('fuze channel',plugX,neckX,-R*.065,R*.065,'#323e49');
  rect('booster',neckX,endX,-R*.19,R*.19,'#b5bac0','#687580');
  for(let i=0;i<4;i++) {
    const x=plugX+(f.x0-plugX)*(.18+i*.18);
    rect('plug thread',x,x+L*.005,-R*.32,R*.32,'#796a4e');
  }
  apheModels.set(p,details);
  return details;
}

/**
 * THREE STACKED CANVASES
 * ----------------------
 * The draw order that the scene needs is: plates, then the node field over
 * them, then fragments and overlays over that. A single GPU canvas cannot be
 * interleaved with a 2-D one, so the layers are stacked instead:
 *
 *   base (2-D, opaque)      background, grid, plates, components
 *   field (WebGL, alpha)    the peridynamic node field
 *   fx   (2-D, alpha)       fragments, trails, in-flight projectile, overlays
 *
 * All three share one camera and one pixel ratio, so they stay registered.
 * If WebGL is unavailable — or the context is lost, which iOS does on
 * backgrounding — the node field is drawn on the base canvas by the original
 * Canvas 2-D path and everything still works.
 */
export class Renderer {
  constructor(canvases, camera) {
    const c = canvases instanceof HTMLCanvasElement ? { base: canvases } : canvases;
    this.canvas = c.base;
    this.ctx = c.base.getContext('2d', { alpha: false });
    this.fxCanvas = c.fx || null;
    this.fx = this.fxCanvas ? this.fxCanvas.getContext('2d', { alpha: true }) : this.ctx;
    this.glCanvas = c.field || null;
    this.field = this.glCanvas ? NodeGL.create(this.glCanvas) : null;
    if (this.glCanvas && !this.field) this.glCanvas.style.display = 'none';
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.cam = camera;
    this.opts = {
      field: 'material',
      showGrid: true,
      showCorridor: false,
      showVectors: false,
      showFragments: true,
      showTrails: true,
      showFarField: true,
      smooth: true,
      extrude: true,
      nodeGain: 1.0,
      velScale: FIELD_SCALES.velocity,
      stressScale: FIELD_SCALES.stress,
    };
    this.matColorCache = new Map();
    this.selection = null;
    this.hover = null;
    this.frameOverride = null;   // a recorded frame to draw instead of live state
  }

  /** Pixel ratio comes from the performance governor, not from the device. */
  setPixelRatio(r) { this.pixelRatio = Math.max(0.5, r); }

  resize() {
    const dpr = this.pixelRatio;
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    if (this.fxCanvas && (this.fxCanvas.width !== w || this.fxCanvas.height !== h)) {
      this.fxCanvas.width = w; this.fxCanvas.height = h;
    }
    if (this.field) this.field.resize(w, h);
    this.cam.resize(w, h, dpr);
    this.dpr = dpr;
  }

  /**
   * The path that actually drew the last frame, not the one that is available.
   * The renderer can fall back to Canvas 2-D per frame (context loss, or a
   * zoom past the GPU's point-size limit), and a diagnostics panel that keeps
   * claiming "WebGL 2" through that is reporting a capability rather than what
   * happened.
   */
  get backend() {
    if (!this.field || this.field.lost) return 'Canvas 2D';
    if (this.lastPathGL === false) return 'Canvas 2D (zoom past GPU point limit)';
    return this.field.isGL2 ? 'WebGL 2' : 'WebGL 1';
  }

  matColor(key) {
    let c = this.matColorCache.get(key);
    if (!c) { c = hexToRgb(key); this.matColorCache.set(key, c); }
    return c;
  }

  draw(world) {
    this.resize();
    const ctx = this.ctx, cam = this.cam;
    const W = cam.w, H = cam.h;

    if (!this.bgGrad || this.bgH !== H) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, UI.bg1); g.addColorStop(1, UI.bg0);
      this.bgGrad = g; this.bgH = H;
    }
    ctx.fillStyle = this.bgGrad; ctx.fillRect(0, 0, W, H);

    if (this.opts.showGrid) this.drawGrid();

    const frame = this.frameOverride;
    this.drawScene(world);
    this.drawModules(world);

    const useGL = this.field && !this.field.lost && !this.nodesTooLargeForGL(world);
    // Whenever the frame is NOT going to GL, the GL canvas has to stop showing
    // its last frame - it sits directly over the 2-D nodes, so a stale image
    // there reads as the simulation having frozen. Clearing covers the case
    // where the context is still alive (the point-size fallback); hiding the
    // element covers context loss, where the clear cannot be issued at all.
    this.lastPathGL = useGL;
    if (this.glCanvas) {
      if (useGL) this.field.clear();
      const vis = useGL ? '' : 'hidden';
      if (this.glCanvas.style.visibility !== vis) this.glCanvas.style.visibility = vis;
    }
    if (world.domain) {
      if (useGL) this.drawNodesGL(world, frame);
      else this.drawNodes(world, frame);
    }

    if (this.fx !== ctx) this.fx.clearRect(0, 0, W, H);
    const save = this.ctx;
    this.ctx = this.fx;                       // overlay layer
    if (this.opts.showFragments) this.drawFragments(world, frame);
    this.drawProjectile(world, frame);
    this.drawOverlays(world);
    if (world.domain && this.opts.showVectors) this.drawVectors(world, frame);
    this.ctx = save;
  }

  // ------------------------------------------------------- GPU node field

  /**
   * Normalised field value per node, for the GPU path. Reads the recorded
   * frame when one is being scrubbed so a replayed frame shows the field as it
   * was, not as it is now.
   */
  fillFieldBuffers(world, frame) {
    const d = world.domain, f = this.field;
    const n = frame && frame.px ? frame.n : d.n;
    f.ensure(n);
    if (f.colourStamp !== d) f.uploadColours(d, hexToRgb);

    const pos = f.pos, val = f.val, flag = f.flag;
    const mode = this.opts.field;
    const S = FIELD_SCALES;

    // A 3-D RUN IN THE 2-D VIEW IS A SECTION
    // The 3-D lattice has many layers of nodes behind one another. Drawn
    // flat they would pile up in the same pixels, so this view shows only the
    // layer on the plane of symmetry - the cut through the middle of the
    // shot, which is the picture the 2-D engine draws.
    const cut = this.sectionCut(d);
    if (frame && frame.px) {
      const px = frame.px, py = frame.py, alv = frame.alv, pz = cut ? frame.pz : null;
      const src = mode === 'material' || mode === 'damage' ? frame.dmg
        : mode === 'plastic' ? frame.pls
          : mode === 'temp' ? frame.tmp
            : mode === 'velocity' ? frame.vel : frame.str;
      for (let i = 0; i < n; i++) {
        pos[i * 2] = px[i]; pos[i * 2 + 1] = py[i];
        val[i] = src[i] * (1 / 255);
        flag[i] = (alv[i] & 1) && !(pz && pz[i] >= cut) ? ((alv[i] & 2) ? 3 : 1) : 0;
      }
    } else {
      const px = d.px, py = d.py, alive = d.alive, flags = d.flags, pz = cut ? d.pz : null;
      for (let i = 0; i < n; i++) {
        pos[i * 2] = px[i]; pos[i * 2 + 1] = py[i];
        flag[i] = alive[i] && !(pz && pz[i] >= cut) ? ((flags[i] & 8) ? 3 : 1) : 0;
      }
      switch (mode) {
        case 'plastic':
          for (let i = 0; i < n; i++) {
            const pd = d.matTable[d.matIndex[i]].pd;
            val[i] = d.plStrain[i] / Math.max(pd.epsF * S.plasticSpan, 1e-4);
          }
          break;
        case 'temp':
          for (let i = 0; i < n; i++) val[i] = (d.temp[i] - 293) / S.tempSpan;
          break;
        case 'velocity':
          for (let i = 0; i < n; i++) {
            val[i] = Math.sqrt(d.vx[i] * d.vx[i] + d.vy[i] * d.vy[i]) / this.opts.velScale;
          }
          break;
        case 'stress':
          for (let i = 0; i < n; i++) val[i] = 0.5 + d.virial[i] / (2 * this.opts.stressScale);
          break;
        default:
          for (let i = 0; i < n; i++) val[i] = d.damage[i];
      }
    }
    return n;
  }

  /** Thickness of the section shown for a 3-D domain (0 for a 2-D one). */
  sectionCut(d) { return d && d.dim === 3 ? d.dx * 1.0 : 0; }

  /** Is node i hidden because it is behind the section plane? */
  behindSection(d, i, frame) {
    const cut = this.sectionCut(d);
    if (!cut) return false;
    const pz = frame && frame.pz ? frame.pz : d.pz;
    return pz[i] >= cut;
  }

  /** Node sprite size in device pixels at the current zoom. */
  nodePointSize(world) {
    const d = world.domain;
    if (!d) return 0;
    return Math.max(1, d.dx * this.cam.scale * this.opts.nodeGain * 1.42);
  }

  /**
   * True when the zoom has taken the node sprites past what GL_POINTS can
   * draw. Clamping instead would open gaps between nodes and make solid
   * material look porous, so the frame goes to the Canvas 2-D path.
   */
  nodesTooLargeForGL(world) {
    if (!world.domain || !this.field) return false;
    return this.nodePointSize(world) > this.field.maxPointSize;
  }

  /**
   * Kernel radius in lattice spacings for the smooth surface. 1.6 overlaps each
   * node with its four edge and four diagonal neighbours, which is the smallest
   * radius that still gives a flat edge a straight, level contour.
   */
  static get SMOOTH_RADIUS() { return 1.6; }

  /** Lattice sum for a kernel of `ratio` spacings, cached by value. */
  kernelSum(ratio) {
    const key = Math.round(ratio * 100);
    if (!this._ksum) this._ksum = new Map();
    let s = this._ksum.get(key);
    if (s === undefined) { s = kernelLatticeSum(key / 100); this._ksum.set(key, s); }
    return s;
  }

  /**
   * The corridor's lateral band in screen space, for clipping the extruded
   * copy of the node surface. Outside the band the far field draws its own back
   * face; the two meet at this line.
   */
  corridorBand(d) {
    const cam = this.cam;
    const [cx, cy] = cam.toScreen(d.ox, d.oy);
    const half = (d.width * 0.5 - this.edgeMargin(d)) * cam.scale;
    return { cx, cy, lx: d.bx, ly: -d.by, lo: -half, hi: half };
  }

  drawNodesGL(world, frame) {
    const n = this.fillFieldBuffers(world, frame);
    const size = this.nodePointSize(world);

    // Smooth surface: continuum bodies drawn as a contour of the accumulated
    // node field, not as a grid of squares. Falls back to the discrete path
    // when the toggle is off, the programs did not build, or the zoom has taken
    // the kernel past the GPU point-size ceiling.
    if (this.opts.smooth && this.field.smoothOK) {
      const cell = world.domain.dx * this.cam.scale;
      const radiusPx = Math.max(Renderer.SMOOTH_RADIUS * this.opts.nodeGain * cell, 1.6);
      if (radiusPx * 2 <= this.field.maxPointSize) {
        const drawn = this.field.drawSmooth({
          count: n,
          cam: this.cam,
          mode: this.opts.field,
          radiusPx,
          norm: 1 / this.kernelSum(radiusPx / Math.max(cell, 1e-6)),
          extrude: this.extrudeVec(),
          band: this.corridorBand(world.domain),
          alpha: 1,
        });
        if (drawn) {
          // detached nodes as individual pieces (a lone node is below the
          // surface threshold and would otherwise vanish)
          this.field.drawPoints({
            count: n,
            cam: this.cam,
            mode: this.opts.field,
            pointSize: Math.min(Math.max(size * 0.8, 2), this.field.maxPointSize),
            extrude: null,
            alpha: 1,
            onlyFree: true,
            skipUpload: true,
          });
          return;
        }
      }
    }
    this.field.drawPoints({
      count: n,
      cam: this.cam,
      mode: this.opts.field,
      pointSize: Math.min(size, this.field.maxPointSize),
      extrude: this.nodeExtrudeVec(size),
      alpha: 1,
    });
  }

  // ------------------------------------------------------------------ grid

  drawGrid() {
    const ctx = this.ctx, cam = this.cam;
    // choose a spacing that lands between 60 and 220 px
    let step = 0.001;
    const nice = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5];
    for (const s of nice) { step = s; if (s * cam.scale > 60) break; }
    const [wx0, wy1] = cam.toWorld(0, 0);
    const [wx1, wy0] = cam.toWorld(cam.w, cam.h);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(wx0 / step) * step; x < wx1; x += step) {
      const [sx] = cam.toScreen(x, 0);
      ctx.moveTo(sx, 0); ctx.lineTo(sx, cam.h);
    }
    for (let y = Math.floor(wy0 / step) * step; y < wy1; y += step) {
      const [, sy] = cam.toScreen(0, y);
      ctx.moveTo(0, sy); ctx.lineTo(cam.w, sy);
    }
    ctx.strokeStyle = UI.grid; ctx.stroke();

    // scale bar
    const px = step * cam.scale;
    const label = step >= 1 ? `${step} m` : `${Math.round(step * 1000)} mm`;
    ctx.save();
    ctx.translate(18 * this.dpr, cam.h - 26 * this.dpr);
    ctx.strokeStyle = UI.dim; ctx.lineWidth = 1.5 * this.dpr;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(px, 0);
    ctx.moveTo(0, -5 * this.dpr); ctx.lineTo(0, 5 * this.dpr);
    ctx.moveTo(px, -5 * this.dpr); ctx.lineTo(px, 5 * this.dpr);
    ctx.stroke();
    ctx.fillStyle = UI.dim;
    ctx.font = `${11 * this.dpr}px ui-monospace, monospace`;
    ctx.fillText(label, 2 * this.dpr, -8 * this.dpr);
    ctx.restore();
  }

  // ------------------------------------------------------------ scene solids

  /** Extrusion offset in pixels for the 2.5-D look on scene-scale solids. */
  extrudeVec() {
    if (!this.opts.extrude) return [0, 0];
    const d = clamp(this.cam.scale * 0.015, 3, 22) * this.dpr;
    return [d * 0.55, -d * 0.42];
  }

  /**
   * Extrusion for the node field. It has to scale with the *node* size, not
   * with the zoom: a scene-sized offset applied per node smears the whole body
   * into a dark ghost instead of giving it thickness.
   */
  nodeExtrudeVec(size) {
    if (!this.opts.extrude) return [0, 0];
    const d = clamp(size * 0.42, 0.8, 7 * this.dpr);
    return [d * 0.8, -d * 0.62];
  }

  polyPath(poly) {
    const ctx = this.ctx, cam = this.cam;
    ctx.beginPath();
    for (let i = 0; i < poly.length; i += 2) {
      const [sx, sy] = cam.toScreen(poly[i], poly[i + 1]);
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
  }

  drawScene(world) {
    const ctx = this.ctx;
    const [ex, ey] = this.extrudeVec();
    const dom = world.domain;
    // The static plate and the corridor are one decision, not two: drawing the
    // undeformed plate inside the corridor would paint intact armour straight
    // over the channel the solver opened, which is the renderer contradicting
    // the simulation. The far field is therefore CLIPPED to lie outside the
    // corridor, rather than painted and then punched out - a punch-out leaves
    // an anti-aliased hairline of background along every cut edge, which is
    // the seam that used to run across the plate.
    if (!this.opts.showFarField) return;
    ctx.save();
    if (dom) {
      // Clip to everything except the corridor's lateral band, pulled in by the
      // width of the CLAMPED rows at each corridor edge. Those rows are held at
      // their reference positions by the boundary condition, so inside that
      // margin the meshed plate is by construction identical to the undeformed
      // plate: drawing the exact far-field geometry there shows the same thing
      // the nodes would, with the true face lines instead of a lattice
      // staircase, and it means the seam between the two never falls on an
      // anti-aliased node contour. Only the lateral edges are inset: the front
      // and back faces of the corridor are the real surfaces of the plate and
      // must stay clear, or an opened channel would have intact armour behind it.
      ctx.beginPath();
      ctx.rect(0, 0, this.cam.w, this.cam.h);
      this.corridorPath(dom, this.edgeMargin(dom), true);
      ctx.clip('evenodd');
    }
    const passed = [];
    for (const L of world.scene.activeLayers()) {
      // a plate perforated in flight was never meshed: drawn whole, with its
      // hole, below - not with the simulated corridor cut out of it
      if (L.passed) { passed.push(L); continue; }
      const lit = this.farFieldColour(L);

      // back face (extruded depth): the node surface's own dark copy is the
      // lit colour at half brightness, so the two must be drawn the same way
      if (this.opts.extrude) {
        ctx.save();
        ctx.translate(ex, ey);
        this.polyPath(L.poly);
        ctx.fillStyle = shade(lit, 0.5);
        ctx.fill();
        ctx.restore();
      }

      // front face: flat, in exactly the colour an undamaged node is drawn in,
      // so the corridor and the far field read as one plate
      this.polyPath(L.poly);
      ctx.fillStyle = rgb(lit.map((v) => Math.round(v)));
      ctx.fill();

      if (this.selection && this.selection.kind === 'layer' && this.selection.id === L.id) {
        ctx.lineWidth = 2.5 * this.dpr;
        ctx.strokeStyle = UI.accent;
        ctx.stroke();
      }
    }
    ctx.restore();
    for (const L of passed) {
      const lit = this.farFieldColour(L);
      for (const piece of holedPieces(L)) {
        if (this.opts.extrude) {
          ctx.save(); ctx.translate(ex, ey);
          this.polyPath(piece); ctx.fillStyle = shade(lit, 0.5); ctx.fill();
          ctx.restore();
        }
        this.polyPath(piece);
        ctx.fillStyle = rgb(lit.map((v) => Math.round(v)));
        ctx.fill();
      }
    }
  }

  /** Width, in metres, of the clamped rows at each lateral corridor edge. */
  edgeMargin(d) {
    return Math.min(d.delta * 0.8, d.width * 0.25);
  }

  /** The colour an undamaged node of this layer's material is drawn in. */
  farFieldColour(L) {
    const base = this.matColor(L.mat.color);
    return [Math.min(255, base[0] * 1.14), Math.min(255, base[1] * 1.14), Math.min(255, base[2] * 1.14)];
  }

  polyGradient(poly, base, dark) {
    const ctx = this.ctx, cam = this.cam;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < poly.length; i += 2) {
      x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]);
      y0 = Math.min(y0, poly[i + 1]); y1 = Math.max(y1, poly[i + 1]);
    }
    const [sx0, sy0] = cam.toScreen(x0, y1);
    const [sx1, sy1] = cam.toScreen(x1, y0);
    const g = ctx.createLinearGradient(sx0, sy0, sx1, sy1);
    g.addColorStop(0, shade(base, 1.12));
    g.addColorStop(0.55, rgb(base));
    g.addColorStop(1, shade(dark, 1.0));
    return g;
  }

  /**
   * The corridor rectangle. `inset` pulls the two lateral edges in by that many
   * metres; `append` adds it as a sub-path to whatever path is already open
   * instead of starting a new one (needed to build an even-odd clip).
   */
  corridorPath(d, inset = 0, append = false) {
    const ctx = this.ctx, cam = this.cam;
    const hw = d.width / 2 - inset;
    const pts = [
      [d.ox + d.bx * -hw, d.oy + d.by * -hw],
      [d.ox + d.ax * d.length + d.bx * -hw, d.oy + d.ay * d.length + d.by * -hw],
      [d.ox + d.ax * d.length + d.bx * hw, d.oy + d.ay * d.length + d.by * hw],
      [d.ox + d.bx * hw, d.oy + d.by * hw],
    ];
    if (!append) ctx.beginPath();
    pts.forEach((p, i) => {
      const [sx, sy] = cam.toScreen(p[0], p[1]);
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
  }

  /**
   * Screen-space silhouette of one shape primitive in the scene plane (see
   * sim/modules.js). Built as a polygon through the camera, so it follows any
   * camera transform exactly.
   */
  primPath(q) {
    const cam = this.cam, path = new Path2D();
    const N = 28;
    const put = (pts) => {
      pts.forEach(([x, y], k) => { const [sx, sy] = cam.toScreen(x, y); if (k) path.lineTo(sx, sy); else path.moveTo(sx, sy); });
      path.closePath();
    };
    const rot = (dx, dy) => [dx * q.cs - dy * q.sn, dx * q.sn + dy * q.cs];
    if (q.k === 'ell') {
      const pts = [];
      for (let k = 0; k < N; k++) {
        const a = (k / N) * 2 * Math.PI;
        const [dx, dy] = rot(Math.cos(a) * q.r[0], Math.sin(a) * q.r[1]);
        pts.push([q.c[0] + dx, q.c[1] + dy]);
      }
      put(pts);
    } else if (q.k === 'cap') {
      const ax = q.a[0], ay = q.a[1], bx = q.b[0], by = q.b[1];
      const L = Math.hypot(bx - ax, by - ay);
      const th = L > 1e-9 ? Math.atan2(by - ay, bx - ax) : 0;
      const pts = [];
      for (let k = 0; k <= N / 2; k++) {
        const a = th + Math.PI / 2 + (k / (N / 2)) * Math.PI;
        pts.push([ax + Math.cos(a) * q.r, ay + Math.sin(a) * q.r]);
      }
      for (let k = 0; k <= N / 2; k++) {
        const a = th - Math.PI / 2 + (k / (N / 2)) * Math.PI;
        pts.push([bx + Math.cos(a) * q.r, by + Math.sin(a) * q.r]);
      }
      put(pts);
    } else if (q.k === 'box' || q.k === 'cyl') {
      let hx, hy;
      if (q.k === 'box') { hx = q.h[0]; hy = q.h[1]; }
      else if (q.axis === 'x') { hx = q.hl; hy = q.r; }
      else if (q.axis === 'y') { hx = q.r; hy = q.hl; }
      else { hx = q.r; hy = q.r; }
      if (q.k === 'cyl' && q.axis === 'z') {
        const pts = [];
        for (let k = 0; k < N; k++) { const a = (k / N) * 2 * Math.PI; pts.push([q.c[0] + Math.cos(a) * q.r, q.c[1] + Math.sin(a) * q.r]); }
        put(pts);
      } else {
        put([[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([dx, dy]) => { const [rx, ry] = rot(dx, dy); return [q.c[0] + rx, q.c[1] + ry]; }));
      }
    }
    return path;
  }

  drawModules(world) {
    const ctx = this.ctx;
    const [ex, ey] = this.extrudeVec();
    for (const m of world.scene.modules) {
      const spec = MODULE_TYPES[m.type] || MODULE_TYPES.void;
      const poly = modulePoly(m);
      const c = this.matColor(spec.color);
      const selected = this.selection && this.selection.kind === 'module' && this.selection.id === m.id;
      // the component's own box: a faint outline, so its extent can be seen
      // and picked; the shape inside it is what a strike has to meet
      this.polyPath(poly);
      ctx.setLineDash([4 * this.dpr, 4 * this.dpr]);
      ctx.lineWidth = (selected ? 2 : 1) * this.dpr;
      ctx.strokeStyle = selected ? UI.accent : `rgba(${c[0]},${c[1]},${c[2]},0.35)`;
      ctx.stroke();
      ctx.setLineDash([]);

      // far side first, so the near arm and leg sit over the body
      const prims = [...worldPrims(m)].sort((a, b) => primZ(a) - primZ(b));
      const paths = prims.map((q) => this.primPath(q));
      if (this.opts.extrude) {
        ctx.save(); ctx.translate(ex, ey);
        ctx.fillStyle = shade(c, 0.35);
        for (const pth of paths) ctx.fill(pth);
        ctx.restore();
      }
      const a = m.state === 'destroyed' ? 0.38 : m.state === 'damaged' ? 0.62 : 1;
      prims.forEach((q, k) => {
        const near = primZ(q) > 0.02;
        const lift = q.part === 'head' || q.part === 'lens' ? 1.18 : near ? 1.08 : 0.92;
        const cc = [Math.min(255, c[0] * lift * a), Math.min(255, c[1] * lift * a), Math.min(255, c[2] * lift * a)];
        ctx.fillStyle = `rgba(${cc[0] | 0},${cc[1] | 0},${cc[2] | 0},0.92)`;
        ctx.fill(paths[k]);
        ctx.lineWidth = 0.9 * this.dpr;
        ctx.strokeStyle = `rgba(${Math.min(255, c[0] * 1.4) | 0},${Math.min(255, c[1] * 1.4) | 0},${Math.min(255, c[2] * 1.4) | 0},0.9)`;
        ctx.stroke(paths[k]);
      });

      if (m.state !== 'ok') {
        ctx.save();
        const union = new Path2D();
        for (const pth of paths) union.addPath(pth);
        ctx.clip(union);
        ctx.strokeStyle = m.state === 'destroyed' ? UI.danger : UI.warn;
        ctx.lineWidth = 1.2 * this.dpr;
        const [bx0, by0] = this.cam.toScreen(m.x - m.w, m.y - m.h);
        const [bx1, by1] = this.cam.toScreen(m.x + m.w, m.y + m.h);
        ctx.beginPath();
        for (let x = Math.min(bx0, bx1) - 60 * this.dpr; x < Math.max(bx0, bx1); x += 7 * this.dpr) {
          ctx.moveTo(x, Math.min(by0, by1)); ctx.lineTo(x + 60 * this.dpr, Math.max(by0, by1));
        }
        ctx.stroke();
        ctx.restore();
      }

      if (this.cam.scale > 200) {
        const [lx, ly] = this.cam.toScreen(m.x, m.y + m.h * 0.5);
        ctx.fillStyle = UI.ink;
        ctx.font = `${10 * this.dpr}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(m.label || spec.label, lx, ly - 4 * this.dpr);
        ctx.textAlign = 'left';
      }
    }
  }

  // ------------------------------------------------------- peridynamic field

  nodeColor(d, i, frame) {
    const mode = this.opts.field;
    const dmg = frame ? frame.dmg[i] / 255 : d.damage[i];
    // ERA DETONATION PRODUCTS
    // The charge keeps its mass when it functions (sim/era.js) but it is gas,
    // not plate. Coloured by material and darkened by damage - which is 1.0,
    // since every bond on it is broken - it rendered as near-black and the
    // detonation was invisible: the cassette went off and nothing on screen
    // said so. It is drawn here as hot gas cooling as it disperses. The
    // brightness is the node's own speed, so this is simulation state being
    // displayed, not an effect played over the top.
    const isGas = frame ? (frame.alv && (frame.alv[i] & 4)) : (d.flags[i] & 16);
    if (isGas && (mode === 'material' || mode === 'damage')) {
      const sp = frame
        ? (frame.vel ? frame.vel[i] / 255 : 0.5)
        : Math.hypot(d.vx[i], d.vy[i]) / 900;
      const g = clamp(sp, 0, 1);
      return [255, 90 + 150 * g, 30 + 70 * g];
    }
    switch (mode) {
      case 'damage': return RAMP_DAMAGE(dmg);
      case 'plastic': {
        const pd = d.matTable[d.matIndex[i]].pd;
        return RAMP_PLASTIC(clamp(d.plStrain[i] / Math.max(pd.epsF * 3, 1e-4), 0, 1));
      }
      case 'temp': {
        const t = frame ? 293 + frame.tmp[i] * 8 : d.temp[i];
        return RAMP_TEMP(clamp((t - 293) / 1200, 0, 1));
      }
      case 'velocity': {
        const v = Math.hypot(d.vx[i], d.vy[i]);
        return RAMP_VELOCITY(clamp(v / this.opts.velScale, 0, 1));
      }
      case 'stress':
        return RAMP_STRESS(clamp(0.5 + d.virial[i] / (2 * this.opts.stressScale), 0, 1));
      case 'material':
      default: {
        const m = d.matTable[d.matIndex[i]].mat;
        const base = this.matColor(m.color);
        // undamaged material is drawn a little brighter than its flat swatch so
        // the meshed corridor reads as the same plate as the static far field
        const f = 1.14 - 0.72 * dmg;
        return [Math.min(255, base[0] * f), Math.min(255, base[1] * f), Math.min(255, base[2] * f)];
      }
    }
  }

  drawNodes(world, frame) {
    const ctx = this.ctx, cam = this.cam;
    const d = world.domain;
    const px = frame ? frame.px : d.px;
    const py = frame ? frame.py : d.py;
    const alv = frame ? frame.alv : null;
    const n = frame ? frame.n : d.n;
    const size = Math.max(1, d.dx * cam.scale * this.opts.nodeGain * 1.42);
    const half = size / 2;
    const [ex, ey] = this.nodeExtrudeVec(size);
    const cut = this.sectionCut(d);
    const pzs = cut ? (frame && frame.pz ? frame.pz : d.pz) : null;

    // cull to viewport
    const margin = size * 2;
    const inView = (sx, sy) => sx > -margin && sy > -margin && sx < cam.w + margin && sy < cam.h + margin;

    // pass 1: extruded depth — a single dark silhouette behind everything
    if (this.opts.extrude && size > 2) {
      ctx.save();
      ctx.translate(ex, ey);
      ctx.fillStyle = 'rgba(6,9,14,0.6)';
      for (let i = 0; i < n; i++) {
        if (alv ? !(alv[i] & 1) : !d.alive[i]) continue;
        if (cut && pzs[i] >= cut) continue;
        const [sx, sy] = cam.toScreen(px[i], py[i]);
        if (!inView(sx, sy)) continue;
        ctx.fillRect(sx - half, sy - half, size, size);
      }
      ctx.restore();
    }

    // pass 2: the field itself
    // Bucket by quantised colour so long runs share a fillStyle: with several
    // thousand nodes the style changes, not the rectangles, dominate the cost.
    const buckets = new Map();
    for (let i = 0; i < n; i++) {
      if (alv ? !(alv[i] & 1) : !d.alive[i]) continue;
      if (cut && pzs[i] >= cut) continue;
      const [sx, sy] = cam.toScreen(px[i], py[i]);
      if (!inView(sx, sy)) continue;
      const c = this.nodeColor(d, i, frame);
      const key = ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3);
      let arr = buckets.get(key);
      if (!arr) { arr = { c, pts: [] }; buckets.set(key, arr); }
      arr.pts.push(sx, sy);
    }
    for (const b of buckets.values()) {
      ctx.fillStyle = rgb([b.c[0] | 0, b.c[1] | 0, b.c[2] | 0]);
      const p = b.pts;
      for (let k = 0; k < p.length; k += 2) ctx.fillRect(p[k] - half, p[k + 1] - half, size, size);
    }

    // detached material gets a rim so spall reads as separate from the body
    if (size > 2.5) {
      ctx.strokeStyle = 'rgba(255,190,120,0.35)';
      ctx.lineWidth = Math.max(1, this.dpr * 0.8);
      ctx.beginPath();
      let count = 0;
      for (let i = 0; i < n && count < 3000; i++) {
        const free = alv ? (alv[i] & 2) : (d.flags[i] & 8);
        if (!free) continue;
        if (alv ? !(alv[i] & 1) : !d.alive[i]) continue;
        if (cut && pzs[i] >= cut) continue;
        const [sx, sy] = cam.toScreen(px[i], py[i]);
        if (!inView(sx, sy)) continue;
        ctx.rect(sx - half, sy - half, size, size);
        count++;
      }
      ctx.stroke();
    }

  }

  drawVectors(world, frame) {
    const ctx = this.ctx, cam = this.cam;
    const d = world.domain;
    const px = frame ? frame.px : d.px, py = frame ? frame.py : d.py;
    const stride = Math.max(1, Math.round(d.n / 900));
    const k = 0.00012 * cam.scale;
    ctx.strokeStyle = 'rgba(120,220,255,0.55)';
    ctx.lineWidth = 1 * this.dpr;
    ctx.beginPath();
    for (let i = 0; i < d.n; i += stride) {
      if (!d.alive[i] || this.behindSection(d, i, frame)) continue;
      const v = Math.hypot(d.vx[i], d.vy[i]);
      if (v < 25) continue;
      const [sx, sy] = cam.toScreen(px[i], py[i]);
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + d.vx[i] * k, sy - d.vy[i] * k);
    }
    ctx.stroke();
  }

  // -------------------------------------------------------------- fragments

  fragmentColor(a, vx, vy) {
    let c;
    switch (this.opts.field) {
      case 'damage': c = RAMP_DAMAGE(a.damage); break;
      case 'plastic': c = RAMP_PLASTIC(clamp(a.plastic, 0, 1)); break;
      case 'temp': c = RAMP_TEMP(clamp((a.temp - 293) / FIELD_SCALES.tempSpan, 0, 1)); break;
      case 'velocity': c = RAMP_VELOCITY(clamp(Math.hypot(vx, vy) / this.opts.velScale, 0, 1)); break;
      case 'stress': c = RAMP_STRESS(clamp(0.5 + a.stress / (2 * this.opts.stressScale), 0, 1)); break;
      default: {
        const factor = 1.14 - 0.72 * clamp(a.damage, 0, 1);
        c = this.matColor(a.materialColor).map((v) => v * factor);
      }
    }
    // Match the GPU's detached-node tint when that was the source view.
    if (this.lastPathGL && a.detached) c = [c[0] * 1.255, c[1] * 1.034, c[2] * 0.762];
    return rgb(c.map((v) => Math.round(clamp(v, 0, 255))));
  }

  drawFragments(world, frame) {
    const ctx = this.ctx, cam = this.cam;
    const list = frame ? frame.frags : world.fragments.list;
    if (!list || !list.length) return;

    // MOTION STREAKS
    // A fragment's trail used to be drawn as the polyline of its last dozen
    // recorded positions. Once loose material is flown ballistically a
    // fragment covers metres per step, so those polylines became long straight
    // needles with no fragment at the end of them (it was already off the
    // screen), and in replay nothing was drawn at all. A streak is now a short
    // tail along the fragment's own velocity: the length is the distance flown
    // in up to 0.4 ms of exposure, bounded by actual motion this frame. A new
    // particle has no past trajectory, and a finished view has no motion blur.
    if (this.opts.showTrails && (frame ? frame.state : world.state) !== 'done') {
      const cap = 26 * this.dpr, expo = 4e-4;
      const buckets = [[], [], []];                       // faint, mid, bright
      for (const f of list) {
        if (!frame && !f.alive) continue;
        const vx = frame ? f[2] : f.vx, vy = frame ? f[3] : f.vy;
        const v = Math.hypot(vx, vy);
        if (v < 60) continue;                             // resting or sliding: no streak
        const [sx, sy] = cam.toScreen(frame ? f[0] : f.x, frame ? f[1] : f.y);
        if (sx < -cap || sy < -cap || sx > cam.w + cap || sy > cam.h + cap) continue;
        const distance = frame ? (f[7] || 0) : (f.motionDistance || 0);
        const len = Math.min(cap, v * expo * cam.scale, distance * cam.scale);
        if (len < 2) continue;
        const ux = vx / v, uy = -vy / v;                  // screen y points down
        const bk = v > 900 ? 2 : v > 350 ? 1 : 0;
        buckets[bk].push(sx, sy, sx - ux * len, sy - uy * len);
      }
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.1 * this.dpr;
      const style = ['rgba(220,160,90,0.16)', 'rgba(230,170,100,0.30)', 'rgba(255,200,130,0.48)'];
      for (let bk = 0; bk < 3; bk++) {
        const q = buckets[bk];
        if (!q.length) continue;
        ctx.strokeStyle = style[bk];
        ctx.beginPath();
        for (let k = 0; k < q.length; k += 4) { ctx.moveTo(q[k], q[k + 1]); ctx.lineTo(q[k + 2], q[k + 3]); }
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }

    for (const f of list) {
      const x = frame ? f[0] : f.x, y = frame ? f[1] : f.y;
      const vx = frame ? f[2] : f.vx, vy = frame ? f[3] : f.vy;
      const sz = frame ? f[5] : f.size;
      const kind = frame ? f[6] : f.kind;
      const appearance = frame ? f[8] : f.appearance;
      if (!frame && (!f.alive)) continue;
      const [sx, sy] = cam.toScreen(x, y);
      if (sx < -20 || sy < -20 || sx > cam.w + 20 || sy > cam.h + 20) continue;
      const freePoint = this.lastPathGL && this.opts.smooth && this.field?.smoothOK && appearance?.detached;
      const s = appearance
        ? Math.max(freePoint ? 2 : 1, appearance.nodeSize * cam.scale * this.opts.nodeGain * 1.42 * (freePoint ? 0.8 : 1))
        : Math.max(1.4, sz * cam.scale);
      const v = Math.hypot(vx, vy);
      const hot = clamp(v / 1400, 0, 1);
      ctx.fillStyle = appearance ? this.fragmentColor(appearance, vx, vy) : kind === 'penetrator'
        ? `rgb(${190 + 60 * hot | 0},${170},${150})`
        : kind === 'sabot' ? 'rgb(150,160,170)'
          : `rgb(${200 + 55 * hot | 0},${140 + 70 * hot | 0},${70})`;
      ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
    }
  }

  // ------------------------------------------------------------- projectile

  drawProjectile(world, frame) {
    const p = world.projectile;
    if (!p) return;
    const inFlight = frame ? !!frame.proj : (world.state === 'flight' || world.state === 'idle');
    if (!inFlight) return;
    const ctx = this.ctx;
    const st = frame ? frame.proj : p;
    const [ex, ey] = this.extrudeVec();

    const sabotAttached = frame ? st.sabot : p.sabotAttached;
    const parts = p.parts.filter((q) => !(q.sabot && !sabotAttached));
    // The mesher gives the first part ownership of overlaps. APHE is always
    // a section view: draw its outer body first and its existing cavity last.
    const cutaway = CUTAWAY_TYPES.has(p.type.key) && p.parts.some((q) => q.role === 3);
    if (cutaway) parts.reverse();
    for (const pass of (this.opts.extrude ? [0, 1] : [1])) {
      ctx.save();
      try {
        if (pass === 0) ctx.translate(ex, ey);
        for (const q of parts) {
          const c = this.matColor(q.mat.color);
          const poly = p.worldPoly(q.poly, st);
          this.polyPath(poly);
          ctx.fillStyle = pass === 0 ? shade(c, 0.35) : this.polyGradient(poly, c, this.matColor(q.mat.color2 || q.mat.color));
          ctx.fill();
          if (pass === 1) {
            ctx.lineWidth = 1 * this.dpr;
            ctx.strokeStyle = shade(c, 1.4);
            ctx.stroke();
          }
        }
        if (pass === 1 && cutaway) {
          for (const q of apheSectionDetails(p)) {
            const poly=p.worldPoly(q.poly,st);
            this.polyPath(poly);
            ctx.fillStyle=this.polyGradient(poly,this.matColor(q.color),this.matColor(q.dark));
            ctx.fill();
          }
        }
      } finally { ctx.restore(); }
    }
  }

  // ---------------------------------------------------------------- overlays

  drawOverlays(world) {
    const ctx = this.ctx, cam = this.cam;

    if (this.opts.showCorridor && world.domain) {
      this.corridorPath(world.domain);
      ctx.setLineDash([6 * this.dpr, 5 * this.dpr]);
      ctx.strokeStyle = UI.corridor;
      ctx.lineWidth = 1.5 * this.dpr;
      ctx.stroke();
      ctx.setLineDash([]);
      const [tx, ty] = cam.toScreen(world.domain.ox, world.domain.oy + world.domain.width / 2);
      ctx.fillStyle = UI.corridor;
      ctx.font = `${10 * this.dpr}px ui-monospace, monospace`;
      ctx.fillText('continuum domain', tx + 6 * this.dpr, ty - 6 * this.dpr);
    }

    // shot line while aiming
    if (world.state === 'idle' && world.projectile) {
      const p = world.projectile;
      const [sx, sy] = cam.toScreen(p.x, p.y);
      const [ex2, ey2] = cam.toScreen(p.x + Math.cos(p.ang) * 6, p.y + Math.sin(p.ang) * 6);
      ctx.setLineDash([3 * this.dpr, 6 * this.dpr]);
      ctx.strokeStyle = 'rgba(220,90,70,0.5)';
      ctx.lineWidth = 1.2 * this.dpr;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex2, ey2); ctx.stroke();
      ctx.setLineDash([]);
    }

    // impact marker
    const ip = world.log.get('first-contact');
    if (ip && world.stats.impactX !== undefined) {
      const [sx, sy] = cam.toScreen(world.stats.impactX, world.stats.impactY);
      ctx.strokeStyle = 'rgba(255,120,90,0.75)';
      ctx.lineWidth = 1.2 * this.dpr;
      ctx.beginPath(); ctx.arc(sx, sy, 7 * this.dpr, 0, Math.PI * 2); ctx.stroke();
    }
  }

  /** Hit test in world space for the inspector. */
  /**
   * Hit test, most specific first. Nodes are tested BEFORE layers: inside the
   * meshed corridor the plate is drawn from nodes and punched out of the
   * static polygon, so a click there lands on simulated material even though
   * it is still geometrically inside the layer's outline. Testing layers first
   * returned the undeformed layer for every point inside a plate, which made
   * it impossible to inspect any node that was not in mid-air - the opposite
   * of what the inspector is for.
   */
  pick(world, sx, sy) {
    const [wx, wy] = this.cam.toWorld(sx, sy);
    if (world.domain) {
      const d = world.domain;
      // Tolerance follows the zoom as well as the lattice: at low zoom a
      // lattice spacing is a fraction of a pixel and nothing would ever be
      // clickable, and on touch the finger is nowhere near that precise.
      const tol = Math.max(d.dx * 0.75, (12 * (this.dpr || 1)) / Math.max(this.cam.scale, 1e-6));
      let best = -1, bd = tol * tol;
      for (let i = 0; i < d.n; i++) {
        if (!d.alive[i] || this.behindSection(d, i, null)) continue;
        const dx = d.px[i] - wx, dy = d.py[i] - wy;
        const r = dx * dx + dy * dy;
        if (r < bd) { bd = r; best = i; }
      }
      if (best >= 0) return { kind: 'node', id: best, obj: best };
    }
    for (const m of world.scene.modules) {
      const p = modulePoly(m);
      if (pointIn(p, wx, wy)) return { kind: 'module', id: m.id, obj: m };
    }
    for (const L of world.scene.activeLayers()) {
      if (pointIn(L.poly, wx, wy)) return { kind: 'layer', id: L.id, obj: L };
    }
    return null;
  }
}

function pointIn(p, x, y) {
  let inside = false;
  for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2], yi = p[i * 2 + 1], xj = p[j * 2], yj = p[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-30) + xi) inside = !inside;
  }
  return inside;
}

export { ROLE, DEG };
