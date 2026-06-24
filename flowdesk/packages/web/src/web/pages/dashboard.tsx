import { useState } from "react";
import { Link } from "wouter";
import { Plus, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppHeader } from "../components/app-header";
import { Field, Input, Modal, Spinner } from "../components/ui/bits";
import { useI18n } from "../lib/i18n";
import { useCreateWorkspace, useWorkspaces } from "../lib/hooks";

const ICONS = ["🗂️", "🚀", "🎯", "💼", "📦", "🌱", "⚡", "🎨", "🛠️", "📊"];

export default function Dashboard() {
  const { t } = useI18n();
  const { data: workspaces, isLoading } = useWorkspaces();
  const create = useCreateWorkspace();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("🗂️");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await create.mutateAsync({ name: name.trim(), icon });
    setName("");
    setIcon("🗂️");
    setOpen(false);
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-10">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight">{t("yourWorkspaces")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("tagline")}</p>
          </div>
          <Button onClick={() => setOpen(true)} className="rounded-xl bg-primary hover:bg-primary/90">
            <Plus className="size-4" /> {t("newWorkspace")}
          </Button>
        </div>

        {isLoading ? (
          <div className="grid place-items-center py-24"><Spinner className="size-7 text-primary" /></div>
        ) : workspaces && workspaces.length > 0 ? (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {workspaces.map((w) => (
              <Link key={w.id} href={`/app/w/${w.id}`}>
                <div className="group cursor-pointer rounded-2xl border border-border bg-card p-6 card-shadow hover-lift">
                  <div className="flex items-start justify-between">
                    <div className="grid size-12 place-items-center rounded-xl bg-secondary text-2xl">{w.icon}</div>
                    <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t(w.role)}
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-lg font-bold">{w.name}</h3>
                  <div className="mt-4 flex items-center gap-1 text-sm font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">
                    {t("open")} <ArrowRight className="size-3.5 rtl:rotate-180" />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="mt-10 grid place-items-center rounded-2xl border border-dashed border-border-strong bg-card py-20 text-center">
            <div className="text-5xl">🗂️</div>
            <p className="mt-4 max-w-xs text-muted-foreground">{t("noWorkspaces")}</p>
            <Button onClick={() => setOpen(true)} className="mt-5 rounded-xl bg-primary hover:bg-primary/90">
              <Plus className="size-4" /> {t("newWorkspace")}
            </Button>
          </div>
        )}
      </main>

      <Modal open={open} onClose={() => setOpen(false)} title={t("createWorkspace")}>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <span className="text-sm font-medium">{t("workspaceName")}</span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ICONS.map((i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setIcon(i)}
                  className={`grid size-9 place-items-center rounded-lg text-lg transition ${
                    icon === i ? "bg-primary/10 ring-2 ring-primary" : "bg-secondary hover:bg-secondary/70"
                  }`}
                >
                  {i}
                </button>
              ))}
            </div>
          </div>
          <Field label={t("workspaceName")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus required placeholder="—" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} className="rounded-xl">{t("cancel")}</Button>
            <Button type="submit" disabled={create.isPending} className="rounded-xl bg-primary hover:bg-primary/90">
              {create.isPending ? <Spinner className="size-4" /> : t("createWorkspace")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
