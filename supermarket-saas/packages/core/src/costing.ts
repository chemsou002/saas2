/**
 * Inventory costing engine — produces the COGS figure the profit reports depend on.
 *
 * One `StockLedger` per stock location (branch store / warehouse). The server runs it
 * when it applies synced sales, purchase receipts, transfers, counts and write-offs.
 *
 * Two valuation methods (tenant setting, changeable only at a fiscal-period boundary):
 *
 *  FIFO  — every receipt creates a cost layer (= a batch). Issues consume layers and
 *          take each layer's own cost. For groceries we consume in FEFO order by default
 *          (First-Expired-First-Out: earliest expiry first, then oldest receipt), which
 *          matches what staff physically pull from the shelf, so cost and expiry stay
 *          consistent per batch.
 *  WAC   — weighted average cost, recomputed on every receipt:
 *              newAvg = (onHandQty × avg + receivedQty × unitCost) / (onHandQty + receivedQty)
 *          Issues are costed at the current average. Batches are still tracked (for expiry
 *          alerts) but they carry quantity only, not cost.
 *
 * Negative stock (selling what the system thinks isn't there — very common when
 * a receipt hasn't been entered yet, or offline): we NEVER block the sale. The missing
 * quantity is costed at the last known cost and recorded as a *shortfall*. When the next
 * receipt arrives it fills the shortfall first and posts a COGS adjustment for the
 * difference between the real cost and the estimate. COGS is therefore correct over the
 * period, and the adjustment is visible in reports rather than silently absorbed.
 *
 * Unit cost is kept as minor units per *unit* (per piece / per kg) with fractional
 * precision (float) inside the engine; every money amount that leaves the engine is an
 * integer, and rounding residue is pushed into the last unit issued so layer value
 * fully drains to zero.
 */

import { type MilliQty, type Minor, QTY_ONE, roundHalfAwayFromZero } from "./money";

export type CostMethod = "FIFO" | "WAC";
export type PickOrder = "FEFO" | "FIFO";

export interface Batch {
  batchId: string;
  productId: string;
  batchNo?: string;
  expiry?: string; // ISO date (YYYY-MM-DD)
  receivedAt: string; // ISO datetime
  qty: MilliQty; // remaining
  value: Minor; // remaining value (FIFO only; 0 under WAC)
}

export interface Allocation {
  batchId: string | null; // null = shortfall (no stock)
  qty: MilliQty;
  cost: Minor;
}

export interface IssueResult {
  cost: Minor;
  allocations: Allocation[];
  shortfallQty: MilliQty;
}

export interface CostAdjustment {
  productId: string;
  amount: Minor; // + increases COGS, − decreases it
  at: string;
  reason: "shortfall_true_up";
}

interface ProductState {
  onHand: MilliQty; // may go negative
  avgCost: number; // minor per unit (WAC)
  lastCost: number; // minor per unit
  shortfalls: { qty: MilliQty; unitCost: number }[]; // FIFO + WAC
}

export interface LedgerOptions {
  method: CostMethod;
  pickOrder?: PickOrder;
}

let bseq = 0;

export class StockLedger {
  private batches: Batch[] = [];
  private products = new Map<string, ProductState>();
  readonly adjustments: CostAdjustment[] = [];

  constructor(private readonly o: LedgerOptions) {}

  private st(productId: string): ProductState {
    let s = this.products.get(productId);
    if (!s) {
      s = { onHand: 0, avgCost: 0, lastCost: 0, shortfalls: [] };
      this.products.set(productId, s);
    }
    return s;
  }

  /**
   * Purchase receipt / transfer-in / count surplus.
   * `unitCost` is the landed cost per unit excluding recoverable tax
   * (supplier price − supplier discount + allocated freight).
   */
  receive(r: {
    productId: string;
    qty: MilliQty;
    unitCost: number;
    at: string;
    batchNo?: string;
    expiry?: string;
  }): Batch {
    if (r.qty <= 0) throw new Error("receive qty must be positive");
    const s = this.st(r.productId);
    let qtyLeft = r.qty;

    // 1) settle shortfalls first (stock that was sold before it was received)
    while (qtyLeft > 0 && s.shortfalls.length) {
      const sf = s.shortfalls[0]!;
      const q = Math.min(sf.qty, qtyLeft);
      const delta = roundHalfAwayFromZero(((r.unitCost - sf.unitCost) * q) / QTY_ONE);
      if (delta !== 0)
        this.adjustments.push({ productId: r.productId, amount: delta, at: r.at, reason: "shortfall_true_up" });
      sf.qty -= q;
      qtyLeft -= q;
      if (sf.qty === 0) s.shortfalls.shift();
    }

    // 2) WAC average — only over physically positive stock
    if (this.o.method === "WAC") {
      const positiveBefore = Math.max(0, s.onHand);
      const totalQty = positiveBefore + qtyLeft;
      s.avgCost = totalQty > 0 ? (positiveBefore * s.avgCost + qtyLeft * r.unitCost) / totalQty : r.unitCost;
    }

    s.onHand += r.qty;
    s.lastCost = r.unitCost;

    const batch: Batch = {
      batchId: `B${++bseq}`,
      productId: r.productId,
      receivedAt: r.at,
      qty: qtyLeft,
      value: this.o.method === "FIFO" ? roundHalfAwayFromZero((r.unitCost * qtyLeft) / QTY_ONE) : 0,
      ...(r.batchNo ? { batchNo: r.batchNo } : {}),
      ...(r.expiry ? { expiry: r.expiry } : {}),
    };
    if (qtyLeft > 0) this.batches.push(batch);
    return batch;
  }

  /** Sale / transfer-out / write-off. Always succeeds; see shortfall rules above. */
  issue(productId: string, qty: MilliQty): IssueResult {
    if (qty <= 0) throw new Error("issue qty must be positive");
    const s = this.st(productId);
    const allocations: Allocation[] = [];
    let left = qty;

    for (const b of this.pickable(productId)) {
      if (left === 0) break;
      const q = Math.min(b.qty, left);
      let cost: Minor;
      if (this.o.method === "FIFO") {
        // take the exact remaining value when draining the batch → no rounding dust
        cost = q === b.qty ? b.value : roundHalfAwayFromZero((b.value * q) / b.qty);
        b.value -= cost;
      } else {
        cost = roundHalfAwayFromZero((s.avgCost * q) / QTY_ONE);
      }
      b.qty -= q;
      left -= q;
      allocations.push({ batchId: b.batchId, qty: q, cost });
    }
    this.batches = this.batches.filter((b) => b.qty > 0);

    let shortfallQty = 0;
    if (left > 0) {
      const est = this.o.method === "WAC" && s.avgCost > 0 ? s.avgCost : s.lastCost;
      const cost = roundHalfAwayFromZero((est * left) / QTY_ONE);
      allocations.push({ batchId: null, qty: left, cost });
      s.shortfalls.push({ qty: left, unitCost: est });
      shortfallQty = left;
    }

    s.onHand -= qty;
    return { cost: allocations.reduce((a, x) => a + x.cost, 0), allocations, shortfallQty };
  }

  /**
   * Customer return put back on the shelf. Restocked at the ORIGINAL cost recorded on the
   * sale line (not today's cost), so the return reverses exactly the COGS that the sale booked.
   * Damaged returns are not restocked: call `writeOff`-style flow instead (reported as waste).
   */
  returnToStock(r: { productId: string; qty: MilliQty; cost: Minor; at: string; expiry?: string }): void {
    const s = this.st(r.productId);
    const unitCost = (r.cost * QTY_ONE) / r.qty;
    if (this.o.method === "WAC") {
      const pos = Math.max(0, s.onHand);
      s.avgCost = pos + r.qty > 0 ? (pos * s.avgCost + r.qty * unitCost) / (pos + r.qty) : unitCost;
    }
    s.onHand += r.qty;
    this.batches.push({
      batchId: `B${++bseq}`,
      productId: r.productId,
      receivedAt: r.at,
      qty: r.qty,
      value: this.o.method === "FIFO" ? r.cost : 0,
      ...(r.expiry ? { expiry: r.expiry } : {}),
    });
  }

  onHand(productId: string): MilliQty {
    return this.st(productId).onHand;
  }

  /** Inventory value at cost (balance-sheet figure). */
  valuation(productId?: string): Minor {
    const ids = productId ? [productId] : [...this.products.keys()];
    let total = 0;
    for (const id of ids) {
      if (this.o.method === "FIFO") {
        total += this.batches.filter((b) => b.productId === id).reduce((a, b) => a + b.value, 0);
      } else {
        const s = this.st(id);
        total += roundHalfAwayFromZero((Math.max(0, s.onHand) * s.avgCost) / QTY_ONE);
      }
    }
    return total;
  }

  /** Batches expiring on/before `asOf + daysAhead` (already-expired included). */
  expiring(asOf: string, daysAhead: number): Batch[] {
    const limit = new Date(asOf);
    limit.setUTCDate(limit.getUTCDate() + daysAhead);
    const lim = limit.toISOString().slice(0, 10);
    return this.batches
      .filter((b) => b.expiry && b.expiry <= lim && b.qty > 0)
      .sort((a, b) => a.expiry!.localeCompare(b.expiry!));
  }

  batchesOf(productId: string): readonly Batch[] {
    return this.pickable(productId);
  }

  private pickable(productId: string): Batch[] {
    const list = this.batches.filter((b) => b.productId === productId && b.qty > 0);
    const fefo = (this.o.pickOrder ?? "FEFO") === "FEFO";
    return list.sort((a, b) => {
      if (fefo) {
        const ea = a.expiry ?? "9999-12-31";
        const eb = b.expiry ?? "9999-12-31";
        if (ea !== eb) return ea.localeCompare(eb);
      }
      return a.receivedAt.localeCompare(b.receivedAt);
    });
  }
}
