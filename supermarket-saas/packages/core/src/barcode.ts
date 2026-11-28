/**
 * Barcode parsing & validation.
 *
 * Supports:
 *  - EAN-13, EAN-8, UPC-A (GS1 mod-10 check digit)
 *  - Code 128 / QR: free-form payloads, looked up as-is (no check digit at this layer —
 *    the scanner hardware already validates Code 128's internal checksum)
 *  - Scale / weighted barcodes (in-store prefixes 20–29) via configurable templates.
 *
 * Weighted barcode templates are a string of the same length as the barcode, e.g.
 *     "22IIIIIWWWWWC"   →  prefix 22, 5-digit item code, 5-digit weight in grams, check digit
 *     "23IIIIIPPPPPC"   →  prefix 23, 5-digit item code, 5-digit price in minor units
 *     "2IIIIIIWWWWWC"   →  prefix 2, 6-digit item code (PLU), weight
 * Letters:  digits = literal prefix, I = item code (PLU), W = weight, P = price,
 *           Q = count (pieces), C = EAN check digit, X = ignored (e.g. price check digit).
 * Every scale brand (CAS, DIGI, Mettler Toledo, Bizerba…) can be expressed this way,
 * so a tenant configures the template in settings instead of us hard-coding vendors.
 */

import type { MilliQty, Minor } from "./money";

export type Symbology = "EAN13" | "EAN8" | "UPCA" | "OTHER";

export function gs1CheckDigit(body: string): number {
  // body = all digits except the check digit; weights 3,1,3,1… from the RIGHT
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48;
    sum += d * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidGs1(code: string): boolean {
  if (!/^\d+$/.test(code) || code.length < 8) return false;
  return gs1CheckDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

export function detectSymbology(code: string): Symbology {
  if (/^\d{13}$/.test(code)) return "EAN13";
  if (/^\d{12}$/.test(code)) return "UPCA";
  if (/^\d{8}$/.test(code)) return "EAN8";
  return "OTHER";
}

/** Canonical lookup key: UPC-A is stored as EAN-13 with a leading 0 so both scan to the same product. */
export function normalizeBarcode(raw: string): string {
  const code = raw.trim().replace(/[\r\n\t]/g, "");
  if (/^\d{12}$/.test(code)) return "0" + code;
  return code;
}

export interface WeightedTemplate {
  id: string;
  pattern: string; // see header comment
  /** Weight digits unit: grams by default (W=01250 → 1.250 kg). */
  weightUnitMilli?: number; // milli-units per weight digit unit; grams→kg = 1 (1 g = 1 milli-kg)
}

export type ScanResult =
  | { kind: "standard"; code: string; symbology: Symbology }
  | {
      kind: "weighted";
      code: string;
      templateId: string;
      itemCode: string;
      qty?: MilliQty; // when the barcode embeds weight / count
      price?: Minor; // when the barcode embeds the total price
    }
  | { kind: "invalid"; code: string; reason: "checksum" | "empty" };

function matchTemplate(code: string, t: WeightedTemplate): ScanResult | null {
  const p = t.pattern;
  if (p.length !== code.length) return null;
  let item = "",
    weight = "",
    price = "",
    count = "";
  for (let i = 0; i < p.length; i++) {
    const ch = p[i]!;
    const c = code[i]!;
    if (ch >= "0" && ch <= "9") {
      if (ch !== c) return null; // prefix mismatch → not this template
    } else if (ch === "I") item += c;
    else if (ch === "W") weight += c;
    else if (ch === "P") price += c;
    else if (ch === "Q") count += c;
  }
  const result: ScanResult = { kind: "weighted", code, templateId: t.id, itemCode: item };
  if (weight) result.qty = Number(weight) * (t.weightUnitMilli ?? 1);
  if (count) result.qty = Number(count) * 1000;
  if (price) result.price = Number(price);
  return result;
}

/**
 * Parse a raw scan. Order of resolution:
 *  1. empty → invalid
 *  2. numeric GS1 length with a bad check digit → invalid (beep error, do NOT guess)
 *  3. matches a tenant weighted template → weighted
 *  4. otherwise → standard lookup key
 */
export function parseScan(raw: string, templates: WeightedTemplate[] = []): ScanResult {
  const code = normalizeBarcode(raw);
  if (!code) return { kind: "invalid", code, reason: "empty" };
  const sym = detectSymbology(code);
  if (sym !== "OTHER" && !isValidGs1(code)) return { kind: "invalid", code, reason: "checksum" };
  for (const t of templates) {
    const m = matchTemplate(code, t);
    if (m) return m;
  }
  return { kind: "standard", code, symbology: sym };
}

/** Build a valid in-store weighted EAN-13 (used when printing labels from the back office). */
export function buildWeighted(template: WeightedTemplate, fields: { item: string; value: number }): string {
  const p = template.pattern;
  const itemLen = [...p].filter((c) => c === "I").length;
  const valLen = [...p].filter((c) => c === "W" || c === "P" || c === "Q").length;
  const item = fields.item.padStart(itemLen, "0");
  const val = String(fields.value).padStart(valLen, "0");
  if (item.length > itemLen || val.length > valLen) throw new Error("value does not fit template");
  let ii = 0,
    vi = 0,
    body = "";
  for (const ch of p) {
    if (ch >= "0" && ch <= "9") body += ch;
    else if (ch === "I") body += item[ii++];
    else if (ch === "W" || ch === "P" || ch === "Q") body += val[vi++];
    else if (ch === "X") body += "0";
  }
  return p.endsWith("C") ? body + gs1CheckDigit(body) : body;
}
