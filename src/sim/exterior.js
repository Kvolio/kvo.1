/**
 * EXTERIOR BALLISTICS: RANGE TO STRIKING CONDITIONS
 * =================================================
 *
 * The terminal simulation starts a metre or two in front of the target. What
 * the round looks like when it arrives - how fast, and how steeply it is
 * falling - depends on how far it has flown, and the catalogue only knows its
 * muzzle velocity. This module estimates the striking velocity and the angle
 * of fall for a given range.
 *
 * MODEL
 * -----
 * A point mass under gravity and quadratic drag, F = 1/2 rho Cd A v^2, in an
 * exponential atmosphere rho = 1.225 exp(-h / 8500 m), fired at the lower of
 * the two elevations that reach the range on level ground. Cd is a constant
 * per round type, referred to the cross-section of whatever flies downrange:
 * the full calibre for a shell, the core or rod for a sabot round (the sabot
 * is shed at the muzzle). A constant Cd ignores its rise near Mach 1 and its
 * fall at high Mach, the shell's yaw, wind and the earth's rotation.
 *
 * WHAT TO EXPECT OF IT
 * --------------------
 * At tank ranges (to 3 km) the velocity loss comes out at the right size for
 * each class - a few tens of m/s per km for a long rod, 60-90 for a capped
 * shell, 150 and more for a light APCR body - which is what decides whether a
 * round that perforates at the muzzle still perforates at 2 km. At battleship
 * ranges it is a first-order estimate of the striking velocity and angle of
 * fall; real range tables differ by several per cent and a few degrees.
 */

const RHO0 = 1.225;     // kg/m^3 at sea level
const H_ATM = 8500;     // m, density scale height
const G = 9.81;

/** Drag coefficient by type, on the flight body's own cross-section. */
export const DRAG_CD = {
  ap: 0.34,       // pointed shot, no windscreen
  apc: 0.42,      // blunt cap, no windscreen
  apbc: 0.31,
  apcbc: 0.29,
  aphe: 0.32,
  sapc: 0.29,
  apcr: 0.36,     // the light body's poor shape
  apds: 0.33,     // the core alone
  apheds: 0.32,
  apfsds: 0.6,    // on the rod's area: rod, fins and their wake
  he: 0.31,
  heat: 0.4,      // blunt ogive and fins or a draggy spin-stabilised body
  hesh: 0.36,     // round nose
};

/** What flies downrange: mass, reference area and Cd. */
export function flightBody(projectile) {
  const t = projectile.type.key;
  const g = projectile.geom;
  const sabot = !!projectile.type.sabot;
  const d = sabot ? g.penDiameter : g.refDiameter;
  const mass = sabot ? projectile.massNoSabot : (projectile.mass0 ?? projectile.mass);
  return { mass, area: Math.PI * 0.25 * d * d, cd: DRAG_CD[t] ?? 0.32 };
}

/**
 * Fly one trajectory at elevation `elev` until it comes back down to y = 0
 * (or reaches `range`). Returns the state where x first reaches `range`, or
 * null if it falls short.
 */
function fly(body, v0, elev, range) {
  const k = (0.5 * body.cd * body.area) / body.mass;
  let x = 0, y = 0, vx = v0 * Math.cos(elev), vy = v0 * Math.sin(elev), t = 0;
  // steps sized so the trajectory is resolved in about 600-1500 increments
  const tEst = range / Math.max(v0 * Math.cos(elev), 1);
  const dt = Math.max(1e-4, Math.min(0.05, tEst / 900));
  const acc = (yy, ux, uy) => {
    const rho = RHO0 * Math.exp(-Math.max(yy, 0) / H_ATM);
    const v = Math.hypot(ux, uy);
    return [-k * rho * v * ux, -k * rho * v * uy - G];
  };
  for (let n = 0; n < 200000; n++) {
    // midpoint (RK2) step
    const [ax1, ay1] = acc(y, vx, vy);
    const xm = x + 0.5 * dt * vx, ym = y + 0.5 * dt * vy;
    const vxm = vx + 0.5 * dt * ax1, vym = vy + 0.5 * dt * ay1;
    const [ax2, ay2] = acc(ym, vxm, vym);
    const nx = x + dt * vxm, ny = y + dt * vym;
    const nvx = vx + dt * ax2, nvy = vy + dt * ay2;
    if (nx >= range) {
      const f = (range - x) / Math.max(nx - x, 1e-12);
      return {
        x: range, y: y + f * (ny - y), vx: vx + f * (nvx - vx), vy: vy + f * (nvy - vy), t: t + f * dt,
      };
    }
    if (ny < 0 && nvy < 0) return null;          // came down short of the range
    x = nx; y = ny; vx = nvx; vy = nvy; t += dt;
  }
  return null;
}

/**
 * Striking conditions at `range` metres on level ground.
 * @returns {{velocity:number, fall:number, time:number, elevation:number, reachable:boolean}}
 *   velocity in m/s, fall = angle of descent below the horizontal (deg),
 *   time of flight (s), gun elevation (deg).
 */
export function strikingConditions(body, v0, range) {
  if (!(range > 0)) return { velocity: v0, fall: 0, time: 0, elevation: 0, reachable: true };
  // the lower solution: y(range) rises with elevation from 0 up to the
  // maximum-range elevation, so bisect for y(range) = 0 below that
  const yAt = (e) => { const s = fly(body, v0, e, range); return s ? s.y : -Infinity; };
  let lo = 0, hi = 0.0;
  // find a bracket: the smallest elevation that reaches with y >= 0
  const DEG = Math.PI / 180;
  for (let e = 0.05; e <= 50; e = e < 2 ? e + 0.05 : e + 0.5) {
    if (yAt(e * DEG) >= 0) { hi = e * DEG; break; }
    lo = e * DEG;
  }
  if (hi === 0) return { velocity: 0, fall: 0, time: 0, elevation: 0, reachable: false };
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (lo + hi);
    if (yAt(mid) >= 0) hi = mid; else lo = mid;
  }
  const s = fly(body, v0, hi, range);
  return {
    velocity: Math.hypot(s.vx, s.vy),
    fall: Math.atan2(-s.vy, s.vx) / DEG,
    time: s.t,
    elevation: hi / DEG,
    reachable: true,
  };
}
