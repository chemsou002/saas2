import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

// --- icons (inline, stroke-based) ------------------------------------------
const paths: Record<string, string> = {
  cart: "M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6 M9 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2z M18 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  chart: "M3 3v18h18 M7 15l4-4 3 3 5-6",
  box: "M21 8l-9-5-9 5 9 5 9-5z M3 8v8l9 5 9-5V8 M12 13v8",
  file: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6 M8 13h8 M8 17h5",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  wifi: "M5 12.5a10 10 0 0 1 14 0 M8.5 16a5 5 0 0 1 7 0 M12 19.5h.01 M2 9a15 15 0 0 1 20 0",
  wifiOff: "M2 2l20 20 M8.5 16a5 5 0 0 1 7 0 M12 19.5h.01 M5 12.5a10 10 0 0 1 4.2-2.6 M19 12.5a10 10 0 0 0-2.3-1.7 M2 9a15 15 0 0 1 4.3-2.8 M10.7 5.1A15 15 0 0 1 22 9",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  globe: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M2 12h20 M12 2a15 15 0 0 1 4 10 15 15 0 0 1-4 10 15 15 0 0 1-4-10 15 15 0 0 1 4-10z",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  scan: "M3 7V5a2 2 0 0 1 2-2h2 M17 3h2a2 2 0 0 1 2 2v2 M21 17v2a2 2 0 0 1-2 2h-2 M7 21H5a2 2 0 0 1-2-2v-2 M7 8v8 M11 8v8 M14 8v8 M17 8v8",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  pause: "M10 4H6v16h4z M18 4h-4v16h4z",
  undo: "M3 7v6h6 M21 17a9 9 0 0 0-15-6.7L3 13",
  x: "M18 6L6 18 M6 6l12 12",
  plus: "M12 5v14 M5 12h14",
  minus: "M5 12h14",
  trash: "M3 6h18 M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  printer: "M6 9V2h12v7 M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2 M6 14h12v8H6z",
  alert: "M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z M12 9v4 M12 17h.01",
  check: "M20 6L9 17l-5-5",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3",
  percent: "M19 5L5 19 M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M17.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  keyboard: "M20 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z M6 9h.01 M10 9h.01 M14 9h.01 M18 9h.01 M7 15h10",
  scale: "M12 3v18 M5 7h14 M5 7l-3 7a4 4 0 0 0 6 0z M19 7l-3 7a4 4 0 0 0 6 0z",
  truck: "M1 3h15v13H1z M16 8h4l3 3v5h-7z M5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2",
  lock: "M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2z M7 11V7a5 5 0 0 1 10 0v4",
};
export function Icon({ name, size = 18, className }: { name: keyof typeof paths | string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {(paths[name] ?? "").split(" M").map((d, i) => (
        <path key={i} d={i ? "M" + d : d} />
      ))}
    </svg>
  );
}

// --- modal ---------------------------------------------------------------
export function Modal({ title, onClose, children, width = 480, footer, tone }: { title: ReactNode; onClose: () => void; children: ReactNode; width?: number; footer?: ReactNode; tone?: "danger" | "warning" }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("[data-autofocus], input, button.primary, select, button");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      prev?.focus?.();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`modal ${tone ?? ""}`} style={{ width }} role="dialog" aria-modal="true">
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

/** isolated LTR run — keeps "2026-10-01 → 2026-10-31" and times in order inside Arabic text */
export function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span dir="ltr" className={`num ${className ?? ""}`}>
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}

// --- KPI tile ------------------------------------------------------------
export function Kpi({ label, value, sub, delta, goodWhenUp = true, tone }: { label: string; value: string; sub?: ReactNode; delta?: { text: string; bps: number | null }; goodWhenUp?: boolean; tone?: "loss" }) {
  const dir = delta?.bps == null ? 0 : Math.sign(delta.bps);
  const good = dir === 0 ? null : (dir > 0) === goodWhenUp;
  return (
    <div className="kpi card">
      <div className="kpi-label">{label}</div>
      <div className={`kpi-value num ${tone ?? ""}`}>{value}</div>
      <div className="kpi-sub">
        {delta && (
          <span className={`delta ${good === null ? "" : good ? "good" : "bad"}`}>
            {dir > 0 ? "▲" : dir < 0 ? "▼" : "•"} {delta.text}
          </span>
        )}
        {sub && <span className="muted">{sub}</span>}
      </div>
    </div>
  );
}

// --- charts (single-series, one y-axis, hover tooltip) --------------------
export interface Point {
  x: string; // label
  y: number;
  tip: ReactNode;
  highlight?: boolean;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, e!.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * e).find((m) => m >= v)!;
};

export function BarChart({ data, height = 220, fmtY, label }: { data: Point[]; height?: number; fmtY: (v: number) => string; label: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 48,
    padB = 26,
    padT = 10,
    padR = 8;
  const max = niceMax(Math.max(0, ...data.map((d) => d.y)));
  const min = Math.min(0, ...data.map((d) => d.y));
  const range = max - min || 1;
  const H = height - padB - padT;
  const W = w - padL - padR;
  const band = W / Math.max(1, data.length);
  const bw = Math.max(2, Math.min(28, band - 2));
  const y = (v: number) => padT + H - ((v - min) / range) * H;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + f * range);
  const step = Math.ceil(data.length / Math.max(1, Math.floor(W / 56)));
  return (
    <div className="chart" ref={ref} dir="ltr" aria-label={label} role="img">
      <svg width={w} height={height} onMouseLeave={() => setHover(null)}>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={padL} x2={w - padR} y1={y(v)} y2={y(v)} className={v === 0 ? "axis" : "grid"} />
            <text x={padL - 6} y={y(v) + 4} textAnchor="end" className="tick">
              {fmtY(v)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = padL + i * band + (band - bw) / 2;
          const y0 = y(0),
            y1 = y(d.y);
          const top = Math.min(y0, y1),
            h = Math.max(1, Math.abs(y1 - y0));
          const r = Math.min(4, bw / 2, h);
          const up = d.y >= 0;
          const path = up
            ? `M${x},${y0} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y0} Z`
            : `M${x},${y0} V${top + h - r} Q${x},${top + h} ${x + r},${top + h} H${x + bw - r} Q${x + bw},${top + h} ${x + bw},${top + h - r} V${y0} Z`;
          return (
            <g key={i}>
              <path d={path} className={`bar ${d.y < 0 ? "neg" : ""} ${d.highlight ? "hl" : ""} ${hover === i ? "hover" : ""}`} />
              <rect x={padL + i * band} y={padT} width={band} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
              {i % step === 0 && (
                <text x={x + bw / 2} y={height - 8} textAnchor="middle" className="tick">
                  {d.x}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] && (
        <div className="tooltip" style={{ left: Math.min(w - 170, Math.max(0, padL + hover * band + band / 2 - 80)), top: 4 }}>
          {data[hover]!.tip}
        </div>
      )}
    </div>
  );
}

export function LineChart({ data, height = 160, fmtY, label }: { data: Point[]; height?: number; fmtY: (v: number) => string; label: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 48,
    padB = 26,
    padT = 10,
    padR = 12;
  const vals = data.map((d) => d.y);
  const max = niceMax(Math.max(1, ...vals));
  const min = Math.min(0, ...vals);
  const range = max - min || 1;
  const H = height - padB - padT,
    W = w - padL - padR;
  const x = (i: number) => padL + (data.length <= 1 ? W / 2 : (i / (data.length - 1)) * W);
  const y = (v: number) => padT + H - ((v - min) / range) * H;
  const d = data.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.y)}`).join(" ");
  const step = Math.ceil(data.length / Math.max(1, Math.floor(W / 56)));
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / W) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  return (
    <div className="chart" ref={ref} dir="ltr" aria-label={label} role="img">
      <svg width={w} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((f, i) => {
          const v = min + f * range;
          return (
            <g key={i}>
              <line x1={padL} x2={w - padR} y1={y(v)} y2={y(v)} className={v === 0 ? "axis" : "grid"} />
              <text x={padL - 6} y={y(v) + 4} textAnchor="end" className="tick">
                {fmtY(v)}
              </text>
            </g>
          );
        })}
        <path d={d} className="line" />
        {data.map((p, i) =>
          i % step === 0 ? (
            <text key={i} x={x(i)} y={height - 8} textAnchor="middle" className="tick">
              {p.x}
            </text>
          ) : null,
        )}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + H} className="crosshair" />
            <circle cx={x(hover)} cy={y(data[hover]!.y)} r={4.5} className="dot" />
          </g>
        )}
      </svg>
      {hover !== null && data[hover] && (
        <div className="tooltip" style={{ left: Math.min(w - 170, Math.max(0, x(hover) - 80)), top: 4 }}>
          {data[hover]!.tip}
        </div>
      )}
    </div>
  );
}

export function HBar({ value, max, tone }: { value: number; max: number; tone?: "loss" | "warn" }) {
  const w = max > 0 ? Math.max(0, (value / max) * 100) : 0;
  return (
    <div className="hbar">
      <div className={`hbar-fill ${tone ?? ""}`} style={{ inlineSize: `${w}%` }} />
    </div>
  );
}

// --- CSV export (UTF-8 BOM so Excel opens Arabic correctly) ---------------
export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const blob = new Blob(["﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
