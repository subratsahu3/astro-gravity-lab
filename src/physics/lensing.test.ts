import { describe, expect, it } from 'vitest';
import {
  analyzeLensing,
  computeCriticalAndCaustics,
  computeFermatContours,
  DEFAULT_LENS_PARAMS,
  deflectionAngle,
  fermatPotential,
  findLensedImages,
  lensJacobian,
  rayTrace,
  sersicBrightness,
} from './lensing';

describe('Gravitational Lensing Solver', () => {
  it('produces an exact Einstein ring of radius thetaE when beta = (0, 0) for point mass', () => {
    const thetaE = 1.4;
    const result = findLensedImages({
      ...DEFAULT_LENS_PARAMS,
      profile: 'point',
      thetaE,
      betaX: 0,
      betaY: 0,
    });

    expect(result.isEinsteinRing).toBe(true);
    expect(result.images[0].r).toBeCloseTo(thetaE, 6);

    // Every point on the circle |theta| = thetaE maps back to beta = (0, 0)
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 4;
      const beta = rayTrace(thetaE * Math.cos(ang), thetaE * Math.sin(ang), {
        ...DEFAULT_LENS_PARAMS,
        profile: 'point',
        thetaE,
      });
      expect(beta.x).toBeCloseTo(0, 6);
      expect(beta.y).toBeCloseTo(0, 6);
    }
  });

  it('produces exact two images at theta_pm = 0.5 * (beta +/- sqrt(beta^2 + 4*thetaE^2)) for point mass', () => {
    const thetaE = 1.2;
    const beta = 0.7;
    const result = findLensedImages({
      ...DEFAULT_LENS_PARAMS,
      profile: 'point',
      thetaE,
      betaX: beta,
      betaY: 0,
    });

    expect(result.isEinsteinRing).toBe(false);
    expect(result.images).toHaveLength(2);

    const expectedPlus = 0.5 * (beta + Math.sqrt(beta * beta + 4 * thetaE * thetaE));
    const expectedMinus = 0.5 * (beta - Math.sqrt(beta * beta + 4 * thetaE * thetaE));

    expect(result.images[0].x).toBeCloseTo(expectedPlus, 6);
    expect(result.images[0].parity).toBe(1);
    expect(result.images[1].x).toBeCloseTo(expectedMinus, 6);
    expect(result.images[1].parity).toBe(-1);

    // Verify lens equation holds at both image positions
    const b1 = rayTrace(result.images[0].x, result.images[0].y, {
      ...DEFAULT_LENS_PARAMS,
      profile: 'point',
      thetaE,
    });
    const b2 = rayTrace(result.images[1].x, result.images[1].y, {
      ...DEFAULT_LENS_PARAMS,
      profile: 'point',
      thetaE,
    });
    expect(b1.x).toBeCloseTo(beta, 6);
    expect(b2.x).toBeCloseTo(beta, 6);
  });

  it('produces 2 images inside beta < thetaE and 1 image outside for SIS profile', () => {
    const thetaE = 1.1;
    const inside = findLensedImages({
      ...DEFAULT_LENS_PARAMS,
      profile: 'sis',
      thetaE,
      betaX: 0.4,
      betaY: 0,
    });
    expect(inside.images).toHaveLength(2);
    expect(inside.images[0].x).toBeCloseTo(1.5, 5);
    expect(inside.images[1].x).toBeCloseTo(-0.7, 5);

    const outside = findLensedImages({
      ...DEFAULT_LENS_PARAMS,
      profile: 'sis',
      thetaE,
      betaX: 1.5,
      betaY: 0,
    });
    expect(outside.images).toHaveLength(1);
    expect(outside.images[0].x).toBeCloseTo(2.6, 5);
  });

  it('produces an Einstein Cross (4 images) for an elliptical SIE + shear lens near center', () => {
    const summary = analyzeLensing({
      ...DEFAULT_LENS_PARAMS,
      profile: 'elliptical',
      thetaE: 1.3,
      betaX: 0.04,
      betaY: 0.03,
      ellipticity: 0.28,
      shear: 0.08,
      shearAngleDeg: 15,
      lensAngleDeg: 0,
    });

    expect(summary.images.length).toBeGreaterThanOrEqual(4);
    expect(summary.criticalCurves.length).toBeGreaterThan(10);
    expect(summary.caustics.length).toBeGreaterThan(10);
    expect(summary.totalMagnification).toBeGreaterThan(4);
  });

  it('guards against NaN/Infinity at the origin and with extreme inputs', () => {
    const alpha = deflectionAngle(0, 0, {
      ...DEFAULT_LENS_PARAMS,
      profile: 'point',
      thetaE: Number.NaN,
    });
    const jac = lensJacobian(0, 0, {
      ...DEFAULT_LENS_PARAMS,
      profile: 'elliptical',
    });
    const sb = sersicBrightness(Number.POSITIVE_INFINITY, 0, DEFAULT_LENS_PARAMS);
    const curves = computeCriticalAndCaustics(DEFAULT_LENS_PARAMS, 2.5, 40);

    expect(Number.isFinite(alpha.x)).toBe(true);
    expect(Number.isFinite(alpha.y)).toBe(true);
    expect(Number.isFinite(jac.detA)).toBe(true);
    expect(Number.isFinite(jac.mu)).toBe(true);
    expect(Number.isFinite(sb)).toBe(true);
    expect(curves.criticalCurves.length).toBeGreaterThan(0);
  });

  it('computes NFW dark matter halo radial deflection convergence and Fermat potential contours', () => {
    const nfwParams = {
      ...DEFAULT_LENS_PARAMS,
      profile: 'nfw' as const,
      thetaE: 1.25,
      nfwScaleTheta: 0.85,
      betaX: 0.12,
      betaY: 0.04,
    };

    // Radial deflection converges to 0 as r -> 0 and decreases toward 0 at large r >> theta_s
    const alphaInner = deflectionAngle(0.01, 0, nfwParams);
    const alphaEinstein = deflectionAngle(1.25, 0, nfwParams);
    const alphaFar = deflectionAngle(15, 0, nfwParams);
    const alphaVeryFar = deflectionAngle(30, 0, nfwParams);

    expect(Math.hypot(alphaInner.x, alphaInner.y)).toBeLessThan(0.25);
    expect(Math.hypot(alphaEinstein.x, alphaEinstein.y)).toBeCloseTo(1.25, 5);
    expect(Math.hypot(alphaVeryFar.x, alphaVeryFar.y)).toBeLessThan(
      Math.hypot(alphaFar.x, alphaFar.y)
    );

    const summary = analyzeLensing(nfwParams);
    expect(summary.nfwKappaS).toBeGreaterThan(0);
    // Inside radial caustic, NFW produces 3 images (min, saddle, central max)
    expect(summary.images.length).toBeGreaterThanOrEqual(3);
    for (const im of summary.images) {
      const traced = rayTrace(im.x, im.y, nfwParams);
      expect(traced.x).toBeCloseTo(nfwParams.betaX, 4);
      expect(traced.y).toBeCloseTo(nfwParams.betaY, 4);
      expect(Number.isFinite(fermatPotential(im.x, im.y, nfwParams))).toBe(true);
    }

    const contours = computeFermatContours(nfwParams, summary.images, 2.5, 40);
    expect(contours.length).toBeGreaterThan(5);
    expect(contours.some((c) => c.segments.length > 0)).toBe(true);
  });
});
