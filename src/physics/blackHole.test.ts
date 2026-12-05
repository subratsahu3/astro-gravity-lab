import { describe, expect, it } from 'vitest';
import {
  accretionDiskIntensity,
  computeKerrLandmarks,
  computeKerrShadowContour,
  frameDraggingOmega,
  gravitationalRedshift,
  integrateEquatorialGeodesic,
  sweepPhotonBundle,
} from './blackHole';

describe('Black Hole Dynamics & Kerr Geodesic Solver', () => {
  it('computes exact Schwarzschild (a = 0) landmarks: r_+ = 2M, r_ph = 3M, r_ISCO = 6M', () => {
    const lm = computeKerrLandmarks(0);
    expect(lm.eventHorizon).toBeCloseTo(2.0, 6);
    expect(lm.ergosphereEq).toBeCloseTo(2.0, 6);
    expect(lm.photonSpherePrograde).toBeCloseTo(3.0, 6);
    expect(lm.photonSphereRetrograde).toBeCloseTo(3.0, 6);
    expect(lm.iscoPrograde).toBeCloseTo(6.0, 6);
    expect(lm.iscoRetrograde).toBeCloseTo(6.0, 6);
    expect(lm.criticalImpactPrograde).toBeCloseTo(3 * Math.sqrt(3), 5);
  });

  it('shrinks prograde ISCO and photon sphere monotonically as a -> 1', () => {
    const lm0 = computeKerrLandmarks(0);
    const lmMid = computeKerrLandmarks(0.7);
    const lmExt = computeKerrLandmarks(0.998);

    expect(lmMid.iscoPrograde).toBeLessThan(lm0.iscoPrograde);
    expect(lmExt.iscoPrograde).toBeLessThan(lmMid.iscoPrograde);
    expect(lmExt.iscoPrograde).toBeLessThan(1.3); // Approaches 1M as a -> 1
    expect(lmExt.photonSpherePrograde).toBeLessThan(1.2);
    expect(lmExt.iscoRetrograde).toBeGreaterThan(lm0.iscoRetrograde); // Retrograde expands toward 9M
    expect(lmExt.eventHorizon).toBeLessThan(1.1);
  });

  it('computes positive Kerr frame dragging and relativistic redshift', () => {
    const omegaZero = frameDraggingOmega(4, 0);
    const omegaSpin = frameDraggingOmega(4, 0.9);
    const redshift = gravitationalRedshift(3.0, 0);

    expect(omegaZero).toBe(0);
    expect(omegaSpin).toBeGreaterThan(0);
    expect(redshift.staticFactor).toBeCloseTo(1 / Math.sqrt(1 - 2 / 3), 5);
    expect(redshift.zamoFactor).toBeGreaterThan(1);
  });

  it('captures sub-critical photons and deflects super-critical photons in Schwarzschild RK4', () => {
    // Critical impact parameter for Schwarzschild is 3*sqrt(3) ~= 5.19615
    const captured = integrateEquatorialGeodesic({
      spin: 0,
      impactParameter: 4.5,
      particleType: 'photon',
    });
    expect(captured.outcome).toBe('captured');

    const escaped = integrateEquatorialGeodesic({
      spin: 0,
      impactParameter: 6.5,
      particleType: 'photon',
    });
    expect(escaped.outcome).toBe('escaped');
    expect(escaped.deflectionAngleRad).toBeGreaterThan(0.5);
    expect(escaped.minRadius).toBeGreaterThan(3.0);
  });

  it('produces asymmetric photon capture in Kerr due to frame dragging', () => {
    const bundle = sweepPhotonBundle(0.95, -8, 8, 17);
    expect(bundle).toHaveLength(17);

    // At b = +3.2 (prograde), photon escapes or orbits closer; at b = -3.2 (retrograde), photon is captured
    const prograde = integrateEquatorialGeodesic({
      spin: 0.95,
      impactParameter: 3.2,
      particleType: 'photon',
    });
    const retrograde = integrateEquatorialGeodesic({
      spin: 0.95,
      impactParameter: -3.2,
      particleType: 'photon',
    });
    expect(retrograde.outcome).toBe('captured');
    expect(prograde.outcome).toBe('escaped');
  });

  it('generates valid Kerr shadow contour and asymmetric Doppler beaming on accretion disk', () => {
    const shadow = computeKerrShadowContour(0.95, 78);
    expect(shadow.length).toBeGreaterThan(100);
    for (const pt of shadow) {
      expect(Number.isFinite(pt.alpha)).toBe(true);
      expect(Number.isFinite(pt.beta)).toBe(true);
    }

    // Approaching side (screenX < 0) is brighter than receding side (screenX > 0)
    const fluxApproaching = accretionDiskIntensity(5, -5, 0.9, 78);
    const fluxReceding = accretionDiskIntensity(5, 5, 0.9, 78);
    expect(fluxApproaching).toBeGreaterThan(fluxReceding);
  });

  it('integrates bound massive-particle Schwarzschild rosette orbits with positive perihelion advance', () => {
    const trace = integrateEquatorialGeodesic({
      spin: 0,
      particleType: 'massive',
      energy: 0.966,
      impactParameter: 3.92,
      rStart: 14,
      rEscape: 24,
      maxSteps: 6000,
    });

    expect(trace.particleType).toBe('massive');
    expect(trace.outcome).toBe('orbiting');
    expect(trace.radialOrbitsCompleted).toBeGreaterThanOrEqual(2);
    expect(trace.periapsisPoints.length).toBeGreaterThanOrEqual(3);
    expect(trace.periapsisPrecessionRad).toBeGreaterThan(0);
    expect(trace.periapsisPrecessionDeg).toBeGreaterThan(5);
    expect(trace.minRadius).toBeGreaterThan(2.0);
    expect(trace.apoapsisRadius).toBeGreaterThan(trace.minRadius);
  });
});
