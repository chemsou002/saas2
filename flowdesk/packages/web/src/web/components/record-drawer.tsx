import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Send, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "./ui/bits";
import { EditableCell } from "./field-cell";
import { useI18n } from "../lib/i18n";
import { api } from "../lib/api";
import { authClient } from "../lib/auth";
import { useComments, type FieldDef, type RecordRow } from "../lib/hooks";

export function RecordDrawer({
  record,
  fields,
  canEdit,
  canComment,
  onClose,
  onUpdate,
  onDelete,
}: {
  record: RecordRow;
  fields: FieldDef[];
  canEdit: boolean;
  canComment: boolean;
  onClose: () => void;
  onUpdate: (fieldId: string, value: unknown) => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: comments, isLoading } = useComments(record.id);
  const { data: session } = authClient.useSession();
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      await api.comments.$post({ json: { recordId: record.id, body: body.trim() } });
      setBody("");
      qc.invalidateQueries({ queryKey: ["comments", record.id] });
    } finally {
      setSending(false);
    }
  }

  async function delComment(id: string) {
    await api.comments[":id"].$delete({ param: { id } });
    qc.invalidateQueries({ queryKey: ["comments", record.id] });
  }

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="flex-1 bg-black/20 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="flex h-full w-full max-w-md flex-col border-s border-border bg-card card-shadow-lg anim-up">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h3 className="font-display font-bold">{t("recordDetails")}</h3>
          <div className="flex items-center gap-1">
            {canEdit && (
              <button onClick={onDelete} className="rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" title={t("delete")}>
                <Trash2 className="size-4" />
              </button>
            )}
            <button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin">
          {/* fields */}
          <div className="space-y-3.5 px-5 py-5">
            {fields.map((f) => (
              <div key={f.id} className="grid grid-cols-[110px_1fr] items-start gap-3">
                <span className="pt-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{f.name}</span>
                <div className="rounded-lg border border-border bg-muted/50 px-2.5 py-1.5">
                  <EditableCell field={f} value={record.data[f.id]} canEdit={canEdit} onChange={(v) => onUpdate(f.id, v)} />
                </div>
              </div>
            ))}
          </div>

          {/* comments */}
          <div className="border-t border-border px-5 py-4">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("comments")}</h4>
            <div className="mt-3 space-y-3">
              {isLoading ? (
                <Spinner className="size-5 text-primary" />
              ) : comments && comments.length > 0 ? (
                comments.map((c) => (
                  <div key={c.id} className="group flex gap-2.5">
                    <div className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-xs font-bold text-primary">
                      {c.authorName[0]?.toUpperCase()}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="text-sm font-semibold">{c.authorName}</span>
                        <span className="text-[11px] text-muted-foreground">{new Date(c.createdAt).toLocaleDateString()}</span>
                        {c.authorId === session?.user?.id && (
                          <button onClick={() => delComment(c.id)} className="ms-auto text-[11px] text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100">
                            {t("delete")}
                          </button>
                        )}
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-foreground/90">{c.body}</p>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">{t("noComments")}</p>
              )}
            </div>
          </div>
        </div>

        {canComment && (
          <form onSubmit={send} className="border-t border-border p-3">
            <div className="flex items-end gap-2">
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t("writeComment")}
                rows={1}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(e);
                  }
                }}
                className="flex-1 resize-none rounded-xl border border-border bg-card px-3 py-2 text-sm outline-none focus:border-primary"
              />
              <Button type="submit" size="icon" disabled={sending || !body.trim()} className="size-9 rounded-xl bg-primary hover:bg-primary/90">
                {sending ? <Spinner className="size-4" /> : <Send className="size-4 rtl:rotate-180" />}
              </Button>
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}
