import { useEffect, useState } from "react";
import type { Permission } from "@market/core";
import { actorOf, BRANCHES, USERS } from "./data";
import { Dashboard } from "./dashboard";
import type { Key } from "./i18n";
import { Inventory } from "./inventory";
import { PosScreen } from "./pos";
import { Reports } from "./reports";
import { useApp } from "./store";
import { Icon, Modal } from "./ui";

type Page = "pos" | "dashboard" | "inventory" | "reports";
const NAV: { id: Page; icon: string; label: Key; perm: Permission[] }[] = [
  { id: "pos", icon: "cart", label: "pos", perm: ["pos.sell"] },
  { id: "dashboard", icon: "chart", label: "dashboard", perm: ["reports.sales", "reports.profit"] },
  { id: "inventory", icon: "box", label: "inventory", perm: ["inventory.read"] },
  { id: "reports", icon: "file", label: "reports", perm: ["reports.profit"] },
];

export function App() {
  const app = useApp();
  const { t, L, user } = app;
  const [page, setPage] = useState<Page>(() => (location.hash.slice(1) as Page) || "pos");
  const [modal, setModal] = useState<null | "user" | "settings">(null);
  useEffect(() => {
    location.hash = page;
  }, [page]);
  const allowed = NAV.filter((n) => n.perm.some((p) => app.can(p)));
  useEffect(() => {
    if (!allowed.some((n) => n.id === page) && allowed[0]) setPage(allowed[0].id);
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const branch = BRANCHES.find((b) => b.id === user.branchId)!;

  return (
    <div className="shell">
      <nav className="sidebar no-print">
        <div className="brand">
          <div className="logo">س</div>
          <div>
            <strong>{app.lang === "ar" ? "سوق" : "Souq"}</strong>
            <span className="muted small">{app.lang === "ar" ? "نظام السوبرماركت" : "Supermarket OS"}</span>
          </div>
        </div>
        {NAV.map((n) => {
          const ok = allowed.includes(n);
          return (
            <button key={n.id} className={`nav ${page === n.id ? "active" : ""}`} onClick={() => setPage(n.id)} disabled={!ok} title={ok ? "" : t("noAccess")}>
              <Icon name={ok ? n.icon : "lock"} />
              <span>{t(n.label)}</span>
            </button>
          );
        })}
        <div className="spacer" />
        <button className="nav" onClick={() => setModal("settings")}>
          <Icon name="gear" />
          <span>{t("settings")}</span>
        </button>
      </nav>
      <div className="main">
        <header className="topbar no-print">
          <div className="row gap">
            <span className="chip">{L(branch.name)}</span>
            <span className="chip num">T02</span>
            <button className={`chip-btn conn ${app.online ? "on" : "off"}`} onClick={() => app.setSimOffline(!app.simOffline)} title={t("simulateOffline")} data-testid="conn">
              <Icon name={app.online ? "wifi" : "wifiOff"} size={15} />
              {app.online ? t("online") : t("offline")}
              {app.pendingOps > 0 && (
                <span className="pending num">
                  · {app.pendingOps} {t("pending")}
                </span>
              )}
            </button>
          </div>
          <div className="row gap">
            <button className="icon-btn" onClick={() => app.patch({ lang: app.lang === "ar" ? "en" : "ar" })} title="AR / EN">
              <Icon name="globe" />
              <span className="small">{app.lang === "ar" ? "EN" : "ع"}</span>
            </button>
            <button className="icon-btn" onClick={() => app.patch({ theme: app.theme === "dark" ? "light" : "dark" })} title={t("theme")}>
              <Icon name={app.theme === "dark" ? "sun" : "moon"} />
            </button>
            <button className="user-btn" onClick={() => setModal("user")} data-testid="user-btn">
              <Icon name="user" size={16} />
              {L(user.name)}
            </button>
          </div>
        </header>
        <main className="content">
          {page === "pos" && <PosScreen />}
          {page === "dashboard" && <Dashboard />}
          {page === "inventory" && <Inventory />}
          {page === "reports" && <Reports />}
        </main>
      </div>
      <div className="toasts no-print" aria-live="polite">
        {app.toasts.map((x) => (
          <div key={x.id} className={`toast ${x.kind}`}>
            <Icon name={x.kind === "success" ? "check" : x.kind === "info" ? "check" : "alert"} size={16} />
            {x.text}
          </div>
        ))}
      </div>
      {modal === "user" && <UserModal onClose={() => setModal(null)} />}
      {modal === "settings" && <SettingsModal onClose={() => setModal(null)} />}
    </div>
  );
}

function UserModal({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const { t, L } = app;
  const [pick, setPick] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState(false);
  const u = USERS.find((x) => x.id === pick);
  return (
    <Modal title={t("switchUser")} onClose={onClose} width={520}>
      {!u ? (
        <div className="user-grid">
          {USERS.map((x) => {
            const a = actorOf(x);
            return (
              <button key={x.id} className={`user-card ${x.id === app.user.id ? "active" : ""}`} onClick={() => setPick(x.id)} data-testid={`user-${x.id}`}>
                <Icon name="user" size={22} />
                <strong>{L(x.name)}</strong>
                <span className="muted small">
                  {L(BRANCHES.find((b) => b.id === x.branchId)!.name)} · PIN {x.pin}
                </span>
                <span className="muted small">
                  {a.permissions.has("reports.profit") ? "💰" : ""} {a.permissions.has("pos.sell") ? "🛒" : ""} {a.permissions.has("inventory.read") ? "📦" : ""}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pin !== u.pin) {
              setErr(true);
              app.beep("error");
              return;
            }
            app.patch({ userId: u.id });
            app.toast("success", L(u.name));
            onClose();
          }}
        >
          <p>
            <strong>{L(u.name)}</strong>
          </p>
          <input className="num big-input pin" type="password" inputMode="numeric" value={pin} onChange={(e) => (setPin(e.target.value), setErr(false))} placeholder="PIN" data-autofocus data-testid="pin" />
          {err && <div className="error-text">{t("wrongPin")}</div>}
          <p className="muted small">Demo PIN: {u.pin}</p>
          <div className="row end gap">
            <button type="button" className="btn" onClick={() => setPick(null)}>
              {t("cancel")}
            </button>
            <button className="btn primary">{t("confirm")}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function SettingsModal({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const { t } = app;
  const admin = app.can("settings.manage");
  return (
    <Modal title={t("settings")} onClose={onClose} width={480}>
      <div className="form">
        <label>
          {t("theme")}
          <div className="seg">
            {(["light", "dark"] as const).map((x) => (
              <button key={x} className={app.theme === x ? "active" : ""} onClick={() => app.patch({ theme: x })}>
                <Icon name={x === "light" ? "sun" : "moon"} size={14} /> {t(x)}
              </button>
            ))}
          </div>
        </label>
        <label>
          Language / اللغة
          <div className="seg">
            {(["ar", "en"] as const).map((x) => (
              <button key={x} className={app.lang === x ? "active" : ""} onClick={() => app.patch({ lang: x })}>
                {x === "ar" ? "العربية" : "English"}
              </button>
            ))}
          </div>
        </label>
        {admin ? (
          <>
            <label>
              {t("costMethod")}
              <div className="seg">
                {(["WAC", "FIFO"] as const).map((x) => (
                  <button key={x} className={app.costMethod === x ? "active" : ""} onClick={() => app.patch({ costMethod: x })}>
                    {x === "WAC" ? t("wac") : t("fifo")}
                  </button>
                ))}
              </div>
            </label>
            <label className="row gap">
              <input type="checkbox" checked={app.lossesInCogs} onChange={(e) => app.patch({ lossesInCogs: e.target.checked })} />
              {t("lossesInCogs")}
            </label>
            <label>
              {t("alertDays")}
              <input type="number" min={0} max={60} value={app.alertDays} onChange={(e) => app.patch({ alertDays: Math.max(0, Number(e.target.value)) })} />
            </label>
            <label>
              {t("cashIncrement")}
              <select value={app.cashIncrement} onChange={(e) => app.patch({ cashIncrement: Number(e.target.value) })}>
                {[1, 5, 10, 25, 50].map((x) => (
                  <option key={x} value={x}>
                    {(x / 100).toFixed(2)}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="btn danger"
              onClick={() => {
                if (!confirm(t("resetConfirm"))) return;
                localStorage.removeItem("souq-pos-v1");
                location.reload();
              }}
            >
              <Icon name="trash" size={16} /> {t("resetDemo")}
            </button>
          </>
        ) : (
          <p className="muted small">
            <Icon name="lock" size={14} /> {t("permDenied")}: settings.manage
          </p>
        )}
        <p className="muted small">{t("demoNote")}</p>
      </div>
    </Modal>
  );
}
