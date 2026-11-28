/**
 * End-to-end walk-through: receive stock → scan & sell → cost the sale → profit report.
 * Run:  bun examples/demo.ts
 */
import {
  actorFromRole,
  BUILTIN_ROLES,
  buildWeighted,
  Cart,
  type Fact,
  formatMinor,
  incomeStatement,
  parseScan,
  type ProductSnapshot,
  profitBy,
  settle,
  StockLedger,
  type WeightedTemplate,
} from "../src";

const fmt = (n: number) => formatMinor(n, 2, "en-US");
const pct = (bps: number) => (bps / 100).toFixed(2) + "%";
const cashier = actorFromRole("cashier-1", BUILTIN_ROLES.find((r) => r.key === "cashier")!);
const scale: WeightedTemplate = { id: "scale", pattern: "22IIIIIWWWWWC" };

const catalog: Record<string, ProductSnapshot> = {
  "6281000000014": { id: "milk", name: "Milk 1L", categoryId: "dairy", unitPrice: 650, taxRateBps: 1500, soldByWeight: false },
  "6281000000021": { id: "bread", name: "Bread", categoryId: "bakery", unitPrice: 200, taxRateBps: 1500, soldByWeight: false },
  "PLU:00042": { id: "cheese", name: "White cheese /kg", categoryId: "dairy", unitPrice: 4200, taxRateBps: 1500, soldByWeight: true },
};
const lookup = (code: string) => {
  const s = parseScan(code, [scale]);
  if (s.kind === "invalid") throw new Error("invalid barcode");
  const key = s.kind === "weighted" ? `PLU:${s.itemCode}` : s.code;
  const p = catalog[key];
  if (!p) throw new Error(`not found: ${key}`);
  return { p, s };
};

// 1) receive stock (cost per unit, ex-VAT)
const ledger = new StockLedger({ method: "FIFO", pickOrder: "FEFO" });
ledger.receive({ productId: "milk", qty: 48_000, unitCost: 480, at: "2026-11-01T07:00:00Z", expiry: "2026-11-09" });
ledger.receive({ productId: "bread", qty: 20_000, unitCost: 170, at: "2026-11-01T07:00:00Z", expiry: "2026-11-03" });
ledger.receive({ productId: "cheese", qty: 10_000, unitCost: 2900, at: "2026-11-01T07:00:00Z", expiry: "2026-11-20" });

// 2) a few baskets
const facts: Fact[] = [];
const baskets = [
  ["6281000000014", "6281000000014", "6281000000021", buildWeighted(scale, { item: "42", value: 780 })],
  ["6281000000021", "6281000000021", "6281000000021", "6281000000014"],
  [buildWeighted(scale, { item: "42", value: 1250 }), "6281000000014"],
];
baskets.forEach((codes, i) => {
  const cart = new Cart({ pricesIncludeTax: true }, cashier);
  for (const c of codes) {
    const { p, s } = lookup(c);
    cart.addScan(p, s);
  }
  const t = cart.totals();
  const pay = settle(t.total, [{ type: "cash", amount: Math.ceil(t.total / 1000) * 1000 }], { actor: cashier, cashIncrement: 5 });
  console.log(`sale #${i + 1}: ${t.itemsCount} lines, total ${fmt(t.total)} (VAT ${fmt(t.tax)}), change ${fmt(pay.change)}`);
  for (const l of t.lines) {
    const { cost } = ledger.issue(l.productId, l.qty);
    facts.push({
      kind: "sale",
      at: `2026-11-02T1${i}:00:00Z`,
      saleId: `S${i + 1}`,
      branchId: "main",
      cashierId: cashier.userId,
      productId: l.productId,
      categoryId: l.categoryId,
      qty: l.qty,
      grossExTax: l.grossExTax,
      discountExTax: l.discountExTax,
      netExTax: l.netExTax,
      tax: l.tax,
      cogs: cost,
    });
  }
});

// 3) bread expired at end of day 3 → write-off
const leftover = ledger.onHand("bread");
facts.push({ kind: "loss", at: "2026-11-03T22:00:00Z", branchId: "main", productId: "bread", categoryId: "bakery", qty: leftover, reason: "expired", cost: ledger.issue("bread", leftover).cost });
facts.push({ kind: "expense", at: "2026-11-02T00:00:00Z", branchId: "main", category: "electricity", amount: 1500 });

// 4) report
const s = incomeStatement(facts, { from: "2026-11-01", to: "2026-11-30" });
console.log("\n— Income statement, Nov 2026 —");
for (const [label, v] of [
  ["Gross sales", s.grossSales],
  ["− Discounts", s.discounts],
  ["− Returns", s.returns],
  ["= Net sales", s.netSales],
  ["− COGS", s.cogs],
  ["= Gross profit", s.grossProfit],
  ["− Inventory losses", s.inventoryLosses],
  ["− Operating expenses", s.operatingExpenses],
  ["= NET PROFIT", s.netProfit],
] as const)
  console.log(label.padEnd(24), fmt(v).padStart(10));
console.log(`gross margin ${pct(s.grossMarginBps)}, net margin ${pct(s.netMarginBps)}, VAT collected (liability) ${fmt(s.taxCollected)}`);

console.log("\n— Profit by product —");
for (const r of profitBy(facts, "product", { from: "2026-11-01", to: "2026-11-30" }))
  console.log(
    r.key.padEnd(8),
    `qty ${(r.qty / 1000).toFixed(3).padStart(7)}`,
    `net ${fmt(r.netSales).padStart(7)}`,
    `GP ${fmt(r.grossProfit).padStart(7)}`,
    `margin ${pct(r.marginBps).padStart(7)}`,
    `losses ${fmt(r.losses).padStart(7)}`,
    `#qty ${r.rankByQty} #profit ${r.rankByProfit}`,
  );
