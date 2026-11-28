import { useMemo, useState } from "react";
import { type LossReason, marginBps } from "@market/core";
import { addDays, BRANCHES, CATEGORIES, nowLocal, PRODUCTS, type Product } from "./data";
import type { Key } from "./i18n";
import { NoAccess } from "./pos";
import { money, pct, qtyFmt, useApp } from "./store";
import { downloadCsv, Icon, Kpi, Modal } from "./ui";

type Status = "out" | "low" | "expired" | "soon" | "ok";

export function Inventory() {
  const app = useApp();
  const { t, L, world, today, alertDays } = app;
  const [branch, setBranch] = useState(app.user.branchId);
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState<Status | "all">("all");
  const [q, setQ] = useState("");
  const [modal, setModal] = useState<null | { k: "receive" | "writeoff" | "batches"; p: Product }>(null);
  const seeCost = app.can("catalog.cost.read");
  const ledger = world.ledger(branch);
  const v = world.version;

  const rows = useMemo(
    () =>
      PRODUCTS.map((p) => {
        const onHand = ledger.onHand(p.id);
        const value = ledger.valuation(p.id);
        const unitCost = onHand > 0 ? (value * 1000) / onHand : (world.lastCost.get(p.id) ?? p.cost);
        const ex = world.expiryState(branch, p.id, today, alertDays);
        const nearest = ledger.batchesOf(p.id).map((b) => b.expiry).filter(Boolean).sort()[0];
        const st: Status = onHand <= 0 ? "out" : ex.state === "expired" ? "expired" : ex.state === "soon" ? "soon" : onHand < p.reorderPoint ? "low" : "ok";
        const netPrice = (p.unitPrice * 10000) / (10000 + p.taxRateBps);
        return { p, onHand, value, unitCost, nearest, st, margin: marginBps(Math.round(netPrice - unitCost), Math.round(netPrice)) };
      }),
    [world, v, branch, today, alertDays], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const filtered = rows.filter((r) => (cat === "all" || r.p.categoryId === cat) && (status === "all" || r.st === status) && (!q || L(r.p.name).toLowerCase().includes(q.toLowerCase()) || r.p.barcode?.includes(q) || r.p.plu?.includes(q)));

  if (!app.can("inventory.read") && !app.can("catalog.read")) return <NoAccess />;
  if (!app.can("inventory.read")) return <NoAccess />;

  const count = (s: Status) => rows.filter((r) => r.st === s).length;
  const stLabel: Record<Status, Key> = { out: "outOfStock", low: "lowStock", expired: "expired", soon: "expiresSoon", ok: "ok" };
  const stTone: Record<Status, string> = { out: "danger", expired: "danger", low: "warning", soon: "warning", ok: "success" };

  const exportCsv = () =>
    downloadCsv(`stock-${branch}-${today}.csv`, [
      [t("product"), t("barcode"), t("category"), t("stock"), ...(seeCost ? [t("avgCost"), t("stockValue")] : []), t("price"), t("nearestExpiry"), t("status")],
      ...filtered.map((r) => [L(r.p.name), r.p.barcode ?? `PLU ${r.p.plu}`, L(CATEGORIES.find((c) => c.id === r.p.categoryId)!.name), r.onHand / 1000, ...(seeCost ? [(r.unitCost / 100).toFixed(2), (r.value / 100).toFixed(2)] : []), (r.p.unitPrice / 100).toFixed(2), r.nearest ?? "", t(stLabel[r.st])]),
    ]);

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("inventory")}</h1>
        <div className="filters">
          <select value={branch} onChange={(e) => setBranch(e.target.value)}>
            {BRANCHES.map((b) => (
              <option key={b.id} value={b.id}>
                {L(b.name)}
              </option>
            ))}
          </select>
          <button className="btn" onClick={exportCsv}>
            <Icon name="download" size={16} /> {t("exportCsv")}
          </button>
          {app.can("inventory.write_off") && count("expired") > 0 && (
            <button
              className="btn danger"
              onClick={() => {
                app.addEvent({ t: "sweep", at: nowLocal(), branchId: branch, categories: CATEGORIES.map((c) => c.id) });
                app.toast("success", `${t("writeOff")} ✓ (${count("expired")})`);
              }}
            >
              <Icon name="trash" size={16} /> {t("writeOff")}: {t("expired")} ({count("expired")})
            </button>
          )}
        </div>
      </div>
      <div className="kpis">
        <Kpi label={t("product")} value={String(rows.length)} sub={`${t("stock")} > 0: ${rows.filter((r) => r.onHand > 0).length}`} />
        {seeCost && <Kpi label={t("stockValue")} value={money(rows.reduce((a, r) => a + Math.max(0, r.value), 0))} sub={app.costMethod === "WAC" ? t("wac") : t("fifo")} />}
        <Kpi label={`${t("outOfStock")} / ${t("lowStock")}`} value={`${count("out")} / ${count("low")}`} tone={count("out") ? "loss" : undefined} />
        <Kpi label={`${t("expired")} / ${t("expiresSoon")}`} value={`${count("expired")} / ${count("soon")}`} tone={count("expired") ? "loss" : undefined} />
      </div>
      <div className="card">
        <div className="toolbar">
          <div className="search-box">
            <Icon name="search" size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} />
          </div>
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="all">
              {t("category")}: {t("all")}
            </option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {L(c.name)}
              </option>
            ))}
          </select>
          <div className="seg">
            {(["all", "out", "low", "expired", "soon"] as const).map((s) => (
              <button key={s} className={status === s ? "active" : ""} onClick={() => setStatus(s)}>
                {s === "all" ? t("all") : t(stLabel[s])}
                {s !== "all" && <span className="count">{count(s)}</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t("product")}</th>
                <th>{t("barcode")}</th>
                <th>{t("category")}</th>
                <th className="end">{t("stock")}</th>
                {seeCost && <th className="end">{t("avgCost")}</th>}
                <th className="end">{t("price")}</th>
                {seeCost && <th className="end">{t("margin")}</th>}
                {seeCost && <th className="end">{t("stockValue")}</th>}
                <th>{t("nearestExpiry")}</th>
                <th>{t("status")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.p.id}>
                  <td className="strong">{L(r.p.name)}</td>
                  <td className="num muted">{r.p.barcode ?? `PLU ${r.p.plu}`}</td>
                  <td>{L(CATEGORIES.find((c) => c.id === r.p.categoryId)!.name)}</td>
                  <td className={`end num ${r.onHand <= 0 ? "loss" : ""}`}>
                    {qtyFmt(r.onHand, r.p.soldByWeight)} <span className="muted small">{r.p.soldByWeight ? t("kg") : t("pieces")}</span>
                  </td>
                  {seeCost && <td className="end num">{money(Math.round(r.unitCost))}</td>}
                  <td className="end num">{money(r.p.unitPrice)}</td>
                  {seeCost && <td className={`end num ${r.margin < 500 ? "warn" : ""}`}>{pct(r.margin)}</td>}
                  {seeCost && <td className="end num">{money(Math.max(0, r.value))}</td>}
                  <td className={`num ${r.st === "expired" ? "loss" : r.st === "soon" ? "warn" : ""}`}>{r.nearest ?? "—"}</td>
                  <td>
                    <span className={`chip ${stTone[r.st]}`}>{t(stLabel[r.st])}</span>
                  </td>
                  <td className="row-actions">
                    <button className="btn sm ghost" onClick={() => setModal({ k: "batches", p: r.p })}>
                      {t("batches")}
                    </button>
                    {app.can("purchasing.write") || app.can("inventory.count") ? (
                      <button className="btn sm" onClick={() => setModal({ k: "receive", p: r.p })}>
                        <Icon name="truck" size={14} />
                      </button>
                    ) : null}
                    {app.can("inventory.write_off") && (
                      <button className="btn sm" onClick={() => setModal({ k: "writeoff", p: r.p })} title={t("writeOff")}>
                        <Icon name="trash" size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {modal?.k === "receive" && <ReceiveModal p={modal.p} branch={branch} onClose={() => setModal(null)} />}
      {modal?.k === "writeoff" && <WriteOffModal p={modal.p} branch={branch} onClose={() => setModal(null)} />}
      {modal?.k === "batches" && <BatchesModal p={modal.p} branch={branch} onClose={() => setModal(null)} />}
    </div>
  );
}

function ReceiveModal({ p, branch, onClose }: { p: Product; branch: string; onClose: () => void }) {
  const app = useApp();
  const { t, L, today } = app;
  const [qty, setQty] = useState(String(Math.max(1, p.demand * 7)));
  const [cost, setCost] = useState(((app.world.lastCost.get(p.id) ?? p.cost) / 100).toFixed(2));
  const [expiry, setExpiry] = useState(addDays(today, p.shelfLifeDays));
  const [batch, setBatch] = useState(`PO${today.replaceAll("-", "").slice(2)}`);
  const q = Math.round(Number(qty) * 1000);
  const c = Number(cost) * 100;
  return (
    <Modal title={`${t("receiveStock")} — ${L(p.name)}`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!(q > 0 && c > 0)) return;
          app.addEvent({ t: "receive", at: nowLocal(), branchId: branch, productId: p.id, qty: q, unitCost: c, expiry, batchNo: batch });
          app.toast("success", `${t("receiveStock")} ✓ ${L(p.name)} +${qtyFmt(q, p.soldByWeight)}`);
          onClose();
        }}
      >
        <label>
          {t("qty")} ({p.soldByWeight ? t("kg") : t("pieces")})
          <input className="num" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" data-autofocus />
        </label>
        <label>
          {t("unitCost")} ({t("sar")}, ex-VAT)
          <input className="num" value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          {t("expiry")}
          <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </label>
        <label>
          {t("batchNo")}
          <input value={batch} onChange={(e) => setBatch(e.target.value)} />
        </label>
        <div className="row end gap">
          <button type="button" className="btn" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="btn primary">{t("save")}</button>
        </div>
      </form>
    </Modal>
  );
}

function WriteOffModal({ p, branch, onClose }: { p: Product; branch: string; onClose: () => void }) {
  const app = useApp();
  const { t, L } = app;
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState<LossReason>("damaged");
  const q = Math.round(Number(qty) * 1000);
  return (
    <Modal title={`${t("writeOff")} — ${L(p.name)}`} onClose={onClose} width={420}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!(q > 0)) return;
          app.addEvent({ t: "loss", at: nowLocal(), branchId: branch, productId: p.id, qty: q, reason });
          app.toast("success", `${t("writeOff")} ✓`);
          onClose();
        }}
      >
        <label>
          {t("qty")}
          <input className="num" value={qty} onChange={(e) => setQty(e.target.value)} data-autofocus />
        </label>
        <label>
          {t("reason")}
          <select value={reason} onChange={(e) => setReason(e.target.value as LossReason)}>
            {(["expired", "damaged", "theft", "count_variance", "other"] as const).map((r) => (
              <option key={r} value={r}>
                {t(`r_${r}` as Key)}
              </option>
            ))}
          </select>
        </label>
        <div className="row end gap">
          <button type="button" className="btn" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="btn danger">{t("confirm")}</button>
        </div>
      </form>
    </Modal>
  );
}

function BatchesModal({ p, branch, onClose }: { p: Product; branch: string; onClose: () => void }) {
  const app = useApp();
  const { t, L, today, alertDays } = app;
  const list = app.world.ledger(branch).batchesOf(p.id);
  const seeCost = app.can("catalog.cost.read");
  return (
    <Modal title={`${t("batches")} — ${L(p.name)}`} onClose={onClose} width={620}>
      <p className="muted small">FEFO: {t("nearestExpiry")} → </p>
      <table className="table">
        <thead>
          <tr>
            <th>#</th>
            <th>{t("batchNo")}</th>
            <th>{t("received")}</th>
            <th>{t("expiry")}</th>
            <th className="end">{t("qty")}</th>
            {seeCost && app.costMethod === "FIFO" && <th className="end">{t("stockValue")}</th>}
          </tr>
        </thead>
        <tbody>
          {list.map((b, i) => (
            <tr key={b.batchId}>
              <td className="num muted">{i + 1}</td>
              <td className="num">{b.batchNo ?? b.batchId}</td>
              <td className="num">{b.receivedAt.slice(0, 10)}</td>
              <td className={`num ${b.expiry && b.expiry < today ? "loss" : b.expiry && b.expiry <= addDays(today, alertDays) ? "warn" : ""}`}>{b.expiry ?? "—"}</td>
              <td className="end num">{qtyFmt(b.qty, p.soldByWeight)}</td>
              {seeCost && app.costMethod === "FIFO" && <td className="end num">{money(b.value)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {list.length === 0 && <p className="muted">—</p>}
    </Modal>
  );
}
