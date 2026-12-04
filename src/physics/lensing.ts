import { clampFinite, safeAtanh, safeDiv } from './guards';

export type LensProfile = 'point' | 'sis' | 'elliptical';

export interface Vec2 {
  x: number;
  y: number;
}

export interface LensParams {
  profile: LensProfile;
  thetaE: number; // Einstein radius (arcsec)
  betaX: number; // Source x position (arcsec)
  betaY: number; // Source y position (arcsec)
  ellipticity: number; // Ellipticity epsilon in [0, 0.65] for SIE
  shear: number; // External quadrupole shear gamma in [0, 0.4]
  shearAngleDeg: number; // External shear orientation (degrees)
  lensAngleDeg: number; // Lens major-axis orientation (degrees)
  sourceRadius: number; // Effective source radius (arcsec)
  sersicN: number; // Sersic index n in [0.5, 4.0]
}

export interface LensJacobian {
  axx: number;
  axy: number;
  ayx: number;
  ayy: number;
  detA: number;
  mu: number; // Signed magnification 1 / detA
  kappa: number; // Convergence
  gammaMag: number; // Shear magnitude
}

export interface LensedImage {
  x: number;
  y: number;
  r: number;
  mu: number;
  absMu: number;
  parity: 1 | -1;
}

export interface LensingSummary {
  images: LensedImage[];
  totalMagnification: number;
  isEinsteinRing: boolean;
  einsteinRingRadius: number;
  criticalCurves: Vec2[][];
  caustics: Vec2[][];
}

export const DEFAULT_LENS_PARAMS: LensParams = {
  profile: 'elliptical',
  thetaE: 1.25,
  betaX: 0.08,
  betaY: 0.05,
  ellipticity: 0.25,
  shear: 0.1,
  shearAngleDeg: 25,
  lensAngleDeg: 0,
  sourceRadius: 0.14,
  sersicN: 1.5,
};

export function sanitizeLensParams(raw: LensParams): LensParams {
  return {
    profile: raw.profile,
    thetaE: clampFinite(raw.thetaE, 0.2, 3.0, 1.0),
    betaX: clampFinite(raw.betaX, -2.5, 2.5, 0),
    betaY: clampFinite(raw.betaY, -2.5, 2.5, 0),
    ellipticity: clampFinite(raw.ellipticity, 0, 0.65, 0.25),
    shear: clampFinite(raw.shear, 0, 0.45, 0.1),
    shearAngleDeg: clampFinite(raw.shearAngleDeg, -180, 180, 25),
    lensAngleDeg: clampFinite(raw.lensAngleDeg, -180, 180, 0),
    sourceRadius: clampFinite(raw.sourceRadius, 0.03, 0.6, 0.14),
    sersicN: clampFinite(raw.sersicN, 0.5, 4.0, 1.5),
  };
}

/**
 * Computes deflection angle alpha(theta) = (alpha_x, alpha_y) for the chosen lens mass profile.
 */
export function deflectionAngle(thetaX: number, thetaY: number, rawParams: LensParams): Vec2 {
  const p = sanitizeLensParams(rawParams);
  const x = clampFinite(thetaX, -20, 20, 0);
  const y = clampFinite(thetaY, -20, 20, 0);
  const thetaE = p.thetaE;

  if (p.profile === 'point') {
    const r2 = x * x + y * y + 1e-10;
    const factor = (thetaE * thetaE) / r2;
    return {
      x: clampFinite(factor * x, -50, 50, 0),
      y: clampFinite(factor * y, -50, 50, 0),
    };
  }

  if (p.profile === 'sis') {
    const r = Math.sqrt(x * x + y * y + 1e-10);
    const factor = thetaE / r;
    return {
      x: clampFinite(factor * x, -20, 20, 0),
      y: clampFinite(factor * y, -20, 20, 0),
    };
  }

  // Elliptical SIE + External Quadrupole Shear
  const phiL = (p.lensAngleDeg * Math.PI) / 180;
  const cosL = Math.cos(phiL);
  const sinL = Math.sin(phiL);
  // Rotate into lens principal frame
  const xr = x * cosL + y * sinL;
  const yr = -x * sinL + y * cosL;

  const q = clampFinite(1 - p.ellipticity, 0.25, 1.0, 0.75);
  let axRot = 0;
  let ayRot = 0;

  if (q >= 0.999) {
    const r = Math.sqrt(xr * xr + yr * yr + 1e-10);
    axRot = (thetaE * xr) / r;
    ayRot = (thetaE * yr) / r;
  } else {
    const f = Math.sqrt(1 - q * q);
    const core = 1e-4 * thetaE;
    const delta = Math.sqrt(q * q * xr * xr + yr * yr + core * core);
    const sqrtQ = Math.sqrt(q);
    axRot = ((thetaE * sqrtQ) / f) * Math.atan((f * xr) / (delta + 1e-12));
    ayRot = ((thetaE * sqrtQ) / f) * safeAtanh((f * yr) / (delta + 1e-12));
  }

  // Rotate back to sky frame
  let ax = axRot * cosL - ayRot * sinL;
  let ay = axRot * sinL + ayRot * cosL;

  // Add external quadrupole shear
  if (p.shear > 0) {
    const twoPhiG = (2 * p.shearAngleDeg * Math.PI) / 180;
    const g1 = p.shear * Math.cos(twoPhiG);
    const g2 = p.shear * Math.sin(twoPhiG);
    ax += g1 * x + g2 * y;
    ay += g2 * x - g1 * y;
  }

  return {
    x: clampFinite(ax, -50, 50, 0),
    y: clampFinite(ay, -50, 50, 0),
  };
}

/**
 * Evaluates the lens equation beta = theta - alpha(theta).
 */
export function rayTrace(thetaX: number, thetaY: number, params: LensParams): Vec2 {
  const alpha = deflectionAngle(thetaX, thetaY, params);
  return {
    x: thetaX - alpha.x,
    y: thetaY - alpha.y,
  };
}

/**
 * Computes the Jacobian matrix A = d(beta)/d(theta), magnification mu = 1/det(A),
 * convergence kappa, and shear magnitude gamma.
 */
export function lensJacobian(thetaX: number, thetaY: number, rawParams: LensParams): LensJacobian {
  const p = sanitizeLensParams(rawParams);
  const x = clampFinite(thetaX, -20, 20, 0);
  const y = clampFinite(thetaY, -20, 20, 0);

  if (p.profile === 'point') {
    const r2 = x * x + y * y + 1e-10;
    const r4 = r2 * r2;
    const te2 = p.thetaE * p.thetaE;
    const g1 = -(te2 * (x * x - y * y)) / r4;
    const g2 = -(te2 * (2 * x * y)) / r4;
    const axx = 1 - g1;
    const ayy = 1 + g1;
    const axy = -g2;
    const ayx = -g2;
    const detA = clampFinite(axx * ayy - axy * ayx, -1e6, 1e6, 1);
    const mu = clampFinite(safeDiv(1, detA, 1e-6, 1e4), -1e4, 1e4, 0);
    return {
      axx,
      axy,
      ayx,
      ayy,
      detA,
      mu,
      kappa: 0,
      gammaMag: Math.hypot(g1, g2),
    };
  }

  if (p.profile === 'sis') {
    const r2 = x * x + y * y + 1e-10;
    const r = Math.sqrt(r2);
    const r3 = r2 * r;
    const te = p.thetaE;
    const axx = 1 - (te * y * y) / r3;
    const ayy = 1 - (te * x * x) / r3;
    const axy = (te * x * y) / r3;
    const ayx = axy;
    const detA = clampFinite(axx * ayy - axy * ayx, -1e6, 1e6, 1);
    const kappa = clampFinite(te / (2 * r), 0, 1e4, 0);
    const mu = clampFinite(safeDiv(1, detA, 1e-6, 1e4), -1e4, 1e4, 0);
    return {
      axx,
      axy,
      ayx,
      ayy,
      detA,
      mu,
      kappa,
      gammaMag: kappa,
    };
  }

  // Numerical central differences for SIE + external shear (smooth away from core)
  const h = 1e-4;
  const bxPlus = rayTrace(x + h, y, p);
  const bxMinus = rayTrace(x - h, y, p);
  const byPlus = rayTrace(x, y + h, p);
  const byMinus = rayTrace(x, y - h, p);

  const axx = (bxPlus.x - bxMinus.x) / (2 * h);
  const ayx = (bxPlus.y - bxMinus.y) / (2 * h);
  const axy = (byPlus.x - byMinus.x) / (2 * h);
  const ayy = (byPlus.y - byMinus.y) / (2 * h);

  const detA = clampFinite(axx * ayy - axy * ayx, -1e6, 1e6, 1);
  const kappa = clampFinite(1 - 0.5 * (axx + ayy), -1e4, 1e4, 0);
  const g1 = 0.5 * (ayy - axx);
  const g2 = -0.5 * (axy + ayx);
  const mu = clampFinite(safeDiv(1, detA, 1e-6, 1e4), -1e4, 1e4, 0);

  return {
    axx,
    axy,
    ayx,
    ayy,
    detA,
    mu,
    kappa,
    gammaMag: Math.hypot(g1, g2),
  };
}

/**
 * Sersic surface brightness profile evaluated at source-plane position (bx, by).
 * Peak intensity is 1 at the source center.
 */
export function sersicBrightness(
  bx: number,
  by: number,
  rawParams: LensParams
): number {
  const p = sanitizeLensParams(rawParams);
  const dx = bx - p.betaX;
  const dy = by - p.betaY;
  const r = Math.hypot(dx, dy);
  const re = p.sourceRadius;
  const n = p.sersicN;
  const bn = Math.max(0.1, 1.9992 * n - 0.3271);
  const ratio = r / re;
  if (ratio > 12) return 0;
  const val = Math.exp(-bn * (Math.pow(ratio, 1 / n) - 0));
  return clampFinite(val, 0, 1, 0);
}

/**
 * Exact analytic image positions for Point Mass lens:
 * theta_pm = 0.5 * (beta +/- sqrt(beta^2 + 4 * thetaE^2))
 */
export function solvePointMassAnalytic(rawParams: LensParams): {
  images: LensedImage[];
  isEinsteinRing: boolean;
  totalMagnification: number;
} {
  const p = sanitizeLensParams(rawParams);
  const beta = Math.hypot(p.betaX, p.betaY);
  const te = p.thetaE;

  if (beta < 1e-6) {
    return {
      isEinsteinRing: true,
      totalMagnification: 1000,
      images: [
        {
          x: te,
          y: 0,
          r: te,
          mu: 1000,
          absMu: 1000,
          parity: 1,
        },
      ],
    };
  }

  const ux = p.betaX / beta;
  const uy = p.betaY / beta;
  const root = Math.sqrt(beta * beta + 4 * te * te);
  const thetaPlus = 0.5 * (beta + root);
  const thetaMinus = 0.5 * (beta - root); // negative, opposite side of lens

  const u = beta / te;
  const muTotal = (u * u + 2) / (u * Math.sqrt(u * u + 4));
  const muPlus = 0.5 * (muTotal + 1);
  const muMinus = -0.5 * (muTotal - 1);

  const images: LensedImage[] = [
    {
      x: thetaPlus * ux,
      y: thetaPlus * uy,
      r: Math.abs(thetaPlus),
      mu: muPlus,
      absMu: Math.abs(muPlus),
      parity: 1,
    },
    {
      x: thetaMinus * ux,
      y: thetaMinus * uy,
      r: Math.abs(thetaMinus),
      mu: muMinus,
      absMu: Math.abs(muMinus),
      parity: -1,
    },
  ];

  return {
    images,
    isEinsteinRing: false,
    totalMagnification: muTotal,
  };
}

/**
 * Exact analytic image positions for Singular Isothermal Sphere (SIS):
 * If beta < thetaE: two images at beta + thetaE and beta - thetaE.
 * If beta >= thetaE: one image at beta + thetaE.
 */
export function solveSisAnalytic(rawParams: LensParams): {
  images: LensedImage[];
  isEinsteinRing: boolean;
  totalMagnification: number;
} {
  const p = sanitizeLensParams(rawParams);
  const beta = Math.hypot(p.betaX, p.betaY);
  const te = p.thetaE;

  if (beta < 1e-6) {
    return {
      isEinsteinRing: true,
      totalMagnification: 1000,
      images: [
        {
          x: te,
          y: 0,
          r: te,
          mu: 1000,
          absMu: 1000,
          parity: 1,
        },
      ],
    };
  }

  const ux = p.betaX / beta;
  const uy = p.betaY / beta;
  const thetaPlus = beta + te;
  const muPlus = thetaPlus / beta;
  const images: LensedImage[] = [
    {
      x: thetaPlus * ux,
      y: thetaPlus * uy,
      r: thetaPlus,
      mu: muPlus,
      absMu: muPlus,
      parity: 1,
    },
  ];

  let totalMu = muPlus;
  if (beta < te - 1e-6) {
    const thetaMinus = beta - te; // negative
    const muMinus = thetaMinus / beta; // negative
    images.push({
      x: thetaMinus * ux,
      y: thetaMinus * uy,
      r: Math.abs(thetaMinus),
      mu: muMinus,
      absMu: Math.abs(muMinus),
      parity: -1,
    });
    totalMu += Math.abs(muMinus);
  }

  return {
    images,
    isEinsteinRing: false,
    totalMagnification: totalMu,
  };
}

/**
 * Finds lensed images via grid search + damped 2D Newton-Raphson refinement
 * for general elliptical/shear lenses, and uses exact analytic roots for point/SIS.
 */
export function findLensedImages(rawParams: LensParams): {
  images: LensedImage[];
  isEinsteinRing: boolean;
  totalMagnification: number;
} {
  const p = sanitizeLensParams(rawParams);

  if (p.profile === 'point') {
    return solvePointMassAnalytic(p);
  }
  if (p.profile === 'sis') {
    return solveSisAnalytic(p);
  }

  // Elliptical SIE + shear: 2D grid scan + Newton-Raphson refinement
  const betaNorm = Math.hypot(p.betaX, p.betaY);
  if (betaNorm < 1e-5 && p.ellipticity < 1e-3 && p.shear < 1e-3) {
    return solveSisAnalytic({ ...p, profile: 'sis' });
  }

  const extent = Math.max(3.2 * p.thetaE, betaNorm + 2.2 * p.thetaE);
  const gridN = 36;
  const step = (2 * extent) / gridN;
  const candidates: Vec2[] = [];

  for (let i = 0; i <= gridN; i++) {
    const tx = -extent + i * step;
    for (let j = 0; j <= gridN; j++) {
      const ty = -extent + j * step;
      if (Math.hypot(tx, ty) < 0.03 * p.thetaE) continue;
      const b = rayTrace(tx, ty, p);
      const err = Math.hypot(b.x - p.betaX, b.y - p.betaY);
      if (err < step * 1.4) {
        candidates.push({ x: tx, y: ty });
      }
    }
  }

  const found: LensedImage[] = [];

  for (const seed of candidates) {
    let tx = seed.x;
    let ty = seed.y;
    let converged = false;

    for (let iter = 0; iter < 24; iter++) {
      const b = rayTrace(tx, ty, p);
      const fx = b.x - p.betaX;
      const fy = b.y - p.betaY;
      const err = Math.hypot(fx, fy);
      if (err < 1e-6) {
        converged = true;
        break;
      }
      const jac = lensJacobian(tx, ty, p);
      if (Math.abs(jac.detA) < 1e-5) break;

      const dx = (jac.ayy * fx - jac.axy * fy) / jac.detA;
      const dy = (-jac.ayx * fx + jac.axx * fy) / jac.detA;
      const stepLen = Math.hypot(dx, dy);
      const scale = stepLen > 0.35 * p.thetaE ? (0.35 * p.thetaE) / stepLen : 1;
      tx -= dx * scale;
      ty -= dy * scale;

      // Avoid collapsing onto the central singular core
      if (Math.hypot(tx, ty) < 0.015 * p.thetaE) break;
    }

    if (!converged) continue;

    // Deduplicate against already-found images
    const isDuplicate = found.some(
      (img) => Math.hypot(img.x - tx, img.y - ty) < 0.04 * p.thetaE
    );
    if (isDuplicate) continue;

    const jac = lensJacobian(tx, ty, p);
    const absMu = Math.abs(jac.mu);
    if (absMu < 1e-3 || !Number.isFinite(absMu)) continue;

    found.push({
      x: tx,
      y: ty,
      r: Math.hypot(tx, ty),
      mu: jac.mu,
      absMu,
      parity: jac.detA >= 0 ? 1 : -1,
    });
  }

  // Sort brightest first
  found.sort((a, b) => b.absMu - a.absMu);
  const totalMagnification = clampFinite(
    found.reduce((acc, im) => acc + im.absMu, 0),
    0,
    5000,
    1
  );

  return {
    images: found,
    isEinsteinRing: false,
    totalMagnification,
  };
}

/**
 * Extracts zero-contours of det(A) = 0 using marching squares to obtain
 * Critical Curves in the image plane and maps them via the lens equation
 * to Caustics in the source plane.
 */
export function computeCriticalAndCaustics(
  rawParams: LensParams,
  fovHalf: number = 2.6,
  gridN: number = 110
): {
  criticalCurves: Vec2[][];
  caustics: Vec2[][];
} {
  const p = sanitizeLensParams(rawParams);

  // Exact analytic circle for point mass and SIS
  if (p.profile === 'point' || p.profile === 'sis') {
    const segs = 128;
    const critRing: Vec2[] = [];
    for (let i = 0; i <= segs; i++) {
      const ang = (2 * Math.PI * i) / segs;
      critRing.push({
        x: p.thetaE * Math.cos(ang),
        y: p.thetaE * Math.sin(ang),
      });
    }
    // Point mass & SIS tangential caustic is a degenerate point at origin
    // (SIS also has radial pseudo-caustic at |beta| = thetaE)
    const caustics: Vec2[][] = [];
    if (p.profile === 'sis') {
      const pseudo: Vec2[] = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (2 * Math.PI * i) / segs;
        pseudo.push({
          x: p.thetaE * Math.cos(ang),
          y: p.thetaE * Math.sin(ang),
        });
      }
      caustics.push(pseudo);
    } else {
      caustics.push([{ x: 0, y: 0 }]);
    }
    return { criticalCurves: [critRing], caustics };
  }

  const extent = Math.max(fovHalf, 2.2 * p.thetaE);
  const step = (2 * extent) / gridN;
  const detGrid: number[][] = Array.from({ length: gridN + 1 }, () =>
    new Array(gridN + 1).fill(1)
  );

  for (let i = 0; i <= gridN; i++) {
    const x = -extent + i * step;
    for (let j = 0; j <= gridN; j++) {
      const y = -extent + j * step;
      // Exclude tiny singular core from spurious contour crossings
      if (Math.hypot(x, y) < 0.04 * p.thetaE) {
        detGrid[i][j] = -1;
      } else {
        detGrid[i][j] = lensJacobian(x, y, p).detA;
      }
    }
  }

  const criticalCurves: Vec2[][] = [];
  const caustics: Vec2[][] = [];

  const interp = (
    x1: number,
    y1: number,
    v1: number,
    x2: number,
    y2: number,
    v2: number
  ): Vec2 => {
    const denom = v1 - v2;
    const t = Math.abs(denom) < 1e-12 ? 0.5 : clampFinite(v1 / denom, 0, 1, 0.5);
    return {
      x: x1 + t * (x2 - x1),
      y: y1 + t * (y2 - y1),
    };
  };

  for (let i = 0; i < gridN; i++) {
    const x0 = -extent + i * step;
    const x1 = x0 + step;
    for (let j = 0; j < gridN; j++) {
      const y0 = -extent + j * step;
      const y1 = y0 + step;

      const v00 = detGrid[i][j];
      const v10 = detGrid[i + 1][j];
      const v11 = detGrid[i + 1][j + 1];
      const v01 = detGrid[i][j + 1];

      const crossings: Vec2[] = [];
      if ((v00 >= 0) !== (v10 >= 0)) crossings.push(interp(x0, y0, v00, x1, y0, v10));
      if ((v10 >= 0) !== (v11 >= 0)) crossings.push(interp(x1, y0, v10, x1, y1, v11));
      if ((v11 >= 0) !== (v01 >= 0)) crossings.push(interp(x1, y1, v11, x0, y1, v01));
      if ((v01 >= 0) !== (v00 >= 0)) crossings.push(interp(x0, y1, v01, x0, y0, v00));

      if (crossings.length >= 2) {
        const pA = crossings[0];
        const pB = crossings[1];
        // Skip tiny core artifact near origin
        if (Math.hypot(pA.x, pA.y) > 0.08 * p.thetaE && Math.hypot(pB.x, pB.y) > 0.08 * p.thetaE) {
          criticalCurves.push([pA, pB]);
          caustics.push([rayTrace(pA.x, pA.y, p), rayTrace(pB.x, pB.y, p)]);
        }
        if (crossings.length === 4) {
          const pC = crossings[2];
          const pD = crossings[3];
          if (Math.hypot(pC.x, pC.y) > 0.08 * p.thetaE && Math.hypot(pD.x, pD.y) > 0.08 * p.thetaE) {
            criticalCurves.push([pC, pD]);
            caustics.push([rayTrace(pC.x, pC.y, p), rayTrace(pD.x, pD.y, p)]);
          }
        }
      }
    }
  }

  return { criticalCurves, caustics };
}

export function analyzeLensing(rawParams: LensParams, fovHalf: number = 2.6): LensingSummary {
  const p = sanitizeLensParams(rawParams);
  const solved = findLensedImages(p);
  const { criticalCurves, caustics } = computeCriticalAndCaustics(p, fovHalf, 96);

  return {
    images: solved.images,
    totalMagnification: solved.totalMagnification,
    isEinsteinRing: solved.isEinsteinRing,
    einsteinRingRadius: p.thetaE,
    criticalCurves,
    caustics,
  };
}
