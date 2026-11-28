import { describe, expect, test } from "bun:test";
import {
  allocateSharedExpenses,
  compare,
  type Fact,
  incomeStatement,
  IdempotentApplier,
  MemoryOutboxStore,
  Outbox,
  type OutboxOp,
  previousPeriod,
  profitBy,
  type PushResult,
  StockLedger,
} from "../src";

const Q = (n: number) => n * 1000;

describe("costing — FIFO / FEFO", () => {
  const setup = (pickOrder: "FEFO" | "FIFO") => {
    const l = new StockLedger({ method: "FIFO", pickOrder });
    l.receive({ productId: "yog", qty: Q(10), unitCost: 500, at: "2026-11-01T08:00:00Z", expiry: "2026-12-20" });
    l.receive({ productId: "yog", qty: Q(10), unitCost: 600, at: "2026-11-02T08:00:00Z", expiry: "2026-12-10" });
    return l;
  };
  test("FEFO consumes the soonest-expiring batch first", () => {
    const l = setup("FEFO");
    expect(l.issue("yog", Q(12)).cost).toBe(10 * 600 + 2 * 500);
    expect(l.valuation("yog")).toBe(8 * 500);
  });
  test("pure FIFO consumes the oldest receipt first", () => {
    const l = setup("FIFO");
    expect(l.issue("yog", Q(12)).cost).toBe(10 * 500 + 2 * 600);
  });
  test("negative stock: estimated cost, then true-up on receipt", () => {
    const l = new StockLedger({ method: "FIFO" });
    l.receive({ productId: "egg", qty: Q(5), unitCost: 400, at: "2026-11-01T00:00:00Z" });
    const r = l.issue("egg", Q(8));
    expect(r).toMatchObject({ cost: 3200, shortfallQty: Q(3) });
    expect(l.onHand("egg")).toBe(Q(-3));
    l.receive({ productId: "egg", qty: Q(10), unitCost: 500, at: "2026-11-02T00:00:00Z" });
    expect(l.adjustments).toEqual([{ productId: "egg", amount: 300, at: "2026-11-02T00:00:00Z", reason: "shortfall_true_up" }]);
    expect(l.onHand("egg")).toBe(Q(7));
    expect(l.valuation("egg")).toBe(3500);
  });
  test("odd quantities drain to exactly zero value", () => {
    const l = new StockLedger({ method: "FIFO" });
    l.receive({ productId: "rice", qty: Q(3), unitCost: 333.33, at: "2026-11-01T00:00:00Z" });
    const total = l.valuation("rice");
    const a = l.issue("rice", 1000).cost + l.issue("rice", 1000).cost + l.issue("rice", 1000).cost;
    expect(a).toBe(total);
    expect(l.valuation("rice")).toBe(0);
  });
  test("expiry alerts", () => {
    const l = setup("FEFO");
    expect(l.expiring("2026-12-01", 10).map((b) => b.expiry)).toEqual(["2026-12-10"]);
    expect(l.expiring("2026-12-01", 30)).toHaveLength(2);
  });
});

describe("costing — weighted average", () => {
  test("average recomputed per receipt", () => {
    const l = new StockLedger({ method: "WAC" });
    l.receive({ productId: "oil", qty: Q(10), unitCost: 500, at: "2026-11-01T00:00:00Z" });
    expect(l.issue("oil", Q(4)).cost).toBe(2000);
    l.receive({ productId: "oil", qty: Q(6), unitCost: 800, at: "2026-11-02T00:00:00Z" });
    // (6×500 + 6×800) / 12 = 650
    expect(l.issue("oil", Q(12)).cost).toBe(7800);
    expect(l.valuation("oil")).toBe(0);
  });
  test("customer return restocks at the ORIGINAL sale cost", () => {
    const l = new StockLedger({ method: "WAC" });
    l.returnToStock({ productId: "oil", qty: Q(2), cost: 1300, at: "2026-11-03T00:00:00Z" });
    expect(l.valuation("oil")).toBe(1300);
  });
});

// ---------------------------------------------------------------------------

const base = { categoryId: "x" };
const facts: Fact[] = [
  { kind: "sale", at: "2026-11-10T10:00:00Z", saleId: "S1", branchId: "b1", cashierId: "c1", productId: "p1", ...base, categoryId: "cA", qty: Q(5), grossExTax: 10000, discountExTax: 500, netExTax: 9500, tax: 1425, cogs: 6000 },
  { kind: "sale", at: "2026-11-11T10:00:00Z", saleId: "S2", branchId: "b2", cashierId: "c2", productId: "p2", ...base, categoryId: "cB", qty: Q(10), grossExTax: 5000, discountExTax: 0, netExTax: 5000, tax: 750, cogs: 4500 },
  { kind: "return", at: "2026-11-12T10:00:00Z", saleId: "S1", branchId: "b1", cashierId: "c1", productId: "p1", categoryId: "cA", qty: Q(1), netExTax: 1000, tax: 150, cogs: 600, restocked: true },
  { kind: "return", at: "2026-11-12T11:00:00Z", saleId: "S2", branchId: "b2", cashierId: "c2", productId: "p2", categoryId: "cB", qty: Q(1), netExTax: 500, tax: 75, cogs: 300, restocked: false },
  { kind: "loss", at: "2026-11-13T00:00:00Z", branchId: "b2", productId: "p2", categoryId: "cB", qty: Q(2), reason: "expired", cost: 400 },
  { kind: "cost_adjustment", at: "2026-11-14T00:00:00Z", branchId: "b1", productId: "p1", categoryId: "cA", amount: 100 },
  { kind: "expense", at: "2026-11-01T00:00:00Z", branchId: "b1", category: "rent", amount: 2000 },
  { kind: "expense", at: "2026-11-30T00:00:00Z", branchId: null, category: "salaries", amount: 3000 },
  // outside the period
  { kind: "sale", at: "2026-10-15T10:00:00Z", saleId: "S0", branchId: "b1", cashierId: "c1", productId: "p1", categoryId: "cA", qty: Q(2), grossExTax: 4000, discountExTax: 0, netExTax: 4000, tax: 600, cogs: 2400 },
];
const nov = { from: "2026-11-01", to: "2026-11-30" };

describe("income statement", () => {
  test("gross → net sales → gross profit → net profit", () => {
    const s = incomeStatement(facts, nov);
    expect(s).toMatchObject({
      grossSales: 15000,
      discounts: 500,
      returns: 1500,
      netSales: 13000,
      taxCollected: 1950, // liability — not in revenue
      cogs: 9700, // 6000 + 4500 − 600 − 300 + 100
      grossProfit: 3300,
      grossMarginBps: 2538,
      inventoryLosses: 700, // 400 expired + 300 damaged return
      lossesByReason: { expired: 400, return_damaged: 300 },
      operatingExpenses: 5000,
      netProfit: -2400,
      transactions: 2,
      avgBasket: 6500,
    });
  });
  test("lossesInCogs moves shrinkage into COGS but leaves net profit unchanged", () => {
    const s = incomeStatement(facts, nov, { lossesInCogs: true });
    expect(s).toMatchObject({ cogs: 10400, grossProfit: 2600, inventoryLosses: 0, netProfit: -2400 });
  });
  test("branch filter", () => {
    expect(incomeStatement(facts, nov, { branchId: "b1" })).toMatchObject({ netSales: 8500, cogs: 5500, operatingExpenses: 2000 });
  });
  test("comparison with previous period", () => {
    const prevRange = previousPeriod(nov, "month");
    expect(prevRange).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    const d = compare(incomeStatement(facts, nov), incomeStatement(facts, prevRange));
    expect(d.netSales).toEqual({ current: 13000, previous: 4000, change: 9000, changeBps: 22500 });
  });
  test("previous period modes", () => {
    expect(previousPeriod({ from: "2026-11-23", to: "2026-11-29" })).toEqual({ from: "2026-11-16", to: "2026-11-22" });
    expect(previousPeriod({ from: "2026-03-01", to: "2026-03-31" }, "month")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(previousPeriod({ from: "2026-11-01", to: "2026-11-30" }, "year")).toEqual({ from: "2025-11-01", to: "2025-11-30" });
  });
});

describe("profitability breakdowns", () => {
  test("by product: best seller ≠ best earner", () => {
    const rows = profitBy(facts, "product", nov);
    const p1 = rows.find((r) => r.key === "p1")!;
    const p2 = rows.find((r) => r.key === "p2")!;
    expect(p1).toMatchObject({ qty: Q(4), netSales: 8500, cogs: 5500, grossProfit: 3000, rankByProfit: 1, rankByQty: 2 });
    expect(p2).toMatchObject({ qty: Q(9), netSales: 4500, cogs: 4200, grossProfit: 300, losses: 700, rankByProfit: 2, rankByQty: 1 });
    expect(rows.reduce((a, r) => a + r.grossProfit, 0)).toBe(incomeStatement(facts, nov).grossProfit);
  });
  test("by cashier ignores non-attributable losses", () => {
    const rows = profitBy(facts, "cashier", nov);
    expect(rows.map((r) => r.key).sort()).toEqual(["c1", "c2"]);
  });
  test("shared HQ expenses allocated by net sales, exact sum", () => {
    const a = allocateSharedExpenses(facts, nov, ["b1", "b2"]);
    expect(a).toEqual({ b1: { direct: 2000, shared: 1962 }, b2: { direct: 0, shared: 1038 } });
  });
});

// ---------------------------------------------------------------------------

describe("offline outbox", () => {
  test("queues while offline, syncs in order, idempotent on the server", async () => {
    const server = new IdempotentApplier((op: OutboxOp) => (op.payload as { n: number }).n);
    let online = false;
    const received: number[] = [];
    const transport = {
      async push(op: OutboxOp): Promise<PushResult> {
        if (!online) return { status: "retry", error: "offline" };
        const r = server.apply("t1", op);
        if (r.status === "applied") received.push(r.result);
        return r.status === "applied" ? { status: "applied" } : { status: "duplicate" };
      },
    };
    const box = new Outbox(new MemoryOutboxStore(), transport, "till-1", { random: () => 0 });
    await box.enqueue("sale.completed", { n: 1 }, 1000);
    await box.enqueue("sale.completed", { n: 2 }, 1001);
    expect(await box.flush(2000)).toEqual({ sent: 0, failed: 1 });
    expect(await box.pending()).toBe(2);
    online = true;
    expect(await box.flush(2100)).toEqual({ sent: 0, failed: 0 }); // still backing off
    expect(await box.flush(10_000)).toEqual({ sent: 2, failed: 0 });
    expect(received).toEqual([1, 2]);
    expect(await box.pending()).toBe(0);
  });
  test("rejected ops go to dead-letter", async () => {
    const box = new Outbox(new MemoryOutboxStore(), { push: async () => ({ status: "rejected", error: "bad payload" }) }, "till-1");
    await box.enqueue("sale.completed", {});
    await box.flush();
    expect(box.deadLetter).toHaveLength(1);
  });
});
