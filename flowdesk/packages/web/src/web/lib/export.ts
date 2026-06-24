import type { FieldDef, RecordRow } from "./hooks";

export type ExportFormat = "pdf" | "xlsx" | "csv";

// Theme colors (cream / green / yellow) matching the app
const GREEN: [number, number, number] = [31, 77, 58]; // #1F4D3A
const CREAM: [number, number, number] = [244, 241, 234]; // #F4F1EA
const INK: [number, number, number] = [38, 38, 36];

function cellToString(field: FieldDef, value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  switch (field.type) {
    case "checkbox":
      return value ? "✓" : "";
    case "select": {
      const opts = (field.config as { options?: { id?: string; value?: string; label?: string }[] } | undefined)?.options ?? [];
      const match = opts.find((o) => o.id === value || o.value === value || o.label === value);
      return match?.label ?? match?.value ?? String(value);
    }
    case "date": {
      const d = new Date(String(value));
      return isNaN(d.getTime()) ? String(value) : d.toLocaleDateString();
    }
    default:
      return String(value);
  }
}

/** Build a 2D matrix: header row + data rows. */
export function buildMatrix(fields: FieldDef[], rows: RecordRow[]): { headers: string[]; body: string[][] } {
  const headers = ["#", ...fields.map((f) => f.name)];
  const body = rows.map((r, i) => [String(i + 1), ...fields.map((f) => cellToString(f, r.data[f.id]))]);
  return { headers, body };
}

function timestamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportCSV(name: string, fields: FieldDef[], rows: RecordRow[]) {
  const { headers, body } = buildMatrix(fields, rows);
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [headers, ...body].map((r) => r.map(esc).join(","));
  const csv = "\uFEFF" + lines.join("\r\n"); // BOM for Excel/Arabic
  download(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${name}-${timestamp()}.csv`);
}

export async function exportXLSX(name: string, fields: FieldDef[], rows: RecordRow[]) {
  const XLSX = await import("xlsx");
  const { headers, body } = buildMatrix(fields, rows);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...body]);
  ws["!cols"] = headers.map((h, i) => ({
    wch: i === 0 ? 5 : Math.min(40, Math.max(h.length + 2, ...body.map((r) => (r[i] ?? "").length + 2))),
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31) || "Sheet1");
  XLSX.writeFile(wb, `${name}-${timestamp()}.xlsx`);
}

export async function exportPDF(name: string, fields: FieldDef[], rows: RecordRow[]) {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const autoTable = autoTableMod.default;
  const { headers, body } = buildMatrix(fields, rows);
  const landscape = headers.length > 5;
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  // Title band (green) with yellow accent meta
  doc.setFillColor(...GREEN);
  doc.rect(0, 0, pageW, 56, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(name, 40, 30);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(245, 197, 66);
  doc.text(`FlowDesk  •  ${rows.length} records  •  ${new Date().toLocaleDateString()}`, 40, 45);

  autoTable(doc, {
    head: [headers],
    body,
    startY: 72,
    margin: { left: 40, right: 40 },
    styles: { fontSize: 9, cellPadding: 6, textColor: INK, lineColor: [222, 218, 207], lineWidth: 0.5 },
    headStyles: { fillColor: GREEN, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 9.5 },
    alternateRowStyles: { fillColor: CREAM },
    columnStyles: { 0: { cellWidth: 28, halign: "center", textColor: [140, 140, 135] } },
    theme: "grid",
  });

  doc.save(`${name}-${timestamp()}.pdf`);
}

export function runExport(format: ExportFormat, name: string, fields: FieldDef[], rows: RecordRow[]) {
  const safe = name.trim() || "export";
  if (format === "csv") return exportCSV(safe, fields, rows);
  if (format === "xlsx") return exportXLSX(safe, fields, rows);
  return exportPDF(safe, fields, rows);
}
