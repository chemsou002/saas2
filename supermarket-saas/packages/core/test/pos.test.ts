import { describe, expect, test } from "bun:test";
import {
  actorFromRole,
  allocate,
  BUILTIN_ROLES,
  buildWeighted,
  Cart,
  ExpiredProductError,
  isValidGs1,
  parseScan,
  PermissionError,
  type ProductSnapshot,
  ScanDetector,
  settle,
  splitInclusive,
  type WeightedTemplate,
} from "../src";

const role = (k: string) => BUILTIN_ROLES.find((r) => r.key === k)!;
const cashier = actorFromRole("u-cashier", role("cashier"));
const manager = actorFromRole("u-manager", role("branch_manager"));

const milk: ProductSnapshot = { id: "milk", name: "حليب 1L", categoryId: "dairy", unitPrice: 1150, taxRateBps: 1500, soldByWeight: false };
const cheese: ProductSnapshot = { id: "cheese", name: "جبن أبيض", categoryId: "dairy", unitPrice: 3000, taxRateBps: 1500, soldByWeight: true };
const scaleWeight: WeightedTemplate = { id: "w", pattern: "22IIIIIWWWWWC" };
const scalePrice: WeightedTemplate = { id: "p", pattern: "23IIIIIPPPPPC" };

describe("money", () => {
  test("allocate sums exactly", () => {
    expect(allocate(100, [2300, 3750])).toEqual([38, 62]);
    expect(allocate(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(allocate(-7, [1, 1])).toEqual([-4, -3]);
  });
  test("inclusive tax split", () => {
    expect(splitInclusive(2300, 1500)).toEqual({ net: 2000, tax: 300 });
  });
});

describe("barcode", () => {
  test("GS1 check digits", () => {
    expect(isValidGs1("4006381333931")).toBe(true); // EAN-13
    expect(isValidGs1("4006381333932")).toBe(false);
    expect(isValidGs1("036000291452")).toBe(true); // UPC-A
    expect(isValidGs1("96385074")).toBe(true); // EAN-8
  });
  test("UPC-A normalizes to EAN-13", () => {
    expect(parseScan("036000291452")).toMatchObject({ kind: "standard", code: "0036000291452" });
  });
  test("bad checksum is rejected, not guessed", () => {
    expect(parseScan("4006381333932")).toMatchObject({ kind: "invalid", reason: "checksum" });
  });
  test("Code128 / QR payloads pass through", () => {
    expect(parseScan("SKU-ABC-001")).toMatchObject({ kind: "standard", symbology: "OTHER" });
  });
  test("weighted barcode: weight embedded", () => {
    const code = buildWeighted(scaleWeight, { item: "01234", value: 1250 });
    expect(code).toHaveLength(13);
    expect(isValidGs1(code)).toBe(true);
    expect(parseScan(code, [scaleWeight, scalePrice])).toEqual({ kind: "weighted", code, templateId: "w", itemCode: "01234", qty: 1250 });
  });
  test("weighted barcode: price embedded", () => {
    const code = buildWeighted(scalePrice, { item: "01234", value: 1875 });
    expect(parseScan(code, [scaleWeight, scalePrice])).toMatchObject({ kind: "weighted", templateId: "p", price: 1875 });
  });
});

describe("HID scanner detector", () => {
  test("fast burst + Enter = scan", () => {
    const d = new ScanDetector();
    let t = 1000;
    for (const ch of "4006381333931") expect(d.feed(ch, (t += 5)).type).toBe("swallow");
    expect(d.feed("Enter", (t += 5))).toEqual({ type: "scan", code: "4006381333931" });
  });
  test("human typing passes through", () => {
    const d = new ScanDetector();
    const out = [d.feed("1", 0), d.feed("2", 150), d.feed("Enter", 300)];
    expect(out.some((e) => e.type === "scan")).toBe(false);
    expect(out.filter((e) => e.type === "pass").map((e) => (e as { replay: string }).replay).join("")).toBe("12");
  });
  test("idle flush returns a single typed char", () => {
    const d = new ScanDetector();
    d.feed("7", 0);
    expect(d.flushIfIdle(100)).toEqual({ type: "pass", replay: "7" });
  });
});

describe("cart", () => {
  const settings = { pricesIncludeTax: true };

  test("repeat scans merge; tax-inclusive split", () => {
    const c = new Cart(settings, cashier);
    c.addScan(milk);
    c.addScan(milk);
    expect(c.lines).toHaveLength(1);
    const t = c.totals();
    expect(t.total).toBe(2300);
    expect(t.netExTax).toBe(2000);
    expect(t.tax).toBe(300);
  });

  test("scale barcodes: weight and price variants, never merged", () => {
    const c = new Cart(settings, cashier);
    c.addScan(cheese, parseScan(buildWeighted(scaleWeight, { item: "1", value: 1250 }), [scaleWeight]));
    c.addScan(cheese, parseScan(buildWeighted(scalePrice, { item: "1", value: 1875 }), [scalePrice]));
    expect(c.lines).toHaveLength(2);
    expect(c.lines[1]!.qty).toBe(625); // 18.75 / 30.00 per kg = 0.625 kg
    expect(c.totals().lines.map((l) => l.gross)).toEqual([3750, 1875]);
  });

  test("invoice discount reconciles to the fils across lines", () => {
    const c = new Cart(settings, manager);
    c.addScan(milk);
    c.addScan(milk);
    c.addScan(cheese, parseScan(buildWeighted(scaleWeight, { item: "1", value: 1250 }), [scaleWeight]));
    c.setInvoiceDiscount(100);
    const t = c.totals();
    expect(t.lines.map((l) => l.discount)).toEqual([38, 62]);
    expect(t.total).toBe(6050 - 100);
    expect(t.netExTax + t.tax).toBe(t.total);
    expect(t.grossExTax - t.discountExTax).toBe(t.netExTax);
  });

  test("cashier discount cap & manager override", () => {
    const c = new Cart(settings, cashier);
    const l = c.addScan(milk);
    c.addScan(milk);
    expect(() => c.setLineDiscount(l.lineId, 200)).toThrow(PermissionError); // 8.7% > 5%
    c.setLineDiscount(l.lineId, 100); // 4.3% ok
    c.setLineDiscount(l.lineId, 200, manager); // approved by manager
    expect(c.totals().total).toBe(2100);
  });

  test("cashier cannot void a line or override price", () => {
    const c = new Cart(settings, cashier);
    const l = c.addScan(milk);
    expect(() => c.removeLine(l.lineId)).toThrow(PermissionError);
    expect(() => c.overridePrice(l.lineId, 900)).toThrow(PermissionError);
    c.overridePrice(l.lineId, 900, manager);
    expect(c.lines[0]!.priceOverriddenBy).toBe("u-manager");
  });

  test("expired product blocks the scan", () => {
    const c = new Cart(settings, cashier);
    expect(() => c.addScan({ ...milk, expired: true })).toThrow(ExpiredProductError);
  });

  test("park and resume", () => {
    const c = new Cart(settings, cashier);
    c.addScan(milk);
    const parked = c.park("customer forgot wallet");
    expect(c.lines).toHaveLength(0);
    const r = Cart.resume(JSON.parse(JSON.stringify(parked)), settings, cashier);
    expect(r.totals().total).toBe(1150);
  });

  test("tax-exclusive pricing", () => {
    const c = new Cart({ pricesIncludeTax: false }, cashier);
    c.addScan({ ...milk, unitPrice: 1000 });
    expect(c.totals()).toMatchObject({ netExTax: 1000, tax: 150, total: 1150 });
  });
});

describe("payments", () => {
  test("split card + cash with change", () => {
    const s = settle(5950, [{ type: "card", amount: 3000 }, { type: "cash", amount: 5000 }], { actor: cashier });
    expect(s.change).toBe(2050);
  });
  test("cash rounding to 0.05", () => {
    const s = settle(5953, [{ type: "cash", amount: 6000 }], { actor: cashier, cashIncrement: 5 });
    expect(s).toMatchObject({ rounding: 2, paid: 5955, change: 45 });
  });
  test("card cannot exceed due", () => {
    expect(() => settle(1000, [{ type: "card", amount: 1500 }], { actor: cashier })).toThrow();
  });
  test("credit sale needs permission, customer and limit", () => {
    const customer = { customerId: "c1", balance: 9000, limit: 10000 };
    expect(() => settle(500, [{ type: "credit", amount: 500 }], { actor: cashier, customer })).toThrow(PermissionError);
    expect(settle(500, [{ type: "credit", amount: 500 }], { actor: manager, customer }).creditUsed).toBe(500);
    expect(() => settle(1500, [{ type: "credit", amount: 1500 }], { actor: manager, customer })).toThrow(/limit/);
  });
});
