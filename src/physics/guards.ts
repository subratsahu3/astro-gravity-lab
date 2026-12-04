/**
 * Numerical safety and clamping guards to keep all astrophysical solvers
 * free of NaN, Infinity, or division-by-zero crashes.
 */

export function clampFinite(
  value: number,
  min: number,
  max: number,
  fallback: number = min
): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function safeDiv(
  numerator: number,
  denominator: number,
  eps: number = 1e-12,
  fallback: number = 0
): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
    return fallback;
  }
  if (Math.abs(denominator) < eps) {
    const sign = denominator >= 0 ? 1 : -1;
    const denomSafe = sign * eps;
    const result = numerator / denomSafe;
    return Number.isFinite(result) ? result : fallback;
  }
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : fallback;
}

export function safeSqrt(value: number, fallback: number = 0): number {
  if (!Number.isFinite(value)) return fallback;
  if (value <= 0) return 0;
  return Math.sqrt(value);
}

export function safeAtanh(value: number): number {
  const clamped = clampFinite(value, -0.9999999, 0.9999999, 0);
  return Math.atanh(clamped);
}

export function isAllFinite(...values: number[]): boolean {
  return values.every((v) => Number.isFinite(v));
}
