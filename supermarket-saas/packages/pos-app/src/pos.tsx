import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type Actor,
  buildWeighted,
  Cart,
  type CartLine,
  gs1CheckDigit,
  type ParkedSale,
  parseScan,
  PermissionError,
  type Permission,
  ScanDetector,
  settle,
  type Settlement,
  type Tender,
  type TenderType,
  uuidv7,
} from "@market/core";
import { actorOf, type AppEvent, BRANCHES, CUSTOMERS, nowLocal, PRODUCTS, type Product, productById, snapshotOf, TEMPLATES, USERS } from "./data";
import { money, qtyFmt, useApp } from "./store";
import { Icon, Kbd, Modal } from "./ui";

type SaleEvent = Extract<AppEvent, { t: "sale" }>;
type ModalState =
  | null
  | { k: "pay"; mode: TenderType | "split" }
  | { k: "qty"; lineId: string }
  | { k: "discount"; scope: "line" | "invoice" }
  | { k: "held" }
  | { k: "return" }
  | { k: "customer" }
  | { k: "expired"; product: Product; expiry: string; qty: number }
  | { k: "approval"; perm: Permission; run: (a: Actor) => void; reason: string }
  | { k: "receipt"; sale: SaleEvent }
  | { k: "camera" }
  | { k: "help" }
  | { k: "weight"; product: Product };

const byBarcode = new Map(PRODUCTS.filter((p) => p.barcode).map((p) => [p.barcode!, p]));
const byPlu = new Map(PRODUCTS.filter((p) => p.plu).map((p) => [p.plu!, p]));
const unknownCode = (() => {
  const b = "628100999999";
  return b + gs1CheckDigit(b);
})();

export function PosScreen() {
  const app = useApp();
  const { t, L, actor, user, world, today, alertDays, cashIncrement } = app;
  const branchId = user.branchId;
  const branch = BRANCHES.find((b) => b.id === branchId)!;

  // cart survives user switches (lines are moved to a cart owned by the new actor)
  const cartRef = useRef<Cart | null>(null);
  const [, force] = useState(0);
  const rerender = useCallback(() => force((x) => x + 1), []);
  if (!cartRef.current || (cartRef.current as unknown as { actor: Actor }).actor.userId !== actor.userId) {
    const c = new Cart({ pricesIncludeTax: true }, actor);
    if (cartRef.current) {
      c.lines = cartRef.current.lines;
      c.invoiceDiscount = cartRef.current.invoiceDiscount;
      if (cartRef.current.customerId) c.customerId = cartRef.current.customerId;
    }
    cartRef.current = c;
  }
  const cart = cartRef.current;
  const totals = cart.totals();

  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hi, setHi] = useState(0);
  const [pendingQty, setPendingQty] = useState<number | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "error" | "warning"; text: string; at: number } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [simOpen, setSimOpen] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const detector = useMemo(() => new ScanDetector({ maxInterKeyMs: 35, minLength: 4 }), []);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || /^\d+$/.test(q) || /^\d+(\.\d+)?\*$/.test(q)) return [];
    return PRODUCTS.filter((p) => p.name.ar.includes(q) || p.name.en.toLowerCase().includes(q) || p.barcode?.startsWith(q)).slice(0, 8);
  }, [query]);

  const focusSearch = useCallback(() => requestAnimationFrame(() => searchRef.current?.focus()), []);
  useEffect(() => {
    if (!modal) focusSearch();
  }, [modal, focusSearch]);

  const show = (kind: "ok" | "error" | "warning", text: string) => setBanner({ kind, text, at: Date.now() });

  /** run an action; if a permission is missing, ask for a manager PIN and retry as that manager */
  const withApproval = useCallback(
    (perm: Permission, reason: string, run: (a: Actor) => void) => {
      try {
        run(actor);
        rerender();
      } catch (e) {
        if (e instanceof PermissionError) {
          app.beep("error");
          setModal({ k: "approval", perm: e.permission as Permission, reason, run: (a) => (run(a), rerender()) });
        } else app.toast("error", (e as Error).message);
      }
    },
    [actor, app, rerender],
  );

  const addProduct = useCallback(
    (p: Product, scan?: ReturnType<typeof parseScan>) => {
      const ex = world.expiryState(branchId, p.id, today, alertDays);
      if (ex.state === "expired") {
        app.beep("expired");
        show("error", `${t("expiredTitle")} ${L(p.name)}`);
        setModal({ k: "expired", product: p, expiry: ex.batch!.expiry!, qty: ex.batch!.qty });
        return;
      }
      if (p.soldByWeight && (!scan || scan.kind !== "weighted")) {
        setModal({ k: "weight", product: p });
        return;
      }
      const line = cart.addScan(snapshotOf(p, { name: L(p.name) }), scan && scan.kind !== "invalid" ? scan : undefined);
      if (pendingQty && !p.soldByWeight) {
        line.qty = line.qty - 1000 + Math.round(pendingQty) * 1000;
        setPendingQty(null);
      }
      setSelected(line.lineId);
      setFlash(line.lineId + ":" + Date.now());
      if (ex.state === "soon") {
        app.beep("ok");
        show("warning", `${L(p.name)} — ${t("expiresOn")} ${ex.batch!.expiry}`);
      } else {
        app.beep("ok");
        show("ok", `${L(p.name)}  ·  ${money(p.unitPrice)}`);
      }
      if (world.ledger(branchId).onHand(p.id) - line.qty < 0) app.toast("warning", `${L(p.name)}: ${t("negStock")}`);
      rerender();
    },
    [app, branchId, cart, L, pendingQty, rerender, t, today, alertDays, world],
  );

  const handleScan = useCallback(
    (code: string) => {
      const s = parseScan(code, TEMPLATES);
      if (s.kind === "invalid") {
        app.beep("error");
        show("error", `${t("badChecksum")}  (${code})`);
        return;
      }
      const p = s.kind === "weighted" ? byPlu.get(s.itemCode) : byBarcode.get(s.code);
      if (!p) {
        app.beep("error");
        show("error", `${t("notFound")}: ${s.code}`);
        return;
      }
      addProduct(p, s);
    },
    [addProduct, app, t],
  );

  // ---- keyboard ----------------------------------------------------------
  const sel = cart.lines.find((l) => l.lineId === selected) ?? cart.lines[cart.lines.length - 1];
  const moveSel = (d: number) => {
    if (!cart.lines.length) return;
    const i = Math.max(0, cart.lines.findIndex((l) => l.lineId === sel?.lineId));
    const n = cart.lines[Math.max(0, Math.min(cart.lines.length - 1, i + d))]!;
    setSelected(n.lineId);
  };
  const changeQty = (l: CartLine, delta: number) => {
    if (l.product.soldByWeight || l.fixedGross !== undefined) return setModal({ k: "qty", lineId: l.lineId });
    withApproval("pos.void_line", t("qty"), (a) => cart.setQty(l.lineId, l.qty + delta * 1000, a));
  };
  const removeSel = () => sel && withApproval("pos.void_line", t("remove"), (a) => cart.removeLine(sel.lineId, a));

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const ev = detector.feed(e.key, e.timeStamp);
    if (ev.type === "scan") {
      e.preventDefault();
      setQuery((q) => (q.endsWith(ev.code) ? q.slice(0, -ev.code.length) : q));
      handleScan(ev.code);
      return;
    }
    const q = query.trim();
    switch (e.key) {
      case "Enter":
        e.preventDefault();
        if (results[hi]) {
          addProduct(results[hi]!);
          setQuery("");
        } else if (/^\d{4,}$/.test(q)) {
          handleScan(q);
          setQuery("");
        }
        return;
      case "ArrowDown":
      case "ArrowUp":
        e.preventDefault();
        if (results.length) setHi((h) => (h + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
        else moveSel(e.key === "ArrowDown" ? 1 : -1);
        return;
      case "+":
      case "-":
        if (!q && sel) {
          e.preventDefault();
          changeQty(sel, e.key === "+" ? 1 : -1);
        }
        return;
      case "*":
        if (/^\d+(\.\d+)?$/.test(q)) {
          e.preventDefault();
          setPendingQty(Number(q));
          setQuery("");
        }
        return;
      case "Delete":
        if (!q) {
          e.preventDefault();
          removeSel();
        }
        return;
      case "Escape":
        setQuery("");
        setPendingQty(null);
        return;
    }
  };

  const fkeys = useRef<(e: KeyboardEvent) => void>(() => {});
  fkeys.current = (e: KeyboardEvent) => {
    if (modal) return;
    const map: Record<string, () => void> = {
      F1: () => setModal({ k: "help" }),
      F2: () => searchRef.current?.focus(),
      F3: () => sel && setModal({ k: "qty", lineId: sel.lineId }),
      F4: () => cart.lines.length && setModal({ k: "discount", scope: e.shiftKey ? "invoice" : "line" }),
      F6: () => (e.shiftKey ? setModal({ k: "held" }) : holdSale()),
      F7: () => setModal({ k: "customer" }),
      F8: () => setModal({ k: "return" }),
      F9: () => cart.lines.length && setModal({ k: "pay", mode: e.shiftKey ? "split" : "cash" }),
      F10: () => cart.lines.length && setModal({ k: "pay", mode: "card" }),
      F11: () => cart.lines.length && setModal({ k: "pay", mode: "wallet" }),
    };
    const fn = map[e.key];
    if (fn) {
      e.preventDefault();
      fn();
      return;
    }
    // typing anywhere goes to the search box
    if (document.activeElement === document.body && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) searchRef.current?.focus();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => fkeys.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  useEffect(() => {
    listRef.current?.querySelector(".line.selected")?.scrollIntoView({ block: "nearest" });
  }, [selected, cart.lines.length]);

  // ---- actions -----------------------------------------------------------
  const holdSale = () => {
    if (!cart.lines.length) return;
    const p = cart.park(`${t("held")} ${new Date().toLocaleTimeString("en-GB").slice(0, 5)} · ${money(totals.total)}`);
    app.patch({ held: [...app.held, p] });
    app.toast("info", t("hold") + " ✓");
    setSelected(null);
    rerender();
  };
  const resume = (i: number) => {
    const list = app.held as ParkedSale[];
    const p = list[i]!;
    let rest = list.filter((_, j) => j !== i);
    if (cart.lines.length) rest = [...rest, cart.park()];
    cartRef.current = Cart.resume(p, { pricesIncludeTax: true }, actor);
    app.patch({ held: rest });
    setModal(null);
    rerender();
  };

  const completeSale = (s: Settlement, approver: Actor) => {
    const tl = cart.totals();
    const byId = new Map(cart.lines.map((l) => [l.lineId, l]));
    const sale: SaleEvent = {
      t: "sale",
      at: nowLocal(),
      saleId: uuidv7(),
      receiptNo: app.takeReceiptNo(),
      branchId,
      cashierId: user.id,
      ...(cart.customerId ? { customerId: cart.customerId } : {}),
      lines: tl.lines.map((l) => {
        const cl = byId.get(l.lineId)!;
        return { ...l, name: productById.get(l.productId)!.name, unitPrice: cl.unitPrice, ...(cl.scannedCode ? { scannedCode: cl.scannedCode } : {}) };
      }),
      tenders: s.tenders,
      total: tl.total,
      tax: tl.tax,
      netExTax: tl.netExTax,
      rounding: s.rounding,
      change: s.change,
      creditUsed: s.creditUsed,
      ...(app.online ? {} : { offline: true }),
    };
    void approver;
    app.addEvent(sale);
    app.beep("pay");
    if (s.tenders.some((x) => x.type === "cash")) app.toast("info", t("drawerOpened"));
    cartRef.current = new Cart({ pricesIncludeTax: true }, actor);
    setSelected(null);
    setBanner(null);
    setModal({ k: "receipt", sale });
  };

  const customer = CUSTOMERS.find((c) => c.id === cart.customerId);

  // scan simulator — dispatches real keyboard events into the search box at scanner speed
  const simulate = (code: string) => {
    const el = searchRef.current!;
    el.focus();
    for (const ch of [...code, "Enter"]) el.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }));
  };
  const sims: { label: string; code: string; tone?: string }[] = [
    { label: L(productById.get("milk")!.name), code: productById.get("milk")!.barcode! },
    { label: L(productById.get("samouli")!.name), code: productById.get("samouli")!.barcode! },
    { label: L(productById.get("cola")!.name), code: productById.get("cola")!.barcode! },
    { label: L(productById.get("rice")!.name), code: productById.get("rice")!.barcode! },
    { label: `⚖ ${L(productById.get("tomato")!.name)} 1.250`, code: buildWeighted(TEMPLATES[0]!, { item: "00011", value: 1250 }) },
    { label: `⚖ ${L(productById.get("whitecheese")!.name)} 31.50`, code: buildWeighted(TEMPLATES[1]!, { item: "00042", value: 3150 }) },
    { label: `⏰ ${L(productById.get("labneh")!.name)}`, code: productById.get("labneh")!.barcode!, tone: "danger" },
    { label: `? ${unknownCode}`, code: unknownCode, tone: "danger" },
    { label: `✗ 6281000000015`, code: "6281000000015", tone: "danger" },
  ];

  if (!app.can("pos.sell")) return <NoAccess />;

  return (
    <div className="pos">
      <section className="pos-main">
        <div className="pos-search">
          <Icon name="scan" size={20} className="muted" />
          <input
            ref={searchRef}
            className="search-input"
            value={query}
            placeholder={t("searchPlaceholder")}
            onChange={(e) => {
              setQuery(e.target.value);
              setHi(0);
            }}
            onKeyDown={onSearchKey}
            autoComplete="off"
            spellCheck={false}
            data-testid="scan-input"
          />
          {pendingQty && <span className="chip info num">×{pendingQty}</span>}
          <button className="btn ghost" onClick={() => setModal({ k: "camera" })} title={t("camera")}>
            <Icon name="camera" />
          </button>
          {results.length > 0 && (
            <div className="dropdown">
              {results.map((p, i) => (
                <button key={p.id} className={i === hi ? "active" : ""} onMouseEnter={() => setHi(i)} onClick={() => (addProduct(p), setQuery(""))}>
                  <span>{L(p.name)}</span>
                  <span className="muted num">{p.barcode ?? `PLU ${p.plu}`}</span>
                  <span className="num">{money(p.unitPrice)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {banner && (
          <div key={banner.at} className={`scan-banner ${banner.kind}`} role="status">
            <Icon name={banner.kind === "ok" ? "check" : "alert"} />
            <span>{banner.text}</span>
          </div>
        )}

        <div className="cart card">
          <div className="cart-head">
            <span>#</span>
            <span>{t("item")}</span>
            <span className="end">{t("qty")}</span>
            <span className="end">{t("price")}</span>
            <span className="end">{t("amount")}</span>
          </div>
          <div className="cart-body" ref={listRef}>
            {cart.lines.length === 0 && (
              <div className="empty">
                <Icon name="cart" size={40} />
                <strong>{t("emptyCart")}</strong>
                <span className="muted">{t("emptyCartHint")}</span>
              </div>
            )}
            {cart.lines.map((l, i) => {
              const lt = totals.lines[i]!;
              const p = productById.get(l.product.id)!;
              const ex = world.expiryState(branchId, p.id, today, alertDays);
              const isSel = l.lineId === sel?.lineId;
              return (
                <div
                  key={l.lineId}
                  className={`line ${isSel ? "selected" : ""} ${flash?.startsWith(l.lineId) ? "flash" : ""}`}
                  onClick={() => (setSelected(l.lineId), focusSearch())}
                  data-flash={flash?.startsWith(l.lineId) ? flash : undefined}
                >
                  <span className="muted num">{i + 1}</span>
                  <span className="line-name">
                    <span>{L(p.name)}</span>
                    <span className="line-meta">
                      {l.scannedCode && <span className="muted num">{l.scannedCode}</span>}
                      {p.soldByWeight && (
                        <span className="chip">
                          <Icon name="scale" size={12} /> {t("kg")}
                        </span>
                      )}
                      {ex.state === "soon" && <span className="chip warning">{t("expiresSoon")}</span>}
                      {l.priceOverriddenBy && <span className="chip info">✎ {t("price")}</span>}
                      {lt.discount > 0 && <span className="chip success num">−{money(lt.discount)}</span>}
                    </span>
                  </span>
                  <span className="end num qty-cell">
                    {!p.soldByWeight && l.fixedGross === undefined && (
                      <button className="mini" onClick={(e) => (e.stopPropagation(), changeQty(l, -1))} aria-label="minus">
                        <Icon name="minus" size={14} />
                      </button>
                    )}
                    <span>{qtyFmt(l.qty, p.soldByWeight)}</span>
                    {!p.soldByWeight && l.fixedGross === undefined && (
                      <button className="mini" onClick={(e) => (e.stopPropagation(), changeQty(l, 1))} aria-label="plus">
                        <Icon name="plus" size={14} />
                      </button>
                    )}
                  </span>
                  <span className="end num">{money(l.unitPrice)}</span>
                  <span className="end num strong">{money(lt.total)}</span>
                </div>
              );
            })}
          </div>
          <div className="cart-actions">
            <button className="btn" onClick={() => sel && setModal({ k: "qty", lineId: sel.lineId })} disabled={!sel}>
              <Kbd>F3</Kbd> {t("qty")}
            </button>
            <button className="btn" onClick={() => setModal({ k: "discount", scope: "line" })} disabled={!sel}>
              <Kbd>F4</Kbd> {t("lineDiscount")}
            </button>
            <button className="btn" onClick={() => setModal({ k: "discount", scope: "invoice" })} disabled={!cart.lines.length}>
              <Kbd>⇧F4</Kbd> {t("invoiceDiscount")}
            </button>
            <button className="btn" onClick={removeSel} disabled={!sel}>
              <Kbd>Del</Kbd> {t("remove")}
            </button>
            <button className="btn" onClick={holdSale} disabled={!cart.lines.length}>
              <Kbd>F6</Kbd> {t("hold")}
            </button>
            <button className="btn" onClick={() => setModal({ k: "held" })}>
              <Kbd>⇧F6</Kbd> {t("held")} {(app.held as unknown[]).length > 0 && <span className="count">{(app.held as unknown[]).length}</span>}
            </button>
            <button className="btn" onClick={() => setModal({ k: "return" })}>
              <Kbd>F8</Kbd> {t("returns")}
            </button>
            <button className="btn ghost" onClick={() => setModal({ k: "help" })}>
              <Kbd>F1</Kbd> {t("shortcuts")}
            </button>
          </div>
        </div>

        <div className="sim card">
          <button className="sim-toggle" onClick={() => (setSimOpen((x) => !x), focusSearch())}>
            <Icon name="keyboard" size={16} /> <strong>{t("scanSim")}</strong> <span className="muted">— {t("scanSimHint")}</span>
            <span className="muted" style={{ marginInlineStart: "auto" }}>
              {simOpen ? "▾" : "▸"}
            </span>
          </button>
          {simOpen && (
            <div className="sim-codes">
              {sims.map((s) => (
                <button key={s.code} className={`chip-btn ${s.tone ?? ""}`} onClick={() => simulate(s.code)} title={s.code}>
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <aside className="pos-side">
        <div className="card side-block">
          <div className="row between">
            <span className="muted">{t("customer")}</span>
            <button className="btn ghost sm" onClick={() => setModal({ k: "customer" })}>
              <Kbd>F7</Kbd> {customer?.name ?? t("walkIn")}
            </button>
          </div>
          <dl className="totals">
            <dt>{t("lines")}</dt>
            <dd className="num">{totals.itemsCount}</dd>
            <dt>{t("subtotal")}</dt>
            <dd className="num">{money(totals.lines.reduce((a, l) => a + l.gross, 0))}</dd>
            <dt>{t("discount")}</dt>
            <dd className="num">{totals.lines.some((l) => l.discount) ? `−${money(totals.lines.reduce((a, l) => a + l.discount, 0))}` : "0.00"}</dd>
            <dt>{t("netExTax")}</dt>
            <dd className="num">{money(totals.netExTax)}</dd>
            <dt>{t("vat")} 15%</dt>
            <dd className="num">{money(totals.tax)}</dd>
          </dl>
          <div className="due">
            <span>{t("due")}</span>
            <span className="num" data-testid="total-due">
              {money(totals.total)}
            </span>
            <span className="muted cur">{t("sar")}</span>
          </div>
        </div>
        <div className="pay-grid">
          <button className="btn pay primary" disabled={!cart.lines.length} onClick={() => setModal({ k: "pay", mode: "cash" })}>
            <Kbd>F9</Kbd>
            <span>{t("cash")}</span>
          </button>
          <button className="btn pay" disabled={!cart.lines.length} onClick={() => setModal({ k: "pay", mode: "card" })}>
            <Kbd>F10</Kbd>
            <span>{t("card")}</span>
          </button>
          <button className="btn pay" disabled={!cart.lines.length} onClick={() => setModal({ k: "pay", mode: "wallet" })}>
            <Kbd>F11</Kbd>
            <span>{t("wallet")}</span>
          </button>
          <button className="btn pay" disabled={!cart.lines.length} onClick={() => setModal({ k: "pay", mode: "split" })}>
            <Kbd>⇧F9</Kbd>
            <span>{t("split")}</span>
          </button>
        </div>
        <div className="card side-block terminal-info">
          <div>
            <Icon name="clock" size={14} /> {L(branch.name)} · T02
          </div>
          <div className="muted">{L(user.name)}</div>
        </div>
      </aside>

      {modal?.k === "pay" && <PayModal mode={modal.mode} due={totals.total} customerId={cart.customerId} onClose={() => setModal(null)} onDone={completeSale} onNeedCustomer={() => setModal({ k: "customer" })} cashIncrement={cashIncrement} />}
      {modal?.k === "receipt" && <ReceiptModal sale={modal.sale} onClose={() => setModal(null)} />}
      {modal?.k === "qty" && (
        <QtyModal
          line={cart.lines.find((l) => l.lineId === modal.lineId)!}
          onClose={() => setModal(null)}
          onSave={(q) => {
            const id = modal.lineId;
            setModal(null);
            withApproval("pos.void_line", t("qty"), (a) => cart.setQty(id, q, a));
          }}
        />
      )}
      {modal?.k === "weight" && (
        <WeightModal
          product={modal.product}
          onClose={() => setModal(null)}
          onSave={(q) => {
            setModal(null);
            addProduct(modal.product, { kind: "weighted", code: "", templateId: "manual", itemCode: modal.product.plu!, qty: q });
          }}
        />
      )}
      {modal?.k === "discount" && (
        <DiscountModal
          scope={modal.scope}
          base={modal.scope === "line" && sel ? totals.lines.find((l) => l.lineId === sel.lineId)!.gross : totals.lines.reduce((a, l) => a + l.gross, 0) - totals.lines.reduce((a, l) => a + (l.discount - 0), 0) + cart.invoiceDiscount}
          onClose={() => setModal(null)}
          onSave={(amt) => {
            setModal(null);
            const id = sel?.lineId;
            withApproval("pos.discount", t("discount"), (a) => (modal.scope === "line" && id ? cart.setLineDiscount(id, amt, a) : cart.setInvoiceDiscount(amt, a)));
          }}
        />
      )}
      {modal?.k === "held" && <HeldModal list={app.held as ParkedSale[]} onResume={resume} onClose={() => setModal(null)} />}
      {modal?.k === "customer" && (
        <CustomerModal
          current={cart.customerId}
          onClose={() => setModal(null)}
          onPick={(id) => {
            if (id) cart.customerId = id;
            else delete cart.customerId;
            setModal(null);
            rerender();
          }}
        />
      )}
      {modal?.k === "return" && <ReturnModal branchId={branchId} onClose={() => setModal(null)} withApproval={withApproval} />}
      {modal?.k === "expired" && (
        <Modal title={t("expiredTitle")} tone="danger" onClose={() => setModal(null)}>
          <div className="expired-box">
            <Icon name="alert" size={36} />
            <div>
              <strong>{L(modal.product.name)}</strong>
              <p>{t("expiredBody")}</p>
              <p className="num">
                {t("expiresOn")}: <strong>{modal.expiry}</strong> · {t("qty")}: {qtyFmt(modal.qty, modal.product.soldByWeight)}
              </p>
            </div>
          </div>
          <div className="row end gap">
            <button className="btn" onClick={() => setModal(null)}>
              {t("close")}
            </button>
            <button
              className="btn danger"
              onClick={() => {
                const m = modal;
                setModal(null);
                withApproval("inventory.write_off", t("writeOffBatch"), (a) => {
                  if (!a.permissions.has("inventory.write_off")) throw new PermissionError("inventory.write_off");
                  app.addEvent({ t: "loss", at: nowLocal(), branchId, productId: m.product.id, qty: m.qty, reason: "expired" });
                  app.toast("success", `${t("writeOffBatch")} ✓ — ${L(m.product.name)}`);
                });
              }}
            >
              <Icon name="trash" size={16} /> {t("writeOffBatch")}
            </button>
          </div>
        </Modal>
      )}
      {modal?.k === "approval" && (
        <ApprovalModal
          perm={modal.perm}
          reason={modal.reason}
          onClose={() => setModal(null)}
          onApproved={(a) => {
            const run = modal.run;
            setModal(null);
            try {
              run(a);
            } catch (e) {
              app.toast("error", e instanceof PermissionError ? `${t("permDenied")}: ${e.permission}` : (e as Error).message);
            }
          }}
        />
      )}
      {modal?.k === "camera" && <CameraModal onClose={() => setModal(null)} onCode={(c) => (setModal(null), handleScan(c))} />}
      {modal?.k === "help" && <HelpModal onClose={() => setModal(null)} />}
    </div>
  );
}

export function NoAccess() {
  const { t } = useApp();
  return (
    <div className="no-access card">
      <Icon name="lock" size={40} />
      <h2>{t("noAccess")}</h2>
      <p className="muted">{t("noAccessHint")}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------

function PayModal({ mode, due, customerId, onClose, onDone, onNeedCustomer, cashIncrement }: { mode: TenderType | "split"; due: number; customerId?: string; onClose: () => void; onDone: (s: Settlement, a: Actor) => void; onNeedCustomer: () => void; cashIncrement: number }) {
  const app = useApp();
  const { t } = app;
  const cashDue = Math.round(due / cashIncrement) * cashIncrement;
  const [rows, setRows] = useState<{ type: TenderType; amount: string }[]>(
    mode === "split" ? [{ type: "card", amount: "" }, { type: "cash", amount: "" }] : [{ type: mode, amount: mode === "cash" ? "" : (due / 100).toFixed(2) }],
  );
  const [err, setErr] = useState<string | null>(null);
  const [approver, setApprover] = useState<Actor | null>(null);
  const [askPin, setAskPin] = useState(false);
  const toMinor = (s: string) => Math.round(Number(s.replace(",", ".")) * 100) || 0;
  const tenders: Tender[] = rows.filter((r) => toMinor(r.amount) > 0).map((r) => ({ type: r.type, amount: toMinor(r.amount) }));
  const nonCash = tenders.filter((x) => x.type !== "cash").reduce((a, x) => a + x.amount, 0);
  const cashGiven = tenders.filter((x) => x.type === "cash").reduce((a, x) => a + x.amount, 0);
  const remaining = Math.max(0, Math.round((due - nonCash) / cashIncrement) * cashIncrement - cashGiven);
  const changeAmt = Math.max(0, cashGiven - Math.round((due - nonCash) / cashIncrement) * cashIncrement);
  const customer = CUSTOMERS.find((c) => c.id === customerId);

  const submit = (override?: Actor) => {
    setErr(null);
    const list = mode === "cash" && tenders.length === 0 ? [{ type: "cash" as const, amount: cashDue }] : tenders;
    try {
      const s = settle(due, list, {
        actor: override ?? approver ?? app.actor,
        cashIncrement,
        ...(customer ? { customer: { customerId: customer.id, balance: app.world.customerBalance.get(customer.id) ?? 0, limit: customer.limit } } : {}),
      });
      onDone(s, override ?? approver ?? app.actor);
    } catch (e) {
      if (e instanceof PermissionError) {
        setAskPin(true);
        return;
      }
      const m = (e as Error).message;
      if (m.includes("requires a customer")) return onNeedCustomer();
      app.beep("error");
      setErr(m.includes("insufficient") ? `${t("remaining")}: ${money(remaining)}` : m.includes("limit") ? `${t("limit")} ✗` : m.includes("exceeds") ? `${t("card")} > ${t("due")}` : m);
    }
  };
  const quick = [cashDue, ...[500, 1000, 5000, 10000, 20000, 50000].filter((v) => v > cashDue).slice(0, 4).map((v) => Math.ceil(cashDue / v) * v)].filter((v, i, a) => a.indexOf(v) === i);

  if (askPin)
    return (
      <ApprovalModal
        perm="pos.credit_sale"
        reason={t("credit")}
        onClose={() => setAskPin(false)}
        onApproved={(a) => {
          setApprover(a);
          setAskPin(false);
          submit(a);
        }}
      />
    );

  return (
    <Modal
      title={`${t("due")}: ${money(due)} ${t("sar")}`}
      onClose={onClose}
      width={520}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {t("cancel")} <Kbd>Esc</Kbd>
          </button>
          <button className="btn primary lg" onClick={() => submit()} data-testid="confirm-pay">
            {t("confirm")} <Kbd>Enter</Kbd>
          </button>
        </>
      }
    >
      <div
        className="pay"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      >
        {rows.map((r, i) => (
          <div className="tender-row" key={i}>
            <select value={r.type} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, type: e.target.value as TenderType } : x)))}>
              {(["cash", "card", "wallet", "credit"] as const).map((k) => (
                <option key={k} value={k}>
                  {t(k)}
                </option>
              ))}
            </select>
            <input
              className="num big-input"
              inputMode="decimal"
              value={r.amount}
              data-autofocus={i === rows.length - 1 ? true : undefined}
              placeholder={r.type === "cash" ? (cashDue / 100).toFixed(2) : "0.00"}
              onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
              data-testid={`tender-${i}`}
            />
            {rows.length > 1 && (
              <button className="icon-btn" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <Icon name="x" />
              </button>
            )}
          </div>
        ))}
        {rows.some((r) => r.type === "cash") && (
          <div className="quick">
            {quick.map((v) => (
              <button key={v} className="chip-btn num" onClick={() => setRows(rows.map((x) => (x.type === "cash" ? { ...x, amount: (v / 100).toFixed(2) } : x)))}>
                {v === cashDue ? t("exact") + " " : ""}
                {money(v)}
              </button>
            ))}
          </div>
        )}
        <button className="btn ghost sm" onClick={() => setRows([...rows, { type: "cash", amount: "" }])}>
          <Icon name="plus" size={14} /> {t("addTender")}
        </button>
        {rows.some((r) => r.type === "credit") && (
          <div className="note">
            {t("customer")}: <strong>{customer?.name ?? "—"}</strong>
            {customer && (
              <span className="muted num">
                {" "}
                · {t("balance")} {money(app.world.customerBalance.get(customer.id) ?? 0)} / {t("limit")} {money(customer.limit)}
              </span>
            )}
          </div>
        )}
        <div className="pay-summary">
          <div>
            <span className="muted">{t("remaining")}</span>
            <strong className="num">{money(remaining)}</strong>
          </div>
          <div className="change">
            <span className="muted">{t("change")}</span>
            <strong className="num" data-testid="change">
              {money(changeAmt)}
            </strong>
          </div>
        </div>
        {err && <div className="error-text">{err}</div>}
      </div>
    </Modal>
  );
}

function ReceiptModal({ sale, onClose }: { sale: SaleEvent; onClose: () => void }) {
  const { t, L, user } = useApp();
  const branch = BRANCHES.find((b) => b.id === sale.branchId)!;
  useEffect(() => {
    // ignore the same Enter that confirmed the payment (it is still propagating when we mount)
    const since = performance.now();
    const h = (e: KeyboardEvent) => e.key === "Enter" && !e.repeat && e.timeStamp > since + 50 && (e.preventDefault(), onClose());
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <Modal
      title={
        <span className="row gap">
          <Icon name="check" /> {t("saleComplete")}
        </span>
      }
      onClose={onClose}
      width={420}
      footer={
        <>
          <button className="btn" onClick={() => window.print()}>
            <Icon name="printer" size={16} /> {t("print")}
          </button>
          <button className="btn primary" onClick={onClose} data-testid="new-sale">
            {t("newSale")} <Kbd>Enter</Kbd>
          </button>
        </>
      }
    >
      {sale.change > 0 && (
        <div className="change-hero">
          <span>{t("change")}</span>
          <strong className="num">{money(sale.change)}</strong>
        </div>
      )}
      <div className="receipt print-receipt" dir="rtl">
        <div className="r-center">
          <strong className="r-title">سوق ماركت · SOUQ MARKET</strong>
          <div>{branch.name.ar}</div>
          <div className="num">الرقم الضريبي 300000000000003</div>
          <div className="num">فاتورة ضريبية مبسطة</div>
        </div>
        <div className="r-sep" />
        <div className="r-row">
          <span>{t("receiptNo")}</span>
          <span className="num">{sale.receiptNo}</span>
        </div>
        <div className="r-row">
          <span>التاريخ</span>
          <span dir="ltr" className="num">{sale.at.replace("T", " ").slice(0, 16)}</span>
        </div>
        <div className="r-row">
          <span>الكاشير</span>
          <span>{L(user.name)}</span>
        </div>
        <div className="r-sep" />
        {sale.lines.map((l) => {
          const p = productById.get(l.productId)!;
          return (
            <div key={l.lineId} className="r-line">
              <div>{p.name.ar}</div>
              <div className="r-row num">
                <span>
                  {qtyFmt(l.qty, p.soldByWeight)} {p.soldByWeight ? "كغ" : ""} × {money(l.unitPrice)}
                  {l.discount > 0 ? ` (−${money(l.discount)})` : ""}
                </span>
                <span>{money(l.total)}</span>
              </div>
            </div>
          );
        })}
        <div className="r-sep" />
        <div className="r-row">
          <span>الإجمالي بدون ضريبة</span>
          <span className="num">{money(sale.netExTax)}</span>
        </div>
        <div className="r-row">
          <span>ضريبة القيمة المضافة 15%</span>
          <span className="num">{money(sale.tax)}</span>
        </div>
        {sale.rounding !== 0 && (
          <div className="r-row">
            <span>تقريب</span>
            <span className="num">{money(sale.rounding, { parens: false })}</span>
          </div>
        )}
        <div className="r-row r-total">
          <span>الإجمالي</span>
          <span className="num">{money(sale.total + sale.rounding)}</span>
        </div>
        {sale.tenders.map((x, i) => (
          <div className="r-row" key={i}>
            <span>{t(x.type)}</span>
            <span className="num">{money(x.amount)}</span>
          </div>
        ))}
        {sale.change > 0 && (
          <div className="r-row">
            <span>الباقي</span>
            <span className="num">{money(sale.change)}</span>
          </div>
        )}
        <div className="r-sep" />
        <div className="r-center">
          <QrStub text={sale.receiptNo} />
          <div className="num r-code">{sale.receiptNo}</div>
          <div>شكراً لتسوقكم معنا</div>
          {sale.offline && <div className="muted">· offline ·</div>}
        </div>
      </div>
    </Modal>
  );
}

/** visual placeholder for the e-invoice QR (deterministic pattern from the receipt number) */
function QrStub({ text }: { text: string }) {
  const n = 21;
  let h = 2166136261;
  const cells: boolean[] = [];
  for (let i = 0; i < n * n; i++) {
    h ^= text.charCodeAt(i % text.length) + i;
    h = Math.imul(h, 16777619);
    cells.push(((h >>> 7) & 1) === 1);
  }
  const finder = (x: number, y: number) => {
    for (const [fx, fy] of [[0, 0], [n - 7, 0], [0, n - 7]] as const) {
      const dx = x - fx,
        dy = y - fy;
      if (dx >= 0 && dx < 7 && dy >= 0 && dy < 7) return dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) ? 1 : 0;
    }
    return -1;
  };
  return (
    <svg width={84} height={84} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" style={{ margin: "6px auto", display: "block" }}>
      {cells.map((c, i) => {
        const x = i % n,
          y = Math.floor(i / n);
        const f = finder(x, y);
        return (f === -1 ? c : f === 1) ? <rect key={i} x={x} y={y} width={1} height={1} fill="#000" /> : null;
      })}
    </svg>
  );
}

function QtyModal({ line, onClose, onSave }: { line: CartLine; onClose: () => void; onSave: (q: number) => void }) {
  const { t, L } = useApp();
  const p = productById.get(line.product.id)!;
  const [v, setV] = useState(String(line.qty / 1000));
  const q = Math.round(Number(v.replace(",", ".")) * 1000);
  const ok = q > 0 && (p.soldByWeight || q % 1000 === 0);
  return (
    <Modal title={`${t("qty")} — ${L(p.name)}`} onClose={onClose} width={360}>
      <form onSubmit={(e) => (e.preventDefault(), ok && onSave(q))}>
        <input className="num big-input" value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" data-autofocus />
        <div className="row end gap mt">
          <button type="button" className="btn" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="btn primary" disabled={!ok}>
            {t("save")} <Kbd>Enter</Kbd>
          </button>
        </div>
      </form>
    </Modal>
  );
}

function WeightModal({ product, onClose, onSave }: { product: Product; onClose: () => void; onSave: (q: number) => void }) {
  const { t, L } = useApp();
  const [v, setV] = useState("");
  const q = Math.round(Number(v.replace(",", ".")) * 1000);
  return (
    <Modal title={`${L(product.name)} — ${t("kg")}`} onClose={onClose} width={360}>
      <form onSubmit={(e) => (e.preventDefault(), q > 0 && onSave(q))}>
        <p className="muted">
          {money(product.unitPrice)} / {t("kg")}
        </p>
        <input className="num big-input" value={v} placeholder="0.000" onChange={(e) => setV(e.target.value)} inputMode="decimal" data-autofocus />
        <p className="num strong">{q > 0 ? money(Math.round((product.unitPrice * q) / 1000)) : ""}</p>
        <div className="row end gap">
          <button type="button" className="btn" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="btn primary" disabled={!(q > 0)}>
            {t("confirm")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DiscountModal({ scope, base, onClose, onSave }: { scope: "line" | "invoice"; base: number; onClose: () => void; onSave: (amount: number) => void }) {
  const { t, actor } = useApp();
  const [v, setV] = useState("");
  const s = v.trim();
  const amount = s.endsWith("%") ? Math.round((base * Number(s.slice(0, -1))) / 100) : Math.round(Number(s.replace(",", ".")) * 100);
  const valid = Number.isFinite(amount) && amount >= 0 && amount <= base;
  return (
    <Modal title={t(scope === "line" ? "lineDiscount" : "invoiceDiscount")} onClose={onClose} width={380}>
      <form onSubmit={(e) => (e.preventDefault(), valid && onSave(amount))}>
        <p className="muted num">
          {t("amount")}: {money(base)} · max {(actor.maxDiscountBps / 100).toFixed(0)}%
        </p>
        <input className="num big-input" value={v} placeholder={t("amountOrPct")} onChange={(e) => setV(e.target.value)} data-autofocus />
        <div className="quick mt">
          {["2%", "5%", "10%"].map((x) => (
            <button type="button" key={x} className="chip-btn" onClick={() => setV(x)}>
              {x}
            </button>
          ))}
        </div>
        <p className="num strong">{valid && amount > 0 ? `−${money(amount)}` : ""}</p>
        <div className="row end gap">
          <button type="button" className="btn" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="btn primary" disabled={!valid}>
            {t("confirm")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ApprovalModal({ perm, reason, onClose, onApproved }: { perm: Permission; reason: string; onClose: () => void; onApproved: (a: Actor) => void }) {
  const { t, L, beep } = useApp();
  const [pin, setPin] = useState("");
  const [err, setErr] = useState(false);
  const approvers = USERS.filter((u) => actorOf(u).permissions.has(perm) || (perm === "pos.discount_unlimited" && actorOf(u).maxDiscountBps >= 2000));
  const submit = () => {
    const u = approvers.find((x) => x.pin === pin);
    if (!u) {
      setErr(true);
      beep("error");
      setPin("");
      return;
    }
    onApproved(actorOf(u));
  };
  return (
    <Modal title={t("managerApproval")} onClose={onClose} width={380} tone="warning">
      <form onSubmit={(e) => (e.preventDefault(), submit())}>
        <p>
          <Icon name="lock" size={16} /> {reason} — <code>{perm}</code>
        </p>
        <input className="num big-input pin" type="password" value={pin} onChange={(e) => (setPin(e.target.value), setErr(false))} placeholder={t("managerPin")} inputMode="numeric" data-autofocus data-testid="pin" />
        {err && <div className="error-text">{t("wrongPin")}</div>}
        <p className="muted small">
          Demo: {approvers.map((u) => `${L(u.name)} = ${u.pin}`).join(" · ")}
        </p>
        <div className="row end gap">
          <button type="button" className="btn" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="btn primary">{t("approve")}</button>
        </div>
      </form>
    </Modal>
  );
}

function HeldModal({ list, onResume, onClose }: { list: ParkedSale[]; onResume: (i: number) => void; onClose: () => void }) {
  const { t, L } = useApp();
  return (
    <Modal title={t("held")} onClose={onClose}>
      {list.length === 0 && <p className="muted">{t("nothingHeld")}</p>}
      <div className="list">
        {list.map((p, i) => (
          <button key={i} className="list-item" onClick={() => onResume(i)}>
            <Icon name="pause" size={16} />
            <span>{p.label}</span>
            <span className="muted">{p.lines.map((l) => L(productById.get(l.product.id)!.name)).slice(0, 3).join("، ")}</span>
            <span className="btn sm">{t("resume")}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function CustomerModal({ current, onPick, onClose }: { current?: string; onPick: (id?: string) => void; onClose: () => void }) {
  const { t, world } = useApp();
  return (
    <Modal title={t("chooseCustomer")} onClose={onClose}>
      <div className="list">
        <button className={`list-item ${!current ? "active" : ""}`} onClick={() => onPick(undefined)}>
          <Icon name="user" size={16} /> {t("walkIn")}
        </button>
        {CUSTOMERS.map((c) => (
          <button key={c.id} className={`list-item ${current === c.id ? "active" : ""}`} onClick={() => onPick(c.id)}>
            <Icon name="user" size={16} />
            <span>{c.name}</span>
            <span className="muted num">{c.phone}</span>
            <span className="num">
              {t("balance")} {money(world.customerBalance.get(c.id) ?? 0)} / {money(c.limit)}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function ReturnModal({ branchId, onClose, withApproval }: { branchId: string; onClose: () => void; withApproval: (p: Permission, r: string, run: (a: Actor) => void) => void }) {
  const app = useApp();
  const { t, L, world } = app;
  const recent = useMemo(() => [...world.sales.values()].filter((s) => s.event.branchId === branchId).slice(-8).reverse(), [world, branchId]);
  const [no, setNo] = useState(recent[0]?.event.receiptNo ?? "");
  const saleId = world.salesByReceipt.get(no.trim());
  const rec = saleId ? world.sales.get(saleId) : undefined;
  const [sel, setSel] = useState<Record<string, { qty: number; restock: boolean }>>({});
  useEffect(() => setSel({}), [saleId]);
  const refund = rec
    ? rec.event.lines.reduce((a, l) => {
        const s = sel[l.lineId];
        return a + (s ? Math.round((l.total * s.qty) / l.qty) : 0);
      }, 0)
    : 0;
  const confirm = () => {
    if (!rec || refund <= 0) return;
    const lines = Object.entries(sel)
      .filter(([, v]) => v.qty > 0)
      .map(([lineId, v]) => ({ lineId, qty: v.qty, restocked: v.restock }));
    withApproval("pos.return", t("returns"), (a) => {
      if (!a.permissions.has("pos.return")) throw new PermissionError("pos.return");
      app.addEvent({ t: "return", at: nowLocal(), returnId: uuidv7(), saleId: rec.event.saleId, branchId, cashierId: app.user.id, lines });
      app.beep("pay");
      app.toast("success", `${t("returnDone")} — ${t("refund")} ${money(refund)}`);
      onClose();
    });
  };
  return (
    <Modal title={t("returns")} onClose={onClose} width={620}>
      <input className="search-input bordered" value={no} onChange={(e) => setNo(e.target.value)} placeholder={t("findReceipt")} data-autofocus />
      <div className="chips mt">
        <span className="muted small">{t("recentSales")}:</span>
        {recent.map((s) => (
          <button key={s.event.saleId} className={`chip-btn num ${s.event.receiptNo === no ? "active" : ""}`} onClick={() => setNo(s.event.receiptNo)}>
            {s.event.receiptNo.slice(-6)} · {money(s.event.total)}
          </button>
        ))}
      </div>
      {rec && (
        <table className="table mt">
          <thead>
            <tr>
              <th>{t("item")}</th>
              <th className="end">{t("qty")}</th>
              <th className="end">{t("amount")}</th>
              <th className="end">{t("qtyToReturn")}</th>
              <th>{t("restock")}</th>
            </tr>
          </thead>
          <tbody>
            {rec.event.lines.map((l) => {
              const p = productById.get(l.productId)!;
              const left = l.qty - (rec.returned.get(l.lineId) ?? 0);
              const s = sel[l.lineId];
              return (
                <tr key={l.lineId}>
                  <td>{L(p.name)}</td>
                  <td className="end num">{qtyFmt(l.qty, p.soldByWeight)}</td>
                  <td className="end num">{money(l.total)}</td>
                  <td className="end">
                    {left <= 0 ? (
                      <span className="muted">✓</span>
                    ) : p.soldByWeight ? (
                      <input type="checkbox" checked={!!s} onChange={(e) => setSel({ ...sel, [l.lineId]: e.target.checked ? { qty: left, restock: false } : { qty: 0, restock: false } })} />
                    ) : (
                      <input
                        className="num qty-input"
                        type="number"
                        min={0}
                        max={left / 1000}
                        value={(s?.qty ?? 0) / 1000}
                        onChange={(e) => setSel({ ...sel, [l.lineId]: { qty: Math.min(left, Math.max(0, Math.round(Number(e.target.value)) * 1000)), restock: s?.restock ?? true } })}
                      />
                    )}
                  </td>
                  <td>
                    {s && s.qty > 0 && (
                      <label className="row gap small">
                        <input type="checkbox" checked={s.restock} onChange={(e) => setSel({ ...sel, [l.lineId]: { ...s, restock: e.target.checked } })} />
                        {s.restock ? t("restock") : t("damagedReturn")}
                      </label>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="row between mt">
        <span>
          {t("refund")}: <strong className="num">{money(refund)}</strong>
        </span>
        <button className="btn primary" disabled={refund <= 0} onClick={confirm}>
          <Icon name="undo" size={16} /> {t("confirm")}
        </button>
      </div>
    </Modal>
  );
}

function CameraModal({ onClose, onCode }: { onClose: () => void; onCode: (c: string) => void }) {
  const { t } = useApp();
  const video = useRef<HTMLVideoElement>(null);
  const supported = "BarcodeDetector" in window;
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!supported) return;
    let stream: MediaStream | undefined;
    let stop = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const det = new (window as any).BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "code_128", "qr_code"] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then(async (s) => {
        stream = s;
        if (!video.current) return;
        video.current.srcObject = s;
        await video.current.play();
        while (!stop) {
          const codes = await det.detect(video.current).catch(() => []);
          if (codes[0]) return onCode(codes[0].rawValue);
          await new Promise((r) => setTimeout(r, 250));
        }
      })
      .catch((e) => setErr(String(e)));
    return () => {
      stop = true;
      stream?.getTracks().forEach((x) => x.stop());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title={t("camera")} onClose={onClose}>
      {!supported ? <p className="muted">{t("cameraUnsupported")}</p> : err ? <p className="error-text">{err}</p> : <video ref={video} className="camera" muted playsInline />}
    </Modal>
  );
}

function HelpModal({ onClose }: { onClose: () => void }) {
  const { t, lang } = useApp();
  const ar = lang === "ar";
  const rows: [string, string, string][] = [
    ["Scan", "مسح الباركود: إضافة / زيادة الكمية", "Scan: add item / +1"],
    ["F2", "التركيز على البحث", "Focus search"],
    ["5 * Scan", "كمية ثم مسح", "Quantity × scan"],
    ["+ / −", "زيادة/إنقاص كمية السطر المحدد", "Change selected line qty"],
    ["↑ ↓", "التنقل بين الأسطر", "Move selection"],
    ["F3", "تعديل الكمية / الوزن", "Edit qty / weight"],
    ["F4 / ⇧F4", "خصم السطر / الفاتورة", "Line / invoice discount"],
    ["Del", "حذف السطر (صلاحية)", "Remove line (permission)"],
    ["F6 / ⇧F6", "تعليق / الفواتير المعلقة", "Hold / held sales"],
    ["F7", "اختيار العميل", "Customer"],
    ["F8", "مرتجع", "Return"],
    ["F9", "دفع نقدي", "Pay cash"],
    ["F10 / F11", "بطاقة / محفظة", "Card / wallet"],
    ["⇧F9", "دفع مقسم أو آجل", "Split / on account"],
    ["Enter / Esc", "تأكيد / إغلاق", "Confirm / close"],
  ];
  return (
    <Modal title={t("shortcuts")} onClose={onClose}>
      <table className="table">
        <tbody>
          {rows.map(([k, a, e]) => (
            <tr key={k}>
              <td>
                <Kbd>{k}</Kbd>
              </td>
              <td>{ar ? a : e}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
