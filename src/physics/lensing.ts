import { clampFinite, safeAtanh, safeDiv } from './guards';

export type LensProfile = 'point' | 'sis' | 'elliptical' | 'nfw';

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
  nfwScaleTheta?: number; // NFW scale radius theta_s (arcsec)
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

export type FermatExtremumType = 'min' | 'saddle' | 'max';

export interface LensedImage {
  x: number;
  y: number;
  r: number;
  mu: number;
  absMu: number;
  parity: 1 | -1;
  extremumType?: FermatExtremumType;
  fermatTau?: number;
}

export interface FermatContourLevel {
  level: number;
  isCriticalLevel: boolean;
  segments: Vec2[][];
}

export interface LensingSummary {
  images: LensedImage[];
  totalMagnification: number;
  isEinsteinRing: boolean;
  einsteinRingRadius: number;
  criticalCurves: Vec2[][];
  caustics: Vec2[][];
  nfwKappaS?: number;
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
  nfwScaleTheta: 0.85,
};

export function sanitizeLensParams(raw: LensParams): Required<LensParams> {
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
    nfwScaleTheta: clampFinite(raw.nfwScaleTheta ?? 0.85, 0.25, 2.5, 0.85),
  };
}

/**
 * Bartelmann (1996) / Golse & Kneib (2002) dimensionless NFW functions at x = theta / theta_s:
 *   g(x): deflection integral (alpha(x) = 4 * kappa_s * theta_s * g(x) / x)
 *   f(x): convergence factor (kappa(x) = 2 * kappa_s * f(x))
 *   h(x): potential factor (psi(x) = 2 * kappa_s * theta_s^2 * h(x))
 */
export function nfwRadialFunctions(xRaw: number): {
  g: number;
  f: number;
  h: number;
} {
  const x = clampFinite(Math.abs(xRaw), 1e-5, 1e4, 1e-5);
  const logHalfX = Math.log(0.5 * x);

  if (Math.abs(x - 1) < 1e-4) {
    // Smooth Taylor expansion around x = 1:
    // g(1) = 1 + ln(1/2), f(1) = 1/3, h(1) = ln^2(1/2)
    const dx = x - 1;
    return {
      g: 1 + Math.log(0.5) + (1 / 3) * dx,
      f: 1 / 3 - (2 / 5) * dx,
      h: Math.log(0.5) * Math.log(0.5) + 2 * (1 + Math.log(0.5)) * dx,
    };
  }

  if (x < 1) {
    const root = Math.sqrt(1 - x * x);
    const arg = Math.sqrt((1 - x) / (1 + x));
    const atanhVal = Math.atanh(clampFinite(arg, 0, 0.9999999, 0));
    const g = logHalfX + (2 / root) * atanhVal;
    const f = (1 - (2 / root) * atanhVal) / (x * x - 1);
    const atanhRoot = Math.atanh(clampFinite(root, 0, 0.9999999, 0));
    const h = logHalfX * logHalfX - atanhRoot * atanhRoot;
    return {
      g: clampFinite(g, 0, 100, 0),
      f: clampFinite(f, 0, 1e4, 0),
      h: clampFinite(h, -100, 100, 0),
    };
  }

  const root = Math.sqrt(x * x - 1);
  const arg = Math.sqrt((x - 1) / (x + 1));
  const atanVal = Math.atan(arg);
  const g = logHalfX + (2 / root) * atanVal;
  const f = (1 - (2 / root) * atanVal) / (x * x - 1);
  const atanRoot = Math.atan(root);
  const h = logHalfX * logHalfX + atanRoot * atanRoot;
  return {
    g: clampFinite(g, 0, 100, 0),
    f: clampFinite(f, 0, 1e4, 0),
    h: clampFinite(h, -100, 100, 0),
  };
}

/**
 * Computes characteristic NFW convergence kappa_s so that the tangential Einstein radius
 * equals thetaE for the given scale radius thetaS.
 */
export function nfwKappaSFromThetaE(thetaERaw: number, thetaSRaw: number): number {
  const thetaE = clampFinite(thetaERaw, 0.2, 3.0, 1.0);
  const thetaS = clampFinite(thetaSRaw, 0.25, 2.5, 0.85);
  const xE = thetaE / thetaS;
  const { g } = nfwRadialFunctions(xE);
  return clampFinite(safeDiv(xE * xE, 4 * g, 1e-9, 0.3), 0.05, 10, 0.3);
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

  if (p.profile === 'nfw') {
    const r = Math.hypot(x, y);
    if (r < 1e-7) return { x: 0, y: 0 };
    const thetaS = p.nfwScaleTheta;
    const kappaS = nfwKappaSFromThetaE(thetaE, thetaS);
    const u = r / thetaS;
    const { g } = nfwRadialFunctions(u);
    const alphaMag = 4 * kappaS * thetaS * safeDiv(g, u, 1e-10, 0);
    const factor = alphaMag / r;
    return {
      x: clampFinite(factor * x, -50, 50, 0),
      y: clampFinite(factor * y, -50, 50, 0),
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
 * Dimensionless lensing potential psi(theta) satisfying grad_theta(psi) = alpha(theta).
 */
export function lensingPotential(
  thetaX: number,
  thetaY: number,
  rawParams: LensParams
): number {
  const p = sanitizeLensParams(rawParams);
  const x = clampFinite(thetaX, -20, 20, 0);
  const y = clampFinite(thetaY, -20, 20, 0);
  const thetaE = p.thetaE;

  if (p.profile === 'point') {
    const r = Math.sqrt(x * x + y * y + 1e-6);
    return clampFinite(thetaE * thetaE * Math.log(r), -100, 100, 0);
  }

  if (p.profile === 'sis') {
    const r = Math.sqrt(x * x + y * y + 1e-8);
    return clampFinite(thetaE * r, -100, 100, 0);
  }

  if (p.profile === 'nfw') {
    const r = Math.hypot(x, y);
    if (r < 1e-6) return 0;
    const thetaS = p.nfwScaleTheta;
    const kappaS = nfwKappaSFromThetaE(thetaE, thetaS);
    const { h } = nfwRadialFunctions(r / thetaS);
    return clampFinite(2 * kappaS * thetaS * thetaS * h, -100, 100, 0);
  }

  // Elliptical SIE potential: psi_SIE(theta) = theta . alpha_SIE(theta) + psi_shear(theta)
  const noShearAlpha = deflectionAngle(x, y, { ...p, shear: 0 });
  let psi = x * noShearAlpha.x + y * noShearAlpha.y;
  if (p.shear > 0) {
    const twoPhiG = (2 * p.shearAngleDeg * Math.PI) / 180;
    const g1 = p.shear * Math.cos(twoPhiG);
    const g2 = p.shear * Math.sin(twoPhiG);
    psi += 0.5 * g1 * (x * x - y * y) + g2 * x * y;
  }
  return clampFinite(psi, -100, 100, 0);
}

/**
 * Dimensionless Fermat potential (time-delay surface):
 * tau(theta; beta) = 0.5 * |theta - beta|^2 - psi(theta)
 */
export function fermatPotential(
  thetaX: number,
  thetaY: number,
  rawParams: LensParams
): number {
  const p = sanitizeLensParams(rawParams);
  const dx = thetaX - p.betaX;
  const dy = thetaY - p.betaY;
  const geom = 0.5 * (dx * dx + dy * dy);
  const psi = lensingPotential(thetaX, thetaY, p);
  return clampFinite(geom - psi, -200, 200, 0);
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

  if (p.profile === 'nfw') {
    const r2 = x * x + y * y + 1e-8;
    const r = Math.sqrt(r2);
    const thetaS = p.nfwScaleTheta;
    const kappaS = nfwKappaSFromThetaE(p.thetaE, thetaS);
    const u = r / thetaS;
    const { g, f } = nfwRadialFunctions(u);
    const kappa = clampFinite(2 * kappaS * f, 0, 1e4, 0);
    const alphaOverR = 4 * kappaS * safeDiv(g, u * u, 1e-10, 0);
    // For circular symmetry: gamma(r) = alpha(r)/r - kappa(r)
    const gammaMag = clampFinite(Math.abs(alphaOverR - kappa), 0, 1e4, 0);
    const gammaSigned = alphaOverR - kappa;
    const cos2 = (x * x - y * y) / r2;
    const sin2 = (2 * x * y) / r2;
    const g1 = gammaSigned * cos2;
    const g2 = gammaSigned * sin2;
    const axx = 1 - kappa - g1;
    const ayy = 1 - kappa + g1;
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
      kappa,
      gammaMag,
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

function classifyExtremum(jac: LensJacobian): FermatExtremumType {
  if (jac.detA < 0) return 'saddle';
  return jac.axx + jac.ayy >= 0 ? 'min' : 'max';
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
  const val = Math.exp(-bn * Math.pow(ratio, 1 / n));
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
          extremumType: 'min',
          fermatTau: fermatPotential(te, 0, p),
        },
      ],
    };
  }

  const ux = p.betaX / beta;
  const uy = p.betaY / beta;
  const root = Math.sqrt(beta * beta + 4 * te * te);
  const thetaPlus = 0.5 * (beta + root);
  const thetaMinus = 0.5 * (beta - root);

  const u = beta / te;
  const muTotal = (u * u + 2) / (u * Math.sqrt(u * u + 4));
  const muPlus = 0.5 * (muTotal + 1);
  const muMinus = -0.5 * (muTotal - 1);

  const x1 = thetaPlus * ux;
  const y1 = thetaPlus * uy;
  const x2 = thetaMinus * ux;
  const y2 = thetaMinus * uy;

  const images: LensedImage[] = [
    {
      x: x1,
      y: y1,
      r: Math.abs(thetaPlus),
      mu: muPlus,
      absMu: Math.abs(muPlus),
      parity: 1,
      extremumType: 'min',
      fermatTau: fermatPotential(x1, y1, p),
    },
    {
      x: x2,
      y: y2,
      r: Math.abs(thetaMinus),
      mu: muMinus,
      absMu: Math.abs(muMinus),
      parity: -1,
      extremumType: 'saddle',
      fermatTau: fermatPotential(x2, y2, p),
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
          extremumType: 'min',
          fermatTau: fermatPotential(te, 0, p),
        },
      ],
    };
  }

  const ux = p.betaX / beta;
  const uy = p.betaY / beta;
  const thetaPlus = beta + te;
  const muPlus = thetaPlus / beta;
  const x1 = thetaPlus * ux;
  const y1 = thetaPlus * uy;

  const images: LensedImage[] = [
    {
      x: x1,
      y: y1,
      r: thetaPlus,
      mu: muPlus,
      absMu: muPlus,
      parity: 1,
      extremumType: 'min',
      fermatTau: fermatPotential(x1, y1, p),
    },
  ];

  let totalMu = muPlus;
  if (beta < te - 1e-6) {
    const thetaMinus = beta - te;
    const muMinus = thetaMinus / beta;
    const x2 = thetaMinus * ux;
    const y2 = thetaMinus * uy;
    images.push({
      x: x2,
      y: y2,
      r: Math.abs(thetaMinus),
      mu: muMinus,
      absMu: Math.abs(muMinus),
      parity: -1,
      extremumType: 'saddle',
      fermatTau: fermatPotential(x2, y2, p),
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
 * 1D radial root-finder along the source axis for circularly symmetric NFW halo.
 * Finds up to 3 images: outer minimum, tangential saddle, and central demagnified maximum.
 */
export function solveNfwImages(rawParams: LensParams): {
  images: LensedImage[];
  isEinsteinRing: boolean;
  totalMagnification: number;
} {
  const p = sanitizeLensParams(rawParams);
  const beta = Math.hypot(p.betaX, p.betaY);
  const te = p.thetaE;
  const thetaS = p.nfwScaleTheta;
  const kappaS = nfwKappaSFromThetaE(te, thetaS);

  if (beta < 1e-6) {
    const centralTau = fermatPotential(0, 0, p);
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
          extremumType: 'min',
          fermatTau: fermatPotential(te, 0, p),
        },
        {
          x: 0,
          y: 0,
          r: 0,
          mu: 0.01,
          absMu: 0.01,
          parity: 1,
          extremumType: 'max',
          fermatTau: centralTau,
        },
      ],
    };
  }

  const ux = p.betaX / beta;
  const uy = p.betaY / beta;
  // Signed radial deflection along +u axis: f(theta) = theta - sign(theta)*alpha(|theta|) - beta = 0
  const radialResidual = (theta: number): number => {
    const r = Math.abs(theta);
    if (r < 1e-9) return -beta;
    const u = r / thetaS;
    const { g } = nfwRadialFunctions(u);
    const alphaMag = 4 * kappaS * thetaS * safeDiv(g, u, 1e-10, 0);
    const signedAlpha = theta >= 0 ? alphaMag : -alphaMag;
    return theta - signedAlpha - beta;
  };

  const tMax = Math.max(4.5 * te, beta + 3.0 * te);
  const steps = 600;
  const dt = (2 * tMax) / steps;
  const roots: number[] = [];

  let prevT = -tMax;
  let prevF = radialResidual(prevT);

  for (let i = 1; i <= steps; i++) {
    const curT = -tMax + i * dt;
    const curF = radialResidual(curT);
    if (prevF === 0 || (prevF < 0 && curF > 0) || (prevF > 0 && curF < 0)) {
      let a = prevT;
      let b = curT;
      let fa = prevF;
      for (let k = 0; k < 40; k++) {
        const mid = 0.5 * (a + b);
        const fm = radialResidual(mid);
        if (Math.abs(fm) < 1e-10 || b - a < 1e-10) {
          a = mid;
          b = mid;
          break;
        }
        if ((fa < 0 && fm < 0) || (fa > 0 && fm > 0)) {
          a = mid;
          fa = fm;
        } else {
          b = mid;
        }
      }
      const root = 0.5 * (a + b);
      if (!roots.some((r) => Math.abs(r - root) < 1e-4)) {
        roots.push(root);
      }
    }
    prevT = curT;
    prevF = curF;
  }

  const images: LensedImage[] = [];
  for (const t of roots) {
    const x = t * ux;
    const y = t * uy;
    const jac = lensJacobian(x, y, p);
    const absMu = Math.abs(jac.mu);
    if (!Number.isFinite(absMu) || absMu < 1e-4) continue;
    images.push({
      x,
      y,
      r: Math.abs(t),
      mu: jac.mu,
      absMu,
      parity: jac.detA >= 0 ? 1 : -1,
      extremumType: classifyExtremum(jac),
      fermatTau: fermatPotential(x, y, p),
    });
  }

  images.sort((a, b) => b.absMu - a.absMu);
  const totalMagnification = clampFinite(
    images.reduce((acc, im) => acc + im.absMu, 0),
    0,
    5000,
    1
  );

  return {
    images,
    isEinsteinRing: false,
    totalMagnification,
  };
}

/**
 * Finds lensed images via grid search + damped 2D Newton-Raphson refinement
 * for general elliptical/shear lenses, and uses exact/1D solvers for point, SIS, and NFW.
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
  if (p.profile === 'nfw') {
    return solveNfwImages(p);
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

      if (Math.hypot(tx, ty) < 0.015 * p.thetaE) break;
    }

    if (!converged) continue;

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
      extremumType: classifyExtremum(jac),
      fermatTau: fermatPotential(tx, ty, p),
    });
  }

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

  // NFW has both a tangential critical curve (at thetaE -> point caustic at origin)
  // AND an inner radial critical curve (where lambda_r = 0 -> circular radial caustic)
  if (p.profile === 'nfw') {
    const segs = 128;
    const criticalCurves: Vec2[][] = [];
    const caustics: Vec2[][] = [];

    const makeCircle = (r: number): Vec2[] => {
      const pts: Vec2[] = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (2 * Math.PI * i) / segs;
        pts.push({ x: r * Math.cos(ang), y: r * Math.sin(ang) });
      }
      return pts;
    };

    // Tangential critical ring at thetaE
    criticalCurves.push(makeCircle(p.thetaE));
    caustics.push([{ x: 0, y: 0 }]);

    // Scan radial eigenvalue lambda_r(r) = 1 - d(alpha)/dr = 1 - 2*kappa + alpha/r for root inside thetaE
    const thetaS = p.nfwScaleTheta;
    const kappaS = nfwKappaSFromThetaE(p.thetaE, thetaS);
    const lambdaRadial = (r: number): number => {
      const u = r / thetaS;
      const { g, f } = nfwRadialFunctions(u);
      const kappa = 2 * kappaS * f;
      const alphaOverR = 4 * kappaS * safeDiv(g, u * u, 1e-10, 0);
      return 1 - 2 * kappa + alphaOverR;
    };

    let prevR = 0.005 * p.thetaE;
    let prevL = lambdaRadial(prevR);
    let rRadialCrit: number | null = null;
    for (let i = 1; i <= 240; i++) {
      const r = 0.005 * p.thetaE + ((p.thetaE * 1.15 - 0.005 * p.thetaE) * i) / 240;
      const curL = lambdaRadial(r);
      if ((prevL < 0 && curL >= 0) || (prevL > 0 && curL <= 0)) {
        let a = prevR;
        let b = r;
        let fa = prevL;
        for (let k = 0; k < 30; k++) {
          const mid = 0.5 * (a + b);
          const fm = lambdaRadial(mid);
          if ((fa < 0 && fm < 0) || (fa > 0 && fm > 0)) {
            a = mid;
            fa = fm;
          } else {
            b = mid;
          }
        }
        rRadialCrit = 0.5 * (a + b);
        break;
      }
      prevR = r;
      prevL = curL;
    }

    if (rRadialCrit !== null && rRadialCrit > 0.01) {
      criticalCurves.push(makeCircle(rRadialCrit));
      const mapped = rayTrace(rRadialCrit, 0, p);
      const rCaustic = Math.abs(mapped.x);
      if (rCaustic > 1e-4) {
        caustics.push(makeCircle(rCaustic));
      }
    }

    return { criticalCurves, caustics };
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

/**
 * Extracts iso-Fermat potential contours tau(theta) = const via marching squares,
 * including the exact saddle-point levels of solved images so figure-8 critical
 * contours and minima/maxima loops are clearly visible.
 */
export function computeFermatContours(
  rawParams: LensParams,
  images: LensedImage[],
  fovHalf: number = 2.6,
  gridN: number = 72
): FermatContourLevel[] {
  const p = sanitizeLensParams(rawParams);
  const n = Math.max(24, Math.min(120, Math.round(gridN)));
  const step = (2 * fovHalf) / n;

  const tauGrid: number[][] = Array.from({ length: n + 1 }, () =>
    new Array(n + 1).fill(0)
  );

  let minTau = Infinity;
  let maxTau = -Infinity;
  for (let i = 0; i <= n; i++) {
    const tx = -fovHalf + i * step;
    for (let j = 0; j <= n; j++) {
      const ty = -fovHalf + j * step;
      const val = fermatPotential(tx, ty, p);
      tauGrid[i][j] = val;
      if (val < minTau) minTau = val;
      if (val > maxTau) maxTau = val;
    }
  }

  // Choose contour levels around image Fermat values + uniform spacing across central well
  const saddleLevels = images
    .map((im) => im.fermatTau ?? fermatPotential(im.x, im.y, p))
    .filter((v) => Number.isFinite(v));

  const levelSet: Array<{ level: number; isCriticalLevel: boolean }> = [];
  for (const sl of saddleLevels) {
    if (!levelSet.some((e) => Math.abs(e.level - sl) < 0.015)) {
      levelSet.push({ level: sl, isCriticalLevel: true });
    }
  }

  const baseLow = saddleLevels.length > 0 ? Math.min(...saddleLevels) - 0.35 : minTau;
  const baseHigh = Math.min(maxTau, (saddleLevels.length > 0 ? Math.max(...saddleLevels) : 0) + 2.4);
  const bgSteps = 10;
  for (let k = 0; k <= bgSteps; k++) {
    const lv = baseLow + ((baseHigh - baseLow) * k) / bgSteps;
    if (!levelSet.some((e) => Math.abs(e.level - lv) < 0.03)) {
      levelSet.push({ level: lv, isCriticalLevel: false });
    }
  }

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

  return levelSet.map(({ level, isCriticalLevel }) => {
    const segments: Vec2[][] = [];
    for (let i = 0; i < n; i++) {
      const x0 = -fovHalf + i * step;
      const x1 = x0 + step;
      for (let j = 0; j < n; j++) {
        const y0 = -fovHalf + j * step;
        const y1 = y0 + step;

        const v00 = tauGrid[i][j] - level;
        const v10 = tauGrid[i + 1][j] - level;
        const v11 = tauGrid[i + 1][j + 1] - level;
        const v01 = tauGrid[i][j + 1] - level;

        const crossings: Vec2[] = [];
        if ((v00 >= 0) !== (v10 >= 0)) crossings.push(interp(x0, y0, v00, x1, y0, v10));
        if ((v10 >= 0) !== (v11 >= 0)) crossings.push(interp(x1, y0, v10, x1, y1, v11));
        if ((v11 >= 0) !== (v01 >= 0)) crossings.push(interp(x1, y1, v11, x0, y1, v01));
        if ((v01 >= 0) !== (v00 >= 0)) crossings.push(interp(x0, y1, v01, x0, y0, v00));

        if (crossings.length >= 2) {
          segments.push([crossings[0], crossings[1]]);
          if (crossings.length === 4) {
            segments.push([crossings[2], crossings[3]]);
          }
        }
      }
    }
    return { level, isCriticalLevel, segments };
  });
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
    nfwKappaS:
      p.profile === 'nfw' ? nfwKappaSFromThetaE(p.thetaE, p.nfwScaleTheta) : undefined,
  };
}
