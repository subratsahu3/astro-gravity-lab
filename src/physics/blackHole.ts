import { clampFinite, safeDiv, safeSqrt } from './guards';

export interface KerrLandmarks {
  spin: number;
  eventHorizon: number; // r_+ / M
  innerHorizon: number; // r_- / M
  ergosphereEq: number; // r_ergo(pi/2) / M = 2
  photonSpherePrograde: number; // r_ph,- / M
  photonSphereRetrograde: number; // r_ph,+ / M
  iscoPrograde: number; // r_ISCO,- / M
  iscoRetrograde: number; // r_ISCO,+ / M
  horizonOmega: number; // Omega_H = a / (2 r_+)
  criticalImpactPrograde: number; // b_c,- / M
  criticalImpactRetrograde: number; // b_c,+ / M
}

export interface GeodesicPoint {
  lambda: number;
  t: number;
  r: number;
  phi: number;
  x: number;
  y: number;
  dr: number;
}

export interface PeriapsisMarker {
  x: number;
  y: number;
  r: number;
  phi: number;
}

export type GeodesicOutcome = 'captured' | 'escaped' | 'orbiting';

export interface GeodesicTrace {
  impactParameter: number;
  particleType: 'photon' | 'massive';
  outcome: GeodesicOutcome;
  minRadius: number;
  apoapsisRadius: number;
  deflectionAngleRad: number;
  periapsisPrecessionRad: number; // Average apsidal advance Delta_phi per radial orbit (rad)
  periapsisPrecessionDeg: number;
  radialOrbitsCompleted: number;
  periapsisPoints: PeriapsisMarker[];
  points: GeodesicPoint[];
}

export interface ShadowPoint {
  alpha: number; // Celestial horizontal coordinate (M)
  beta: number; // Celestial vertical coordinate (M)
}

/**
 * Computes exact analytical relativistic landmarks in Boyer-Lindquist coordinates (G = c = M = 1).
 */
export function computeKerrLandmarks(rawSpin: number): KerrLandmarks {
  const a = clampFinite(rawSpin, 0, 0.998, 0);
  const rootOneMinusA2 = Math.sqrt(Math.max(0, 1 - a * a));
  const eventHorizon = 1 + rootOneMinusA2;
  const innerHorizon = 1 - rootOneMinusA2;
  const ergosphereEq = 2;

  const photonSpherePrograde =
    2 * (1 + Math.cos((2 / 3) * Math.acos(clampFinite(-a, -1, 1, 0))));
  const photonSphereRetrograde =
    2 * (1 + Math.cos((2 / 3) * Math.acos(clampFinite(a, -1, 1, 0))));

  const cbrtOneMinusA2 = Math.cbrt(Math.max(0, 1 - a * a));
  const z1 = 1 + cbrtOneMinusA2 * (Math.cbrt(1 + a) + Math.cbrt(Math.max(0, 1 - a)));
  const z2 = Math.sqrt(3 * a * a + z1 * z1);
  const radical = safeSqrt((3 - z1) * (3 + z1 + 2 * z2));
  const iscoPrograde = 3 + z2 - radical;
  const iscoRetrograde = 3 + z2 + radical;

  const horizonOmega = safeDiv(a, 2 * eventHorizon, 1e-12, 0);

  const calcCriticalB = (rPh: number, sign: 1 | -1): number => {
    if (a < 1e-9) return sign * 3 * Math.sqrt(3);
    const denom = a * (rPh - 1);
    if (Math.abs(denom) < 1e-9) return sign * 3 * Math.sqrt(3);
    return -(rPh * rPh * (rPh - 3) + a * a * (rPh + 1)) / denom;
  };

  const criticalImpactPrograde = calcCriticalB(photonSpherePrograde, 1);
  const criticalImpactRetrograde = calcCriticalB(photonSphereRetrograde, -1);

  return {
    spin: a,
    eventHorizon,
    innerHorizon,
    ergosphereEq,
    photonSpherePrograde,
    photonSphereRetrograde,
    iscoPrograde,
    iscoRetrograde,
    horizonOmega,
    criticalImpactPrograde,
    criticalImpactRetrograde,
  };
}

/**
 * Kerr frame-dragging angular velocity omega(r) at equatorial plane theta = pi/2.
 */
export function frameDraggingOmega(r: number, rawSpin: number): number {
  const a = clampFinite(rawSpin, 0, 0.998, 0);
  const rSafe = clampFinite(r, 1.001, 1e6, 10);
  const denom = rSafe * rSafe * rSafe + a * a * rSafe + 2 * a * a;
  return safeDiv(2 * a, denom, 1e-12, 0);
}

/**
 * Gravitational redshift factor (1 + z) at radius r in equatorial Kerr spacetime.
 */
export function gravitationalRedshift(
  r: number,
  rawSpin: number
): { zamoFactor: number; staticFactor: number | null } {
  const a = clampFinite(rawSpin, 0, 0.998, 0);
  const landmarks = computeKerrLandmarks(a);
  const rSafe = Math.max(r, landmarks.eventHorizon + 1e-4);
  const delta = Math.max(1e-8, rSafe * rSafe - 2 * rSafe + a * a);
  const lapseZamoSq = safeDiv(
    rSafe * delta,
    rSafe * rSafe * rSafe + a * a * rSafe + 2 * a * a,
    1e-12,
    1e-6
  );
  const zamoFactor = clampFinite(1 / safeSqrt(lapseZamoSq, 1e-3), 1, 1000, 1);
  const staticFactor =
    rSafe > 2.0001
      ? clampFinite(1 / safeSqrt(1 - 2 / rSafe, 1e-3), 1, 1000, 1)
      : null;
  return { zamoFactor, staticFactor };
}

/**
 * Radial effective potential R(r) and dR/dr for equatorial Kerr geodesics.
 * deltaMass = 0 for photons (null), 1 for massive particles (timelike).
 */
export function radialPotentialAndDeriv(
  r: number,
  a: number,
  E: number,
  Lz: number,
  deltaMass: 0 | 1
): { R: number; dRdr: number } {
  const r2 = r * r;
  const a2 = a * a;
  const delta = r2 - 2 * r + a2;
  const P = (r2 + a2) * E - a * Lz;
  const K = (Lz - a * E) * (Lz - a * E);
  const R = P * P - delta * (K + deltaMass * r2);
  const dRdr =
    4 * r * E * P -
    (2 * r - 2) * (K + deltaMass * r2) -
    delta * (2 * deltaMass * r);
  return { R, dRdr };
}

interface GeodesicState {
  t: number;
  r: number;
  dr: number;
  phi: number;
}

function geodesicDerivatives(
  state: GeodesicState,
  a: number,
  E: number,
  Lz: number,
  deltaMass: 0 | 1
): GeodesicState {
  const r = Math.max(state.r, 1.001);
  const r2 = r * r;
  const r4 = r2 * r2;
  const a2 = a * a;
  const delta = Math.max(1e-6, r2 - 2 * r + a2);

  const { dRdr } = radialPotentialAndDeriv(r, a, E, Lz, deltaMass);

  const dt = ((r2 + a2 + (2 * a2) / r) * E - (2 * a * Lz) / r) / delta;
  const dphi = ((2 * a * E) / r + (1 - 2 / r) * Lz) / delta;
  const ddr = dRdr / (2 * r4) - (2 * state.dr * state.dr) / r;

  return {
    t: clampFinite(dt, -1e4, 1e4, 1),
    r: clampFinite(state.dr, -1e3, 1e3, 0),
    dr: clampFinite(ddr, -1e4, 1e4, 0),
    phi: clampFinite(dphi, -1e3, 1e3, 0),
  };
}

function rk4Step(
  s: GeodesicState,
  h: number,
  a: number,
  E: number,
  Lz: number,
  deltaMass: 0 | 1
): GeodesicState {
  const k1 = geodesicDerivatives(s, a, E, Lz, deltaMass);
  const k2 = geodesicDerivatives(
    {
      t: s.t + 0.5 * h * k1.t,
      r: s.r + 0.5 * h * k1.r,
      dr: s.dr + 0.5 * h * k1.dr,
      phi: s.phi + 0.5 * h * k1.phi,
    },
    a,
    E,
    Lz,
    deltaMass
  );
  const k3 = geodesicDerivatives(
    {
      t: s.t + 0.5 * h * k2.t,
      r: s.r + 0.5 * h * k2.r,
      dr: s.dr + 0.5 * h * k2.dr,
      phi: s.phi + 0.5 * h * k2.phi,
    },
    a,
    E,
    Lz,
    deltaMass
  );
  const k4 = geodesicDerivatives(
    {
      t: s.t + h * k3.t,
      r: s.r + h * k3.r,
      dr: s.dr + h * k3.dr,
      phi: s.phi + h * k3.phi,
    },
    a,
    E,
    Lz,
    deltaMass
  );

  return {
    t: s.t + (h / 6) * (k1.t + 2 * k2.t + 2 * k3.t + k4.t),
    r: s.r + (h / 6) * (k1.r + 2 * k2.r + 2 * k3.r + k4.r),
    dr: s.dr + (h / 6) * (k1.dr + 2 * k2.dr + 2 * k3.dr + k4.dr),
    phi: s.phi + (h / 6) * (k1.phi + 2 * k2.phi + 2 * k3.phi + k4.phi),
  };
}

/**
 * Locates a physically allowed starting radius (R(r) >= 0) for massive particles
 * when the requested rStart exceeds the apoapsis of a bound orbit (E < 1).
 */
function findAllowedMassiveStart(
  rStart: number,
  rMinHorizon: number,
  a: number,
  E: number,
  Lz: number
): { r0: number; dr0: number } {
  const { R: R0 } = radialPotentialAndDeriv(rStart, a, E, Lz, 1);
  if (R0 >= 0) {
    return { r0: rStart, dr0: -Math.sqrt(R0) / (rStart * rStart) };
  }

  // Scan inward from rStart down to near horizon to find outer turning point (apoapsis)
  const scanN = 120;
  let prevR = rStart;
  let prevPot = R0;
  for (let i = 1; i <= scanN; i++) {
    const r = rStart - ((rStart - (rMinHorizon + 0.25)) * i) / scanN;
    const { R } = radialPotentialAndDeriv(r, a, E, Lz, 1);
    if (prevPot < 0 && R >= 0) {
      // Bisect turning point R(r_a) = 0, then step slightly inward so dr0 < 0
      let lo = r;
      let hi = prevR;
      for (let k = 0; k < 28; k++) {
        const mid = 0.5 * (lo + hi);
        if (radialPotentialAndDeriv(mid, a, E, Lz, 1).R >= 0) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const rSafe = Math.max(rMinHorizon + 0.25, lo - 1e-4);
      const RInside = Math.max(0, radialPotentialAndDeriv(rSafe, a, E, Lz, 1).R);
      return { r0: rSafe, dr0: -Math.sqrt(RInside) / (rSafe * rSafe) };
    }
    prevR = r;
    prevPot = R;
  }

  return { r0: rStart, dr0: 0 };
}

export interface IntegrateGeodesicOptions {
  spin: number;
  impactParameter: number; // L_z for photons (at E=1), or angular momentum L_z for massive
  particleType?: 'photon' | 'massive';
  rStart?: number;
  yOffset?: number;
  energy?: number; // For massive particle (e.g. 0.965 bound rosette, 1.015 unbound)
  maxSteps?: number;
  rEscape?: number;
}

/**
 * Integrates a single equatorial Kerr geodesic using 4th-order Runge-Kutta (RK4).
 * Supports both null photon rays (delta=0) and massive timelike rosette/zoom-whirl orbits (delta=1).
 */
export function integrateEquatorialGeodesic(
  options: IntegrateGeodesicOptions
): GeodesicTrace {
  const a = clampFinite(options.spin, 0, 0.998, 0);
  const particleType = options.particleType ?? 'photon';
  const deltaMass: 0 | 1 = particleType === 'photon' ? 0 : 1;
  const landmarks = computeKerrLandmarks(a);

  const b = clampFinite(options.impactParameter, -25, 25, 6);
  const rStart = clampFinite(options.rStart ?? 24, 4, 40, 24);
  const rEscape = clampFinite(options.rEscape ?? 26, rStart + 1, 60, 26);
  const defaultSteps = particleType === 'massive' ? 4200 : 1400;
  const maxSteps = clampFinite(options.maxSteps ?? defaultSteps, 100, 12000, defaultSteps);

  let E = 1;
  let Lz = b;
  let r0 = rStart;
  let phi0 = 0;
  let dr0 = 0;

  if (particleType === 'photon') {
    const x0 = Math.sqrt(Math.max(4, rStart * rStart - b * b));
    r0 = Math.hypot(x0, b);
    phi0 = Math.atan2(b, x0);
    E = 1;
    Lz = b;
    const { R: R0 } = radialPotentialAndDeriv(r0, a, E, Lz, 0);
    dr0 = R0 > 0 ? -Math.sqrt(R0) / (r0 * r0) : 0;
  } else {
    E = clampFinite(options.energy ?? 0.968, 0.85, 2.0, 0.968);
    const reqStart = clampFinite(options.rStart ?? 14, landmarks.eventHorizon + 1.2, 35, 14);
    phi0 = 0;
    Lz = b;
    const init = findAllowedMassiveStart(reqStart, landmarks.eventHorizon, a, E, Lz);
    r0 = init.r0;
    dr0 = init.dr0;
  }

  let state: GeodesicState = { t: 0, r: r0, dr: dr0, phi: phi0 };
  let lambda = 0;
  let minRadius = r0;
  let apoapsisRadius = r0;
  let outcome: GeodesicOutcome = 'orbiting';

  const points: GeodesicPoint[] = [
    {
      lambda: 0,
      t: 0,
      r: r0,
      phi: phi0,
      x: r0 * Math.cos(phi0),
      y: r0 * Math.sin(phi0),
      dr: dr0,
    },
  ];

  const periapsisPoints: PeriapsisMarker[] = [];
  const captureRadius = landmarks.eventHorizon * 1.025;
  const recordStride = particleType === 'massive' && maxSteps > 2400 ? 3 : 2;

  let prevState = state;

  for (let step = 0; step < maxSteps; step++) {
    const speedScale = 1 + Math.abs(state.dr) + state.r * 0.05;
    const h = clampFinite((0.06 * state.r) / speedScale, 0.015, 0.25, 0.05);

    const next = rk4Step(state, h, a, E, Lz, deltaMass);
    if (
      !Number.isFinite(next.r) ||
      !Number.isFinite(next.phi) ||
      !Number.isFinite(next.dr)
    ) {
      outcome = 'captured';
      break;
    }

    // Detect periapsis passage (dr crosses from < 0 to >= 0 outside horizon)
    if (
      particleType === 'massive' &&
      prevState.dr < 0 &&
      next.dr >= 0 &&
      state.r > captureRadius * 1.05
    ) {
      // Linearly interpolate exact dr = 0 crossing between state and next
      const frac = clampFinite(
        safeDiv(-state.dr, next.dr - state.dr, 1e-12, 0.5),
        0,
        1,
        0.5
      );
      const rp = state.r + frac * (next.r - state.r);
      const phip = state.phi + frac * (next.phi - state.phi);
      if (
        periapsisPoints.length === 0 ||
        Math.abs(phip - periapsisPoints[periapsisPoints.length - 1].phi) > 1.2
      ) {
        periapsisPoints.push({
          x: rp * Math.cos(phip),
          y: rp * Math.sin(phip),
          r: rp,
          phi: phip,
        });
      }
    }

    lambda += h;
    prevState = state;
    state = next;
    if (state.r < minRadius) minRadius = state.r;
    if (state.r > apoapsisRadius) apoapsisRadius = state.r;

    if (step % recordStride === 0 || state.r <= captureRadius || state.r >= rEscape) {
      points.push({
        lambda,
        t: state.t,
        r: state.r,
        phi: state.phi,
        x: state.r * Math.cos(state.phi),
        y: state.r * Math.sin(state.phi),
        dr: state.dr,
      });
    }

    if (state.r <= captureRadius) {
      outcome = 'captured';
      break;
    }
    if (state.r >= rEscape && state.dr > 0) {
      outcome = 'escaped';
      break;
    }
  }

  const finalPhi = state.phi;
  const deflectionAngleRad =
    particleType === 'photon'
      ? Math.abs(Math.abs(finalPhi - phi0) - Math.PI)
      : Math.abs(finalPhi - phi0);

  // Average relativistic periapsis precession Delta_phi = |phi_{k+1} - phi_k| - 2*pi per radial orbit
  let periapsisPrecessionRad = 0;
  const radialOrbitsCompleted = Math.max(0, periapsisPoints.length - 1);
  if (radialOrbitsCompleted >= 1) {
    let sumAdvance = 0;
    for (let k = 0; k < radialOrbitsCompleted; k++) {
      const dPhiOrbit = Math.abs(periapsisPoints[k + 1].phi - periapsisPoints[k].phi);
      sumAdvance += dPhiOrbit - 2 * Math.PI;
    }
    periapsisPrecessionRad = sumAdvance / radialOrbitsCompleted;
  }

  return {
    impactParameter: b,
    particleType,
    outcome,
    minRadius: clampFinite(minRadius, 0, 100, r0),
    apoapsisRadius: clampFinite(apoapsisRadius, 0, 100, r0),
    deflectionAngleRad: clampFinite(deflectionAngleRad, 0, 200, 0),
    periapsisPrecessionRad: clampFinite(periapsisPrecessionRad, -20, 40, 0),
    periapsisPrecessionDeg: clampFinite(
      (periapsisPrecessionRad * 180) / Math.PI,
      -1200,
      2400,
      0
    ),
    radialOrbitsCompleted,
    periapsisPoints,
    points,
  };
}

/**
 * Generates a bundle of photon geodesics spanning prograde (+b) and retrograde (-b) impact parameters.
 */
export function sweepPhotonBundle(
  rawSpin: number,
  bMin: number = -9,
  bMax: number = 9,
  count: number = 19
): GeodesicTrace[] {
  const n = Math.max(3, Math.min(41, Math.round(count)));
  const traces: GeodesicTrace[] = [];
  for (let i = 0; i < n; i++) {
    const b = n === 1 ? 0 : bMin + ((bMax - bMin) * i) / (n - 1);
    traces.push(
      integrateEquatorialGeodesic({
        spin: rawSpin,
        impactParameter: b,
        particleType: 'photon',
        rStart: 20,
        rEscape: 22,
        maxSteps: 1200,
      })
    );
  }
  return traces;
}

/**
 * Computes the analytical Kerr Black Hole Shadow contour in observer sky coordinates (alpha, beta)
 * for inclination angle inclinationDeg (e.g. 75 deg).
 */
export function computeKerrShadowContour(
  rawSpin: number,
  inclinationDeg: number = 78
): ShadowPoint[] {
  const a = clampFinite(rawSpin, 0, 0.998, 0);
  const incRad = (clampFinite(inclinationDeg, 10, 89.5, 78) * Math.PI) / 180;
  const sinT = Math.sin(incRad);
  const cosT = Math.cos(incRad);

  if (a < 1e-4) {
    const rCrit = 3 * Math.sqrt(3);
    const pts: ShadowPoint[] = [];
    for (let i = 0; i <= 120; i++) {
      const ang = (2 * Math.PI * i) / 120;
      pts.push({
        alpha: rCrit * Math.cos(ang),
        beta: rCrit * Math.sin(ang),
      });
    }
    return pts;
  }

  const landmarks = computeKerrLandmarks(a);
  const rMin = landmarks.photonSpherePrograde + 1e-4;
  const rMax = landmarks.photonSphereRetrograde - 1e-4;
  const samples = 220;

  const upper: ShadowPoint[] = [];
  const lower: ShadowPoint[] = [];

  for (let i = 0; i <= samples; i++) {
    const rp = rMin + ((rMax - rMin) * i) / samples;
    const denom = a * (rp - 1);
    if (Math.abs(denom) < 1e-8) continue;

    const xi = -(rp * rp * (rp - 3) + a * a * (rp + 1)) / denom;
    const eta =
      (rp * rp * rp * (4 * a * a - rp * (rp - 3) * (rp - 3))) / (denom * denom);

    const betaSq = eta + a * a * cosT * cosT - xi * xi * (cosT / sinT) * (cosT / sinT);
    if (betaSq >= 0) {
      const alpha = -xi / sinT;
      const beta = Math.sqrt(betaSq);
      upper.push({ alpha, beta });
      lower.unshift({ alpha, beta: -beta });
    }
  }

  const contour = [...upper, ...lower];
  if (contour.length > 0) {
    contour.push(contour[0]);
  }
  return contour;
}

/**
 * Computes relativistic Doppler beaming factor g^3.2 for an accretion disk pixel at radius r.
 */
export function accretionDiskIntensity(
  r: number,
  screenX: number,
  rawSpin: number,
  inclinationDeg: number = 78
): number {
  const landmarks = computeKerrLandmarks(rawSpin);
  const rIn = landmarks.iscoPrograde;
  const rOut = 16.5;
  if (r < rIn || r > rOut) return 0;

  const radialProfile =
    Math.pow(rIn / r, 2.2) * Math.max(0, 1 - Math.sqrt(rIn / r) * 0.65);

  const omegaK = 1 / (Math.pow(r, 1.5) + landmarks.spin);
  const vOrb = clampFinite(omegaK * r, 0, 0.85, 0.3);
  const sinInc = Math.sin((clampFinite(inclinationDeg, 5, 89, 78) * Math.PI) / 180);

  const cosAzimuth = clampFinite(-screenX / Math.max(r, 0.1), -1, 1, 0);
  const gammaLorentz = 1 / Math.sqrt(Math.max(0.05, 1 - vOrb * vOrb));
  const gravRedshift = Math.sqrt(Math.max(0.05, 1 - 2 / Math.max(r, 2.05)));
  const doppler = 1 / (gammaLorentz * (1 - vOrb * sinInc * cosAzimuth));
  const g = clampFinite(gravRedshift * doppler, 0.2, 2.6, 1);

  const flux = radialProfile * Math.pow(g, 3.2);
  return clampFinite(flux, 0, 4.0, 0);
}
