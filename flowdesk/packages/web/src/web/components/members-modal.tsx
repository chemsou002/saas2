import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Mail, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Modal, Spinner } from "./ui/bits";
import { useI18n } from "../lib/i18n";
import { api } from "../lib/api";
import { useWorkspace } from "../lib/hooks";

const ROLES = ["admin", "editor", "commenter", "viewer"] as const;

export function MembersModal({
  workspaceId,
  myRole,
  onClose,
}: {
  workspaceId: string;
  myRole: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data, isLoading } = useWorkspace(workspaceId);
  const canManage = myRole === "owner" || myRole === "admin";

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("editor");
  const [busy, setBusy] = useState(false);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["workspace", workspaceId] });

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    try {
      await api.workspaces[":id"].invitations.$post({ param: { id: workspaceId }, json: { email: email.trim(), role } });
      setEmail("");
      invalidate();
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(memberId: string, newRole: string) {
    await api.workspaces[":id"].members[":memberId"].$patch({ param: { id: workspaceId, memberId }, json: { role: newRole } });
    invalidate();
  }

  async function removeMember(memberId: string) {
    if (!confirm(t("confirmDelete"))) return;
    await api.workspaces[":id"].members[":memberId"].$delete({ param: { id: workspaceId, memberId } });
    invalidate();
  }

  async function revokeInvite(invId: string) {
    await api.workspaces[":id"].invitations[":invId"].$delete({ param: { id: workspaceId, invId } });
    invalidate();
  }

  return (
    <Modal open onClose={onClose} title={t("members")} wide>
      {canManage && (
        <form onSubmit={invite} className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-secondary/40 p-3">
          <div className="min-w-[180px] flex-1">
            <Field label={t("email")}>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" required />
            </Field>
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium">{t("role")}</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="rounded-xl border border-border bg-card px-3 py-2.5 text-sm outline-none focus:border-primary"
            >
              {ROLES.map((r) => <option key={r} value={r}>{t(r)}</option>)}
            </select>
          </div>
          <Button type="submit" disabled={busy} className="rounded-xl bg-primary hover:bg-primary/90">
            {busy ? <Spinner className="size-4" /> : <UserPlus className="size-4" />} {t("invite")}
          </Button>
        </form>
      )}

      {isLoading ? (
        <div className="grid place-items-center py-12"><Spinner className="size-6 text-primary" /></div>
      ) : (
        <div className="mt-4 space-y-1.5">
          {data?.members.map((m) => (
            <div key={m.id} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2.5">
              <div className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-sm font-bold text-primary">
                {m.name?.[0]?.toUpperCase() ?? "U"}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{m.name}</p>
                <p className="truncate text-xs text-muted-foreground">{m.email}</p>
              </div>
              {m.role === "owner" || !canManage ? (
                <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t(m.role)}</span>
              ) : (
                <>
                  <select
                    value={m.role}
                    onChange={(e) => changeRole(m.id, e.target.value)}
                    className="rounded-lg border border-border bg-card px-2 py-1 text-xs outline-none focus:border-primary"
                  >
                    {ROLES.map((r) => <option key={r} value={r}>{t(r)}</option>)}
                  </select>
                  <button onClick={() => removeMember(m.id)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" title={t("remove")}>
                    <Trash2 className="size-4" />
                  </button>
                </>
              )}
            </div>
          ))}

          {data?.invitations.map((inv) => (
            <div key={inv.id} className="flex items-center gap-3 rounded-xl border border-dashed border-border-strong px-3 py-2.5">
              <div className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                <Mail className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground/80">{inv.email}</p>
                <p className="text-xs text-muted-foreground">{t("pending")} · {t(inv.role)}</p>
              </div>
              {canManage && (
                <button onClick={() => revokeInvite(inv.id)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" title={t("remove")}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
