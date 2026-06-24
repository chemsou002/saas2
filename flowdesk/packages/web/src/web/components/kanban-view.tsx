import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "./ui/bits";
import { SelectChip } from "./field-cell";
import { RecordDrawer } from "./record-drawer";
import { useI18n } from "../lib/i18n";
import { api } from "../lib/api";
import { useRecords, type Collection, type FieldDef, type RecordRow, type SelectOption } from "../lib/hooks";

export function KanbanView({
  collection,
  fields,
  canEdit,
  canComment,
}: {
  collection: Collection;
  fields: FieldDef[];
  canEdit: boolean;
  canComment: boolean;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: records, isLoading } = useRecords(collection.id);
  const [openRecord, setOpenRecord] = useState<RecordRow | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string>("");

  const groupField = fields.find((f) => f.id === collection.kanbanFieldId);
  const options: SelectOption[] = groupField?.config.options ?? [];
  // title = first text-like field that's not the group field
  const titleField = fields.find((f) => f.id !== groupField?.id && (f.type === "text" || f.type === "longtext")) ?? fields[0];

  const invalidate = () => qc.invalidateQueries({ queryKey: ["records", collection.id] });

  const columns = useMemo(() => {
    const cols: { key: string; option?: SelectOption; rows: RecordRow[] }[] = [
      { key: "__none__", rows: [] },
      ...options.map((o) => ({ key: o.label, option: o, rows: [] as RecordRow[] })),
    ];
    const byKey = new Map(cols.map((c) => [c.key, c]));
    for (const r of [...(records ?? [])].sort((a, b) => a.position - b.position)) {
      const v = groupField ? (r.data[groupField.id] as string) : "";
      (byKey.get(v) ?? byKey.get("__none__"))!.rows.push(r);
    }
    return cols;
  }, [records, options, groupField]);

  async function onDrop(colKey: string) {
    if (!dragId || !groupField) return;
    const newVal = colKey === "__none__" ? null : colKey;
    const rec = records?.find((r) => r.id === dragId);
    setDragId(null);
    setOverCol("");
    if (!rec || rec.data[groupField.id] === newVal) {
      if (rec && rec.data[groupField.id] === newVal) return;
    }
    const target = columns.find((c) => c.key === colKey);
    const position = target ? target.rows.length : 0;
    await api.records.reorder.$post({ json: { updates: [{ id: dragId, position, data: { [groupField.id]: newVal } }] } });
    invalidate();
  }

  async function patchCell(recordId: string, fieldId: string, value: unknown) {
    await api.records[":id"].$patch({ param: { id: recordId }, json: { data: { [fieldId]: value } } });
    invalidate();
    setOpenRecord((prev) => (prev && prev.id === recordId ? { ...prev, data: { ...prev.data, [fieldId]: value } } : prev));
  }

  async function deleteRecord(id: string) {
    if (!confirm(t("confirmDelete"))) return;
    await api.records[":id"].$delete({ param: { id } });
    setOpenRecord(null);
    invalidate();
  }

  async function addCard(colKey: string) {
    const data = groupField && colKey !== "__none__" ? { [groupField.id]: colKey } : {};
    await api.records.$post({ json: { collectionId: collection.id, data } });
    invalidate();
  }

  if (isLoading) return <div className="grid place-items-center py-24"><Spinner className="size-7 text-primary" /></div>;

  return (
    <div className="h-full overflow-x-auto scrollbar-thin">
      <div className="flex h-full gap-4 pb-2">
        {columns.map((col) => (
          <div
            key={col.key}
            onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOverCol(col.key); } }}
            onDragLeave={() => setOverCol((c) => (c === col.key ? "" : c))}
            onDrop={() => onDrop(col.key)}
            className={`flex w-72 shrink-0 flex-col rounded-2xl border p-3 transition ${overCol === col.key ? "border-primary bg-primary/5" : "border-border bg-secondary/40"}`}
          >
            <div className="flex items-center justify-between px-1 pb-2.5">
              <div className="flex items-center gap-2">
                {col.option ? <SelectChip option={col.option} /> : <span className="text-sm font-semibold text-muted-foreground">—</span>}
                <span className="text-xs text-muted-foreground">{col.rows.length}</span>
              </div>
            </div>

            <div className="flex flex-1 flex-col gap-2 overflow-y-auto scrollbar-thin">
              {col.rows.map((rec) => {
                const title = titleField ? String(rec.data[titleField.id] ?? "") : "";
                return (
                  <div
                    key={rec.id}
                    draggable={canEdit}
                    onDragStart={() => setDragId(rec.id)}
                    onDragEnd={() => { setDragId(null); setOverCol(""); }}
                    onClick={() => setOpenRecord(rec)}
                    className={`cursor-pointer rounded-xl border border-border bg-card p-3 card-shadow transition hover-lift ${dragId === rec.id ? "opacity-40" : ""}`}
                  >
                    <p className="line-clamp-2 text-sm font-medium text-foreground">{title || t("newRow")}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {fields
                        .filter((f) => f.id !== titleField?.id && f.id !== groupField?.id)
                        .slice(0, 3)
                        .map((f) => {
                          const v = rec.data[f.id];
                          if (v === undefined || v === null || v === "") return null;
                          if (f.type === "select") {
                            const opt = f.config.options?.find((o) => o.label === v);
                            return opt ? <SelectChip key={f.id} option={opt} /> : null;
                          }
                          if (f.type === "checkbox") return v ? <span key={f.id} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{f.name}</span> : null;
                          return <span key={f.id} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{String(v)}</span>;
                        })}
                    </div>
                  </div>
                );
              })}
            </div>

            {canEdit && (
              <Button variant="ghost" size="sm" onClick={() => addCard(col.key)} className="mt-2 w-full justify-start rounded-lg text-muted-foreground hover:text-primary">
                <Plus className="size-4" /> {t("addRecord")}
              </Button>
            )}
          </div>
        ))}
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
    </div>
  );
}
