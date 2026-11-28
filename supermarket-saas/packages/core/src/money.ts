/**
 * Money & quantity primitives.
 *
 * DECISION: never use floating point for money.
 *  - Money is an integer count of *minor units* (fils / cents / centimes).
 *    The currency's exponent (2 for SAR/USD, 3 for KWD/BHD/OMR/TND/JOD) lives in tenant settings.
 *  - Quantity is an integer count of *milli-units* (1 piece = 1000, 1.250 kg = 1250).
 *    This lets weighed goods (grams) and counted goods share one code path.
 *  - Rates (tax, margin) are integer *basis points* (15% = 1500).
 *
 * JS numbers are exact for integers up to 2^53 (~9e15) which is far above any
 * realistic invoice total in minor units, so we do not need BigInt on the hot path.
 */

export type Minor = number; // integer minor currency units
export type MilliQty = number; // integer thousandths of a unit
export type Bps = number; // integer basis points (1/100 of a percent)

export const QTY_ONE: MilliQty = 1000;
export const BPS_ONE: Bps = 10_000;

/** Round half away from zero — the convention most receipts and tax authorities expect. */
export function roundHalfAwayFromZero(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

/** price-per-unit × quantity → money. */
export function extend(unitPrice: Minor, qty: MilliQty): Minor {
  return roundHalfAwayFromZero((unitPrice * qty) / QTY_ONE);
}

/** amount × rate */
export function applyBps(amount: Minor, rate: Bps): Minor {
  return roundHalfAwayFromZero((amount * rate) / BPS_ONE);
}

/**
 * Split a tax-inclusive amount into { net, tax }.
 * tax = gross − gross / (1 + r). Computed on the line, then rounded once.
 */
export function splitInclusive(gross: Minor, rate: Bps): { net: Minor; tax: Minor } {
  const net = roundHalfAwayFromZero((gross * BPS_ONE) / (BPS_ONE + rate));
  return { net, tax: gross - net };
}

/**
 * Distribute `total` across `weights` proportionally so that the parts sum EXACTLY
 * to `total` (largest-remainder method). Used to spread an invoice-level discount
 * over lines, so per-product profit reports reconcile to the invoice to the last fils.
 */
export function allocate(total: Minor, weights: number[]): Minor[] {
  const sumW = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (sumW === 0) {
    // nothing to weight by → put everything on the first line
    return weights.map((_, i) => (i === 0 ? total : 0));
  }
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const raw = weights.map((w) => (abs * w) / sumW);
  const floors = raw.map(Math.floor);
  let remainder = abs - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floors[i]! += 1;
    remainder -= 1;
  }
  return floors.map((f) => f * sign);
}

/** Display helper. Keep formatting out of domain math; this is for logs/tests/demo. */
export function formatMinor(amount: Minor, exponent = 2, locale = "en-US", currency?: string): string {
  const value = amount / 10 ** exponent;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
    ...(currency ? { style: "currency", currency } : {}),
  }).format(value);
}

/** Margin in bps: profit / revenue. Returns 0 when revenue is 0. */
export function marginBps(profit: Minor, revenue: Minor): Bps {
  if (revenue === 0) return 0;
  return roundHalfAwayFromZero((profit * BPS_ONE) / revenue);
}
