import { Link } from "wouter";
import {
  ArrowRight,
  Table2,
  Columns3,
  Filter,
  MessageSquare,
  Users,
  LayoutGrid,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LangSwitch } from "../components/ui/bits";
import { useI18n } from "../lib/i18n";
import { authClient } from "../lib/auth";

function Logo() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2">
      <div className="grid size-8 place-items-center rounded-xl bg-primary text-primary-foreground font-display font-extrabold">
        F
      </div>
      <span className="font-display text-xl font-extrabold tracking-tight">{t("appName")}</span>
    </div>
  );
}

export default function Landing() {
  const { t } = useI18n();
  const { data: session } = authClient.useSession();

  const features = [
    { icon: Table2, title: "feat1Title", desc: "feat1Desc", tint: "#E3EDE7", fg: "#1F4D3A" },
    { icon: Columns3, title: "feat2Title", desc: "feat2Desc", tint: "#FDF1CF", fg: "#9A7B0E" },
    { icon: Filter, title: "feat3Title", desc: "feat3Desc", tint: "#E7EEF7", fg: "#3D6DA6" },
    { icon: MessageSquare, title: "feat4Title", desc: "feat4Desc", tint: "#F7E7EE", fg: "#A6486B" },
    { icon: Users, title: "feat5Title", desc: "feat5Desc", tint: "#EAE7F7", fg: "#5B4DA6" },
    { icon: LayoutGrid, title: "feat6Title", desc: "feat6Desc", tint: "#E4F2EC", fg: "#2C7A5B" },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden">
      {/* nav */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm font-medium text-muted-foreground md:flex">
            <a href="#features" className="hover:text-foreground">{t("features")}</a>
            <a href="#templates" className="hover:text-foreground">{t("templates")}</a>
          </nav>
          <div className="flex items-center gap-2">
            <LangSwitch />
            {session ? (
              <Link href="/app">
                <Button className="rounded-xl bg-primary hover:bg-primary/90">{t("openApp")}</Button>
              </Link>
            ) : (
              <>
                <Link href="/sign-in">
                  <Button variant="ghost" className="rounded-xl hidden sm:inline-flex">{t("signIn")}</Button>
                </Link>
                <Link href="/sign-up">
                  <Button className="rounded-xl bg-accent text-accent-foreground hover:bg-accent/90 font-semibold">
                    {t("getStarted")}
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* hero */}
      <section className="relative mx-auto max-w-6xl px-5 pb-10 pt-16 md:pt-24">
        <div className="absolute -top-10 start-[-60px] size-72 rounded-full bg-accent/40 blob" />
        <div className="absolute top-20 end-[-40px] size-80 rounded-full bg-primary/15 blob" />
        <div className="relative grid items-center gap-10 md:grid-cols-2">
          <div className="anim-up">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-semibold text-primary">
              <Sparkles className="size-3.5" /> {t("heroEyebrow")}
            </span>
            <h1 className="mt-5 font-display text-5xl font-extrabold leading-[1.05] tracking-tight md:text-6xl">
              {t("heroTitle1")}
              <br />
              <span className="text-primary">{t("heroTitle2")}</span>
            </h1>
            <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">{t("heroSub")}</p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href={session ? "/app" : "/sign-up"}>
                <Button size="lg" className="h-12 rounded-xl bg-primary px-6 text-base hover:bg-primary/90">
                  {session ? t("openApp") : t("getStarted")}
                  <ArrowRight className="size-4 rtl:rotate-180" />
                </Button>
              </Link>
              <a href="#features">
                <Button size="lg" variant="outline" className="h-12 rounded-xl border-border-strong px-6 text-base bg-card">
                  {t("features")}
                </Button>
              </a>
            </div>
          </div>

          {/* hero mock */}
          <div className="anim-up" style={{ animationDelay: ".1s" }}>
            <HeroMock />
          </div>
        </div>
      </section>

      {/* features */}
      <section id="features" className="mx-auto max-w-6xl px-5 py-20">
        <h2 className="mx-auto max-w-2xl text-center font-display text-3xl font-extrabold tracking-tight md:text-4xl">
          {t("featTitle")}
        </h2>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="rounded-2xl border border-border bg-card p-6 card-shadow hover-lift">
              <div className="grid size-11 place-items-center rounded-xl" style={{ background: f.tint, color: f.fg }}>
                <f.icon className="size-5" />
              </div>
              <h3 className="mt-4 font-display text-lg font-bold">{t(f.title)}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t(f.desc)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* templates strip */}
      <section id="templates" className="mx-auto max-w-6xl px-5 pb-20">
        <div className="rounded-3xl bg-primary px-6 py-12 text-primary-foreground card-shadow-lg md:px-12">
          <h2 className="font-display text-3xl font-extrabold md:text-4xl">{t("templatesTitle")}</h2>
          <p className="mt-2 text-primary-foreground/70">{t("templatesSub")}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            {[
              { e: "✅", n: { en: "Task Tracker", ar: "متابعة المهام" } },
              { e: "🤝", n: { en: "Sales CRM", ar: "إدارة المبيعات" } },
              { e: "📅", n: { en: "Content Calendar", ar: "تقويم المحتوى" } },
              { e: "🐞", n: { en: "Bug Tracker", ar: "تتبع الأخطاء" } },
              { e: "👥", n: { en: "Hiring Pipeline", ar: "مسار التوظيف" } },
            ].map((x) => (
              <TemplatePill key={x.e} emoji={x.e} name={x.n} />
            ))}
          </div>
        </div>
      </section>

      {/* cta */}
      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="rounded-3xl border border-border bg-card px-6 py-14 text-center card-shadow md:py-20">
          <h2 className="font-display text-4xl font-extrabold tracking-tight md:text-5xl">{t("ctaTitle")}</h2>
          <p className="mt-3 text-muted-foreground">{t("ctaSub")}</p>
          <Link href={session ? "/app" : "/sign-up"}>
            <Button size="lg" className="mt-7 h-12 rounded-xl bg-accent px-8 text-base font-semibold text-accent-foreground hover:bg-accent/90">
              {session ? t("openApp") : t("getStarted")}
              <ArrowRight className="size-4 rtl:rotate-180" />
            </Button>
          </Link>
        </div>
      </section>

      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 sm:flex-row">
          <Logo />
          <p className="text-xs text-muted-foreground">© 2026 {t("appName")}. {t("tagline")}</p>
        </div>
      </footer>
    </div>
  );
}

function TemplatePill({ emoji, name }: { emoji: string; name: { en: string; ar: string } }) {
  const { lang } = useI18n();
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-primary-foreground/10 px-4 py-2 text-sm font-medium ring-1 ring-primary-foreground/15">
      <span>{emoji}</span> {name[lang]}
    </span>
  );
}

function HeroMock() {
  const cols = [
    { name: "Status", c: "#5B9BD5" },
    { name: "Owner", c: "#4CB89A" },
  ];
  const rows = [
    { t: "Design system", s: "Done", c: "#4CB89A" },
    { t: "API endpoints", s: "In Progress", c: "#5B9BD5" },
    { t: "Onboarding flow", s: "Todo", c: "#7A8699" },
    { t: "Launch checklist", s: "Review", c: "#F5C542" },
  ];
  return (
    <div className="rounded-2xl border border-border bg-card p-3 card-shadow-lg">
      <div className="flex items-center gap-2 px-2 pb-3 pt-1">
        <span className="text-lg">✅</span>
        <span className="font-display font-bold">Tasks</span>
        <span className="ms-auto rounded-lg bg-secondary px-2 py-1 text-xs font-semibold text-primary">Table</span>
        <span className="rounded-lg px-2 py-1 text-xs text-muted-foreground">Kanban</span>
      </div>
      <div className="overflow-hidden rounded-xl border border-border">
        <div className="grid grid-cols-[1.6fr_1fr_1fr] bg-muted text-[11px] font-semibold text-muted-foreground">
          <div className="border-e border-border px-3 py-2">Title</div>
          {cols.map((c) => (
            <div key={c.name} className="border-e border-border px-3 py-2 last:border-e-0">{c.name}</div>
          ))}
        </div>
        {rows.map((r) => (
          <div key={r.t} className="grid grid-cols-[1.6fr_1fr_1fr] border-t border-border text-xs">
            <div className="border-e border-border px-3 py-2.5 font-medium">{r.t}</div>
            <div className="border-e border-border px-3 py-2.5">
              <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: `${r.c}22`, color: r.c }}>
                {r.s}
              </span>
            </div>
            <div className="px-3 py-2.5 text-muted-foreground">—</div>
          </div>
        ))}
      </div>
    </div>
  );
}
