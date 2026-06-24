import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDownUp, Download, Filter as FilterIcon, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Modal, Spinner } from "./ui/bits";
import { EditableCell } from "./field-cell";
import { RecordDrawer } from "./record-drawer";
import { useI18n } from "../lib/i18n";
import { api } from "../lib/api";
import { useRecords, type FieldDef, type RecordRow } from "../lib/hooks";
import { runExport, type ExportFormat } from "../lib/export";

const FIELD_TYPES = ["text", "longtext", "number", "date", "checkbox", "select", "url", "email"] as const;
const TYPE_KEY: Record<string, string> = {
  text: "ftText",
  longtext: "ftLongtext",
  number: "ftNumber",
  date: "ftDate",
  checkbox: "ftCheckbox",
  select: "ftSelect",
  url: "ftUrl",
  email: "ftEmail",
};

export function TableView({
  collectionId,
  collectionName,
  fields,
  canEdit,
  canComment,
}: {
  collectionId: string;
  collectionName: string;
  fields: FieldDef[];
  canEdit: boolean;
  canComment: boolean;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: records, isLoading } = useRecords(collectionId);
  const [openRecord, setOpenRecord] = useState<RecordRow | null>(null);
  const [addFieldOpen, setAddFieldOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // filter + sort state
  const [filterFieldId, setFilterFieldId] = useState("");
  const [filterValue, setFilterValue] = useState("");
  const [sortFieldId, setSortFieldId] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [showFilter, setShowFilter] = useState(false);
  const [showSort, setShowSort] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["records", collectionId] });

  const view = useMemo(() => {
    let rows = [...(records ?? [])];
    if (filterFieldId && filterValue.trim()) {
      const q = filterValue.trim().toLowerCase();
      rows = rows.filter((r) => String(r.data[filterFieldId] ?? "").toLowerCase().includes(q));
    }
    if (sortFieldId) {
      const f = fields.find((x) => x.id === sortFieldId);
      rows.sort((a, b) => {
        const av = a.data[sortFieldId];
        const bv = b.data[sortFieldId];
        let cmp: number;
        if (f?.type === "number") cmp = (Number(av) || 0) - (Number(bv) || 0);
        else cmp = String(av ?? "").localeCompare(String(bv ?? ""));
        return sortDir === "asc" ? cmp : -cmp;
      });
    } else {
      rows.sort((a, b) => a.position - b.position);
    }
    return rows;
  }, [records, filterFieldId, filterValue, sortFieldId, sortDir, fields]);

  async function patchCell(recordId: string, fieldId: string, value: unknown) {
    await api.records[":id"].$patch({ param: { id: recordId }, json: { data: { [fieldId]: value } } });
    invalidate();
    setOpenRecord((prev) => (prev && prev.id === recordId ? { ...prev, data: { ...prev.data, [fieldId]: value } } : prev));
  }

  async function addRecord() {
    setBusy(true);
    try {
      await api.records.$post({ json: { collectionId, data: {} } });
      invalidate();
    } finally {
      setBusy(false);
    }
  }

  async function deleteRecord(id: string) {
    if (!confirm(t("confirmDelete"))) return;
    await api.records[":id"].$delete({ param: { id } });
    setOpenRecord(null);
    invalidate();
  }

  async function addField(name: string, type: string) {
    const config = type === "select" ? { options: [] } : {};
    await api.collections[":id"].fields.$post({ param: { id: collectionId }, json: { name, type, config } });
    qc.invalidateQueries({ queryKey: ["collection", collectionId] });
    setAddFieldOpen(false);
  }

  function doExport(format: ExportFormat, scope: "view" | "all") {
    const rows = scope === "all" ? [...(records ?? [])].sort((a, b) => a.position - b.position) : view;
    runExport(format, collectionName, fields, rows);
    setExportOpen(false);
  }

  if (isLoading) return <div className="grid place-items-center py-24"><Spinner className="size-7 text-primary" /></div>;

  return (
    <div className="flex h-full flex-col">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 px-1 pb-3">
        <div className="relative">
          <button
            onClick={() => { setShowFilter((v) => !v); setShowSort(false); }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition ${filterFieldId ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-secondary"}`}
          >
            <FilterIcon className="size-3.5" /> {t("filter")}
          </button>
          {showFilter && (
            <div className="absolute top-full z-20 mt-1.5 w-64 rounded-xl border border-border bg-card p-3 card-shadow-lg start-0">
              <select
                value={filterFieldId}
                onChange={(e) => setFilterFieldId(e.target.value)}
                className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm outline-none focus:border-primary"
              >
                <option value="">{t("noFilter")}</option>
                {fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              {filterFieldId && (
                <Input className="mt-2" value={filterValue} onChange={(e) => setFilterValue(e.target.value)} placeholder={t("search")} autoFocus />
              )}
            </div>
          )}
        </div>

        <div className="relative">
          <button
            onClick={() => { setShowSort((v) => !v); setShowFilter(false); }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition ${sortFieldId ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-secondary"}`}
          >
            <ArrowDownUp className="size-3.5" /> {t("sort")}
          </button>
          {showSort && (
            <div className="absolute top-full z-20 mt-1.5 w-64 rounded-xl border border-border bg-card p-3 card-shadow-lg start-0">
              <select
                value={sortFieldId}
                onChange={(e) => setSortFieldId(e.target.value)}
                className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm outline-none focus:border-primary"
              >
                <option value="">—</option>
                {fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              {sortFieldId && (
                <div className="mt-2 flex gap-1.5">
                  {(["asc", "desc"] as const).map((d) => (
                    <button
                      key={d}
                      onClick={() => setSortDir(d)}
                      className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium ${sortDir === d ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-secondary"}`}
                    >
                      {d === "asc" ? t("ascending") : t("descending")}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {(filterFieldId || sortFieldId) && (
          <button
            onClick={() => { setFilterFieldId(""); setFilterValue(""); setSortFieldId(""); }}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" /> {t("cancel")}
          </button>
        )}

        <div className="relative ms-auto">
          <button
            onClick={() => { setExportOpen((v) => !v); setShowFilter(false); setShowSort(false); }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium transition hover:bg-secondary"
          >
            <Download className="size-3.5" /> {t("export")}
          </button>
          {exportOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setExportOpen(false)} />
              <div className="absolute top-full z-20 mt-1.5 w-60 rounded-xl border border-border bg-card p-2 card-shadow-lg end-0">
                <p className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("exportCurrentView")}
                </p>
                <div className="grid grid-cols-3 gap-1">
                  <ExportBtn label="PDF" onClick={() => doExport("pdf", "view")} />
                  <ExportBtn label="Excel" onClick={() => doExport("xlsx", "view")} />
                  <ExportBtn label="CSV" onClick={() => doExport("csv", "view")} />
                </div>
                <div className="my-1.5 border-t border-border" />
                <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("exportAllRecords")} · {(records ?? []).length} {t("rowsCount")}
                </p>
                <div className="grid grid-cols-3 gap-1">
                  <ExportBtn label="PDF" onClick={() => doExport("pdf", "all")} />
                  <ExportBtn label="Excel" onClick={() => doExport("xlsx", "all")} />
                  <ExportBtn label="CSV" onClick={() => doExport("csv", "all")} />
                </div>
              </div>
            </>
          )}
        </div>

        {canEdit && (
          <Button onClick={addRecord} disabled={busy} className="rounded-lg bg-primary hover:bg-primary/90" size="sm">
            {busy ? <Spinner className="size-4" /> : <Plus className="size-4" />} {t("addRecord")}
          </Button>
        )}
      </div>

      {/* table */}
      <div className="flex-1 overflow-auto rounded-xl border border-border bg-card scrollbar-thin">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10">
            <tr className="bg-secondary">
              <th className="w-10 border-b border-e border-border px-2 py-2.5 text-center text-[11px] font-semibold text-muted-foreground">#</th>
              {fields.map((f) => (
                <th key={f.id} className="min-w-[150px] border-b border-e border-border px-3 py-2.5 text-start font-semibold text-foreground/80">
                  {f.name}
                </th>
              ))}
              {canEdit && (
                <th className="w-12 border-b border-border px-2 py-2.5 text-center">
                  <button onClick={() => setAddFieldOpen(true)} title={t("addField")} className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-card hover:text-primary mx-auto">
                    <Plus className="size-4" />
                  </button>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {view.map((rec, idx) => (
              <tr key={rec.id} className="group cursor-pointer hover:bg-secondary/40" onClick={() => setOpenRecord(rec)}>
                <td className="border-b border-e border-border px-2 py-1.5 text-center text-xs text-muted-foreground">{idx + 1}</td>
                {fields.map((f) => (
                  <td key={f.id} className="border-b border-e border-border px-3 py-1.5 align-middle" onClick={(e) => e.stopPropagation()}>
                    <EditableCell field={f} value={rec.data[f.id]} canEdit={canEdit} onChange={(v) => patchCell(rec.id, f.id, v)} />
                  </td>
                ))}
                {canEdit && <td className="border-b border-border" />}
              </tr>
            ))}
            {view.length === 0 && (
              <tr>
                <td colSpan={fields.length + 2} className="px-4 py-12 text-center text-sm text-muted-foreground">
                  {t("noComments") /* fallback empty */ && "—"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {canEdit && (
          <button onClick={addRecord} disabled={busy} className="flex w-full items-center gap-1.5 px-3 py-2.5 text-sm text-muted-foreground hover:bg-secondary/50 hover:text-primary">
            <Plus className="size-4" /> {t("newRow")}
          </button>
        )}
      </div>

      {openRecord && (
        <RecordDrawer
          record={openRecord}
          fields={fields}
          canEdit={canEdit}
          canComment={canComment}
          onClose={() => setOpenRecord(null)}
          onUpdate={(fieldId, value) => patchCell(openRecord.id, fieldId, value)}
          onDelete={() => deleteRecord(openRecord.id)}
        />
      )}

      {addFieldOpen && <AddFieldModal onClose={() => setAddFieldOpen(false)} onAdd={addField} />}
    </div>
  );
}

function ExportBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="rounded-lg border border-border bg-secondary/40 px-2 py-1.5 text-xs font-semibold text-foreground/80 transition hover:border-primary hover:bg-primary/10 hover:text-primary"
    >
      {label}
    </button>
  );
}

function AddFieldModal({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, type: string) => Promise<void> }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [type, setType] = useState("text");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onAdd(name.trim(), type);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={t("addField")}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t("fieldName")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </Field>
        <Field label={t("fieldType")}>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm outline-none focus:border-primary"
          >
            {FIELD_TYPES.map((ty) => <option key={ty} value={ty}>{t(TYPE_KEY[ty])}</option>)}
          </select>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} className="rounded-xl">{t("cancel")}</Button>
          <Button type="submit" disabled={busy} className="rounded-xl bg-primary hover:bg-primary/90">
            {busy ? <Spinner className="size-4" /> : t("save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
