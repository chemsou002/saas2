/**
 * RBAC: permissions are fine-grained strings; roles are just named permission sets.
 * Built-in roles are templates — tenants clone and edit them (stored in `roles` /
 * `role_permissions`). Scope (which branches) lives on the membership, not on the role.
 *
 * Enforced in TWO places: the API (authoritative) and the UI (to hide what you can't do).
 * Sensitive POS actions additionally support "manager override": a supervisor scans their
 * badge / enters a PIN and the action is recorded in the audit log under both users.
 */

export const PERMISSIONS = [
  // POS
  "pos.sell",
  "pos.hold",
  "pos.void_line", // remove a line after it was scanned
  "pos.void_sale",
  "pos.price_override",
  "pos.discount", // up to role's maxDiscountBps
  "pos.discount_unlimited",
  "pos.return",
  "pos.credit_sale", // آجل
  "pos.open_drawer", // no-sale drawer open
  "pos.close_shift",
  // catalog & inventory
  "catalog.read",
  "catalog.write",
  "catalog.cost.read", // see purchase cost — hidden from cashiers
  "inventory.read",
  "inventory.adjust",
  "inventory.count",
  "inventory.transfer",
  "inventory.write_off", // record waste / expired
  // purchasing
  "purchasing.read",
  "purchasing.write",
  "suppliers.payments",
  // finance
  "reports.sales", // revenue figures only
  "reports.profit", // COGS, margins, net profit
  "expenses.write",
  // admin
  "users.manage",
  "settings.manage",
  "billing.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export interface RoleDef {
  key: string;
  name: { ar: string; en: string };
  permissions: Permission[];
  /** cap for "pos.discount" without manager override */
  maxDiscountBps?: number;
}

const all = [...PERMISSIONS];

export const BUILTIN_ROLES: RoleDef[] = [
  { key: "owner", name: { ar: "مالك النظام", en: "Owner" }, permissions: all, maxDiscountBps: 10_000 },
  {
    key: "branch_manager",
    name: { ar: "مدير فرع", en: "Branch manager" },
    permissions: all.filter((p) => p !== "billing.manage" && p !== "settings.manage"),
    maxDiscountBps: 2_000,
  },
  {
    key: "accountant",
    name: { ar: "محاسب", en: "Accountant" },
    permissions: [
      "catalog.read",
      "catalog.cost.read",
      "inventory.read",
      "purchasing.read",
      "purchasing.write",
      "suppliers.payments",
      "reports.sales",
      "reports.profit",
      "expenses.write",
    ],
  },
  {
    key: "cashier",
    name: { ar: "كاشير", en: "Cashier" },
    permissions: ["pos.sell", "pos.hold", "pos.discount", "catalog.read"],
    maxDiscountBps: 500,
  },
  {
    key: "inventory_clerk",
    name: { ar: "مسؤول مخزون", en: "Inventory clerk" },
    permissions: [
      "catalog.read",
      "catalog.write",
      "inventory.read",
      "inventory.count",
      "inventory.transfer",
      "inventory.write_off",
      "purchasing.read",
    ],
  },
];

export interface Actor {
  userId: string;
  permissions: ReadonlySet<Permission>;
  maxDiscountBps: number;
}

export function actorFromRole(userId: string, role: RoleDef): Actor {
  return { userId, permissions: new Set(role.permissions), maxDiscountBps: role.maxDiscountBps ?? 0 };
}

export class PermissionError extends Error {
  constructor(public readonly permission: Permission | string) {
    super(`missing permission: ${permission}`);
    this.name = "PermissionError";
  }
}

export function assertCan(actor: Actor, p: Permission): void {
  if (!actor.permissions.has(p)) throw new PermissionError(p);
}
