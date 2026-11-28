/**
 * Tender (payment) settlement: split payments, cash change, cash rounding, credit (آجل).
 *
 * Rules:
 *  - Non-cash tenders (card, wallet, credit) may never exceed the amount still due:
 *    you can't give change from a card.
 *  - Only cash produces change.
 *  - Credit (on-account) requires a customer, the permission, and respects the credit limit.
 *  - Cash rounding (e.g. to 0.05 where small coins don't circulate) applies only to the
 *    cash portion and is booked as its own "rounding" line — never hidden in revenue.
 */

import type { Minor } from "./money";
import { type Actor, assertCan } from "./rbac";

export type TenderType = "cash" | "card" | "wallet" | "credit";

export interface Tender {
  type: TenderType;
  amount: Minor;
  reference?: string; // card auth code / wallet txn id
}

export interface CustomerCredit {
  customerId: string;
  balance: Minor; // current outstanding
  limit: Minor;
}

export interface Settlement {
  due: Minor;
  rounding: Minor; // + means customer pays more than due
  paid: Minor;
  change: Minor;
  tenders: Tender[];
  creditUsed: Minor;
}

export function roundCash(amount: Minor, increment: Minor): Minor {
  if (increment <= 1) return amount;
  return Math.round(amount / increment) * increment;
}

export function settle(
  due: Minor,
  tenders: Tender[],
  opts: { actor: Actor; cashIncrement?: Minor; customer?: CustomerCredit },
): Settlement {
  let remaining = due;
  let cashGiven = 0;
  let creditUsed = 0;
  for (const t of tenders) {
    if (t.amount <= 0) throw new Error("tender amount must be positive");
    if (t.type === "cash") {
      cashGiven += t.amount;
      continue;
    }
    if (t.amount > remaining) throw new Error(`${t.type} tender exceeds amount due`);
    if (t.type === "credit") {
      assertCan(opts.actor, "pos.credit_sale");
      if (!opts.customer) throw new Error("credit sale requires a customer");
      if (opts.customer.balance + creditUsed + t.amount > opts.customer.limit)
        throw new Error("customer credit limit exceeded");
      creditUsed += t.amount;
    }
    remaining -= t.amount;
  }
  // whatever is left is paid in cash, rounded to the smallest circulating coin
  const cashDue = roundCash(remaining, opts.cashIncrement ?? 1);
  const rounding = cashDue - remaining;
  if (cashGiven < cashDue) throw new Error("insufficient payment");
  const change = cashGiven - cashDue;
  return {
    due,
    rounding,
    paid: due + rounding,
    change,
    tenders,
    creditUsed,
  };
}
