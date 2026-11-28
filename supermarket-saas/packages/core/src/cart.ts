/**
 * POS cart engine — the in-memory model behind the cashier screen.
 *
 * Runs entirely on the client (works offline). The server re-validates on sync
 * but never rejects a completed sale: the customer already left with the goods.
 *
 * Pricing pipeline per line (all integers, see money.ts):
 *   gross            = unitPrice × qty            (or the price embedded in a scale barcode)
 *   − lineDiscount                                (cashier discount / promo)
 *   − allocatedInvoiceDiscount                    (invoice-level discount spread by value)
 *   = netAfterDiscount  (tax-inclusive or exclusive per tenant setting)
 *   → split into { netExTax, tax }
 *
 * We keep `grossExTax` and `discountExTax` on each line so reports can show
 * Gross Sales and Discounts separately, without tax ever being counted as revenue.
 */

import { allocate, applyBps, extend, splitInclusive, type Bps, type MilliQty, type Minor, QTY_ONE } from "./money";
import { type Actor, assertCan, PermissionError } from "./rbac";
import type { ScanResult } from "./barcode";

export interface ProductSnapshot {
  id: string;
  name: string;
  categoryId: string;
  /** price per unit (per piece, or per kg when soldByWeight) in minor units */
  unitPrice: Minor;
  taxRateBps: Bps;
  soldByWeight: boolean;
  /** true when the earliest sellable batch is past expiry — POS blocks with a loud error */
  expired?: boolean;
}

export interface CartLine {
  lineId: string;
  product: ProductSnapshot;
  qty: MilliQty;
  unitPrice: Minor; // may differ from product.unitPrice after an override
  /** set for price-embedded scale labels: the line total is fixed by the label */
  fixedGross?: Minor;
  lineDiscount: Minor;
  priceOverriddenBy?: string;
  scannedCode?: string;
}

export interface CartSettings {
  pricesIncludeTax: boolean;
  /** merge repeated scans of the same piece item into one line (qty += 1). Default true. */
  mergeRepeatedScans?: boolean;
}

export interface LineTotals {
  lineId: string;
  productId: string;
  categoryId: string;
  qty: MilliQty;
  gross: Minor; // as shown on shelf (incl. tax if pricesIncludeTax)
  discount: Minor; // line + allocated invoice discount (same tax basis as gross)
  grossExTax: Minor;
  discountExTax: Minor;
  netExTax: Minor;
  tax: Minor;
  total: Minor; // what the customer pays for this line
}

export interface CartTotals {
  lines: LineTotals[];
  itemsCount: number; // number of lines
  piecesCount: MilliQty;
  grossExTax: Minor;
  discountExTax: Minor;
  netExTax: Minor;
  tax: Minor;
  total: Minor;
}

let seq = 0;
const newLineId = () => `L${Date.now().toString(36)}${(seq++).toString(36)}`;

export class Cart {
  lines: CartLine[] = [];
  invoiceDiscount: Minor = 0;
  customerId?: string;

  constructor(
    private readonly settings: CartSettings,
    private readonly actor: Actor,
  ) {
    assertCan(actor, "pos.sell");
  }

  /**
   * Add the result of a barcode scan. Returns the affected line.
   * Throws `ExpiredProductError` — the UI plays the error beep and shows a red banner.
   */
  addScan(product: ProductSnapshot, scan?: ScanResult): CartLine {
    if (product.expired) throw new ExpiredProductError(product);

    if (scan?.kind === "weighted") {
      // scale labels are never merged: each package has its own weight/price
      const line: CartLine = {
        lineId: newLineId(),
        product,
        unitPrice: product.unitPrice,
        qty: scan.qty ?? QTY_ONE,
        lineDiscount: 0,
        scannedCode: scan.code,
      };
      if (scan.price !== undefined) {
        line.fixedGross = scan.price;
        // derive weight from price so per-kg stock decrements correctly
        if (scan.qty === undefined && product.unitPrice > 0)
          line.qty = Math.round((scan.price * QTY_ONE) / product.unitPrice);
      }
      this.lines.push(line);
      return line;
    }

    if (!product.soldByWeight && this.settings.mergeRepeatedScans !== false) {
      const existing = this.lines.find(
        (l) => l.product.id === product.id && l.fixedGross === undefined && !l.priceOverriddenBy,
      );
      if (existing) {
        existing.qty += QTY_ONE;
        // keep the active line at the bottom/visible
        this.lines = [...this.lines.filter((l) => l !== existing), existing];
        return existing;
      }
    }

    const line: CartLine = {
      lineId: newLineId(),
      product,
      unitPrice: product.unitPrice,
      qty: QTY_ONE,
      lineDiscount: 0,
      ...(scan ? { scannedCode: scan.code } : {}),
    };
    this.lines.push(line);
    return line;
  }

  setQty(lineId: string, qty: MilliQty, approver: Actor = this.actor): void {
    const l = this.get(lineId);
    if (qty <= 0) return this.removeLine(lineId, approver);
    if (qty < l.qty) assertCan(approver, "pos.void_line"); // reducing = partial void
    if (!l.product.soldByWeight && qty % QTY_ONE !== 0) throw new Error("piece items need whole quantities");
    l.qty = qty;
  }

  removeLine(lineId: string, approver: Actor = this.actor): void {
    assertCan(approver, "pos.void_line");
    this.lines = this.lines.filter((l) => l.lineId !== lineId);
  }

  overridePrice(lineId: string, unitPrice: Minor, approver: Actor = this.actor): void {
    assertCan(approver, "pos.price_override");
    const l = this.get(lineId);
    l.unitPrice = unitPrice;
    l.priceOverriddenBy = approver.userId;
  }

  /** Discount as an amount; cashiers are capped by their role's maxDiscountBps unless a manager approves. */
  setLineDiscount(lineId: string, amount: Minor, approver: Actor = this.actor): void {
    const l = this.get(lineId);
    this.checkDiscount(this.lineGross(l), amount, approver);
    l.lineDiscount = amount;
  }

  setInvoiceDiscount(amount: Minor, approver: Actor = this.actor): void {
    const gross = this.lines.reduce((s, l) => s + this.lineGross(l) - l.lineDiscount, 0);
    this.checkDiscount(gross, amount, approver);
    this.invoiceDiscount = amount;
  }

  totals(): CartTotals {
    const afterLineDisc = this.lines.map((l) => this.lineGross(l) - l.lineDiscount);
    const alloc = allocate(this.invoiceDiscount, afterLineDisc);
    const lines: LineTotals[] = this.lines.map((l, i) => {
      const gross = this.lineGross(l);
      const discount = l.lineDiscount + alloc[i]!;
      const after = gross - discount;
      const rate = l.product.taxRateBps;
      let netExTax: Minor, tax: Minor, grossExTax: Minor, total: Minor;
      if (this.settings.pricesIncludeTax) {
        ({ net: netExTax, tax } = splitInclusive(after, rate));
        grossExTax = splitInclusive(gross, rate).net;
        total = after;
      } else {
        netExTax = after;
        tax = applyBps(after, rate);
        grossExTax = gross;
        total = after + tax;
      }
      return {
        lineId: l.lineId,
        productId: l.product.id,
        categoryId: l.product.categoryId,
        qty: l.qty,
        gross,
        discount,
        grossExTax,
        discountExTax: grossExTax - netExTax,
        netExTax,
        tax,
        total,
      };
    });
    const sum = (k: keyof LineTotals) => lines.reduce((s, x) => s + (x[k] as number), 0);
    return {
      lines,
      itemsCount: lines.length,
      piecesCount: sum("qty"),
      grossExTax: sum("grossExTax"),
      discountExTax: sum("discountExTax"),
      netExTax: sum("netExTax"),
      tax: sum("tax"),
      total: sum("total"),
    };
  }

  /** Park / hold: a plain JSON snapshot, stored locally (IndexedDB) and optionally on the server. */
  park(label?: string): ParkedSale {
    assertCan(this.actor, "pos.hold");
    const snap: ParkedSale = {
      label: label ?? `#${this.lines.length} items`,
      parkedAt: new Date().toISOString(),
      parkedBy: this.actor.userId,
      lines: structuredClone(this.lines),
      invoiceDiscount: this.invoiceDiscount,
      ...(this.customerId ? { customerId: this.customerId } : {}),
    };
    this.lines = [];
    this.invoiceDiscount = 0;
    delete this.customerId;
    return snap;
  }

  static resume(p: ParkedSale, settings: CartSettings, actor: Actor): Cart {
    const c = new Cart(settings, actor);
    c.lines = structuredClone(p.lines);
    c.invoiceDiscount = p.invoiceDiscount;
    if (p.customerId) c.customerId = p.customerId;
    return c;
  }

  private lineGross(l: CartLine): Minor {
    return l.fixedGross !== undefined && !l.priceOverriddenBy ? l.fixedGross : extend(l.unitPrice, l.qty);
  }

  private checkDiscount(base: Minor, amount: Minor, approver: Actor) {
    if (amount < 0 || amount > base) throw new Error("discount out of range");
    if (amount === 0) return;
    if (approver.permissions.has("pos.discount_unlimited")) return;
    assertCan(approver, "pos.discount");
    if (amount * 10_000 > base * approver.maxDiscountBps) throw new PermissionError("pos.discount_unlimited");
  }

  private get(lineId: string): CartLine {
    const l = this.lines.find((x) => x.lineId === lineId);
    if (!l) throw new Error(`line ${lineId} not found`);
    return l;
  }
}

export interface ParkedSale {
  label: string;
  parkedAt: string;
  parkedBy: string;
  lines: CartLine[];
  invoiceDiscount: Minor;
  customerId?: string;
}

export class ExpiredProductError extends Error {
  constructor(public readonly product: ProductSnapshot) {
    super(`product ${product.id} has expired stock`);
    this.name = "ExpiredProductError";
  }
}
