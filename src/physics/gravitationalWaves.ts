import { clampFinite, safeDiv } from './guards';

export const G_SI = 6.6743e-11;
export const C_SI = 299792458;
export const M_SUN_KG = 1.98847e30;
export const MPC_M = 3.085677581491367e22;
export const H_PLANCK_EV_S = 4.135667696e-15; // eV * s

export type BinaryPresetId = 'gw150914' | 'gw170817' | 'bh-ns' | 'heavy-bbh';

export interface BinaryInspiralParams {
  m1: number; // Primary mass (M_sun)
  m2: number; // Secondary mass (M_sun)
  distanceMpc: number; // Luminosity distance d_L (Mpc)
  inclinationDeg: number; // Orbital inclination iota (deg, 0=face-on, 90=edge-on)
  dipoleEnabled: boolean; // Modified gravity -1PN dipole radiation toggle
  dipoleStrength: number; // Dimensionless dipole radiation coupling kappa_D in [0, 0.25]
  massiveGravitonEnabled: boolean; // Massive graviton dispersion toggle
  gravitonComptonKm: number; // Graviton Compton wavelength lambda_g in km (e.g. 1e12..1e14)
}

export interface BinaryPreset {
  id: BinaryPresetId;
  name: string;
  subtitle: string;
  params: BinaryInspiralParams;
}

export interface InspiralSample {
  t: number; // Time relative to start of window (s)
  tau: number; // Time to coalescence t_c - t (s)
  fHz: number; // Instantaneous GW frequency (Hz)
  fGrHz: number; // GR baseline frequency at same time (Hz)
  phaseRad: number; // GW phase Phi(t) (rad)
  phaseGrRad: number; // GR baseline GW phase (rad)
  phaseShiftRad: number; // Modified gravity phase shift (Phi - Phi_GR) (rad)
  hPlus: number; // Plus polarization strain (dimensionless)
  hCross: number; // Cross polarization strain (dimensionless)
  hPlusGr: number; // GR baseline plus strain
  amplitude: number; // Envelope strain amplitude h_0
}

export interface SpectrogramGrid {
  times: number[]; // Center time of each STFT slice (s)
  freqs: number[]; // Frequency bin centers (Hz)
  power: number[][]; // Normalized log-power [timeIdx][freqIdx] in [0, 1]
  fMin: number;
  fMax: number;
}

export interface InspiralResult {
  params: BinaryInspiralParams;
  totalMassMsun: number;
  reducedMassMsun: number;
  symmetricMassRatio: number; // eta in (0, 0.25]
  chirpMassMsun: number; // M_c (M_sun)
  fStartHz: number;
  fIscoHz: number;
  fQnmHz: number;
  durationSec: number; // Physical inspiral duration from fStart to fIsco (s)
  tIscoSec: number; // Time at which f reaches fIsco in the plotted waveform
  peakStrain: number;
  maxPhaseShiftRad: number; // |Phi_MG - Phi_GR| at merger
  gravitonMassEv: number; // m_g in eV/c^2 (0 if disabled)
  dispersionDelaySec: number; // Dispersion delay at fStart relative to fIsco
  samples: InspiralSample[];
  spectrogram: SpectrogramGrid;
}

export const DEFAULT_GW_PARAMS: BinaryInspiralParams = {
  m1: 36,
  m2: 29,
  distanceMpc: 410,
  inclinationDeg: 25,
  dipoleEnabled: false,
  dipoleStrength: 0.08,
  massiveGravitonEnabled: false,
  gravitonComptonKm: 2.5e12,
};

export const BINARY_PRESETS: Record<BinaryPresetId, BinaryPreset> = {
  gw150914: {
    id: 'gw150914',
    name: 'GW150914 (36 + 29 M☉ BBH)',
    subtitle: 'First direct LIGO detection at 410 Mpc • Peak ~150 Hz',
    params: { ...DEFAULT_GW_PARAMS },
  },
  gw170817: {
    id: 'gw170817',
    name: 'GW170817 (1.46 + 1.27 M☉ BNS)',
    subtitle: 'Binary neutron star inspiral at 40 Mpc • High-frequency chirp',
    params: {
      m1: 1.46,
      m2: 1.27,
      distanceMpc: 40,
      inclinationDeg: 28,
      dipoleEnabled: false,
      dipoleStrength: 0.08,
      massiveGravitonEnabled: false,
      gravitonComptonKm: 2.5e12,
    },
  },
  'bh-ns': {
    id: 'bh-ns',
    name: 'Asymmetric BH–NS (12 + 1.4 M☉)',
    subtitle: 'High mass asymmetry — strong scalar-tensor dipole sensitivity',
    params: {
      m1: 12.0,
      m2: 1.4,
      distanceMpc: 140,
      inclinationDeg: 35,
      dipoleEnabled: true,
      dipoleStrength: 0.08,
      massiveGravitonEnabled: false,
      gravitonComptonKm: 2.5e12,
    },
  },
  'heavy-bbh': {
    id: 'heavy-bbh',
    name: 'GW190521-like Heavy BBH (65 + 50 M☉)',
    subtitle: 'Massive intermediate-mass-edge merger • Low-frequency ISCO ~38 Hz',
    params: {
      m1: 65,
      m2: 50,
      distanceMpc: 950,
      inclinationDeg: 20,
      dipoleEnabled: false,
      dipoleStrength: 0.08,
      massiveGravitonEnabled: false,
      gravitonComptonKm: 2.5e12,
    },
  },
};

export function sanitizeGwParams(raw: BinaryInspiralParams): BinaryInspiralParams {
  return {
    m1: clampFinite(raw.m1, 0.8, 100, 36),
    m2: clampFinite(raw.m2, 0.8, 100, 29),
    distanceMpc: clampFinite(raw.distanceMpc, 5, 5000, 410),
    inclinationDeg: clampFinite(raw.inclinationDeg, 0, 90, 25),
    dipoleEnabled: Boolean(raw.dipoleEnabled),
    dipoleStrength: clampFinite(raw.dipoleStrength, 0, 0.25, 0.08),
    massiveGravitonEnabled: Boolean(raw.massiveGravitonEnabled),
    gravitonComptonKm: clampFinite(raw.gravitonComptonKm, 5e11, 1e15, 2.5e12),
  };
}

/**
 * Exact Newtonian chirp mass M_c = (m1 * m2)^(3/5) / (m1 + m2)^(1/5).
 */
export function computeChirpMass(m1Raw: number, m2Raw: number): number {
  const m1 = clampFinite(m1Raw, 0.1, 1000, 30);
  const m2 = clampFinite(m2Raw, 0.1, 1000, 30);
  const total = m1 + m2;
  return Math.pow(m1 * m2, 0.6) / Math.pow(total, 0.2);
}

/**
 * Schwarzschild ISCO gravitational-wave frequency (dominant l=2,m=2 mode):
 * f_ISCO = c^3 / (6^(3/2) * pi * G * M)
 */
export function computeIscoFrequencyHz(totalMassMsunRaw: number): number {
  const totalMass = clampFinite(totalMassMsunRaw, 0.2, 2000, 65);
  const mKg = totalMass * M_SUN_KG;
  const f = (C_SI * C_SI * C_SI) / (Math.pow(6, 1.5) * Math.PI * G_SI * mKg);
  return clampFinite(f, 5, 10000, 67.6);
}

/**
 * Computes PN frequency derivative df/dt in Hz/s including:
 *  - 0PN quadrupole radiation
 *  - Optional -1PN scalar-tensor dipole radiation term (~ v^-2)
 *  - 1PN & 1.5PN tail corrections
 */
function frequencyDerivativeHzPerSec(
  fHz: number,
  totalMassKg: number,
  chirpMassKg: number,
  eta: number,
  dipoleCoeff: number
): number {
  const f = Math.max(1e-3, fHz);
  const tMc = (G_SI * chirpMassKg) / (C_SI * C_SI * C_SI);
  const tM = (G_SI * totalMassKg) / (C_SI * C_SI * C_SI);

  // PN orbital velocity parameter v = (pi * G * M * f / c^3)^(1/3)
  const v = Math.cbrt(Math.PI * tM * f);
  const vSafe = clampFinite(v, 1e-4, 0.45, 0.1);
  const v2 = vSafe * vSafe;
  const v3 = v2 * vSafe;

  // 0PN prefactor: (96/5) * pi^(8/3) * (G M_c / c^3)^(5/3) * f^(11/3)
  const baseDfDt =
    (96 / 5) *
    Math.pow(Math.PI, 8 / 3) *
    Math.pow(tMc, 5 / 3) *
    Math.pow(f, 11 / 3);

  // PN bracket: 1 + dipole(-1PN)/v^2 - (743/336 + 11/4*eta)*v^2 + 4*pi*v^3
  // Clamped >= 0.35 for numerical stability near ISCO
  const pnFactor = Math.max(
    0.35,
    1 +
      dipoleCoeff / v2 -
      (743 / 336 + (11 / 4) * eta) * v2 +
      4 * Math.PI * v3
  );

  return clampFinite(baseDfDt * pnFactor, 0, 1e9, 0);
}

/**
 * Integrates df/dt forward from fStart to fIsco using 4th-order Runge-Kutta (RK4),
 * returning arrays of (t, f, phase) along the inspiral.
 */
function integrateInspiralTrajectory(
  fStartHz: number,
  fIscoHz: number,
  totalMassKg: number,
  chirpMassKg: number,
  eta: number,
  dipoleCoeff: number
): { times: number[]; freqs: number[]; phases: number[]; durationSec: number } {
  // Estimate 0PN duration to choose a clean time step
  const tMc = (G_SI * chirpMassKg) / (C_SI * C_SI * C_SI);
  const prefactor = (256 / 5) * Math.pow(Math.PI, 8 / 3) * Math.pow(tMc, 5 / 3);
  const tau0 =
    (Math.pow(fStartHz, -8 / 3) - Math.pow(fIscoHz, -8 / 3)) /
    Math.max(1e-30, prefactor);

  const estDuration = clampFinite(tau0, 0.02, 500, 1.0);
  const maxSteps = 2400;

  const times: number[] = [0];
  const freqs: number[] = [fStartHz];
  const phases: number[] = [0];

  let t = 0;
  let f = fStartHz;
  let phi = 0;

  for (let step = 0; step < maxSteps; step++) {
    if (f >= fIscoHz) break;

    const dfdtNow = frequencyDerivativeHzPerSec(
      f,
      totalMassKg,
      chirpMassKg,
      eta,
      dipoleCoeff
    );
    // Adaptive dt: smaller as df/dt increases near ISCO, bounded to ~0.4% frequency growth per step
    const dtByGrowth = safeDiv(0.0045 * f, Math.max(dfdtNow, 1e-9), 1e-12, estDuration / 600);
    const dt = clampFinite(
      Math.min(estDuration / 140, dtByGrowth),
      1e-6,
      estDuration / 40,
      estDuration / 500
    );

    const k1f = dfdtNow;
    const k1p = 2 * Math.PI * f;

    const f2 = Math.min(fIscoHz * 1.15, f + 0.5 * dt * k1f);
    const k2f = frequencyDerivativeHzPerSec(f2, totalMassKg, chirpMassKg, eta, dipoleCoeff);
    const k2p = 2 * Math.PI * f2;

    const f3 = Math.min(fIscoHz * 1.15, f + 0.5 * dt * k2f);
    const k3f = frequencyDerivativeHzPerSec(f3, totalMassKg, chirpMassKg, eta, dipoleCoeff);
    const k3p = 2 * Math.PI * f3;

    const f4 = Math.min(fIscoHz * 1.15, f + dt * k3f);
    const k4f = frequencyDerivativeHzPerSec(f4, totalMassKg, chirpMassKg, eta, dipoleCoeff);
    const k4p = 2 * Math.PI * f4;

    const nextF = f + (dt / 6) * (k1f + 2 * k2f + 2 * k3f + k4f);
    const nextPhi = phi + (dt / 6) * (k1p + 2 * k2p + 2 * k3p + k4p);

    if (nextF >= fIscoHz) {
      // Linearly interpolate exact crossing at fIscoHz
      const frac = clampFinite(safeDiv(fIscoHz - f, nextF - f, 1e-12, 1), 0, 1, 1);
      t += dt * frac;
      phi += (nextPhi - phi) * frac;
      f = fIscoHz;
      times.push(t);
      freqs.push(f);
      phases.push(phi);
      break;
    }

    t += dt;
    f = nextF;
    phi = nextPhi;
    times.push(t);
    freqs.push(f);
    phases.push(phi);
  }

  return { times, freqs, phases, durationSec: Math.max(1e-4, t) };
}

/**
 * Linear interpolation on a monotonically increasing array `xs`.
 */
function sampleTrajectoryAt(
  times: number[],
  freqs: number[],
  phases: number[],
  tQuery: number
): { f: number; phi: number } {
  const n = times.length;
  if (n === 0) return { f: 20, phi: 0 };
  if (tQuery <= times[0]) return { f: freqs[0], phi: phases[0] };
  if (tQuery >= times[n - 1]) return { f: freqs[n - 1], phi: phases[n - 1] };

  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= tQuery) lo = mid;
    else hi = mid;
  }

  const span = Math.max(1e-15, times[hi] - times[lo]);
  const w = clampFinite((tQuery - times[lo]) / span, 0, 1, 0);
  return {
    f: freqs[lo] + w * (freqs[hi] - freqs[lo]),
    phi: phases[lo] + w * (phases[hi] - phases[lo]),
  };
}

/**
 * Computes a Hann-windowed Short-Time Fourier Transform (STFT) spectrogram
 * from the real GW strain waveform h_+(t).
 */
export function computeSpectrogram(
  samples: InspiralSample[],
  fMin: number,
  fMax: number,
  numTimeSlices: number = 72,
  numFreqBins: number = 48
): SpectrogramGrid {
  const n = samples.length;
  if (n < 16) {
    return { times: [0], freqs: [fMin], power: [[0]], fMin, fMax };
  }

  const tStart = samples[0].t;
  const tEnd = samples[n - 1].t;
  const dt = Math.max(1e-7, (tEnd - tStart) / (n - 1));
  const fs = 1 / dt;

  // Choose window length so frequency resolution resolves the chirp band cleanly
  const winLen = Math.min(n, Math.max(48, Math.round(n / 10)));
  const hann = new Float64Array(winLen);
  for (let k = 0; k < winLen; k++) {
    hann[k] = 0.5 * (1 - Math.cos((2 * Math.PI * k) / Math.max(1, winLen - 1)));
  }

  // Normalize waveform amplitude so numerical precision is independent of 1e-21 scale
  let peak = 1e-30;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(samples[i].hPlus);
    if (a > peak) peak = a;
  }

  const freqs: number[] = [];
  const fLow = Math.max(1, fMin * 0.75);
  const fHigh = Math.min(fs * 0.48, Math.max(fLow + 5, fMax * 1.15));
  for (let b = 0; b < numFreqBins; b++) {
    freqs.push(fLow + ((fHigh - fLow) * b) / Math.max(1, numFreqBins - 1));
  }

  const times: number[] = [];
  const rawPower: number[][] = [];
  let maxLogP = -Infinity;

  for (let s = 0; s < numTimeSlices; s++) {
    const centerIdx = Math.round(((n - 1) * s) / Math.max(1, numTimeSlices - 1));
    const startIdx = Math.max(0, Math.min(n - winLen, centerIdx - (winLen >> 1)));
    times.push(samples[centerIdx].t);

    const row: number[] = new Array(numFreqBins).fill(0);
    for (let b = 0; b < numFreqBins; b++) {
      const f = freqs[b];
      const omega = 2 * Math.PI * f * dt;
      let re = 0;
      let im = 0;
      for (let k = 0; k < winLen; k++) {
        const val = (samples[startIdx + k].hPlus / peak) * hann[k];
        const ang = omega * k;
        re += val * Math.cos(ang);
        im -= val * Math.sin(ang);
      }
      const p = (re * re + im * im) / (winLen * winLen);
      const logP = Math.log10(p + 1e-6);
      row[b] = logP;
      if (logP > maxLogP) maxLogP = logP;
    }
    rawPower.push(row);
  }

  // Normalize log-power across dynamic range of 3.2 decades into [0, 1]
  const floorLogP = maxLogP - 3.2;
  const power = rawPower.map((row) =>
    row.map((lp) => clampFinite((lp - floorLogP) / Math.max(0.5, maxLogP - floorLogP), 0, 1, 0))
  );

  return { times, freqs, power, fMin: fLow, fMax: fHigh };
}

/**
 * Simulates a compact binary inspiral + merger-ringdown waveform with optional
 * Modified-Gravity -1PN dipole radiation and massive graviton dispersion.
 */
export function simulateBinaryInspiral(
  rawParams: BinaryInspiralParams,
  numSamples: number = 640
): InspiralResult {
  const p = sanitizeGwParams(rawParams);
  const totalMassMsun = p.m1 + p.m2;
  const reducedMassMsun = (p.m1 * p.m2) / totalMassMsun;
  const eta = clampFinite((p.m1 * p.m2) / (totalMassMsun * totalMassMsun), 1e-4, 0.25, 0.25);
  const chirpMassMsun = computeChirpMass(p.m1, p.m2);

  const totalMassKg = totalMassMsun * M_SUN_KG;
  const chirpMassKg = chirpMassMsun * M_SUN_KG;
  const dLMeters = p.distanceMpc * MPC_M;

  const fIscoHz = computeIscoFrequencyHz(totalMassMsun);
  const fQnmHz = fIscoHz * 1.55;
  // Choose an inspiral start frequency giving ~5-20 GW cycles cleanly resolved
  const fStartHz = clampFinite(fIscoHz / 5.5, 8, fIscoHz * 0.45, 15);

  // Effective -1PN dipole coefficient (stronger for asymmetric binaries, nonzero even near symmetry when toggled)
  const asymFactor = 0.25 + Math.abs(p.m1 - p.m2) / totalMassMsun;
  const dipoleCoeff = p.dipoleEnabled ? p.dipoleStrength * asymFactor * 0.18 : 0;

  // Integrate GR baseline and active (potentially modified-gravity) trajectory
  const trajGr = integrateInspiralTrajectory(fStartHz, fIscoHz, totalMassKg, chirpMassKg, eta, 0);
  const trajActive =
    dipoleCoeff > 0
      ? integrateInspiralTrajectory(fStartHz, fIscoHz, totalMassKg, chirpMassKg, eta, dipoleCoeff)
      : trajGr;

  // Massive graviton dispersion: m_g = h / (c * lambda_g) -> arrival delay Delta_t(f) = d_L * c / (2 * lambda_g^2 * f^2)
  const lambdaGM = p.gravitonComptonKm * 1000;
  const gravitonMassEv = p.massiveGravitonEnabled
    ? clampFinite((H_PLANCK_EV_S * C_SI) / lambdaGM, 0, 1e-10, 0)
    : 0;

  // Differential dispersion delay between fStart and fIsco
  const dispCoeff = p.massiveGravitonEnabled
    ? (dLMeters * C_SI) / (2 * lambdaGM * lambdaGM)
    : 0;
  const dispersionDelaySec = p.massiveGravitonEnabled
    ? Math.max(0, dispCoeff * (1 / (fStartHz * fStartHz) - 1 / (fIscoHz * fIscoHz)))
    : 0;

  // Inspiral duration for the active model (compressed slightly if massive graviton delays low f relative to high f)
  const tIscoSec = Math.max(1e-4, trajActive.durationSec);
  const ringdownDuration = tIscoSec * 0.16;
  const totalWindowSec = tIscoSec + ringdownDuration;
  const tauQnm = Math.max(1e-4, ringdownDuration * 0.28);

  const cosI = Math.cos((p.inclinationDeg * Math.PI) / 180);
  const fPlusFactor = 0.5 * (1 + cosI * cosI);
  const fCrossFactor = cosI;
  const ampPrefactor =
    (4 / dLMeters) * Math.pow((G_SI * chirpMassKg) / (C_SI * C_SI), 5 / 3);

  const n = clampFinite(Math.round(numSamples), 120, 2000, 640);
  const samples: InspiralSample[] = [];
  let peakStrain = 0;
  let maxPhaseShiftRad = 0;

  // Precompute end phases at ISCO for continuous merger-ringdown continuation
  const phiEndActive = trajActive.phases[trajActive.phases.length - 1];
  const phiEndGr = trajGr.phases[trajGr.phases.length - 1];
  const tGrIsco = trajGr.durationSec;

  for (let i = 0; i < n; i++) {
    const t = (totalWindowSec * i) / (n - 1);
    let fHz: number;
    let phaseRad: number;
    let envScale = 1;

    if (t <= tIscoSec) {
      const sampled = sampleTrajectoryAt(
        trajActive.times,
        trajActive.freqs,
        trajActive.phases,
        t
      );
      fHz = sampled.f;
      // Add massive graviton dispersive dephasing: Delta_Phi(f) = -pi * d_L * c / (lambda_g^2 * f)
      const dispPhase = p.massiveGravitonEnabled
        ? -2 * Math.PI * dispCoeff * (1 / fHz - 1 / fStartHz)
        : 0;
      phaseRad = sampled.phi + dispPhase;
    } else {
      const dtRing = t - tIscoSec;
      const tauFreq = Math.max(1e-5, ringdownDuration * 0.35);
      // Monotonically approach f_QNM while exponentially damping amplitude
      fHz = fIscoHz + (fQnmHz - fIscoHz) * (1 - Math.exp(-dtRing / tauFreq));
      const avgFreq = 0.5 * (fIscoHz + fHz);
      const dispEnd = p.massiveGravitonEnabled
        ? -2 * Math.PI * dispCoeff * (1 / fIscoHz - 1 / fStartHz)
        : 0;
      phaseRad = phiEndActive + dispEnd + 2 * Math.PI * avgFreq * dtRing;
      envScale = Math.exp(-dtRing / tauQnm);
    }

    // Evaluate GR baseline at corresponding t (or matched ringdown if t > tGrIsco)
    let fGrHz: number;
    let phaseGrRad: number;
    let envGrScale = 1;
    if (t <= tGrIsco) {
      const sampledGr = sampleTrajectoryAt(trajGr.times, trajGr.freqs, trajGr.phases, t);
      fGrHz = sampledGr.f;
      phaseGrRad = sampledGr.phi;
    } else {
      const dtRingGr = t - tGrIsco;
      const tauFreqGr = Math.max(1e-5, tGrIsco * 0.16 * 0.35);
      fGrHz = fIscoHz + (fQnmHz - fIscoHz) * (1 - Math.exp(-dtRingGr / tauFreqGr));
      phaseGrRad = phiEndGr + 2 * Math.PI * 0.5 * (fIscoHz + fGrHz) * dtRingGr;
      envGrScale = Math.exp(-dtRingGr / Math.max(1e-4, tGrIsco * 0.16 * 0.28));
    }

    // Smooth Tukey fade-in on first 4% of inspiral so audio & STFT have no edge step
    const fadeIn = t < tIscoSec * 0.04 ? Math.sin((Math.PI * 0.5 * t) / (tIscoSec * 0.04)) : 1;

    const h0 =
      ampPrefactor * Math.pow((Math.PI * fHz) / C_SI, 2 / 3) * envScale * fadeIn;
    const h0Gr =
      ampPrefactor * Math.pow((Math.PI * fGrHz) / C_SI, 2 / 3) * envGrScale * fadeIn;

    const hPlus = clampFinite(h0 * fPlusFactor * Math.cos(phaseRad), -1e-12, 1e-12, 0);
    const hCross = clampFinite(h0 * fCrossFactor * Math.sin(phaseRad), -1e-12, 1e-12, 0);
    const hPlusGr = clampFinite(h0Gr * fPlusFactor * Math.cos(phaseGrRad), -1e-12, 1e-12, 0);

    const phaseShiftRad = phaseRad - phaseGrRad;
    if (Math.abs(h0) > peakStrain) peakStrain = Math.abs(h0);
    if (t <= tIscoSec && Math.abs(phaseShiftRad) > maxPhaseShiftRad) {
      maxPhaseShiftRad = Math.abs(phaseShiftRad);
    }

    samples.push({
      t,
      tau: Math.max(0, tIscoSec - t),
      fHz,
      fGrHz,
      phaseRad,
      phaseGrRad,
      phaseShiftRad,
      hPlus,
      hCross,
      hPlusGr,
      amplitude: h0,
    });
  }

  const spectrogram = computeSpectrogram(samples, fStartHz, fQnmHz, 68, 44);

  return {
    params: p,
    totalMassMsun,
    reducedMassMsun,
    symmetricMassRatio: eta,
    chirpMassMsun,
    fStartHz,
    fIscoHz,
    fQnmHz,
    durationSec: tIscoSec,
    tIscoSec,
    peakStrain: clampFinite(peakStrain, 0, 1e-12, 0),
    maxPhaseShiftRad: clampFinite(maxPhaseShiftRad, 0, 1e6, 0),
    gravitonMassEv,
    dispersionDelaySec,
    samples,
    spectrogram,
  };
}
