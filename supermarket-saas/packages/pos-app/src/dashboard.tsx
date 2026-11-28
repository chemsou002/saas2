import { useMemo, useState } from "react";
import { compare, type DateRange, incomeStatement, inRange, marginBps, previousPeriod, profitBy } from "@market/core";
import { addDays, BRANCHES, CATEGORIES, PRODUCTS, productById } from "./data";
import type { Key } from "./i18n";
import { NoAccess } from "./pos";
import { compact, money, pct, qtyFmt, useApp } from "./store";
import { BarChart, HBar, Icon, Kpi, LineChart, Ltr } from "./ui";

export type Preset = "today" | "last7" | "last30" | "thisMonth" | "lastMonth";
export function rangeOf(p: Preset, today: string): { range: DateRange; prev: DateRange } {
  const monthStart = today.slice(0, 8) + "01";
  switch (p) {
    case "today":
      return { range: { from: today, to: today }, prev: previousPeriod({ from: today, to: today }) };
    case "last7":
      return { range: { from: addDays(today, -6), to: today }, prev: previousPeriod({ from: addDays(today, -6), to: today }) };
    case "last30":
      return { range: { from: addDays(today, -29), to: today }, prev: previousPeriod({ from: addDays(today, -29), to: today }) };
    case "thisMonth": {
      const r = { from: monthStart, to: today };
      return { range: r, prev: previousPeriod(r, "month") };
    }
    case "lastMonth": {
      const to = addDays(monthStart, -1);
      const r = { from: to.slice(0, 8) + "01", to };
      return { range: r, prev: previousPeriod(r, "month") };
    }
  }
}
export const PRESETS: Preset[] = ["today", "last7", "last30", "thisMonth", "lastMonth"];

export function Dashboard() {
  const app = useApp();
  const { t, L, world, today, alertDays, lossesInCogs } = app;
  const [preset, setPreset] = useState<Preset>("last30");
  const [branch, setBranch] = useState<string>("all");
  const canProfit = app.can("reports.profit");

  const { range, prev } = rangeOf(preset, today);
  const opts = { lossesInCogs, ...(branch !== "all" ? { branchId: branch } : {}) };
  const v = world.version;
  const cur = useMemo(() => incomeStatement(world.facts, range, opts), [world, v, range.from, range.to, branch, lossesInCogs]); // eslint-disable-line react-hooks/exhaustive-deps
  const old = useMemo(() => incomeStatement(world.facts, prev, opts), [world, v, prev.from, prev.to, branch, lossesInCogs]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = compare(cur, old);

  // daily series: the selected range, or the last 14 days when the range is a single day
  const days = useMemo(() => {
    const from = range.from === range.to ? addDays(range.to, -13) : range.from;
    const list: string[] = [];
    for (let x = from; x <= range.to; x = addDays(x, 1)) list.push(x);
    const acc = new Map(list.map((x) => [x, { net: 0, cogs: 0 }]));
    for (const f of world.facts) {
      if ((f.kind !== "sale" && f.kind !== "return") || (branch !== "all" && f.branchId !== branch)) continue;
      const a = acc.get(f.at.slice(0, 10));
      if (!a) continue;
      const s = f.kind === "sale" ? 1 : -1;
      a.net += s * f.netExTax;
      a.cogs += s * f.cogs;
    }
    return list.map((x) => ({ day: x, ...acc.get(x)! }));
  }, [world, v, range.from, range.to, branch]); // eslint-disable-line react-hooks/exhaustive-deps

  const products = useMemo(() => profitBy(world.facts, "product", range, opts), [world, v, range.from, range.to, branch]); // eslint-disable-line react-hooks/exhaustive-deps
  const cats = useMemo(() => profitBy(world.facts, "category", range, opts), [world, v, range.from, range.to, branch]); // eslint-disable-line react-hooks/exhaustive-deps

  const alerts = useMemo(() => {
    const out: { tone: "danger" | "warning" | "info"; icon: string; text: string; items: string[] }[] = [];
    const bids = branch === "all" ? BRANCHES.map((b) => b.id) : [branch];
    const outList: string[] = [],
      low: string[] = [],
      soon: string[] = [],
      expired: string[] = [];
    for (const b of bids) {
      const ledger = world.ledger(b);
      const bn = BRANCHES.find((x) => x.id === b)!.code;
      for (const p of PRODUCTS) {
        const q = ledger.onHand(p.id);
        if (q <= 0) outList.push(`${L(p.name)} (${bn})`);
        else if (q < p.reorderPoint) low.push(`${L(p.name)} (${bn}) · ${qtyFmt(q, p.soldByWeight)}`);
      }
      for (const bt of ledger.expiring(today, alertDays)) {
        const p = productById.get(bt.productId)!;
        const label = `${L(p.name)} (${bn}) · ${bt.expiry} · ${qtyFmt(bt.qty, p.soldByWeight)}`;
        (bt.expiry! < today ? expired : soon).push(label);
      }
    }
    if (expired.length) out.push({ tone: "danger", icon: "alert", text: t("expiredOnShelf"), items: expired });
    if (outList.length) out.push({ tone: "danger", icon: "box", text: t("outOfStock"), items: outList });
    if (soon.length) out.push({ tone: "warning", icon: "clock", text: `${t("expiringBatches")} ${alertDays} ${t("days")}`, items: soon });
    if (low.length) out.push({ tone: "warning", icon: "truck", text: t("lowStock"), items: low });
    const neg = world.flags.filter((f) => inRange(f.at, range)).length;
    if (neg) out.push({ tone: "info", icon: "alert", text: t("negStock"), items: [`${neg}`] });
    return out;
  }, [world, v, branch, today, alertDays, range.from, range.to, L, t]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app.can("reports.sales") && !canProfit) return <NoAccess />;

  const dd = (x: string) => `${x.slice(8)}/${x.slice(5, 7)}`;
  const topProfit = products.slice(0, 7);
  const topQty = [...products].sort((a, b) => a.rankByQty - b.rankByQty).slice(0, 7);
  const maxCat = Math.max(1, ...cats.map((c) => c.grossProfit));
  const delta = (k: keyof typeof d) => ({ text: `${pct(d[k].changeBps, true)} ${t("vsPrev")}`, bps: d[k].changeBps });

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("dashboard")}</h1>
        <div className="filters">
          <div className="seg">
            {PRESETS.map((p) => (
              <button key={p} className={p === preset ? "active" : ""} onClick={() => setPreset(p)}>
                {t(p as Key)}
              </button>
            ))}
          </div>
          <select value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="all">{t("allBranches")}</option>
            {BRANCHES.map((b) => (
              <option key={b.id} value={b.id}>
                {L(b.name)}
              </option>
            ))}
          </select>
          <Ltr className="muted small">
            {range.from} → {range.to}
          </Ltr>
        </div>
      </div>

      <div className="kpis">
        <Kpi label={t("netSales")} value={money(cur.netSales)} delta={delta("netSales")} sub={`${t("transactions")} ${cur.transactions.toLocaleString("en-US")} · ${t("avgBasket")} ${money(cur.avgBasket)}`} />
        {canProfit && <Kpi label={t("grossProfit")} value={money(cur.grossProfit)} delta={delta("grossProfit")} sub={`${t("margin")} ${pct(cur.grossMarginBps)}`} />}
        {canProfit && <Kpi label={t("netProfit")} value={money(cur.netProfit)} delta={delta("netProfit")} sub={`${t("margin")} ${pct(cur.netMarginBps)}`} tone={cur.netProfit < 0 ? "loss" : undefined} />}
        {canProfit && <Kpi label={t("losses")} value={money(cur.inventoryLosses)} delta={delta("inventoryLosses")} goodWhenUp={false} sub={`${pct(marginBps(cur.inventoryLosses, cur.netSales))} ${t("pctOfSales")}`} />}
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>{t("dailyNetSales")}</h3>
          <BarChart
            label={t("dailyNetSales")}
            data={days.map((x) => ({ x: dd(x.day), y: x.net, highlight: x.day === today, tip: <TipRow day={x.day} rows={[[t("netSales"), money(x.net)], ...(canProfit ? ([[t("grossProfit"), money(x.net - x.cogs)]] as [string, string][]) : [])]} /> }))}
            fmtY={compact}
          />
        </div>
        <div className="card">
          <h3>{t("alerts")}</h3>
          <div className="alerts">
            {alerts.length === 0 && <p className="muted">✓</p>}
            {alerts.map((a, i) => (
              <details key={i} className={`alert ${a.tone}`}>
                <summary>
                  <Icon name={a.icon} size={16} />
                  <span>{a.text}</span>
                  <span className="count">{a.items.length === 1 && /^\d+$/.test(a.items[0]!) ? a.items[0] : a.items.length}</span>
                </summary>
                {!(a.items.length === 1 && /^\d+$/.test(a.items[0]!)) && (
                  <ul>
                    {a.items.slice(0, 12).map((x) => (
                      <li key={x} className="num">
                        {x}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            ))}
          </div>
        </div>
      </div>

      {canProfit && (
        <div className="grid-2">
          <div className="card">
            <h3>{t("dailyMargin")}</h3>
            <LineChart label={t("dailyMargin")} data={days.map((x) => ({ x: dd(x.day), y: marginBps(x.net - x.cogs, x.net) / 100, tip: <TipRow day={x.day} rows={[[t("margin"), pct(marginBps(x.net - x.cogs, x.net))]]} /> }))} fmtY={(v) => `${v.toFixed(0)}%`} />
          </div>
          <div className="card">
            <h3>{t("byCategory")}</h3>
            <table className="table compact">
              <tbody>
                {cats.map((c) => (
                  <tr key={c.key}>
                    <td style={{ width: "34%" }}>{L(CATEGORIES.find((x) => x.id === c.key)!.name)}</td>
                    <td>
                      <HBar value={c.grossProfit} max={maxCat} />
                    </td>
                    <td className="end num">{money(c.grossProfit)}</td>
                    <td className="end num muted">{pct(c.marginBps)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {canProfit && (
        <div className="grid-2">
          <ProductTable title={t("topProfit")} rows={topProfit} />
          <ProductTable title={t("topQty")} rows={topQty} />
        </div>
      )}
      <p className="muted small">{t("demoNote")}</p>
    </div>
  );
}

function TipRow({ day, rows }: { day: string; rows: [string, string][] }) {
  return (
    <div>
      <div className="tip-title num">{day}</div>
      {rows.map(([k, v]) => (
        <div key={k} className="tip-row">
          <span>{k}</span>
          <strong className="num">{v}</strong>
        </div>
      ))}
    </div>
  );
}

function ProductTable({ title, rows }: { title: string; rows: ReturnType<typeof profitBy> }) {
  const { t, L } = useApp();
  return (
    <div className="card">
      <h3>{title}</h3>
      <table className="table compact">
        <thead>
          <tr>
            <th>{t("product")}</th>
            <th className="end">{t("qty")}</th>
            <th className="end">{t("netSales")}</th>
            <th className="end">{t("grossProfit")}</th>
            <th className="end">{t("margin")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const p = productById.get(r.key)!;
            return (
              <tr key={r.key}>
                <td>{L(p.name)}</td>
                <td className="end num">{qtyFmt(r.qty, p.soldByWeight)}</td>
                <td className="end num">{money(r.netSales)}</td>
                <td className={`end num ${r.grossProfit < 0 ? "loss" : ""}`}>{money(r.grossProfit)}</td>
                <td className="end num">{pct(r.marginBps)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
