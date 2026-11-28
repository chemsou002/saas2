/**
 * Offline-first sync: client outbox + server-side idempotent apply.
 *
 * Client (POS terminal):
 *  - Every completed sale/return/shift-close is written to a local OUTBOX (IndexedDB in the
 *    browser, SQLite in the desktop app) BEFORE the receipt prints. The local write is the
 *    commit point; the network is never on the critical path of a sale.
 *  - Each operation carries a client-generated `opId` (UUIDv7 → time-sortable) that is the
 *    idempotency key, plus a human sale number from a per-device sequence
 *    (`<branch>-<device>-<seq>`), so numbering never collides even when 10 tills are offline.
 *  - A sync worker pushes ops in order, with exponential backoff + jitter. An op is removed
 *    only after the server acknowledges it (or reports it as a duplicate).
 *  - Catalog/prices flow the other way: delta pull by `updated_at` cursor, cached locally.
 *
 * Server:
 *  - `apply` checks (tenant_id, op_id) in `sync_receipts`; if present → return stored result.
 *  - Sales are NEVER rejected for business reasons (stock, price drift) — the goods are
 *    already gone. Instead they are accepted with flags (negative stock, price mismatch)
 *    that surface in a review queue. Only malformed / unauthenticated ops are rejected.
 */

export type OpType = "sale.completed" | "sale.returned" | "shift.closed" | "stock.count";

export interface OutboxOp<T = unknown> {
  opId: string;
  type: OpType;
  deviceId: string;
  createdAt: string;
  payload: T;
  attempts: number;
  nextAttemptAt: number; // epoch ms
  lastError?: string;
}

/** Storage port — IndexedDB / SQLite / memory adapters implement this. */
export interface OutboxStore {
  put(op: OutboxOp): Promise<void>;
  delete(opId: string): Promise<void>;
  /** ordered by createdAt, then opId */
  all(): Promise<OutboxOp[]>;
}

export class MemoryOutboxStore implements OutboxStore {
  private m = new Map<string, OutboxOp>();
  async put(op: OutboxOp) {
    this.m.set(op.opId, structuredClone(op));
  }
  async delete(id: string) {
    this.m.delete(id);
  }
  async all() {
    return [...this.m.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.opId.localeCompare(b.opId));
  }
}

export type PushResult =
  | { status: "applied" }
  | { status: "duplicate" }
  | { status: "retry"; error: string } // network / 5xx
  | { status: "rejected"; error: string }; // 4xx — move to dead-letter for a human to look at

export interface Transport {
  push(op: OutboxOp): Promise<PushResult>;
}

/** time-sortable unique id (UUIDv7 layout) */
export function uuidv7(now = Date.now()): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let t = BigInt(now);
  for (let i = 5; i >= 0; i--) {
    bytes[i] = Number(t & 0xffn);
    t >>= 8n;
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class Outbox {
  readonly deadLetter: OutboxOp[] = [];
  private running = false;

  constructor(
    private readonly store: OutboxStore,
    private readonly transport: Transport,
    private readonly deviceId: string,
    private readonly opts: { baseDelayMs?: number; maxDelayMs?: number; random?: () => number } = {},
  ) {}

  async enqueue<T>(type: OpType, payload: T, now = Date.now()): Promise<OutboxOp<T>> {
    const op: OutboxOp<T> = {
      opId: uuidv7(now),
      type,
      deviceId: this.deviceId,
      createdAt: new Date(now).toISOString(),
      payload,
      attempts: 0,
      nextAttemptAt: now,
    };
    await this.store.put(op);
    return op;
  }

  async pending(): Promise<number> {
    return (await this.store.all()).length;
  }

  /**
   * Push due ops in order. Stops at the first retryable failure to preserve ordering
   * (a return must not arrive before its sale). Safe to call from `online` events and a timer.
   */
  async flush(now = Date.now()): Promise<{ sent: number; failed: number }> {
    if (this.running) return { sent: 0, failed: 0 };
    this.running = true;
    let sent = 0,
      failed = 0;
    try {
      for (const op of await this.store.all()) {
        if (op.nextAttemptAt > now) break;
        const res: PushResult = await this.transport
          .push(op)
          .catch((e: unknown): PushResult => ({ status: "retry", error: String(e) }));
        if (res.status === "applied" || res.status === "duplicate") {
          await this.store.delete(op.opId);
          sent++;
        } else if (res.status === "rejected") {
          this.deadLetter.push({ ...op, lastError: res.error });
          await this.store.delete(op.opId);
          failed++;
        } else {
          op.attempts++;
          op.lastError = res.error;
          op.nextAttemptAt = now + this.backoff(op.attempts);
          await this.store.put(op);
          failed++;
          break;
        }
      }
    } finally {
      this.running = false;
    }
    return { sent, failed };
  }

  private backoff(attempt: number): number {
    const base = this.opts.baseDelayMs ?? 1_000;
    const max = this.opts.maxDelayMs ?? 60_000;
    const exp = Math.min(max, base * 2 ** (attempt - 1));
    const jitter = (this.opts.random ?? Math.random)();
    return Math.round(exp / 2 + (exp / 2) * jitter); // "equal jitter"
  }
}

/** Per-device receipt numbering that works offline. Persist `next` with the outbox. */
export class DeviceSequence {
  constructor(
    private readonly branchCode: string,
    private readonly deviceCode: string,
    public next = 1,
  ) {}
  take(): string {
    return `${this.branchCode}-${this.deviceCode}-${String(this.next++).padStart(6, "0")}`;
  }
}

/** Server-side idempotent apply (the DB version is a `sync_receipts` table with a unique key). */
export class IdempotentApplier<R> {
  private seen = new Map<string, R>();
  constructor(private readonly handler: (op: OutboxOp) => R) {}
  apply(tenantId: string, op: OutboxOp): { status: "applied" | "duplicate"; result: R } {
    const key = `${tenantId}:${op.opId}`;
    const prev = this.seen.get(key);
    if (prev !== undefined) return { status: "duplicate", result: prev };
    const result = this.handler(op);
    this.seen.set(key, result);
    return { status: "applied", result };
  }
}
