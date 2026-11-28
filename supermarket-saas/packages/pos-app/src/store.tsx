import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type CostMethod, DeviceSequence, Outbox, type OutboxOp, type OutboxStore, type Permission } from "@market/core";
import { actorOf, type AppEvent, buildWorld, generateHistory, isoDay, type L10n, userById, type World } from "./data";
import { type Key, type Lang, t as tr } from "./i18n";
import { beep } from "./sound";

const LS = "souq-pos-v1";
interface Persisted {
  lang: Lang;
  theme: "light" | "dark";
  userId: string;
  costMethod: CostMethod;
  lossesInCogs: boolean;
  alertDays: number;
  cashIncrement: number;
  events: AppEvent[];
  held: unknown[];
  seq: number;
  outbox: OutboxOp[];
}
const defaults: Persisted = {
  lang: "ar",
  theme: window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  userId: "u-sara",
  costMethod: "WAC",
  lossesInCogs: false,
  alertDays: 3,
  cashIncrement: 5,
  events: [],
  held: [],
  seq: 1,
  outbox: [],
};
function load(): Persisted {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(LS) ?? "{}") };
  } catch {
    return defaults;
  }
}

export interface Toast {
  id: number;
  kind: "success" | "error" | "warning" | "info";
  text: string;
}

const today = isoDay(new Date());
const history = generateHistory(today);

function useAppState() {
  const [p, setP] = useState<Persisted>(load);
  const pRef = useRef(p);
  pRef.current = p;
  useEffect(() => localStorage.setItem(LS, JSON.stringify(p)), [p]);
  const patch = useCallback((x: Partial<Persisted>) => setP((s) => ({ ...s, ...x })), []);

  // world: rebuild only when the cost method changes; otherwise apply events incrementally
  const worldRef = useRef<{ method: CostMethod; w: World } | null>(null);
  if (!worldRef.current || worldRef.current.method !== p.costMethod)
    worldRef.current = { method: p.costMethod, w: buildWorld(p.costMethod, [...history, ...p.events]) };
  const world = worldRef.current.w;
  const [, setVersion] = useState(0);

  // toasts
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toast = useCallback((kind: Toast["kind"], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 3200);
  }, []);

  // offline outbox (core Outbox, persisted in localStorage)
  const [simOffline, setSimOffline] = useState(false);
  const [netOnline, setNetOnline] = useState(navigator.onLine);
  const online = netOnline && !simOffline;
  const onlineRef = useRef(online);
  onlineRef.current = online;
  useEffect(() => {
    const on = () => setNetOnline(true),
      off = () => setNetOnline(false);
    addEventListener("online", on);
    addEventListener("offline", off);
    return () => {
      removeEventListener("online", on);
      removeEventListener("offline", off);
    };
  }, []);
  const outbox = useMemo(() => {
    const store: OutboxStore = {
      async put(op) {
        setP((s) => ({ ...s, outbox: [...s.outbox.filter((o) => o.opId !== op.opId), op] }));
        pRef.current = { ...pRef.current, outbox: [...pRef.current.outbox.filter((o) => o.opId !== op.opId), op] };
      },
      async delete(id) {
        setP((s) => ({ ...s, outbox: s.outbox.filter((o) => o.opId !== id) }));
        pRef.current = { ...pRef.current, outbox: pRef.current.outbox.filter((o) => o.opId !== id) };
      },
      async all() {
        return [...pRef.current.outbox].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.opId.localeCompare(b.opId));
      },
    };
    // simulated cloud API: succeeds only while "online"
    return new Outbox(store, { push: async () => (onlineRef.current ? { status: "applied" } : { status: "retry", error: "offline" }) }, "T02", {
      baseDelayMs: 1000,
      maxDelayMs: 8000,
    });
  }, []);
  useEffect(() => {
    const id = setInterval(() => void outbox.flush(), 1500);
    return () => clearInterval(id);
  }, [outbox]);
  useEffect(() => {
    if (online) void outbox.flush(Date.now() + 60_000);
  }, [online, outbox]);

  const addEvent = useCallback(
    (e: AppEvent) => {
      world.apply(e);
      setP((s) => ({ ...s, events: [...s.events, e] }));
      setVersion((v) => v + 1);
      if (e.t === "sale" || e.t === "return") void outbox.enqueue(e.t === "sale" ? "sale.completed" : "sale.returned", { id: e.t === "sale" ? e.saleId : e.returnId });
    },
    [world, outbox],
  );

  const takeReceiptNo = useCallback(() => {
    const seq = new DeviceSequence("RYD1", "T02", pRef.current.seq);
    const no = seq.take();
    patch({ seq: seq.next });
    return no;
  }, [patch]);

  const user = userById.get(p.userId)!;
  const actor = useMemo(() => actorOf(user), [user]);
  const can = useCallback((perm: Permission) => actor.permissions.has(perm), [actor]);
  const lang = p.lang;
  const t = useCallback((k: Key) => tr(lang, k), [lang]);
  const L = useCallback((x: L10n) => x[lang], [lang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.dataset.theme = p.theme;
  }, [lang, p.theme]);

  return {
    ...p,
    patch,
    today,
    world,
    addEvent,
    takeReceiptNo,
    user,
    actor,
    can,
    t,
    L,
    toasts,
    toast,
    beep,
    online,
    simOffline,
    setSimOffline,
    pendingOps: p.outbox.length,
  };
}

export type App = ReturnType<typeof useAppState>;
const Ctx = createContext<App | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const app = useAppState();
  return <Ctx.Provider value={app}>{children}</Ctx.Provider>;
}
export const useApp = () => useContext(Ctx)!;

// ---------------------------------------------------------------------------
// formatting (Latin digits, tabular, per docs/03)

export const money = (minor: number, opts: { sign?: boolean; parens?: boolean } = {}) => {
  const v = Math.abs(minor) / 100;
  const s = v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (minor < 0) return opts.parens !== false ? `(${s})` : `−${s}`;
  return opts.sign && minor > 0 ? `+${s}` : s;
};
export const compact = (minor: number) => {
  const v = minor / 100;
  if (Math.abs(v) >= 1000) return (v / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "k";
  return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
};
export const pct = (bps: number | null, sign = false) =>
  bps === null ? "—" : `${sign && bps > 0 ? "+" : bps < 0 ? "−" : ""}${(Math.abs(bps) / 100).toFixed(1)}%`;
export const qtyFmt = (milli: number, byWeight: boolean) =>
  byWeight ? (milli / 1000).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : (milli / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
