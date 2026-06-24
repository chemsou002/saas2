import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { ArrowLeft, LayoutGrid, Plus, Table2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppHeader } from "../components/app-header";
import { Spinner } from "../components/ui/bits";
import { TableView } from "../components/table-view";
import { KanbanView } from "../components/kanban-view";
import { MembersModal } from "../components/members-modal";
import { TemplatePicker } from "../components/template-picker";
import { useI18n } from "../lib/i18n";
import { useCollection, useCollections } from "../lib/hooks";

export default function Workspace() {
  const { t } = useI18n();
  const [, params] = useRoute("/app/w/:id");
  const workspaceId = params?.id ?? "";
  const { data: collections, isLoading } = useCollections(workspaceId);

  const [activeId, setActiveId] = useState<string>("");
  const [view, setView] = useState<"table" | "kanban">("table");
  const [showMembers, setShowMembers] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);

  const { data: activeCollection } = useCollection(activeId);
  const myRole = activeCollection?.role ?? "viewer";

  useEffect(() => {
    if (!activeId && collections && collections.length > 0) setActiveId(collections[0].id);
  }, [collections, activeId]);

  return (
    <div className="flex h-screen flex-col bg-background">
      <AppHeader>
        <Link href="/app" className="ms-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground">
          <ArrowLeft className="size-4 rtl:rotate-180" /> {t("back")}
        </Link>
      </AppHeader>

      <div className="flex flex-1 overflow-hidden">
        {/* sidebar */}
        <aside className="flex w-[260px] shrink-0 flex-col border-e border-border bg-card">
          <div className="flex items-center justify-between px-4 py-3.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("collections")}</span>
            <button onClick={() => setShowTemplates(true)} title={t("newCollection")} className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-primary">
              <Plus className="size-4" />
            </button>
          </div>

          <div className="flex-1 space-y-0.5 overflow-y-auto px-2 scrollbar-thin">
            {isLoading ? (
              <div className="grid place-items-center py-8"><Spinner className="size-5 text-primary" /></div>
            ) : collections && collections.length > 0 ? (
              collections.map((c) => (
                <button
                  key={c.id}
                  onClick={() => { setActiveId(c.id); setView("table"); }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${activeId === c.id ? "bg-primary/10 text-primary" : "text-foreground/80 hover:bg-secondary"}`}
                >
                  <span className="text-base">{c.icon}</span>
                  <span className="truncate">{c.name}</span>
                </button>
              ))
            ) : (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">{t("noCollections")}</p>
            )}
          </div>

          <div className="border-t border-border p-2">
            <button onClick={() => setShowMembers(true)} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground/80 hover:bg-secondary">
              <Users className="size-4" /> {t("members")}
            </button>
          </div>
        </aside>

        {/* main */}
        <main className="flex flex-1 flex-col overflow-hidden p-5">
          {activeId ? (
            <CollectionPane collectionId={activeId} view={view} setView={setView} />
          ) : !isLoading && (
            <div className="grid flex-1 place-items-center">
              <div className="text-center">
                <div className="text-5xl">📋</div>
                <p className="mt-4 text-muted-foreground">{t("noCollections")}</p>
                <Button onClick={() => setShowTemplates(true)} className="mt-5 rounded-xl bg-primary hover:bg-primary/90">
                  <Plus className="size-4" /> {t("newCollection")}
                </Button>
              </div>
            </div>
          )}
        </main>
      </div>

      {showMembers && <MembersModal workspaceId={workspaceId} myRole={myRole} onClose={() => setShowMembers(false)} />}
      {showTemplates && (
        <TemplatePicker workspaceId={workspaceId} onClose={() => setShowTemplates(false)} onCreated={(id) => { setActiveId(id); setView("table"); }} />
      )}
    </div>
  );
}

function CollectionPane({
  collectionId,
  view,
  setView,
}: {
  collectionId: string;
  view: "table" | "kanban";
  setView: (v: "table" | "kanban") => void;
}) {
  const { t } = useI18n();
  const { data, isLoading } = useCollection(collectionId);

  if (isLoading || !data) return <div className="grid flex-1 place-items-center"><Spinner className="size-7 text-primary" /></div>;

  const { collection, fields, role } = data;
  const canEdit = ["owner", "admin", "editor"].includes(role);
  const canComment = ["owner", "admin", "editor", "commenter"].includes(role);
  const hasKanban = !!collection.kanbanFieldId;
  const effectiveView = hasKanban ? view : "table";

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between pb-4">
        <div className="flex items-center gap-2.5">
          <span className="text-2xl">{collection.icon}</span>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">{collection.name}</h1>
        </div>
        {hasKanban && (
          <div className="inline-flex rounded-xl border border-border bg-card p-0.5">
            <button
              onClick={() => setView("table")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${effectiveView === "table" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              <Table2 className="size-4" /> {t("table")}
            </button>
            <button
              onClick={() => setView("kanban")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${effectiveView === "kanban" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              <LayoutGrid className="size-4" /> {t("kanban")}
            </button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1">
        {effectiveView === "table" ? (
          <TableView collectionId={collectionId} collectionName={collection.name} fields={fields} canEdit={canEdit} canComment={canComment} />
        ) : (
          <KanbanView collection={collection} fields={fields} canEdit={canEdit} canComment={canComment} />
        )}
      </div>
    </div>
  );
}
