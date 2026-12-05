import { clampFinite, safeDiv, safeSqrt } from './guards';

// Physical constants
export const G_SI = 6.6743e-11; // m^3 / (kg s^2)
export const C_SI = 299792458; // m / s
export const M_SUN_KG = 1.98847e30; // kg
export const R_SUN_M = 6.957e8; // m
export const AU_M = 1.495978707e11; // m
export const KPC_M = 3.085677581491367e19; // m
export const G_GAL = 4.30091e-6; // kpc (km/s)^2 / M_sun
export const KMSP2_PER_KPC_TO_MPS2 = 1e6 / KPC_M; // ~3.24078e-14 m/s^2
export const DEFAULT_A0_MPS2 = 1.2e-10; // Milgrom acceleration constant (m/s^2)
export const RHO_CRIT_MSUN_KPC3 = 136.0; // Critical density at H0 ~ 70 km/s/Mpc

export type GalaxyPresetId = 'milky-way' | 'dwarf-spiral' | 'massive-elliptical';

export interface ObservedPoint {
  rKpc: number;
  vObs: number; // km/s
  sigmaV: number; // km/s
}

export interface GalaxyPreset {
  id: GalaxyPresetId;
  name: string;
  subtitle: string;
  mBulge: number; // M_sun
  rBulge: number; // kpc
  mDisk: number; // M_sun
  rDisk: number; // kpc
  mGas: number; // M_sun
  rGas: number; // kpc
  nfwRhoS: number; // M_sun / kpc^3
  nfwRs: number; // kpc
  rMaxKpc: number;
  observations: ObservedPoint[];
}

export interface AltGravityParams {
  presetId: GalaxyPresetId;
  a0Mps2: number; // MOND acceleration scale in m/s^2
  yukawaAlpha: number; // Yukawa fifth-force strength alpha
  yukawaLambdaKpc: number; // Yukawa screening length lambda in kpc
  omegaBD: number; // Brans-Dicke coupling constant omega_BD
  nfwScaleFactor: number; // Multiplier for DM halo density
  baryonMassFactor: number; // Multiplier for baryonic M/L ratio
  nfwMVirMsun?: number; // Optional explicit NFW virial mass M_200 (M_sun)
  nfwConcentration?: number; // Optional explicit NFW concentration c = R_200 / r_s
}

export interface RotationCurvePoint {
  rKpc: number;
  vNewton: number;
  vBulge: number;
  vDisk: number;
  vGas: number;
  vGrNfw: number;
  vMond: number;
  vYukawa: number;
  vBransDicke: number;
}

export interface ChiSquaredSummary {
  newton: number;
  grNfw: number;
  mond: number;
  yukawa: number;
  bransDicke: number;
}

export type FitModelKind = 'nfw' | 'mond' | 'yukawa';

export interface BicModelRow {
  model: 'grNfw' | 'mond' | 'yukawa' | 'bransDicke' | 'newton';
  label: string;
  kParams: number;
  chi2Total: number;
  chi2Reduced: number;
  bic: number;
  deltaBic: number;
}

export interface AutoFitResult {
  fittedParams: AltGravityParams;
  target: FitModelKind | 'all';
  beforeChi2: ChiSquaredSummary;
  afterChi2: ChiSquaredSummary;
  bicComparison: BicModelRow[];
  bestBicModel: BicModelRow['model'];
}

export interface PpnTarget {
  id: string;
  name: string;
  semiMajorAu: number;
  eccentricity: number;
  periodDays: number;
  observedPrecessionArcsecPerCentury?: number;
  observedUncertainty?: number;
}

export interface PpnBenchmarkResult {
  gammaBD: number;
  betaBD: number;
  gammaGR: number;
  precessionGR: number; // arcsec / century
  precessionBD: number; // arcsec / century
  shapiroDelayGRUs: number; // microseconds (Cassini geometry)
  shapiroDelayBDUs: number;
  lightDeflectionGRArcsec: number; // solar limb
  lightDeflectionBDArcsec: number;
  cassiniPass: boolean; // |gamma - 1| < 2.3e-5
  vlbiPass: boolean; // |gamma - 0.9998| < 0.0003
  yukawaSolarDeviation: number; // |alpha * exp(-1 AU / lambda)|
}

export const DEFAULT_ALT_GRAVITY_PARAMS: AltGravityParams = {
  presetId: 'milky-way',
  a0Mps2: 1.2e-10,
  yukawaAlpha: 0.9,
  yukawaLambdaKpc: 12.0,
  omegaBD: 45000,
  nfwScaleFactor: 1.0,
  baryonMassFactor: 1.0,
};

export const PPN_TARGETS: PpnTarget[] = [
  {
    id: 'mercury',
    name: 'Mercury (Solar System)',
    semiMajorAu: 0.387098,
    eccentricity: 0.20563,
    periodDays: 87.9691,
    observedPrecessionArcsecPerCentury: 42.98,
    observedUncertainty: 0.02,
  },
  {
    id: 'venus',
    name: 'Venus (Solar System)',
    semiMajorAu: 0.723332,
    eccentricity: 0.006772,
    periodDays: 224.701,
    observedPrecessionArcsecPerCentury: 8.62,
    observedUncertainty: 0.05,
  },
  {
    id: 'icarus',
    name: '1566 Icarus (Eccentric Asteroid)',
    semiMajorAu: 1.078,
    eccentricity: 0.827,
    periodDays: 408.77,
    observedPrecessionArcsecPerCentury: 10.05,
    observedUncertainty: 0.8,
  },
  {
    id: 's2-proxy',
    name: 'Hot Jupiter / Close Exoplanet (0.04 AU)',
    semiMajorAu: 0.04,
    eccentricity: 0.25,
    periodDays: 2.92,
  },
];

/**
 * Converts NFW virial mass M_vir (M_200, M_sun) and concentration c = R_200 / r_s
 * into characteristic density rho_s (M_sun/kpc^3) and scale radius r_s (kpc).
 */
export function nfwParamsFromVirial(
  mVirMsunRaw: number,
  concentrationRaw: number
): { rhoS: number; rS: number; r200Kpc: number } {
  const mVir = clampFinite(mVirMsunRaw, 1e8, 1e15, 1e12);
  const c = clampFinite(concentrationRaw, 1.5, 45, 12);
  const r200Kpc = Math.cbrt((3 * mVir) / (4 * Math.PI * 200 * RHO_CRIT_MSUN_KPC3));
  const rS = Math.max(0.1, r200Kpc / c);
  const fC = Math.max(1e-6, Math.log(1 + c) - c / (1 + c));
  const rhoS = ((200 / 3) * RHO_CRIT_MSUN_KPC3 * c * c * c) / fC;
  return {
    rhoS: clampFinite(rhoS, 1, 1e11, 9e6),
    rS: clampFinite(rS, 0.1, 300, 16),
    r200Kpc: clampFinite(r200Kpc, 1, 1000, 200),
  };
}

/**
 * Inverts (rho_s, r_s) back into (M_vir, c) via bisection on delta_c(c).
 */
export function virialFromNfwParams(
  rhoSRaw: number,
  rSRaw: number
): { mVirMsun: number; concentration: number; r200Kpc: number } {
  const rhoS = clampFinite(rhoSRaw, 1e3, 1e11, 9.2e6);
  const rS = clampFinite(rSRaw, 0.1, 200, 16.5);
  const targetDeltaC = rhoS / RHO_CRIT_MSUN_KPC3;

  const deltaC = (c: number) =>
    ((200 / 3) * c * c * c) / Math.max(1e-6, Math.log(1 + c) - c / (1 + c));

  let lo = 1.5;
  let hi = 60;
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (lo + hi);
    if (deltaC(mid) < targetDeltaC) lo = mid;
    else hi = mid;
  }
  const concentration = 0.5 * (lo + hi);
  const r200Kpc = concentration * rS;
  const mVirMsun = (4 / 3) * Math.PI * r200Kpc * r200Kpc * r200Kpc * 200 * RHO_CRIT_MSUN_KPC3;
  return { mVirMsun, concentration, r200Kpc };
}

export function getEffectiveNfwVirial(params: AltGravityParams): {
  mVirMsun: number;
  concentration: number;
  rhoS: number;
  rS: number;
} {
  const preset = GALAXY_PRESETS[params.presetId];
  const nfwFactor = clampFinite(params.nfwScaleFactor, 0, 3.0, 1.0);
  if (
    params.nfwMVirMsun !== undefined &&
    params.nfwConcentration !== undefined &&
    Number.isFinite(params.nfwMVirMsun) &&
    Number.isFinite(params.nfwConcentration)
  ) {
    const mVirMsun = clampFinite(params.nfwMVirMsun, 1e8, 1e15, 1e12);
    const concentration = clampFinite(params.nfwConcentration, 1.5, 45, 12);
    const conv = nfwParamsFromVirial(mVirMsun, concentration);
    return {
      mVirMsun,
      concentration,
      rhoS: conv.rhoS * nfwFactor,
      rS: conv.rS,
    };
  }
  const rhoS = preset.nfwRhoS * nfwFactor;
  const rS = preset.nfwRs;
  const inv = virialFromNfwParams(Math.max(1e4, rhoS), rS);
  return {
    mVirMsun: nfwFactor <= 0 ? 0 : inv.mVirMsun,
    concentration: inv.concentration,
    rhoS,
    rS,
  };
}

/**
 * Exponentially scaled modified Bessel functions (Abramowitz & Stegun 9.8).
 */
function besselScaled(yInput: number): {
  i0Exp: number;
  i1Exp: number;
  k0Exp: number;
  k1Exp: number;
} {
  const y = clampFinite(Math.abs(yInput), 1e-6, 1e4, 1e-6);

  let i0Exp: number;
  if (y <= 3.75) {
    const t = y / 3.75;
    const t2 = t * t;
    const i0 =
      1 +
      t2 *
        (3.5156229 +
          t2 *
            (3.0899424 +
              t2 * (1.2067492 + t2 * (0.2659732 + t2 * (0.0360768 + t2 * 0.0045813)))));
    i0Exp = i0 * Math.exp(-y);
  } else {
    const t = 3.75 / y;
    i0Exp =
      (0.39894228 +
        t *
          (0.01328592 +
            t *
              (0.00225319 +
                t *
                  (-0.00157565 +
                    t *
                      (0.00916281 +
                        t *
                          (-0.02057706 +
                            t * (0.02635537 + t * (-0.01647633 + t * 0.00392377)))))))) /
      Math.sqrt(y);
  }

  let i1Exp: number;
  if (y <= 3.75) {
    const t = y / 3.75;
    const t2 = t * t;
    const i1 =
      y *
      (0.5 +
        t2 *
          (0.87890594 +
            t2 *
              (0.51498869 +
                t2 *
                  (0.15084934 +
                    t2 * (0.02658733 + t2 * (0.00301532 + t2 * 0.00032411))))));
    i1Exp = i1 * Math.exp(-y);
  } else {
    const t = 3.75 / y;
    i1Exp =
      (0.39894228 +
        t *
          (-0.03988024 +
            t *
              (-0.00362018 +
                t *
                  (0.00163801 +
                    t *
                      (-0.01031555 +
                        t *
                          (0.02282967 +
                            t * (-0.02895312 + t * (0.01787654 - t * 0.00420059)))))))) /
      Math.sqrt(y);
  }

  let k0Exp: number;
  if (y <= 2.0) {
    const t = y / 2.0;
    const t2 = t * t;
    const i0 = i0Exp * Math.exp(y);
    const k0 =
      -Math.log(0.5 * y) * i0 +
      (-0.57721566 +
        t2 *
          (0.4227842 +
            t2 *
              (0.23069756 +
                t2 * (0.0348859 + t2 * (0.00262698 + t2 * (0.0001075 + t2 * 0.0000074))))));
    k0Exp = k0 * Math.exp(y);
  } else {
    const t = 2.0 / y;
    k0Exp =
      (1.25331414 +
        t *
          (-0.07832358 +
            t *
              (0.02189568 +
                t *
                  (-0.01062446 +
                    t * (0.00587872 + t * (-0.0025154 + t * 0.00053208)))))) /
      Math.sqrt(y);
  }

  let k1Exp: number;
  if (y <= 2.0) {
    const t = y / 2.0;
    const t2 = t * t;
    const i1 = i1Exp * Math.exp(y);
    const k1 =
      Math.log(0.5 * y) * i1 +
      (1.0 +
        t2 *
          (0.15443144 +
            t2 *
              (-0.67278579 +
                t2 *
                  (-0.18156897 +
                    t2 * (-0.01919402 + t2 * (-0.00110404 - t2 * 0.00004686)))))) /
        y;
    k1Exp = k1 * Math.exp(y);
  } else {
    const t = 2.0 / y;
    k1Exp =
      (1.25331414 +
        t *
          (0.23498619 +
            t *
              (-0.0365562 +
                t *
                  (0.01504268 +
                    t * (-0.00780353 + t * (0.00325614 - t * 0.00068245)))))) /
      Math.sqrt(y);
  }

  return { i0Exp, i1Exp, k0Exp, k1Exp };
}

export function exponentialDiskV2(rKpc: number, mDisk: number, rDisk: number): number {
  if (mDisk <= 0 || rDisk <= 0 || rKpc <= 0) return 0;
  const y = rKpc / (2 * rDisk);
  const { i0Exp, i1Exp, k0Exp, k1Exp } = besselScaled(y);
  const besselTerm = Math.max(0, i0Exp * k0Exp - i1Exp * k1Exp);
  const v2 = (2 * G_GAL * mDisk * y * y * besselTerm) / rDisk;
  return clampFinite(v2, 0, 1e8, 0);
}

export function hernquistBulgeV2(rKpc: number, mBulge: number, rBulge: number): number {
  if (mBulge <= 0 || rKpc <= 0) return 0;
  const denom = rKpc + Math.max(0.05, rBulge);
  const v2 = (G_GAL * mBulge * rKpc) / (denom * denom);
  return clampFinite(v2, 0, 1e8, 0);
}

export function nfwHaloV2(rKpc: number, rhoS: number, rS: number): number {
  if (rhoS <= 0 || rS <= 0 || rKpc <= 0) return 0;
  const x = rKpc / rS;
  const enclosedMass = 4 * Math.PI * rhoS * rS * rS * rS * (Math.log(1 + x) - x / (1 + x));
  const v2 = safeDiv(G_GAL * enclosedMass, rKpc, 1e-9, 0);
  return clampFinite(v2, 0, 1e8, 0);
}

export function mondAccelerationFromNewtonian(
  gNewtonMps2: number,
  a0Mps2: number = DEFAULT_A0_MPS2
): number {
  const gN = clampFinite(gNewtonMps2, 0, 1e6, 0);
  const a0 = clampFinite(a0Mps2, 1e-13, 1e-8, DEFAULT_A0_MPS2);
  if (gN <= 0) return 0;
  const y = gN / a0;
  const y2 = y * y;
  const x2 = 0.5 * (y2 + Math.sqrt(y2 * y2 + 4 * y2));
  return a0 * Math.sqrt(x2);
}

export const GALAXY_PRESETS: Record<GalaxyPresetId, GalaxyPreset> = {
  'milky-way': {
    id: 'milky-way',
    name: 'Milky Way-like Sb Spiral',
    subtitle: 'Bulge + Exponential Disk + HI Gas + NFW Halo (flat ~220 km/s)',
    mBulge: 1.4e10,
    rBulge: 0.7,
    mDisk: 4.8e10,
    rDisk: 2.9,
    mGas: 1.1e10,
    rGas: 7.0,
    nfwRhoS: 9.2e6,
    nfwRs: 16.5,
    rMaxKpc: 32,
    observations: [
      { rKpc: 1.5, vObs: 178, sigmaV: 11 },
      { rKpc: 3.0, vObs: 204, sigmaV: 9 },
      { rKpc: 5.0, vObs: 221, sigmaV: 8 },
      { rKpc: 7.5, vObs: 226, sigmaV: 7 },
      { rKpc: 10.0, vObs: 223, sigmaV: 7 },
      { rKpc: 13.0, vObs: 219, sigmaV: 8 },
      { rKpc: 16.5, vObs: 216, sigmaV: 9 },
      { rKpc: 20.0, vObs: 214, sigmaV: 10 },
      { rKpc: 24.5, vObs: 211, sigmaV: 12 },
      { rKpc: 29.0, vObs: 209, sigmaV: 14 },
    ],
  },
  'dwarf-spiral': {
    id: 'dwarf-spiral',
    name: 'Dwarf LSB Spiral (DDO 154-like)',
    subtitle: 'Gas-rich low-acceleration dwarf — extreme dark-matter / MOND regime',
    mBulge: 0,
    rBulge: 0.2,
    mDisk: 1.6e8,
    rDisk: 0.9,
    mGas: 4.1e8,
    rGas: 2.2,
    nfwRhoS: 1.6e7,
    nfwRs: 4.8,
    rMaxKpc: 12,
    observations: [
      { rKpc: 0.8, vObs: 24, sigmaV: 3.0 },
      { rKpc: 1.6, vObs: 35, sigmaV: 2.8 },
      { rKpc: 2.5, vObs: 42, sigmaV: 2.5 },
      { rKpc: 3.5, vObs: 47, sigmaV: 2.5 },
      { rKpc: 4.8, vObs: 50, sigmaV: 2.8 },
      { rKpc: 6.2, vObs: 51, sigmaV: 3.0 },
      { rKpc: 7.8, vObs: 50, sigmaV: 3.2 },
      { rKpc: 9.5, vObs: 49, sigmaV: 3.5 },
      { rKpc: 11.2, vObs: 49, sigmaV: 4.0 },
    ],
  },
  'massive-elliptical': {
    id: 'massive-elliptical',
    name: 'Massive Super-Spiral (NGC 2841-like)',
    subtitle: 'High-mass bulge + extended disk (~300 km/s asymptotic)',
    mBulge: 6.5e10,
    rBulge: 1.3,
    mDisk: 1.3e11,
    rDisk: 4.6,
    mGas: 1.8e10,
    rGas: 11.0,
    nfwRhoS: 1.1e7,
    nfwRs: 24.0,
    rMaxKpc: 48,
    observations: [
      { rKpc: 2.0, vObs: 295, sigmaV: 14 },
      { rKpc: 5.0, vObs: 318, sigmaV: 12 },
      { rKpc: 9.0, vObs: 314, sigmaV: 10 },
      { rKpc: 14.0, vObs: 304, sigmaV: 10 },
      { rKpc: 20.0, vObs: 296, sigmaV: 11 },
      { rKpc: 27.0, vObs: 292, sigmaV: 12 },
      { rKpc: 35.0, vObs: 289, sigmaV: 13 },
      { rKpc: 44.0, vObs: 286, sigmaV: 15 },
    ],
  },
};

export function evaluateRotationAtRadius(
  rKpcRaw: number,
  params: AltGravityParams
): RotationCurvePoint {
  const preset = GALAXY_PRESETS[params.presetId];
  const rKpc = clampFinite(rKpcRaw, 0.05, 200, 1);
  const bFactor = clampFinite(params.baryonMassFactor, 0.2, 2.5, 1.0);

  const vBulge2 = hernquistBulgeV2(rKpc, preset.mBulge * bFactor, preset.rBulge);
  const vDisk2 = exponentialDiskV2(rKpc, preset.mDisk * bFactor, preset.rDisk);
  const vGas2 = exponentialDiskV2(rKpc, preset.mGas * bFactor, preset.rGas);

  const vNewton2 = vBulge2 + vDisk2 + vGas2;
  const vNewton = safeSqrt(vNewton2);

  // GR + Dark Matter NFW
  const nfwEff = getEffectiveNfwVirial(params);
  const vDm2 = nfwHaloV2(rKpc, nfwEff.rhoS, nfwEff.rS);
  const vGrNfw = safeSqrt(vNewton2 + vDm2);

  // MOND
  const gNewtonMps2 = (vNewton2 / rKpc) * KMSP2_PER_KPC_TO_MPS2;
  const gMondMps2 = mondAccelerationFromNewtonian(gNewtonMps2, params.a0Mps2);
  const vMond2 = (gMondMps2 / KMSP2_PER_KPC_TO_MPS2) * rKpc;
  const vMond = safeSqrt(vMond2);

  // f(R) / Yukawa-screened Gravity
  const alpha = clampFinite(params.yukawaAlpha, -0.5, 4.0, 0.9);
  const lambda = clampFinite(params.yukawaLambdaKpc, 0.2, 100, 12);
  const yukawaMult = Math.max(
    0,
    1 + alpha * (1 + rKpc / lambda) * Math.exp(-rKpc / lambda)
  );
  const vYukawa = safeSqrt(vNewton2 * yukawaMult);

  // Brans-Dicke weak-field effective G_eff / G
  const omega = clampFinite(params.omegaBD, 0.5, 1e7, 45000);
  const gEffRatio = (2 * omega + 4) / (2 * omega + 3);
  const vBransDicke = safeSqrt(vNewton2 * gEffRatio);

  return {
    rKpc,
    vNewton,
    vBulge: safeSqrt(vBulge2),
    vDisk: safeSqrt(vDisk2),
    vGas: safeSqrt(vGas2),
    vGrNfw,
    vMond,
    vYukawa,
    vBransDicke,
  };
}

export function computeBicComparison(
  params: AltGravityParams
): { rows: BicModelRow[]; bestModel: BicModelRow['model'] } {
  const preset = GALAXY_PRESETS[params.presetId];
  const obs = preset.observations;
  const n = Math.max(1, obs.length);
  const lnN = Math.log(n);

  let sNewton = 0;
  let sGrNfw = 0;
  let sMond = 0;
  let sYukawa = 0;
  let sBD = 0;

  for (const pt of obs) {
    const evalPt = evaluateRotationAtRadius(pt.rKpc, params);
    const invVar = 1 / Math.max(0.25, pt.sigmaV * pt.sigmaV);
    sNewton += Math.pow(evalPt.vNewton - pt.vObs, 2) * invVar;
    sGrNfw += Math.pow(evalPt.vGrNfw - pt.vObs, 2) * invVar;
    sMond += Math.pow(evalPt.vMond - pt.vObs, 2) * invVar;
    sYukawa += Math.pow(evalPt.vYukawa - pt.vObs, 2) * invVar;
    sBD += Math.pow(evalPt.vBransDicke - pt.vObs, 2) * invVar;
  }

  const rawRows: Array<{
    model: BicModelRow['model'];
    label: string;
    kParams: number;
    chi2Total: number;
  }> = [
    { model: 'grNfw', label: 'GR + NFW Halo (M_vir, c)', kParams: 2, chi2Total: sGrNfw },
    { model: 'mond', label: 'MOND (a₀)', kParams: 1, chi2Total: sMond },
    { model: 'yukawa', label: 'Yukawa f(R) (α, λ)', kParams: 2, chi2Total: sYukawa },
    { model: 'bransDicke', label: 'Brans-Dicke (ω_BD)', kParams: 1, chi2Total: sBD },
    { model: 'newton', label: 'Newtonian Baryons', kParams: 0, chi2Total: sNewton },
  ];

  const withBic = rawRows.map((row) => ({
    ...row,
    chi2Total: clampFinite(row.chi2Total, 0, 1e8, 0),
    chi2Reduced: clampFinite(row.chi2Total / Math.max(1, n - row.kParams), 0, 1e6, 0),
    bic: clampFinite(row.chi2Total + row.kParams * lnN, 0, 1e8, 0),
    deltaBic: 0,
  }));

  const minBic = Math.min(...withBic.map((r) => r.bic));
  const sorted = withBic
    .map((r) => ({ ...r, deltaBic: clampFinite(r.bic - minBic, 0, 1e8, 0) }))
    .sort((a, b) => a.bic - b.bic);

  return {
    rows: sorted,
    bestModel: sorted[0].model,
  };
}

export function computeRotationCurve(
  params: AltGravityParams,
  samples: number = 80
): {
  curve: RotationCurvePoint[];
  chi2: ChiSquaredSummary;
  bic: BicModelRow[];
} {
  const preset = GALAXY_PRESETS[params.presetId];
  const n = Math.max(10, Math.min(200, Math.round(samples)));
  const curve: RotationCurvePoint[] = [];

  for (let i = 0; i < n; i++) {
    const rKpc = 0.25 + ((preset.rMaxKpc - 0.25) * i) / (n - 1);
    curve.push(evaluateRotationAtRadius(rKpc, params));
  }

  const obs = preset.observations;
  let sNewton = 0;
  let sGrNfw = 0;
  let sMond = 0;
  let sYukawa = 0;
  let sBD = 0;

  for (const pt of obs) {
    const evalPt = evaluateRotationAtRadius(pt.rKpc, params);
    const invVar = 1 / Math.max(0.25, pt.sigmaV * pt.sigmaV);
    sNewton += Math.pow(evalPt.vNewton - pt.vObs, 2) * invVar;
    sGrNfw += Math.pow(evalPt.vGrNfw - pt.vObs, 2) * invVar;
    sMond += Math.pow(evalPt.vMond - pt.vObs, 2) * invVar;
    sYukawa += Math.pow(evalPt.vYukawa - pt.vObs, 2) * invVar;
    sBD += Math.pow(evalPt.vBransDicke - pt.vObs, 2) * invVar;
  }

  const k = Math.max(1, obs.length);
  const { rows } = computeBicComparison(params);

  return {
    curve,
    chi2: {
      newton: clampFinite(sNewton / k, 0, 1e6, 0),
      grNfw: clampFinite(sGrNfw / k, 0, 1e6, 0),
      mond: clampFinite(sMond / k, 0, 1e6, 0),
      yukawa: clampFinite(sYukawa / k, 0, 1e6, 0),
      bransDicke: clampFinite(sBD / k, 0, 1e6, 0),
    },
    bic: rows,
  };
}

/**
 * 2D bounded Nelder-Mead simplex optimizer for fitting (p1, p2) in-browser.
 */
function nelderMead2D(
  objective: (x: number, y: number) => number,
  seed: [number, number],
  bounds: [[number, number], [number, number]],
  stepInit: [number, number],
  maxIters: number = 90
): { x: number; y: number; value: number } {
  const clampPair = (p: [number, number]): [number, number] => [
    clampFinite(p[0], bounds[0][0], bounds[0][1], seed[0]),
    clampFinite(p[1], bounds[1][0], bounds[1][1], seed[1]),
  ];

  interface Vertex {
    pt: [number, number];
    val: number;
  }

  const p0 = clampPair(seed);
  const p1 = clampPair([p0[0] + stepInit[0], p0[1]]);
  const p2 = clampPair([p0[0], p0[1] + stepInit[1]]);

  let simplex: Vertex[] = [
    { pt: p0, val: objective(p0[0], p0[1]) },
    { pt: p1, val: objective(p1[0], p1[1]) },
    { pt: p2, val: objective(p2[0], p2[1]) },
  ];

  for (let iter = 0; iter < maxIters; iter++) {
    simplex.sort((a, b) => a.val - b.val);
    const best = simplex[0];
    const good = simplex[1];
    const worst = simplex[2];

    const span = Math.hypot(best.pt[0] - worst.pt[0], best.pt[1] - worst.pt[1]);
    if (span < 1e-5) break;

    const cx = 0.5 * (best.pt[0] + good.pt[0]);
    const cy = 0.5 * (best.pt[1] + good.pt[1]);

    // Reflection
    const xr = clampPair([cx + (cx - worst.pt[0]), cy + (cy - worst.pt[1])]);
    const vr = objective(xr[0], xr[1]);

    if (vr < best.val) {
      // Expansion
      const xe = clampPair([cx + 2 * (xr[0] - cx), cy + 2 * (xr[1] - cy)]);
      const ve = objective(xe[0], xe[1]);
      simplex[2] = ve < vr ? { pt: xe, val: ve } : { pt: xr, val: vr };
    } else if (vr < good.val) {
      simplex[2] = { pt: xr, val: vr };
    } else {
      // Contraction
      const xc =
        vr < worst.val
          ? clampPair([cx + 0.5 * (xr[0] - cx), cy + 0.5 * (xr[1] - cy)])
          : clampPair([cx - 0.5 * (cx - worst.pt[0]), cy - 0.5 * (cy - worst.pt[1])]);
      const vc = objective(xc[0], xc[1]);
      if (vc < Math.min(vr, worst.val)) {
        simplex[2] = { pt: xc, val: vc };
      } else {
        // Shrink
        const s1 = clampPair([
          best.pt[0] + 0.5 * (good.pt[0] - best.pt[0]),
          best.pt[1] + 0.5 * (good.pt[1] - best.pt[1]),
        ]);
        const s2 = clampPair([
          best.pt[0] + 0.5 * (worst.pt[0] - best.pt[0]),
          best.pt[1] + 0.5 * (worst.pt[1] - best.pt[1]),
        ]);
        simplex = [
          best,
          { pt: s1, val: objective(s1[0], s1[1]) },
          { pt: s2, val: objective(s2[0], s2[1]) },
        ];
      }
    }
  }

  simplex.sort((a, b) => a.val - b.val);
  return { x: simplex[0].pt[0], y: simplex[0].pt[1], value: simplex[0].val };
}

/**
 * One-click in-browser optimizer that fits NFW (M_vir, c), MOND (a0), and/or Yukawa (alpha, lambda)
 * to the active galaxy rotation curve dataset to minimize chi2_nu.
 */
export function autoFitGravityModel(
  rawParams: AltGravityParams,
  target: FitModelKind | 'all' = 'all'
): AutoFitResult {
  const before = computeRotationCurve(rawParams, 40).chi2;
  let next: AltGravityParams = { ...rawParams };
  const preset = GALAXY_PRESETS[next.presetId];
  const obs = preset.observations;

  // 1. Fit NFW (log10(M_vir), c) via multi-start Nelder-Mead
  if (target === 'nfw' || target === 'all') {
    const curNfw = getEffectiveNfwVirial(next);
    const curLogM = Math.log10(Math.max(1e9, curNfw.mVirMsun));
    const nfwObj = (logM: number, c: number): number => {
      const mVir = Math.pow(10, logM);
      const trial: AltGravityParams = {
        ...next,
        nfwScaleFactor: 1.0,
        nfwMVirMsun: mVir,
        nfwConcentration: c,
      };
      let s = 0;
      for (const pt of obs) {
        const v = evaluateRotationAtRadius(pt.rKpc, trial).vGrNfw;
        const invVar = 1 / Math.max(0.25, pt.sigmaV * pt.sigmaV);
        s += Math.pow(v - pt.vObs, 2) * invVar;
      }
      return s;
    };

    const seeds: Array<[number, number]> = [
      [curLogM, curNfw.concentration],
      [11.0, 10],
      [12.0, 12],
      [10.4, 14],
      [12.6, 9],
    ];
    let bestNfw = { x: curLogM, y: curNfw.concentration, value: nfwObj(curLogM, curNfw.concentration) };
    for (const seed of seeds) {
      const res = nelderMead2D(nfwObj, seed, [[9.3, 13.8], [2.0, 35.0]], [0.35, 3.0], 85);
      if (res.value < bestNfw.value) bestNfw = res;
    }

    next = {
      ...next,
      nfwScaleFactor: 1.0,
      nfwMVirMsun: Math.pow(10, bestNfw.x),
      nfwConcentration: Number(bestNfw.y.toFixed(2)),
    };
  }

  // 2. Fit MOND a_0 via grid scan + golden-section search
  if (target === 'mond' || target === 'all') {
    const mondObj = (a0Ten: number): number => {
      const trial: AltGravityParams = { ...next, a0Mps2: a0Ten * 1e-10 };
      let s = 0;
      for (const pt of obs) {
        const v = evaluateRotationAtRadius(pt.rKpc, trial).vMond;
        const invVar = 1 / Math.max(0.25, pt.sigmaV * pt.sigmaV);
        s += Math.pow(v - pt.vObs, 2) * invVar;
      }
      return s;
    };

    let bestA0 = 1.2;
    let bestVal = Infinity;
    for (let g = 0.25; g <= 3.5; g += 0.1) {
      const val = mondObj(g);
      if (val < bestVal) {
        bestVal = val;
        bestA0 = g;
      }
    }
    // Golden-section refinement around bestA0
    let lo = Math.max(0.2, bestA0 - 0.2);
    let hi = Math.min(3.5, bestA0 + 0.2);
    const phi = (Math.sqrt(5) - 1) / 2;
    let x1 = hi - phi * (hi - lo);
    let x2 = lo + phi * (hi - lo);
    let f1 = mondObj(x1);
    let f2 = mondObj(x2);
    for (let iter = 0; iter < 28; iter++) {
      if (f1 < f2) {
        hi = x2;
        x2 = x1;
        f2 = f1;
        x1 = hi - phi * (hi - lo);
        f1 = mondObj(x1);
      } else {
        lo = x1;
        x1 = x2;
        f1 = f2;
        x2 = lo + phi * (hi - lo);
        f2 = mondObj(x2);
      }
    }
    const optA0 = 0.5 * (lo + hi);
    next = {
      ...next,
      a0Mps2: Number((optA0 * 1e-10).toExponential(4)),
    };
  }

  // 3. Fit Yukawa (alpha, lambda_kpc) via multi-start Nelder-Mead
  if (target === 'yukawa' || target === 'all') {
    const yukObj = (alpha: number, lambdaKpc: number): number => {
      const trial: AltGravityParams = {
        ...next,
        yukawaAlpha: alpha,
        yukawaLambdaKpc: lambdaKpc,
      };
      let s = 0;
      for (const pt of obs) {
        const v = evaluateRotationAtRadius(pt.rKpc, trial).vYukawa;
        const invVar = 1 / Math.max(0.25, pt.sigmaV * pt.sigmaV);
        s += Math.pow(v - pt.vObs, 2) * invVar;
      }
      return s;
    };

    const seeds: Array<[number, number]> = [
      [next.yukawaAlpha, next.yukawaLambdaKpc],
      [0.6, 8],
      [1.4, 18],
      [2.2, 6],
    ];
    let bestYuk = {
      x: next.yukawaAlpha,
      y: next.yukawaLambdaKpc,
      value: yukObj(next.yukawaAlpha, next.yukawaLambdaKpc),
    };
    for (const seed of seeds) {
      const res = nelderMead2D(yukObj, seed, [[-0.4, 3.8], [0.5, 60.0]], [0.35, 4.0], 85);
      if (res.value < bestYuk.value) bestYuk = res;
    }

    next = {
      ...next,
      yukawaAlpha: Number(bestYuk.x.toFixed(3)),
      yukawaLambdaKpc: Number(bestYuk.y.toFixed(2)),
    };
  }

  const afterEval = computeRotationCurve(next, 40);
  const { rows, bestModel } = computeBicComparison(next);

  return {
    fittedParams: next,
    target,
    beforeChi2: before,
    afterChi2: afterEval.chi2,
    bicComparison: rows,
    bestBicModel: bestModel,
  };
}

/**
 * Brans-Dicke PPN gamma = (1 + omega_BD) / (2 + omega_BD).
 */
export function bransDickeGamma(omegaBD: number): number {
  const omega = clampFinite(omegaBD, 0, 1e9, 45000);
  return (1 + omega) / (2 + omega);
}

/**
 * Evaluates Solar-System & Strong-Field PPN benchmarks.
 */
export function evaluatePpnBenchmarks(
  omegaBDRaw: number,
  target: PpnTarget,
  yukawaAlphaRaw: number = 0.9,
  yukawaLambdaKpcRaw: number = 12
): PpnBenchmarkResult {
  const omegaBD = clampFinite(omegaBDRaw, 0, 1e8, 45000);
  const gammaBD = bransDickeGamma(omegaBD);
  const betaBD = 1.0;
  const gammaGR = 1.0;

  const aM = target.semiMajorAu * AU_M;
  const e = clampFinite(target.eccentricity, 0, 0.99, 0.2);
  const dPhiPerOrbitRadGR =
    (6 * Math.PI * G_SI * M_SUN_KG) / (aM * (1 - e * e) * C_SI * C_SI);
  const secondsPerCentury = 100 * 365.25 * 86400;
  const orbitsPerCentury = secondsPerCentury / (target.periodDays * 86400);
  const radToArcsec = (180 / Math.PI) * 3600;

  const precessionGR = dPhiPerOrbitRadGR * orbitsPerCentury * radToArcsec;
  const ppnPrecessionFactor = (2 + 2 * gammaBD - betaBD) / 3;
  const precessionBD = precessionGR * ppnPrecessionFactor;

  const rE = 1.0 * AU_M;
  const rP = 9.5 * AU_M;
  const bCassini = 1.6 * R_SUN_M;
  const shapiroBaseSec =
    ((4 * G_SI * M_SUN_KG) / (C_SI * C_SI * C_SI)) *
    Math.log((4 * rE * rP) / (bCassini * bCassini));
  const shapiroDelayGRUs = shapiroBaseSec * 1e6;
  const shapiroDelayBDUs = shapiroDelayGRUs * ((1 + gammaBD) / 2);

  const deflectionBaseArcsec =
    ((4 * G_SI * M_SUN_KG) / (C_SI * C_SI * R_SUN_M)) * radToArcsec;
  const lightDeflectionGRArcsec = deflectionBaseArcsec;
  const lightDeflectionBDArcsec = deflectionBaseArcsec * ((1 + gammaBD) / 2);

  const cassiniPass = Math.abs(gammaBD - 1) <= 2.3e-5;
  const vlbiPass = Math.abs(gammaBD - 0.9998) <= 0.0003;

  const rAuInKpc = AU_M / KPC_M;
  const lambda = clampFinite(yukawaLambdaKpcRaw, 1e-12, 1e6, 12);
  const yukawaSolarDeviation = Math.abs(
    clampFinite(yukawaAlphaRaw, -10, 10, 0) * Math.exp(-rAuInKpc / lambda)
  );

  return {
    gammaBD,
    betaBD,
    gammaGR,
    precessionGR,
    precessionBD,
    shapiroDelayGRUs,
    shapiroDelayBDUs,
    lightDeflectionGRArcsec,
    lightDeflectionBDArcsec,
    cassiniPass,
    vlbiPass,
    yukawaSolarDeviation,
  };
}
