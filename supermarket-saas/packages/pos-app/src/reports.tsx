import { useMemo, useState } from "react";
import { allocateSharedExpenses, compare, type DateRange, type IncomeStatement, incomeStatement, inRange, type LossReason, marginBps, profitBy } from "@market/core";
import { BRANCHES, CATEGORIES, EXPENSE_CATEGORIES, nowLocal, productById, userById } from "./data";
import { PRESETS, type Preset, rangeOf } from "./dashboard";
import type { Key } from "./i18n";
import { NoAccess } from "./pos";
import { money, pct, qtyFmt, useApp } from "./store";
import { downloadCsv, HBar, Icon, Ltr } from "./ui";

type Tab = "income" | "product" | "category" | "branch" | "cashier" | "waste" | "expenses";
const TABS: [Tab, Key][] = [
  ["income", "incomeStatement"],
  ["product", "byProduct"],
  ["category", "byCategoryTab"],
  ["branch", "byBranch"],
  ["cashier", "byCashier"],
  ["waste", "wasteReport"],
  ["expenses", "expenses"],
];

export function Reports() {
  const app = useApp();
  const { t, L, world, today, lossesInCogs } = app;
  const [tab, setTab] = useState<Tab>("income");
  const [preset, setPreset] = useState<Preset | "custom">("lastMonth");
  const init = rangeOf("lastMonth", today);
  const [custom, setCustom] = useState<DateRange>(init.range);
  const [branch, setBranch] = useState("all");
  const v = world.version;

  const { range, prev } = preset === "custom" ? { range: custom, prev: { from: custom.from, to: custom.to } } : rangeOf(preset, today);
  const prevRange = preset === "custom" ? previousOf(custom) : prev;
  const opts = { lossesInCogs, ...(branch !== "all" ? { branchId: branch } : {}) };
  const cur = useMemo(() => incomeStatement(world.facts, range, opts), [world, v, range.from, range.to, branch, lossesInCogs]); // eslint-disable-line react-hooks/exhaustive-deps
  const old = useMemo(() => incomeStatement(world.facts, prevRange, opts), [world, v, prevRange.from, prevRange.to, branch, lossesInCogs]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app.can("reports.profit")) return <NoAccess />;

  const branchName = branch === "all" ? t("allBranches") : L(BRANCHES.find((b) => b.id === branch)!.name);
  const tabLabel = t(TABS.find(([k]) => k === tab)![1]);

  let csv: (string | number)[][] = [];
  let body: React.ReactNode = null;
  const n = (x: number) => (x / 100).toFixed(2);

  if (tab === "income") {
    const d = compare(cur, old);
    const rows: [string, keyof IncomeStatement | null, number, number, "total" | "sub" | "" , boolean?][] = [
      [t("grossSales"), "grossSales", cur.grossSales, old.grossSales, ""],
      [t("lessDiscounts"), "discounts", -cur.discounts, -old.discounts, ""],
      [t("lessReturns"), "returns", -cur.returns, -old.returns, ""],
      [t("netSales"), "netSales", cur.netSales, old.netSales, "sub"],
      [t("lessCogs"), "cogs", -cur.cogs, -old.cogs, ""],
      [t("grossProfit"), "grossProfit", cur.grossProfit, old.grossProfit, "sub"],
      [t("lessLosses"), "inventoryLosses", -cur.inventoryLosses, -old.inventoryLosses, "", true],
      [t("lessOpex"), "operatingExpenses", -cur.operatingExpenses, -old.operatingExpenses, ""],
      [t("netProfit"), "netProfit", cur.netProfit, old.netProfit, "total"],
    ];
    csv = [[tabLabel, `${range.from} → ${range.to}`, `${prevRange.from} → ${prevRange.to}`, t("changePct")], ...rows.map((r) => [r[0], n(r[2]), n(r[3]), r[3] === 0 ? "" : (((r[2] - r[3]) / Math.abs(r[3])) * 100).toFixed(1) + "%"])];
    body = (
      <div className="statement">
        <table className="table fin">
          <thead>
            <tr>
              <th />
              <th className="end">
                {t("current")}
                <div className="muted small">
                  <Ltr>
                    {range.from} → {range.to}
                  </Ltr>
                </div>
              </th>
              <th className="end">
                {t("previous")}
                <div className="muted small">
                  <Ltr>
                    {prevRange.from} → {prevRange.to}
                  </Ltr>
                </div>
              </th>
              <th className="end">{t("changePct")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, , c, p, kind]) => {
              const ch = p === 0 ? null : Math.round(((c - p) * 10000) / Math.abs(p));
              return (
                <tr key={label} className={kind}>
                  <td>{label}</td>
                  <td className={`end num ${c < 0 && kind ? "loss" : ""}`}>{money(c)}</td>
                  <td className="end num muted">{money(p)}</td>
                  <td className="end num">{pct(ch, true)}</td>
                </tr>
              );
            })}
            <tr className="note-row">
              <td>{t("grossMargin")}</td>
              <td className="end num">{pct(cur.grossMarginBps)}</td>
              <td className="end num muted">{pct(old.grossMarginBps)}</td>
              <td />
            </tr>
            <tr className="note-row">
              <td>{t("netMargin")}</td>
              <td className="end num">{pct(cur.netMarginBps)}</td>
              <td className="end num muted">{pct(old.netMarginBps)}</td>
              <td />
            </tr>
            <tr className="note-row">
              <td>{t("taxCollectedNote")}</td>
              <td className="end num">{money(cur.taxCollected)}</td>
              <td className="end num muted">{money(old.taxCollected)}</td>
              <td />
            </tr>
          </tbody>
        </table>
        <div className="statement-side">
          <h4>{t("lessOpex")}</h4>
          <table className="table compact">
            <tbody>
              {Object.entries(cur.expensesByCategory)
                .sort((a, b) => b[1] - a[1])
                .map(([k, val]) => (
                  <tr key={k}>
                    <td>{L(EXPENSE_CATEGORIES.find((e) => e.key === k)?.name ?? { ar: k, en: k })}</td>
                    <td className="end num">{money(val)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <h4>{t("lessLosses")}</h4>
          <table className="table compact">
            <tbody>
              {Object.entries(cur.lossesByReason).map(([k, val]) => (
                <tr key={k}>
                  <td>{t(`r_${k}` as Key)}</td>
                  <td className="end num">{money(val!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            {t("costMethod")}: {app.costMethod === "WAC" ? t("wac") : t("fifo")} · {lossesInCogs ? t("lossesInCogs") : ""}
          </p>
          <p className="muted small">{d.netSales.changeBps !== null ? `${t("netSales")} ${pct(d.netSales.changeBps, true)} ${t("vsPrev")}` : ""}</p>
        </div>
      </div>
    );
  }

  if (tab === "product" || tab === "category") {
    const rows = profitBy(world.facts, tab, range, opts);
    const name = (k: string) => (tab === "product" ? L(productById.get(k)!.name) : L(CATEGORIES.find((c) => c.id === k)!.name));
    const max = Math.max(1, ...rows.map((r) => r.grossProfit));
    csv = [[t("product"), t("qty"), t("netSales"), t("cost"), t("grossProfit"), t("margin"), t("share"), t("losses"), t("rankQty"), t("rankProfit")], ...rows.map((r) => [name(r.key), r.qty / 1000, n(r.netSales), n(r.cogs), n(r.grossProfit), (r.marginBps / 100).toFixed(1), (r.contributionBps / 100).toFixed(1), n(r.losses), r.rankByQty, r.rankByProfit])];
    body = (
      <table className="table">
        <thead>
          <tr>
            <th>{tab === "product" ? t("product") : t("category")}</th>
            <th className="end">{t("qty")}</th>
            <th className="end">{t("netSales")}</th>
            <th className="end">{t("cost")}</th>
            <th className="end">{t("grossProfit")}</th>
            <th style={{ width: 120 }} />
            <th className="end">{t("margin")}</th>
            <th className="end">{t("share")}</th>
            <th className="end">{t("losses")}</th>
            <th className="end">{t("rankQty")}</th>
            <th className="end">{t("rankProfit")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="strong">{name(r.key)}</td>
              <td className="end num">{tab === "product" ? qtyFmt(r.qty, productById.get(r.key)!.soldByWeight) : (r.qty / 1000).toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
              <td className="end num">{money(r.netSales)}</td>
              <td className="end num muted">{money(r.cogs)}</td>
              <td className={`end num strong ${r.grossProfit < 0 ? "loss" : ""}`}>{money(r.grossProfit)}</td>
              <td>
                <HBar value={r.grossProfit} max={max} />
              </td>
              <td className={`end num ${r.marginBps < 500 ? "warn" : ""}`}>{pct(r.marginBps)}</td>
              <td className="end num">{pct(r.contributionBps)}</td>
              <td className={`end num ${r.losses > 0 ? "loss" : "muted"}`}>{r.losses ? money(r.losses) : "—"}</td>
              <td className="end num">{r.rankByQty}</td>
              <td className="end num">{r.rankByProfit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (tab === "branch") {
    const alloc = allocateSharedExpenses(world.facts, range, BRANCHES.map((b) => b.id));
    const rows = BRANCHES.map((b) => {
      const s = incomeStatement(world.facts, range, { lossesInCogs, branchId: b.id });
      const a = alloc[b.id]!;
      const net = s.grossProfit - s.inventoryLosses - a.direct - a.shared;
      return { b, s, a, net };
    });
    csv = [[t("branch"), t("netSales"), t("grossProfit"), t("margin"), t("losses"), t("directExpenses"), t("sharedExpenses"), t("netProfit")], ...rows.map((r) => [L(r.b.name), n(r.s.netSales), n(r.s.grossProfit), (r.s.grossMarginBps / 100).toFixed(1), n(r.s.inventoryLosses), n(r.a.direct), n(r.a.shared), n(r.net)])];
    body = (
      <table className="table">
        <thead>
          <tr>
            <th>{t("branch")}</th>
            <th className="end">{t("netSales")}</th>
            <th className="end">{t("transactions")}</th>
            <th className="end">{t("grossProfit")}</th>
            <th className="end">{t("margin")}</th>
            <th className="end">{t("losses")}</th>
            <th className="end">{t("directExpenses")}</th>
            <th className="end">{t("sharedExpenses")}</th>
            <th className="end">{t("netProfit")}</th>
            <th className="end">{t("netMargin")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.b.id}>
              <td className="strong">{L(r.b.name)}</td>
              <td className="end num">{money(r.s.netSales)}</td>
              <td className="end num">{r.s.transactions.toLocaleString("en-US")}</td>
              <td className="end num">{money(r.s.grossProfit)}</td>
              <td className="end num">{pct(r.s.grossMarginBps)}</td>
              <td className="end num loss">{money(r.s.inventoryLosses)}</td>
              <td className="end num">{money(r.a.direct)}</td>
              <td className="end num">{money(r.a.shared)}</td>
              <td className={`end num strong ${r.net < 0 ? "loss" : ""}`}>{money(r.net)}</td>
              <td className="end num">{pct(marginBps(r.net, r.s.netSales))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (tab === "cashier") {
    const acc = new Map<string, { sales: Set<string>; net: number; disc: number; ret: number; retCount: number }>();
    for (const f of world.facts) {
      if ((f.kind !== "sale" && f.kind !== "return") || !inRange(f.at, range) || (branch !== "all" && f.branchId !== branch)) continue;
      const a = acc.get(f.cashierId) ?? { sales: new Set(), net: 0, disc: 0, ret: 0, retCount: 0 };
      if (f.kind === "sale") {
        a.sales.add(f.saleId);
        a.net += f.netExTax;
        a.disc += f.discountExTax;
      } else {
        a.ret += f.netExTax;
        a.retCount++;
        a.net -= f.netExTax;
      }
      acc.set(f.cashierId, a);
    }
    const rows = [...acc.entries()].sort((a, b) => b[1].net - a[1].net);
    csv = [[t("cashier"), t("transactions"), t("netSales"), t("avgBasket"), t("discount"), t("returns")], ...rows.map(([id, a]) => [L(userById.get(id)!.name), a.sales.size, n(a.net), n(a.sales.size ? a.net / a.sales.size : 0), n(a.disc), n(a.ret)])];
    body = (
      <table className="table">
        <thead>
          <tr>
            <th>{t("cashier")}</th>
            <th className="end">{t("transactions")}</th>
            <th className="end">{t("netSales")}</th>
            <th className="end">{t("avgBasket")}</th>
            <th className="end">{t("discount")}</th>
            <th className="end">{t("returns")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([id, a]) => (
            <tr key={id}>
              <td className="strong">{L(userById.get(id)!.name)}</td>
              <td className="end num">{a.sales.size.toLocaleString("en-US")}</td>
              <td className="end num">{money(a.net)}</td>
              <td className="end num">{money(a.sales.size ? Math.round(a.net / a.sales.size) : 0)}</td>
              <td className="end num">{money(a.disc)}</td>
              <td className="end num">
                {money(a.ret)} <span className="muted small">({a.retCount})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (tab === "waste") {
    const byProd = new Map<string, { qty: number; cost: number; reasons: Partial<Record<LossReason, number>> }>();
    for (const f of world.facts) {
      if (!inRange(f.at, range) || (branch !== "all" && f.branchId !== branch)) continue;
      let reason: LossReason, cost: number, qty: number;
      if (f.kind === "loss") [reason, cost, qty] = [f.reason, f.cost, f.qty];
      else if (f.kind === "return" && !f.restocked) [reason, cost, qty] = ["return_damaged", f.cogs, f.qty];
      else continue;
      const a = byProd.get(f.productId) ?? { qty: 0, cost: 0, reasons: {} };
      a.qty += qty;
      a.cost += cost;
      a.reasons[reason] = (a.reasons[reason] ?? 0) + cost;
      byProd.set(f.productId, a);
    }
    const rows = [...byProd.entries()].sort((a, b) => b[1].cost - a[1].cost);
    const total = rows.reduce((s, [, a]) => s + a.cost, 0);
    const max = Math.max(1, ...rows.map(([, a]) => a.cost));
    csv = [[t("product"), t("qty"), t("cost"), t("pctOfSales"), t("reason")], ...rows.map(([id, a]) => [L(productById.get(id)!.name), a.qty / 1000, n(a.cost), ((a.cost / Math.max(1, cur.netSales)) * 100).toFixed(2), Object.keys(a.reasons).map((r) => t(`r_${r}` as Key)).join(" / ")])];
    body = (
      <>
        <div className="kpis">
          {Object.entries(cur.lossesByReason).map(([k, val]) => (
            <div key={k} className="kpi card">
              <div className="kpi-label">{t(`r_${k}` as Key)}</div>
              <div className="kpi-value num loss">{money(val!)}</div>
              <div className="kpi-sub muted">{pct(marginBps(val!, cur.netSales))} {t("pctOfSales")}</div>
            </div>
          ))}
          <div className="kpi card">
            <div className="kpi-label">
              {t("netProfit")} ← {t("losses")}
            </div>
            <div className="kpi-value num">{money(cur.netProfit)}</div>
            <div className="kpi-sub muted">
              {t("netProfit")} + {t("losses")} = {money(cur.netProfit + total)}
            </div>
          </div>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>{t("product")}</th>
              <th className="end">{t("qty")}</th>
              <th className="end">{t("cost")}</th>
              <th style={{ width: 160 }} />
              <th className="end">{t("pctOfSales")}</th>
              <th>{t("reason")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, a]) => {
              const p = productById.get(id)!;
              return (
                <tr key={id}>
                  <td className="strong">{L(p.name)}</td>
                  <td className="end num">{qtyFmt(a.qty, p.soldByWeight)}</td>
                  <td className="end num loss">{money(a.cost)}</td>
                  <td>
                    <HBar value={a.cost} max={max} tone="loss" />
                  </td>
                  <td className="end num">{pct(marginBps(a.cost, cur.netSales))}</td>
                  <td className="small">
                    {Object.entries(a.reasons)
                      .map(([r, c]) => `${t(`r_${r}` as Key)} ${money(c!)}`)
                      .join(" · ")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </>
    );
  }

  if (tab === "expenses") {
    const list = world.facts.filter((f) => f.kind === "expense" && inRange(f.at, range) && (branch === "all" || f.branchId === branch || f.branchId === null)) as Extract<(typeof world.facts)[number], { kind: "expense" }>[];
    csv = [[t("date"), t("branch"), t("category"), t("amount")], ...list.map((e) => [e.at.slice(0, 10), e.branchId ? L(BRANCHES.find((b) => b.id === e.branchId)!.name) : t("headOffice"), L(EXPENSE_CATEGORIES.find((c) => c.key === e.category)!.name), n(e.amount)])];
    body = (
      <>
        {app.can("expenses.write") && <ExpenseForm />}
        <table className="table">
          <thead>
            <tr>
              <th>{t("date")}</th>
              <th>{t("branch")}</th>
              <th>{t("category")}</th>
              <th className="end">{t("amount")}</th>
            </tr>
          </thead>
          <tbody>
            {[...list].reverse().map((e, i) => (
              <tr key={i}>
                <td className="num">{e.at.slice(0, 10)}</td>
                <td>{e.branchId ? L(BRANCHES.find((b) => b.id === e.branchId)!.name) : t("headOffice")}</td>
                <td>{L(EXPENSE_CATEGORIES.find((c) => c.key === e.category)!.name)}</td>
                <td className="end num">{money(e.amount)}</td>
              </tr>
            ))}
            <tr className="total">
              <td colSpan={3}>{t("expenses")}</td>
              <td className="end num">{money(list.reduce((a, e) => a + e.amount, 0))}</td>
            </tr>
          </tbody>
        </table>
      </>
    );
  }

  return (
    <div className="page report-page">
      <div className="page-head no-print">
        <h1>{t("reports")}</h1>
        <div className="filters">
          <div className="seg">
            {PRESETS.filter((p) => p !== "today").map((p) => (
              <button key={p} className={p === preset ? "active" : ""} onClick={() => setPreset(p)}>
                {t(p as Key)}
              </button>
            ))}
            <button className={preset === "custom" ? "active" : ""} onClick={() => (setCustom(range), setPreset("custom"))}>
              {t("custom")}
            </button>
          </div>
          {preset === "custom" && (
            <span className="row gap">
              <input type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              <input type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </span>
          )}
          <select value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="all">{t("allBranches")}</option>
            {BRANCHES.map((b) => (
              <option key={b.id} value={b.id}>
                {L(b.name)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="tabs no-print">
        {TABS.map(([k, label]) => (
          <button key={k} className={k === tab ? "active" : ""} onClick={() => setTab(k)}>
            {t(label)}
          </button>
        ))}
        <span className="spacer" />
        <button className="btn sm" onClick={() => downloadCsv(`${tab}-${range.from}_${range.to}.csv`, csv)}>
          <Icon name="download" size={14} /> {t("exportXls")} / CSV
        </button>
        <button className="btn sm" onClick={() => window.print()}>
          <Icon name="printer" size={14} /> {t("exportPdf")}
        </button>
      </div>
      <div className="card report print-report">
        <div className="report-head">
          <div>
            <h2>
              {tabLabel} <span className="muted">· سوق ماركت</span>
            </h2>
            <div className="muted small num">
              {t("period")}:{" "}
              <Ltr>
                {range.from} → {range.to}
              </Ltr>{" "}
              · {branchName}
            </div>
          </div>
          <div className="muted small num">
            {t("preparedAt")}: <Ltr>{nowLocal().replace("T", " ").slice(0, 16)}</Ltr>
          </div>
        </div>
        {body}
      </div>
    </div>
  );
}

function previousOf(r: DateRange): DateRange {
  const days = Math.round((new Date(r.to).getTime() - new Date(r.from).getTime()) / 86400000) + 1;
  const to = new Date(new Date(r.from).getTime() - 86400000);
  const from = new Date(to.getTime() - (days - 1) * 86400000);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

function ExpenseForm() {
  const app = useApp();
  const { t, L, today } = app;
  const [cat, setCat] = useState("utilities");
  const [branch, setBranch] = useState<string>("b1");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const a = Math.round(Number(amount) * 100);
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!(a > 0)) return;
        app.addEvent({ t: "expense", at: `${date}T12:00:00`, branchId: branch === "hq" ? null : branch, category: cat, amount: a });
        app.toast("success", `${t("addExpense")} ✓ ${money(a)}`);
        setAmount("");
      }}
    >
      <strong>{t("addExpense")}</strong>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <select value={branch} onChange={(e) => setBranch(e.target.value)}>
        {BRANCHES.map((b) => (
          <option key={b.id} value={b.id}>
            {L(b.name)}
          </option>
        ))}
        <option value="hq">{t("headOffice")}</option>
      </select>
      <select value={cat} onChange={(e) => setCat(e.target.value)}>
        {EXPENSE_CATEGORIES.map((c) => (
          <option key={c.key} value={c.key}>
            {L(c.name)}
          </option>
        ))}
      </select>
      <input className="num" placeholder={t("amount")} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
      <button className="btn primary">{t("save")}</button>
    </form>
  );
}
