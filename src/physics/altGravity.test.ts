import { describe, expect, it } from 'vitest';
import {
  autoFitGravityModel,
  bransDickeGamma,
  computeRotationCurve,
  DEFAULT_A0_MPS2,
  DEFAULT_ALT_GRAVITY_PARAMS,
  evaluatePpnBenchmarks,
  evaluateRotationAtRadius,
  G_SI,
  KPC_M,
  M_SUN_KG,
  mondAccelerationFromNewtonian,
  PPN_TARGETS,
} from './altGravity';

describe('Alternative Gravity vs General Relativity Solver', () => {
  it('reproduces MOND asymptotic flat rotation law v^4 = G M a_0 at large radii', () => {
    // Take a point mass M = 5e10 M_sun at very large radius r = 250 kpc
    const M_kg = 5e10 * M_SUN_KG;
    const r_m = 250 * KPC_M;
    const gNewton = (G_SI * M_kg) / (r_m * r_m);
    const gMond = mondAccelerationFromNewtonian(gNewton, DEFAULT_A0_MPS2);

    const vSquared = r_m * gMond;
    const vFourth = vSquared * vSquared;
    const expectedGMa0 = G_SI * M_kg * DEFAULT_A0_MPS2;

    const relativeErr = Math.abs(vFourth - expectedGMa0) / expectedGMa0;
    expect(relativeErr).toBeLessThan(1e-3);
  });

  it('shows MOND & GR+NFW outperform pure Newtonian baryons on Milky Way rotation curve', () => {
    const result = computeRotationCurve(DEFAULT_ALT_GRAVITY_PARAMS, 60);
    expect(result.curve).toHaveLength(60);
    expect(result.chi2.grNfw).toBeLessThan(result.chi2.newton);
    expect(result.chi2.mond).toBeLessThan(result.chi2.newton);
  });

  it('converges Brans-Dicke PPN gamma -> 1 as omega_BD -> infinity', () => {
    expect(bransDickeGamma(0)).toBeCloseTo(0.5, 6);
    expect(bransDickeGamma(1)).toBeCloseTo(2 / 3, 6);
    expect(bransDickeGamma(1000)).toBeCloseTo(1001 / 1002, 6);
    expect(bransDickeGamma(1e7)).toBeGreaterThan(0.9999998);
  });

  it('matches Mercury GR precession (~42.98 arcsec/century), Cassini Shapiro delay, and solar light deflection (~1.75 arcsec)', () => {
    const mercury = PPN_TARGETS[0];
    const ppnHighOmega = evaluatePpnBenchmarks(50000, mercury);

    expect(ppnHighOmega.precessionGR).toBeGreaterThan(42.5);
    expect(ppnHighOmega.precessionGR).toBeLessThan(43.5);
    expect(ppnHighOmega.lightDeflectionGRArcsec).toBeCloseTo(1.75, 2);
    expect(ppnHighOmega.shapiroDelayGRUs).toBeGreaterThan(150);
    expect(ppnHighOmega.cassiniPass).toBe(true);
    expect(ppnHighOmega.vlbiPass).toBe(true);

    // Low omega_BD = 500 violates Cassini bound
    const ppnLowOmega = evaluatePpnBenchmarks(500, mercury);
    expect(ppnLowOmega.cassiniPass).toBe(false);
    expect(ppnLowOmega.precessionBD).toBeLessThan(ppnLowOmega.precessionGR);
  });

  it('handles NaN/extreme parameters safely without producing NaN velocities', () => {
    const pt = evaluateRotationAtRadius(Number.NaN, {
      ...DEFAULT_ALT_GRAVITY_PARAMS,
      a0Mps2: Number.POSITIVE_INFINITY,
      yukawaAlpha: Number.NaN,
      omegaBD: -5,
    });

    expect(Number.isFinite(pt.vNewton)).toBe(true);
    expect(Number.isFinite(pt.vGrNfw)).toBe(true);
    expect(Number.isFinite(pt.vMond)).toBe(true);
    expect(Number.isFinite(pt.vYukawa)).toBe(true);
    expect(Number.isFinite(pt.vBransDicke)).toBe(true);
  });

  it('auto-fit optimizer reduces chi2_nu for NFW, MOND, and Yukawa and computes BIC comparison', () => {
    const perturbed = {
      ...DEFAULT_ALT_GRAVITY_PARAMS,
      presetId: 'dwarf-spiral' as const,
      a0Mps2: 2.3e-10,
      yukawaAlpha: 0.15,
      yukawaLambdaKpc: 30,
      nfwMVirMsun: 4e11,
      nfwConcentration: 5,
    };

    const fit = autoFitGravityModel(perturbed, 'all');
    expect(fit.afterChi2.grNfw).toBeLessThan(fit.beforeChi2.grNfw);
    expect(fit.afterChi2.mond).toBeLessThan(fit.beforeChi2.mond);
    expect(fit.afterChi2.yukawa).toBeLessThan(fit.beforeChi2.yukawa);
    expect(fit.bicComparison).toHaveLength(5);
    expect(fit.bicComparison[0].deltaBic).toBe(0);
    for (const row of fit.bicComparison) {
      expect(Number.isFinite(row.bic)).toBe(true);
      expect(Number.isFinite(row.chi2Reduced)).toBe(true);
    }
  });
});
