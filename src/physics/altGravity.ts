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
 * Exponentially scaled modified Bessel functions (Abramowitz & Stegun 9.8)
 * preventing overflow/NaN for arbitrarily large y.
 */
function besselScaled(yInput: number): {
  i0Exp: number;
  i1Exp: number;
  k0Exp: number;
  k1Exp: number;
} {
  const y = clampFinite(Math.abs(yInput), 1e-6, 1e4, 1e-6);

  // I0(y) * exp(-y)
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

  // I1(y) * exp(-y)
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

  // K0(y) * exp(y)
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

  // K1(y) * exp(y)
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

/**
 * Freeman (1970) thin exponential disk circular velocity squared (km/s)^2.
 */
export function exponentialDiskV2(rKpc: number, mDisk: number, rDisk: number): number {
  if (mDisk <= 0 || rDisk <= 0 || rKpc <= 0) return 0;
  const y = rKpc / (2 * rDisk);
  const { i0Exp, i1Exp, k0Exp, k1Exp } = besselScaled(y);
  // exp(-y) and exp(y) cancel in I0*K0 and I1*K1!
  const besselTerm = Math.max(0, i0Exp * k0Exp - i1Exp * k1Exp);
  const v2 = (2 * G_GAL * mDisk * y * y * besselTerm) / rDisk;
  return clampFinite(v2, 0, 1e8, 0);
}

/**
 * Hernquist spherical bulge circular velocity squared (km/s)^2.
 */
export function hernquistBulgeV2(rKpc: number, mBulge: number, rBulge: number): number {
  if (mBulge <= 0 || rKpc <= 0) return 0;
  const denom = rKpc + Math.max(0.05, rBulge);
  const v2 = (G_GAL * mBulge * rKpc) / (denom * denom);
  return clampFinite(v2, 0, 1e8, 0);
}

/**
 * Navarro-Frenk-White (NFW) dark matter halo circular velocity squared (km/s)^2.
 */
export function nfwHaloV2(rKpc: number, rhoS: number, rS: number): number {
  if (rhoS <= 0 || rS <= 0 || rKpc <= 0) return 0;
  const x = rKpc / rS;
  const enclosedMass = 4 * Math.PI * rhoS * rS * rS * rS * (Math.log(1 + x) - x / (1 + x));
  const v2 = safeDiv(G_GAL * enclosedMass, rKpc, 1e-9, 0);
  return clampFinite(v2, 0, 1e8, 0);
}

/**
 * MOND acceleration from Milgrom interpolation mu(x) = x / sqrt(1 + x^2).
 * Exact closed-form solution to mu(g/a0) * g = gN:
 * x^2 = 0.5 * (y^2 + sqrt(y^4 + 4 y^2)), where y = gN / a0.
 */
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

/**
 * Built-in galaxy presets with realistic observed rotation curves (V_obs, sigma_V).
 */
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
  const nfwFactor = clampFinite(params.nfwScaleFactor, 0, 3.0, 1.0);

  const vBulge2 = hernquistBulgeV2(rKpc, preset.mBulge * bFactor, preset.rBulge);
  const vDisk2 = exponentialDiskV2(rKpc, preset.mDisk * bFactor, preset.rDisk);
  const vGas2 = exponentialDiskV2(rKpc, preset.mGas * bFactor, preset.rGas);

  const vNewton2 = vBulge2 + vDisk2 + vGas2;
  const vNewton = safeSqrt(vNewton2);

  // GR + Dark Matter NFW
  const vDm2 = nfwHaloV2(rKpc, preset.nfwRhoS * nfwFactor, preset.nfwRs);
  const vGrNfw = safeSqrt(vNewton2 + vDm2);

  // MOND
  const gNewtonMps2 = (vNewton2 / rKpc) * KMSP2_PER_KPC_TO_MPS2;
  const gMondMps2 = mondAccelerationFromNewtonian(gNewtonMps2, params.a0Mps2);
  const vMond2 = (gMondMps2 / KMSP2_PER_KPC_TO_MPS2) * rKpc;
  const vMond = safeSqrt(vMond2);

  // f(R) / Yukawa-screened Gravity: g = gN * [1 + alpha * (1 + r/lambda) * exp(-r/lambda)]
  const alpha = clampFinite(params.yukawaAlpha, -0.5, 3.0, 0.9);
  const lambda = clampFinite(params.yukawaLambdaKpc, 0.2, 100, 12);
  const yukawaMult = Math.max(
    0,
    1 + alpha * (1 + rKpc / lambda) * Math.exp(-rKpc / lambda)
  );
  const vYukawa = safeSqrt(vNewton2 * yukawaMult);

  // Brans-Dicke weak-field effective G_eff / G = (2*omega + 4) / (2*omega + 3)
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

export function computeRotationCurve(
  params: AltGravityParams,
  samples: number = 80
): {
  curve: RotationCurvePoint[];
  chi2: ChiSquaredSummary;
} {
  const preset = GALAXY_PRESETS[params.presetId];
  const n = Math.max(10, Math.min(200, Math.round(samples)));
  const curve: RotationCurvePoint[] = [];

  for (let i = 0; i < n; i++) {
    const rKpc = 0.25 + ((preset.rMaxKpc - 0.25) * i) / (n - 1);
    curve.push(evaluateRotationAtRadius(rKpc, params));
  }

  // Compute reduced chi-squared against observations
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
  return {
    curve,
    chi2: {
      newton: clampFinite(sNewton / k, 0, 1e6, 0),
      grNfw: clampFinite(sGrNfw / k, 0, 1e6, 0),
      mond: clampFinite(sMond / k, 0, 1e6, 0),
      yukawa: clampFinite(sYukawa / k, 0, 1e6, 0),
      bransDicke: clampFinite(sBD / k, 0, 1e6, 0),
    },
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
 * Evaluates Solar-System & Strong-Field PPN benchmarks for Brans-Dicke and Yukawa/f(R)
 * against General Relativity, Cassini Shapiro delay, and VLBI light deflection bounds.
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

  // Perihelion precession in arcsec per century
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

  // Cassini Shapiro Time Delay at superior conjunction (r_E = 1 AU, r_P = 9.5 AU, b = 1.6 R_sun)
  const rE = 1.0 * AU_M;
  const rP = 9.5 * AU_M;
  const bCassini = 1.6 * R_SUN_M;
  const shapiroBaseSec =
    ((4 * G_SI * M_SUN_KG) / (C_SI * C_SI * C_SI)) *
    Math.log((4 * rE * rP) / (bCassini * bCassini));
  const shapiroDelayGRUs = shapiroBaseSec * 1e6;
  const shapiroDelayBDUs = shapiroDelayGRUs * ((1 + gammaBD) / 2);

  // Solar Light Deflection at solar limb b = R_sun
  const deflectionBaseArcsec =
    ((4 * G_SI * M_SUN_KG) / (C_SI * C_SI * R_SUN_M)) * radToArcsec;
  const lightDeflectionGRArcsec = deflectionBaseArcsec;
  const lightDeflectionBDArcsec = deflectionBaseArcsec * ((1 + gammaBD) / 2);

  // Experimental bounds
  const cassiniPass = Math.abs(gammaBD - 1) <= 2.3e-5;
  const vlbiPass = Math.abs(gammaBD - 0.9998) <= 0.0003;

  // Yukawa fifth-force fractional potential perturbation at 1 AU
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
