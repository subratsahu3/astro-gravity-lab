import { describe, expect, it } from 'vitest';
import {
  computeChirpMass,
  computeIscoFrequencyHz,
  DEFAULT_GW_PARAMS,
  simulateBinaryInspiral,
} from './gravitationalWaves';

describe('Gravitational Waves & Binary Inspiral Solver', () => {
  it('computes exact chirp mass M_c = (m1 * m2)^(3/5) / (m1 + m2)^(1/5)', () => {
    // Equal mass m1 = m2 = 30 M_sun -> M_c = 30 * 2^(-1/5) ~= 26.1165 M_sun
    const mcEqual = computeChirpMass(30, 30);
    expect(mcEqual).toBeCloseTo(30 * Math.pow(2, -0.2), 6);

    // GW150914-like 36 + 29 M_sun -> M_c ~= 28.096 M_sun
    const mc150914 = computeChirpMass(36, 29);
    const expected = Math.pow(36 * 29, 0.6) / Math.pow(65, 0.2);
    expect(mc150914).toBeCloseTo(expected, 6);
  });

  it('produces strictly monotonic frequency evolution f(t) toward f_ISCO', () => {
    const result = simulateBinaryInspiral({
      ...DEFAULT_GW_PARAMS,
      m1: 36,
      m2: 29,
      dipoleEnabled: false,
      massiveGravitonEnabled: false,
    });

    const fIscoExpected = computeIscoFrequencyHz(65);
    expect(result.fIscoHz).toBeCloseTo(fIscoExpected, 4);
    expect(result.samples.length).toBeGreaterThan(200);

    // Check monotonic increase across all samples (inspiral through ringdown)
    for (let i = 1; i < result.samples.length; i++) {
      expect(result.samples[i].fHz).toBeGreaterThanOrEqual(result.samples[i - 1].fHz - 1e-9);
    }
    expect(result.samples[result.samples.length - 1].fHz).toBeGreaterThanOrEqual(
      result.fIscoHz * 0.99
    );
  });

  it('produces accelerated inspiral and measurable phase shift under -1PN dipole radiation', () => {
    const gr = simulateBinaryInspiral({
      ...DEFAULT_GW_PARAMS,
      m1: 12,
      m2: 1.4,
      dipoleEnabled: false,
    });
    const dipole = simulateBinaryInspiral({
      ...DEFAULT_GW_PARAMS,
      m1: 12,
      m2: 1.4,
      dipoleEnabled: true,
      dipoleStrength: 0.12,
    });

    // Extra dipole energy loss shortens inspiral time to ISCO and shifts GW phase
    expect(dipole.durationSec).toBeLessThan(gr.durationSec);
    expect(dipole.maxPhaseShiftRad).toBeGreaterThan(0.5);
  });

  it('computes dispersive delay and finite spectrogram under massive graviton dispersion and NaN inputs', () => {
    const mg = simulateBinaryInspiral({
      ...DEFAULT_GW_PARAMS,
      massiveGravitonEnabled: true,
      gravitonComptonKm: 1.5e12,
    });
    expect(mg.gravitonMassEv).toBeGreaterThan(0);
    expect(mg.dispersionDelaySec).toBeGreaterThan(0);
    expect(mg.maxPhaseShiftRad).toBeGreaterThan(0);
    expect(mg.spectrogram.power.length).toBeGreaterThan(10);

    const safe = simulateBinaryInspiral({
      ...DEFAULT_GW_PARAMS,
      m1: Number.NaN,
      m2: Number.POSITIVE_INFINITY,
      distanceMpc: -10,
      inclinationDeg: Number.NaN,
    });
    expect(Number.isFinite(safe.chirpMassMsun)).toBe(true);
    expect(Number.isFinite(safe.peakStrain)).toBe(true);
    expect(Number.isFinite(safe.fIscoHz)).toBe(true);
  });
});
