import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal, Spinner } from "./ui/bits";
import { useI18n } from "../lib/i18n";
import { api } from "../lib/api";
import { useTemplates } from "../lib/hooks";

export function TemplatePicker({
  workspaceId,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  onClose: () => void;
  onCreated: (collectionId: string) => void;
}) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const { data: templates, isLoading } = useTemplates();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    if (!picked) return;
    setBusy(true);
    try {
      const r = await api.collections.$post({ json: { workspaceId, templateId: picked, lang } });
      if (r.ok) {
        const d = (await r.json()) as { collection?: { id: string } };
        await qc.invalidateQueries({ queryKey: ["collections", workspaceId] });
        if (d.collection?.id) onCreated(d.collection.id);
        onClose();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={t("chooseTemplate")} wide>
      {isLoading ? (
        <div className="grid place-items-center py-16"><Spinner className="size-7 text-primary" /></div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {templates?.map((tpl) => {
              const active = picked === tpl.id;
              return (
                <button
                  key={tpl.id}
                  onClick={() => setPicked(tpl.id)}
                  className={`relative flex flex-col items-start rounded-2xl border p-4 text-start transition hover-lift ${active ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "border-border bg-card hover:border-border-strong"}`}
                >
                  {active && (
                    <span className="absolute end-3 top-3 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-3" />
                    </span>
                  )}
                  <div className="grid size-11 place-items-center rounded-xl bg-secondary text-2xl">{tpl.icon}</div>
                  <h4 className="mt-3 font-display font-bold">{lang === "ar" ? tpl.nameAr : tpl.name}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{lang === "ar" ? tpl.descriptionAr : tpl.description}</p>
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {tpl.fields.slice(0, 4).map((f) => (
                      <span key={f.name} className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{f.name}</span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} className="rounded-xl">{t("cancel")}</Button>
            <Button onClick={create} disabled={!picked || busy} className="rounded-xl bg-primary hover:bg-primary/90">
              {busy ? <Spinner className="size-4" /> : t("use")}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
