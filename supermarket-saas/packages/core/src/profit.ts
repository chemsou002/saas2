/**
 * Profit & financial reporting engine.
 *
 * Works on *fact rows* — one row per sale line, return line, inventory loss, cost
 * adjustment and expense. In production these come from SQL views over the immutable
 * ledgers (see db/schema.sql: v_sales_facts …); here they are plain arrays so the
 * logic is unit-testable and identical on server, in workers and in the PDF exporter.
 *
 * Income statement (all figures EXCLUDE output tax — VAT collected is a liability owed
 * to the tax authority, never revenue):
 *
 *   Gross sales            Σ shelf value of items sold (before any discount)
 * − Discounts              line + invoice discounts
 * − Sales returns          net value refunded to customers
 * = NET SALES
 * − COGS                   cost of items sold − cost of items returned to stock
 *                          ± shortfall true-ups (negative-stock corrections)
 * = GROSS PROFIT           (gross margin = GP / net sales)
 * − Inventory losses       expired, damaged, theft, count variances (at cost)
 * − Operating expenses     rent, salaries, utilities, maintenance, …
 * = NET PROFIT             (net margin = NP / net sales)
 *
 * DECISION: inventory losses are shown *below* gross profit (not inside COGS), so the
 * gross margin reflects pricing decisions and the loss line exposes shrinkage on its
 * own. A tenant setting `lossesInCogs` folds them into COGS for those who prefer it.
 */

import { allocate as allocateExact, type Bps, marginBps, type MilliQty, type Minor } from "./money";

export interface SaleLineFact {
  kind: "sale";
  at: string; // ISO datetime
  saleId: string;
  branchId: string;
  cashierId: string;
  productId: string;
  categoryId: string;
  qty: MilliQty;
  grossExTax: Minor;
  discountExTax: Minor;
  netExTax: Minor;
  tax: Minor;
  cogs: Minor; // snapshotted at sale time by the costing engine
}

export interface ReturnLineFact {
  kind: "return";
  at: string;
  saleId: string;
  branchId: string;
  cashierId: string;
  productId: string;
  categoryId: string;
  qty: MilliQty;
  netExTax: Minor; // refunded (positive number)
  tax: Minor;
  /** original COGS of the returned qty (always reversed; moved to losses when not restocked) */
  cogs: Minor;
  restocked: boolean;
}

export type LossReason = "expired" | "damaged" | "theft" | "count_variance" | "return_damaged" | "other";

export interface InventoryLossFact {
  kind: "loss";
  at: string;
  branchId: string;
  productId: string;
  categoryId: string;
  qty: MilliQty;
  reason: LossReason;
  /** cost value lost; count surpluses are negative */
  cost: Minor;
}

export interface CostAdjustmentFact {
  kind: "cost_adjustment";
  at: string;
  branchId: string;
  productId: string;
  categoryId: string;
  amount: Minor;
}

export interface ExpenseFact {
  kind: "expense";
  at: string;
  branchId: string | null; // null = head office / shared
  category: string; // rent, salaries, utilities, maintenance, marketing, …
  amount: Minor; // excl. recoverable input tax
}

export type Fact = SaleLineFact | ReturnLineFact | InventoryLossFact | CostAdjustmentFact | ExpenseFact;

export interface DateRange {
  from: string; // inclusive ISO date
  to: string; // inclusive ISO date
}

export interface ReportOptions {
  lossesInCogs?: boolean;
  branchId?: string;
}

export interface IncomeStatement {
  range: DateRange;
  grossSales: Minor;
  discounts: Minor;
  returns: Minor;
  netSales: Minor;
  taxCollected: Minor; // informational (liability)
  cogs: Minor;
  grossProfit: Minor;
  grossMarginBps: Bps;
  inventoryLosses: Minor;
  lossesByReason: Partial<Record<LossReason, Minor>>;
  operatingExpenses: Minor;
  expensesByCategory: Record<string, Minor>;
  netProfit: Minor;
  netMarginBps: Bps;
  transactions: number;
  avgBasket: Minor; // net sales / transactions
}

const day = (iso: string) => iso.slice(0, 10);
export const inRange = (iso: string, r: DateRange) => day(iso) >= r.from && day(iso) <= r.to;

export function incomeStatement(facts: Fact[], range: DateRange, opts: ReportOptions = {}): IncomeStatement {
  let grossSales = 0,
    discounts = 0,
    returns = 0,
    tax = 0,
    cogs = 0,
    losses = 0,
    opex = 0;
  const lossesByReason: Partial<Record<LossReason, Minor>> = {};
  const expensesByCategory: Record<string, Minor> = {};
  const sales = new Set<string>();

  for (const f of facts) {
    if (!inRange(f.at, range)) continue;
    if (opts.branchId && f.branchId !== opts.branchId) continue;
    switch (f.kind) {
      case "sale":
        grossSales += f.grossExTax;
        discounts += f.discountExTax;
        tax += f.tax;
        cogs += f.cogs;
        sales.add(f.saleId);
        break;
      case "return":
        returns += f.netExTax;
        tax -= f.tax;
        // the sale's COGS is reversed either way; if the item could not go back on the
        // shelf (damaged/expired) its cost reappears on the losses line as waste.
        cogs -= f.cogs;
        if (!f.restocked) {
          losses += f.cogs;
          lossesByReason.return_damaged = (lossesByReason.return_damaged ?? 0) + f.cogs;
        }
        break;
      case "loss":
        losses += f.cost;
        lossesByReason[f.reason] = (lossesByReason[f.reason] ?? 0) + f.cost;
        break;
      case "cost_adjustment":
        cogs += f.amount;
        break;
      case "expense":
        opex += f.amount;
        expensesByCategory[f.category] = (expensesByCategory[f.category] ?? 0) + f.amount;
        break;
    }
  }

  if (opts.lossesInCogs) {
    cogs += losses;
    losses = 0;
  }

  const netSales = grossSales - discounts - returns;
  const grossProfit = netSales - cogs;
  const netProfit = grossProfit - losses - opex;
  return {
    range,
    grossSales,
    discounts,
    returns,
    netSales,
    taxCollected: tax,
    cogs,
    grossProfit,
    grossMarginBps: marginBps(grossProfit, netSales),
    inventoryLosses: losses,
    lossesByReason,
    operatingExpenses: opex,
    expensesByCategory,
    netProfit,
    netMarginBps: marginBps(netProfit, netSales),
    transactions: sales.size,
    avgBasket: sales.size ? Math.round(netSales / sales.size) : 0,
  };
}

/**
 * Comparison period for "vs. previous" KPIs.
 *  - "length": the window of equal length right before `r` (custom ranges, weeks, days)
 *  - "month":  same days one calendar month earlier (Nov 1–30 → Oct 1–31 when `r` is a whole month)
 *  - "year":   same dates last year (YoY — best for seasonal grocery sales like Ramadan)
 */
export function previousPeriod(r: DateRange, mode: "length" | "month" | "year" = "length"): DateRange {
  const d = (s: string) => new Date(s + "T00:00:00Z");
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  if (mode === "length") {
    const days = Math.round((d(r.to).getTime() - d(r.from).getTime()) / 86_400_000) + 1;
    const pTo = new Date(d(r.from).getTime() - 86_400_000);
    const pFrom = new Date(pTo.getTime() - (days - 1) * 86_400_000);
    return { from: iso(pFrom), to: iso(pTo) };
  }
  const months = mode === "month" ? 1 : 12;
  const shift = (s: string, endOfMonth: boolean) => {
    const x = d(s);
    const target = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() - months, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(endOfMonth ? lastDay : Math.min(x.getUTCDate(), lastDay));
    return iso(target);
  };
  const isMonthEnd = (s: string) => {
    const x = d(s);
    return new Date(x.getTime() + 86_400_000).getUTCDate() === 1;
  };
  return { from: shift(r.from, false), to: shift(r.to, isMonthEnd(r.to)) };
}

export interface Delta {
  current: Minor;
  previous: Minor;
  change: Minor;
  /** null when previous is 0 (growth from nothing is undefined, not +∞%) */
  changeBps: Bps | null;
}

const KPI_KEYS = ["grossSales", "netSales", "cogs", "grossProfit", "inventoryLosses", "operatingExpenses", "netProfit"] as const;

export function compare(cur: IncomeStatement, prev: IncomeStatement): Record<(typeof KPI_KEYS)[number], Delta> {
  const out = {} as Record<(typeof KPI_KEYS)[number], Delta>;
  for (const k of KPI_KEYS) {
    const c = cur[k],
      p = prev[k];
    out[k] = {
      current: c,
      previous: p,
      change: c - p,
      changeBps: p === 0 ? null : Math.round(((c - p) * 10_000) / Math.abs(p)),
    };
  }
  return out;
}

export type Dimension = "product" | "category" | "branch" | "cashier";

export interface ProfitRow {
  key: string;
  qty: MilliQty;
  netSales: Minor;
  cogs: Minor;
  grossProfit: Minor;
  marginBps: Bps;
  /** share of total gross profit */
  contributionBps: Bps;
  losses: Minor;
  rankByQty: number;
  rankByProfit: number;
  rankByMargin: number;
}

/**
 * Profitability by dimension. Answers "best sellers vs. best earners":
 * a product can rank #1 by quantity and #40 by profit (loss leaders like bread, sugar).
 * Cashier rows exclude losses (not attributable) — expenses are never broken down here;
 * use `incomeStatement({branchId})` + `allocateSharedExpenses` for branch net profit.
 */
export function profitBy(facts: Fact[], dim: Dimension, range: DateRange, opts: ReportOptions = {}): ProfitRow[] {
  const rows = new Map<string, Omit<ProfitRow, "marginBps" | "contributionBps" | "rankByQty" | "rankByProfit" | "rankByMargin">>();
  const keyOf = (f: SaleLineFact | ReturnLineFact | InventoryLossFact | CostAdjustmentFact): string | null => {
    switch (dim) {
      case "product":
        return f.productId;
      case "category":
        return f.categoryId;
      case "branch":
        return f.branchId;
      case "cashier":
        return "cashierId" in f ? f.cashierId : null;
    }
  };
  const row = (k: string) => {
    let r = rows.get(k);
    if (!r) {
      r = { key: k, qty: 0, netSales: 0, cogs: 0, grossProfit: 0, losses: 0 };
      rows.set(k, r);
    }
    return r;
  };

  for (const f of facts) {
    if (f.kind === "expense" || !inRange(f.at, range)) continue;
    if (opts.branchId && f.branchId !== opts.branchId) continue;
    const k = keyOf(f);
    if (k === null) continue;
    const r = row(k);
    if (f.kind === "sale") {
      r.qty += f.qty;
      r.netSales += f.netExTax;
      r.cogs += f.cogs;
    } else if (f.kind === "return") {
      r.qty -= f.qty;
      r.netSales -= f.netExTax;
      r.cogs -= f.cogs;
      if (!f.restocked) r.losses += f.cogs;
    } else if (f.kind === "loss") {
      r.losses += f.cost;
    } else {
      r.cogs += f.amount;
    }
  }

  const list = [...rows.values()].map((r) => ({ ...r, grossProfit: r.netSales - r.cogs }));
  const totalGp = list.reduce((a, r) => a + r.grossProfit, 0);
  const withMargin = list.map((r) => ({
    ...r,
    marginBps: marginBps(r.grossProfit, r.netSales),
    contributionBps: totalGp === 0 ? 0 : Math.round((r.grossProfit * 10_000) / totalGp),
    rankByQty: 0,
    rankByProfit: 0,
    rankByMargin: 0,
  }));
  const rank = (field: "qty" | "grossProfit" | "marginBps", set: "rankByQty" | "rankByProfit" | "rankByMargin") =>
    [...withMargin].sort((a, b) => b[field] - a[field] || a.key.localeCompare(b.key)).forEach((r, i) => (r[set] = i + 1));
  rank("qty", "rankByQty");
  rank("grossProfit", "rankByProfit");
  rank("marginBps", "rankByMargin");
  return withMargin.sort((a, b) => b.grossProfit - a.grossProfit || a.key.localeCompare(b.key));
}

/**
 * Head-office expenses (branchId = null) allocated to branches in proportion to net sales,
 * so each branch gets a fair "net profit after shared costs". Exact-sum allocation.
 */
export function allocateSharedExpenses(
  facts: Fact[],
  range: DateRange,
  branchIds: string[],
): Record<string, { direct: Minor; shared: Minor }> {
  const netSales: Record<string, Minor> = Object.fromEntries(branchIds.map((b) => [b, 0]));
  const out: Record<string, { direct: Minor; shared: Minor }> = Object.fromEntries(
    branchIds.map((b) => [b, { direct: 0, shared: 0 }]),
  );
  let shared = 0;
  for (const f of facts) {
    if (!inRange(f.at, range)) continue;
    if (f.kind === "sale" && f.branchId in netSales) netSales[f.branchId]! += f.netExTax;
    if (f.kind === "return" && f.branchId in netSales) netSales[f.branchId]! -= f.netExTax;
    if (f.kind === "expense") {
      if (f.branchId === null) shared += f.amount;
      else if (f.branchId in out) out[f.branchId]!.direct += f.amount;
    }
  }
  const weights = branchIds.map((b) => Math.max(0, netSales[b]!));
  const parts = allocateExact(shared, weights);
  branchIds.forEach((b, i) => (out[b]!.shared = parts[i]!));
  return out;
}
