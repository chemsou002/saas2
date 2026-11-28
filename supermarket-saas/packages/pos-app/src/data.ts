/**
 * Demo data + the local "world": an event log replayed through @market/core.
 *
 * - Seed history (≈70 days, 2 branches) is generated deterministically from today's date,
 *   so the dashboard always has realistic data and nothing large is stored.
 * - User actions (sales, returns, receipts, write-offs, expenses) are appended as events
 *   and persisted in localStorage. Changing the cost method simply replays everything.
 */
import {
  actorFromRole,
  BUILTIN_ROLES,
  Cart,
  type CostMethod,
  type Fact,
  gs1CheckDigit,
  type LineTotals,
  type LossReason,
  type ProductSnapshot,
  StockLedger,
  type Tender,
  type WeightedTemplate,
} from "@market/core";

export type L10n = { ar: string; en: string };

export interface Category {
  id: string;
  name: L10n;
}
export interface Product {
  id: string;
  name: L10n;
  barcode?: string;
  plu?: string;
  categoryId: string;
  unitPrice: number; // tax-inclusive shelf price (minor units) per piece / per kg
  cost: number; // typical supplier cost ex-VAT per unit
  taxRateBps: number;
  soldByWeight: boolean;
  reorderPoint: number; // milli
  shelfLifeDays: number;
  demand: number; // avg daily units per branch (kg for weighed)
}

export const CATEGORIES: Category[] = [
  { id: "dairy", name: { ar: "ألبان", en: "Dairy" } },
  { id: "bakery", name: { ar: "مخبوزات", en: "Bakery" } },
  { id: "produce", name: { ar: "خضار وفواكه", en: "Produce" } },
  { id: "deli", name: { ar: "لحوم وأجبان", en: "Deli & meat" } },
  { id: "beverages", name: { ar: "مشروبات", en: "Beverages" } },
  { id: "pantry", name: { ar: "مواد غذائية", en: "Pantry" } },
  { id: "snacks", name: { ar: "حلويات وسناكس", en: "Snacks" } },
  { id: "household", name: { ar: "منظفات ومنزلية", en: "Household" } },
];

const ean = (n: number) => {
  const body = "628100" + String(n).padStart(6, "0");
  return body + gs1CheckDigit(body);
};

type P = [string, string, string, string, number, number, number, number, string?];
// id, ar, en, category, price, cost, demand, shelfLife, plu
const RAW: P[] = [
  ["milk", "حليب كامل الدسم 1ل", "Full cream milk 1L", "dairy", 650, 480, 26, 7],
  ["yogurt", "لبن زبادي 170غ", "Yogurt 170g", "dairy", 150, 104, 30, 14],
  ["labneh", "لبنة 500غ", "Labneh 500g", "dairy", 1200, 890, 0, 20],
  ["cheddar", "جبنة شيدر شرائح 200غ", "Cheddar slices 200g", "dairy", 1475, 1060, 6, 60],
  ["samouli", "خبز صامولي 6 حبات", "Samouli bread ×6", "bakery", 200, 170, 40, 2],
  ["toast", "خبز توست أبيض", "White toast bread", "bakery", 550, 390, 15, 5],
  ["croissant", "كرواسون بالزبدة", "Butter croissant", "bakery", 300, 160, 12, 2],
  ["tomato", "طماطم", "Tomatoes", "produce", 700, 420, 12, 6, "00011"],
  ["banana", "موز", "Bananas", "produce", 650, 440, 10, 5, "00012"],
  ["potato", "بطاطس", "Potatoes", "produce", 450, 260, 9, 14, "00013"],
  ["whitecheese", "جبن أبيض", "White cheese", "deli", 4200, 2900, 3, 15, "00042"],
  ["mince", "لحم بقري مفروم", "Minced beef", "deli", 4900, 3800, 4, 4, "00051"],
  ["water", "مياه معدنية 330مل × 40", "Water 330ml ×40", "beverages", 1800, 1350, 10, 365],
  ["oj", "عصير برتقال طازج 1ل", "Fresh orange juice 1L", "beverages", 725, 510, 14, 30],
  ["cola", "مشروب غازي 330مل", "Soft drink 330ml", "beverages", 250, 155, 35, 180],
  ["rice", "أرز بسمتي 5كغ", "Basmati rice 5kg", "pantry", 4200, 3350, 5, 540],
  ["sugar", "سكر أبيض 2كغ", "White sugar 2kg", "pantry", 975, 810, 8, 720],
  ["oil", "زيت دوار الشمس 1.5ل", "Sunflower oil 1.5L", "pantry", 1650, 1280, 6, 365],
  ["pasta", "معكرونة 400غ", "Pasta 400g", "pantry", 325, 210, 12, 540],
  ["dates", "تمر سكري 1كغ", "Sukkari dates 1kg", "pantry", 2800, 1750, 4, 180],
  ["choco", "شوكولاتة بالحليب 100غ", "Milk chocolate 100g", "snacks", 450, 270, 15, 270],
  ["chips", "رقائق بطاطس 160غ", "Potato chips 160g", "snacks", 600, 380, 14, 240],
  ["dish", "سائل غسيل صحون 1ل", "Dish soap 1L", "household", 895, 560, 5, 1000],
  ["tissue", "مناديل ورقية × 5", "Tissues ×5", "household", 1350, 920, 6, 1000],
];

export const PRODUCTS: Product[] = RAW.map(([id, ar, en, categoryId, unitPrice, cost, demand, shelf, plu], i) => ({
  id,
  name: { ar, en },
  ...(plu ? { plu } : { barcode: ean(i + 1) }),
  categoryId,
  unitPrice,
  cost,
  taxRateBps: 1500,
  soldByWeight: !!plu,
  reorderPoint: Math.max(5, Math.round(demand * 2)) * 1000,
  shelfLifeDays: shelf,
  demand,
}));
export const productById = new Map(PRODUCTS.map((p) => [p.id, p]));

export const TEMPLATES: WeightedTemplate[] = [
  { id: "weight", pattern: "22IIIIIWWWWWC" },
  { id: "price", pattern: "23IIIIIPPPPPC" },
];

export const BRANCHES = [
  { id: "b1", code: "RYD1", name: { ar: "الفرع الرئيسي — العليا", en: "Main — Olaya" } },
  { id: "b2", code: "RYD2", name: { ar: "فرع الحمراء", en: "Al Hamra branch" } },
];

export interface User {
  id: string;
  name: L10n;
  role: string;
  pin: string;
  branchId: string;
}
export const USERS: User[] = [
  { id: "u-owner", name: { ar: "أحمد (المالك)", en: "Ahmed (Owner)" }, role: "owner", pin: "9999", branchId: "b1" },
  { id: "u-mgr", name: { ar: "خالد (مدير فرع)", en: "Khalid (Manager)" }, role: "branch_manager", pin: "1234", branchId: "b1" },
  { id: "u-acc", name: { ar: "منى (محاسبة)", en: "Mona (Accountant)" }, role: "accountant", pin: "5555", branchId: "b1" },
  { id: "u-sara", name: { ar: "سارة (كاشير)", en: "Sara (Cashier)" }, role: "cashier", pin: "0000", branchId: "b1" },
  { id: "u-omar", name: { ar: "عمر (كاشير)", en: "Omar (Cashier)" }, role: "cashier", pin: "1111", branchId: "b1" },
  { id: "u-lina", name: { ar: "لينا (كاشير)", en: "Lina (Cashier)" }, role: "cashier", pin: "2222", branchId: "b2" },
  { id: "u-yusuf", name: { ar: "يوسف (مسؤول مخزون)", en: "Yusuf (Inventory)" }, role: "inventory_clerk", pin: "3333", branchId: "b1" },
];
export const userById = new Map(USERS.map((u) => [u.id, u]));
export const roleOf = (key: string) => BUILTIN_ROLES.find((r) => r.key === key)!;
export const actorOf = (u: User) => actorFromRole(u.id, roleOf(u.role));

export interface Customer {
  id: string;
  name: string;
  phone: string;
  limit: number;
  opening: number;
}
export const CUSTOMERS: Customer[] = [
  { id: "c1", name: "مطعم الريف", phone: "0551234567", limit: 500000, opening: 125000 },
  { id: "c2", name: "أبو فهد", phone: "0509876543", limit: 100000, opening: 42000 },
  { id: "c3", name: "مقهى نقطة", phone: "0533332211", limit: 200000, opening: 0 },
];

export const EXPENSE_CATEGORIES: { key: string; name: L10n }[] = [
  { key: "rent", name: { ar: "إيجار", en: "Rent" } },
  { key: "salaries", name: { ar: "رواتب", en: "Salaries" } },
  { key: "utilities", name: { ar: "كهرباء ومياه", en: "Utilities" } },
  { key: "maintenance", name: { ar: "صيانة", en: "Maintenance" } },
  { key: "marketing", name: { ar: "تسويق", en: "Marketing" } },
  { key: "other", name: { ar: "أخرى", en: "Other" } },
];

// ---------------------------------------------------------------------------
// events

export interface SaleLine extends LineTotals {
  name: L10n;
  unitPrice: number;
  scannedCode?: string;
}
export type AppEvent =
  | { t: "receive"; at: string; branchId: string; productId: string; qty: number; unitCost: number; expiry?: string; batchNo?: string }
  | {
      t: "sale";
      at: string;
      saleId: string;
      receiptNo: string;
      branchId: string;
      cashierId: string;
      customerId?: string;
      lines: SaleLine[];
      tenders: Tender[];
      total: number;
      tax: number;
      netExTax: number;
      rounding: number;
      change: number;
      creditUsed: number;
      offline?: boolean;
    }
  | {
      t: "return";
      at: string;
      returnId: string;
      saleId: string;
      branchId: string;
      cashierId: string;
      lines: { lineId: string; qty: number; restocked: boolean }[];
    }
  | { t: "loss"; at: string; branchId: string; productId: string; qty: number; reason: LossReason; batchId?: string }
  | { t: "sweep"; at: string; branchId: string; categories: string[] }
  | { t: "expense"; at: string; branchId: string | null; category: string; amount: number; note?: string };

// ---------------------------------------------------------------------------
// date helpers (local calendar)

export const isoDay = (d: Date) => {
  const y = d.getFullYear(),
    m = String(d.getMonth() + 1).padStart(2, "0"),
    dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
};
export const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return isoDay(new Date(y!, m! - 1, d! + n));
};
/** local datetime string (no timezone) — keeps day bucketing in the store's local calendar */
export const at = (day: string, h: number, min = 0) => `${day}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00`;
export const nowLocal = () => {
  const d = new Date();
  return at(isoDay(d), d.getHours(), d.getMinutes()).slice(0, 16) + ":" + String(d.getSeconds()).padStart(2, "0");
};

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function snapshotOf(p: Product, extra: Partial<ProductSnapshot> = {}): ProductSnapshot {
  return { id: p.id, name: p.name.ar, categoryId: p.categoryId, unitPrice: p.unitPrice, taxRateBps: p.taxRateBps, soldByWeight: p.soldByWeight, ...extra };
}

export const HISTORY_DAYS = 100;

export function generateHistory(today: string): AppEvent[] {
  const rnd = mulberry32(20261128);
  const ev: AppEvent[] = [];
  const mgr = actorOf(userById.get("u-mgr")!);
  const cashiers: Record<string, string[]> = { b1: ["u-sara", "u-omar"], b2: ["u-lina"] };
  const branchFactor: Record<string, number> = { b1: 1, b2: 0.6 };
  const weights = PRODUCTS.map((p) => p.demand);
  const wSum = weights.reduce((a, b) => a + b, 0);
  const pick = () => {
    let r = rnd() * wSum;
    for (let i = 0; i < PRODUCTS.length; i++) if ((r -= weights[i]!) <= 0) return PRODUCTS[i]!;
    return PRODUCTS[0]!;
  };
  const seq: Record<string, number> = { b1: 0, b2: 0 };
  const nowH = new Date().getHours();

  for (let d = -HISTORY_DAYS; d <= 0; d++) {
    const day = addDays(today, d);
    const dow = new Date(day + "T12:00:00").getDay(); // 4 = Thu, 5 = Fri
    const dom = Number(day.slice(8));

    // expenses
    if (dom === 1) {
      ev.push({ t: "expense", at: at(day, 9), branchId: "b1", category: "rent", amount: 500000 });
      ev.push({ t: "expense", at: at(day, 9), branchId: "b2", category: "rent", amount: 300000 });
      ev.push({ t: "expense", at: at(day, 9), branchId: null, category: "salaries", amount: 1400000 });
    }
    if (dom === 5) {
      ev.push({ t: "expense", at: at(day, 10), branchId: "b1", category: "utilities", amount: 150000 + Math.round(rnd() * 30000) });
      ev.push({ t: "expense", at: at(day, 10), branchId: "b2", category: "utilities", amount: 95000 + Math.round(rnd() * 20000) });
    }
    if (dom === 18) ev.push({ t: "expense", at: at(day, 11), branchId: "b1", category: "maintenance", amount: 35000 + Math.round(rnd() * 40000) });
    if (dom === 12) ev.push({ t: "expense", at: at(day, 11), branchId: null, category: "marketing", amount: 80000 });

    for (const b of BRANCHES) {
      const f = branchFactor[b.id]!;
      // receipts
      for (const p of PRODUCTS) {
        if (p.demand === 0) continue;
        const every = Math.min(7, Math.max(1, p.shelfLifeDays));
        if ((d + HISTORY_DAYS) % every !== 0) continue;
        if (p.id === "water" && d > -16) continue; // supplier late → low stock alert
        const over = p.categoryId === "bakery" ? 1.15 : 1.1;
        // expected daily units = baskets × avg lines × pick share × avg qty per line
        const perDay = 125 * 1.09 * f * 3 * (p.demand / wSum) * (p.soldByWeight ? 1.15 : 1.4);
        const qtyUnits = perDay * every * over;
        const qty = p.soldByWeight ? Math.round(qtyUnits * 1000) : Math.ceil(qtyUnits) * 1000;
        const unitCost = Math.round(p.cost * (0.96 + rnd() * 0.08) * 100) / 100;
        ev.push({ t: "receive", at: at(day, 6, 30), branchId: b.id, productId: p.id, qty, unitCost, expiry: addDays(day, p.shelfLifeDays), batchNo: `PO${day.replaceAll("-", "").slice(2)}` });
      }
      // labneh: an expired batch is still on the shelf (demo of expiry block), plus a fresh one
      if (d === -25) ev.push({ t: "receive", at: at(day, 6, 30), branchId: b.id, productId: "labneh", qty: 6000, unitCost: 890, expiry: addDays(today, -1), batchNo: "PO-LB1" });
      if (d === -3) ev.push({ t: "receive", at: at(day, 6, 30), branchId: b.id, productId: "labneh", qty: 10000, unitCost: 905, expiry: addDays(today, 17), batchNo: "PO-LB2" });

      // sales
      const boost = dow === 4 || dow === 5 ? 1.3 : 1;
      let baskets = Math.round((110 + rnd() * 30) * f * boost);
      const lastHour = d === 0 ? Math.max(8, nowH) : 23;
      if (d === 0) baskets = Math.round((baskets * Math.max(0, lastHour - 8)) / 15);
      const times = Array.from({ length: baskets }, () => 8 * 60 + Math.floor(rnd() * (lastHour - 8) * 60)).sort((a, z) => a - z);
      for (const tmin of times) {
        const cart = new Cart({ pricesIncludeTax: true }, mgr);
        const lines = 1 + Math.floor(rnd() * 5);
        for (let i = 0; i < lines; i++) {
          const p = pick();
          if (p.soldByWeight) {
            const qty = Math.round((300 + rnd() * 1700) / 5) * 5;
            cart.addScan(snapshotOf(p), { kind: "weighted", code: "", templateId: "weight", itemCode: p.plu!, qty });
          } else {
            const n = 1 + (rnd() < 0.3 ? 1 : 0) + (rnd() < 0.1 ? 1 : 0);
            for (let k = 0; k < n; k++) cart.addScan(snapshotOf(p));
          }
        }
        if (rnd() < 0.05) {
          const t0 = cart.totals().total;
          cart.setInvoiceDiscount(Math.round(t0 * (0.01 + rnd() * 0.04)));
        }
        const t = cart.totals();
        const nameOf = new Map(cart.lines.map((l) => [l.lineId, l]));
        const r = rnd();
        const tender: Tender["type"] = r < 0.45 ? "cash" : r < 0.85 ? "card" : "wallet";
        seq[b.id]!++;
        const time = at(day, Math.floor(tmin / 60), tmin % 60);
        ev.push({
          t: "sale",
          at: time,
          saleId: `${b.id}-h${seq[b.id]}`,
          receiptNo: `${b.code}-T01-${String(seq[b.id]).padStart(6, "0")}`,
          branchId: b.id,
          cashierId: cashiers[b.id]![Math.floor(rnd() * cashiers[b.id]!.length)]!,
          lines: t.lines.map((l) => ({ ...l, name: productById.get(l.productId)!.name, unitPrice: nameOf.get(l.lineId)!.unitPrice })),
          tenders: [{ type: tender, amount: t.total }],
          total: t.total,
          tax: t.tax,
          netExTax: t.netExTax,
          rounding: 0,
          change: 0,
          creditUsed: 0,
        });
      }
      // occasional returns
      if (d < 0 && rnd() < 0.35) {
        const last = [...ev].reverse().find((e) => e.t === "sale" && e.branchId === b.id);
        if (last && last.t === "sale") {
          const line = last.lines[0]!;
          ev.push({ t: "return", at: at(day, 23, 15), returnId: `r-${last.saleId}`, saleId: last.saleId, branchId: b.id, cashierId: last.cashierId, lines: [{ lineId: line.lineId, qty: line.qty, restocked: rnd() < 0.6 }] });
        }
      }
      // end-of-day: fresh team removes expired perishables
      if (d < 0) ev.push({ t: "sweep", at: at(day, 23, 30), branchId: b.id, categories: ["bakery", "produce", "dairy", "deli"] });
      // weekly damaged item
      if (dow === 6 && d < 0) {
        const p = PRODUCTS[Math.floor(rnd() * PRODUCTS.length)]!;
        if (p.demand > 0) ev.push({ t: "loss", at: at(day, 21), branchId: b.id, productId: p.id, qty: p.soldByWeight ? 500 : 1000 * (1 + Math.floor(rnd() * 3)), reason: rnd() < 0.7 ? "damaged" : "theft" });
      }
    }
  }
  return ev;
}

// ---------------------------------------------------------------------------
// the world: replayed state

export interface SaleRecord {
  event: Extract<AppEvent, { t: "sale" }>;
  lineCogs: Map<string, number>;
  returned: Map<string, number>; // lineId → qty returned
}

export class World {
  ledgers = new Map<string, StockLedger>();
  facts: Fact[] = [];
  sales = new Map<string, SaleRecord>();
  salesByReceipt = new Map<string, string>();
  customerBalance = new Map<string, number>(CUSTOMERS.map((c) => [c.id, c.opening]));
  lastCost = new Map<string, number>(); // productId → last unit cost
  flags: { at: string; receiptNo: string; productId: string; shortfall: number }[] = [];
  version = 0;

  constructor(public readonly method: CostMethod) {
    for (const b of BRANCHES) this.ledgers.set(b.id, new StockLedger({ method, pickOrder: "FEFO" }));
  }

  ledger(branchId: string) {
    return this.ledgers.get(branchId)!;
  }

  apply(e: AppEvent): void {
    const L = this.ledgers.get(e.branchId ?? "b1")!;
    switch (e.t) {
      case "receive": {
        const before = L.adjustments.length;
        L.receive({ productId: e.productId, qty: e.qty, unitCost: e.unitCost, at: e.at, ...(e.expiry ? { expiry: e.expiry } : {}), ...(e.batchNo ? { batchNo: e.batchNo } : {}) });
        this.lastCost.set(e.productId, e.unitCost);
        for (const a of L.adjustments.slice(before))
          this.facts.push({ kind: "cost_adjustment", at: e.at, branchId: e.branchId, productId: a.productId, categoryId: productById.get(a.productId)!.categoryId, amount: a.amount });
        break;
      }
      case "sale": {
        const lineCogs = new Map<string, number>();
        for (const l of e.lines) {
          const r = L.issue(l.productId, l.qty);
          lineCogs.set(l.lineId, r.cost);
          if (r.shortfallQty > 0) this.flags.push({ at: e.at, receiptNo: e.receiptNo, productId: l.productId, shortfall: r.shortfallQty });
          this.facts.push({ kind: "sale", at: e.at, saleId: e.saleId, branchId: e.branchId, cashierId: e.cashierId, productId: l.productId, categoryId: l.categoryId, qty: l.qty, grossExTax: l.grossExTax, discountExTax: l.discountExTax, netExTax: l.netExTax, tax: l.tax, cogs: r.cost });
        }
        this.sales.set(e.saleId, { event: e, lineCogs, returned: new Map() });
        this.salesByReceipt.set(e.receiptNo, e.saleId);
        if (e.customerId && e.creditUsed) this.customerBalance.set(e.customerId, (this.customerBalance.get(e.customerId) ?? 0) + e.creditUsed);
        break;
      }
      case "return": {
        const s = this.sales.get(e.saleId);
        if (!s) break;
        for (const rl of e.lines) {
          const line = s.event.lines.find((l) => l.lineId === rl.lineId);
          if (!line) continue;
          const ratio = rl.qty / line.qty;
          const cogs = Math.round((s.lineCogs.get(line.lineId) ?? 0) * ratio);
          const net = Math.round(line.netExTax * ratio);
          const tax = Math.round(line.tax * ratio);
          s.returned.set(line.lineId, (s.returned.get(line.lineId) ?? 0) + rl.qty);
          if (rl.restocked) L.returnToStock({ productId: line.productId, qty: rl.qty, cost: cogs, at: e.at });
          this.facts.push({ kind: "return", at: e.at, saleId: e.saleId, branchId: e.branchId, cashierId: e.cashierId, productId: line.productId, categoryId: line.categoryId, qty: rl.qty, netExTax: net, tax, cogs, restocked: rl.restocked });
        }
        break;
      }
      case "loss": {
        const p = productById.get(e.productId)!;
        const r = L.issue(e.productId, e.qty);
        this.facts.push({ kind: "loss", at: e.at, branchId: e.branchId, productId: e.productId, categoryId: p.categoryId, qty: e.qty, reason: e.reason, cost: r.cost });
        break;
      }
      case "sweep": {
        const day = e.at.slice(0, 10);
        for (const b of L.expiring(day, -1)) {
          const p = productById.get(b.productId)!;
          if (!e.categories.includes(p.categoryId)) continue;
          const r = L.issue(b.productId, b.qty);
          this.facts.push({ kind: "loss", at: e.at, branchId: e.branchId, productId: b.productId, categoryId: p.categoryId, qty: b.qty, reason: "expired", cost: r.cost });
        }
        break;
      }
      case "expense":
        this.facts.push({ kind: "expense", at: e.at, branchId: e.branchId, category: e.category, amount: e.amount });
        break;
    }
    this.version++;
  }

  /** expiry status of the batch the next sale would take (FEFO) */
  expiryState(branchId: string, productId: string, today: string, alertDays: number) {
    const first = this.ledger(branchId).batchesOf(productId)[0];
    if (!first?.expiry) return { state: "ok" as const };
    if (first.expiry < today) return { state: "expired" as const, batch: first };
    if (first.expiry <= addDays(today, alertDays)) return { state: "soon" as const, batch: first };
    return { state: "ok" as const, batch: first };
  }
}

export function buildWorld(method: CostMethod, events: AppEvent[]): World {
  const w = new World(method);
  // stable chronological order (user events interleave with history by timestamp)
  const sorted = events.map((e, i) => ({ e, i })).sort((a, b) => a.e.at.localeCompare(b.e.at) || a.i - b.i);
  for (const { e } of sorted) w.apply(e);
  return w;
}
