import { Link, useLocation } from "wouter";
import { LogOut } from "lucide-react";
import { LangSwitch } from "./ui/bits";
import { useI18n } from "../lib/i18n";
import { authClient, clearToken } from "../lib/auth";

export function AppHeader({ children }: { children?: React.ReactNode }) {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const { data: session } = authClient.useSession();

  async function logout() {
    await authClient.signOut();
    clearToken();
    navigate("/");
  }

  const initial = session?.user?.name?.[0]?.toUpperCase() ?? "U";

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card px-4">
      <Link href="/app" className="flex items-center gap-2">
        <div className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground font-display text-sm font-extrabold">F</div>
        <span className="font-display font-extrabold tracking-tight">{t("appName")}</span>
      </Link>
      {children}
      <div className="ms-auto flex items-center gap-2">
        <LangSwitch />
        <div className="grid size-8 place-items-center rounded-full bg-secondary text-sm font-bold text-primary" title={session?.user?.email}>
          {initial}
        </div>
        <button onClick={logout} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground" title={t("logout")}>
          <LogOut className="size-4" />
        </button>
      </div>
    </header>
  );
}
