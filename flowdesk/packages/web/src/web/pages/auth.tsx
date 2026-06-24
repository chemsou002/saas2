import { useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, LangSwitch, Spinner } from "../components/ui/bits";
import { useI18n } from "../lib/i18n";
import { authClient, captureToken } from "../lib/auth";

export default function Auth({ mode }: { mode: "sign-in" | "sign-up" }) {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isSignUp = mode === "sign-up";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (isSignUp) {
        const { error } = await authClient.signUp.email(
          { name, email, password },
          { onSuccess: captureToken },
        );
        if (error) throw new Error(error.message);
      } else {
        const { error } = await authClient.signIn.email(
          { email, password },
          { onSuccess: captureToken },
        );
        if (error) throw new Error(error.message);
      }
      navigate("/app");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* form side */}
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="grid size-8 place-items-center rounded-xl bg-primary text-primary-foreground font-display font-extrabold">F</div>
            <span className="font-display text-lg font-extrabold">{t("appName")}</span>
          </Link>
          <LangSwitch />
        </div>

        <div className="m-auto w-full max-w-sm py-12">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">
            {isSignUp ? t("createAccount") : t("welcomeBack")}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{t("tagline")}</p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            {isSignUp && (
              <Field label={t("name")}>
                <Input value={name} onChange={(e) => setName(e.target.value)} required placeholder="—" />
              </Field>
            )}
            <Field label={t("email")}>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@team.com" />
            </Field>
            <Field label={t("password")}>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} placeholder="••••••••" />
            </Field>

            {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

            <Button type="submit" disabled={loading} className="h-11 w-full rounded-xl bg-primary text-base hover:bg-primary/90">
              {loading ? <Spinner className="size-4" /> : (
                <>
                  {isSignUp ? t("signUp") : t("signIn")}
                  <ArrowRight className="size-4 rtl:rotate-180" />
                </>
              )}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {isSignUp ? t("haveAccount") : t("noAccount")}{" "}
            <Link href={isSignUp ? "/sign-in" : "/sign-up"} className="font-semibold text-primary hover:underline">
              {isSignUp ? t("signIn") : t("signUp")}
            </Link>
          </p>
        </div>
      </div>

      {/* visual side */}
      <div className="relative hidden overflow-hidden bg-primary lg:block">
        <div className="absolute -top-20 start-[-60px] size-96 rounded-full bg-accent/30 blob" />
        <div className="absolute bottom-[-40px] end-[-40px] size-96 rounded-full bg-primary-foreground/10 blob" />
        <div className="relative flex h-full flex-col justify-center px-16 text-primary-foreground">
          <h2 className="font-display text-4xl font-extrabold leading-tight">
            {t("heroTitle1")} <br /> {t("heroTitle2")}
          </h2>
          <p className="mt-4 max-w-sm text-primary-foreground/70">{t("heroSub")}</p>
          <div className="mt-10 flex flex-wrap gap-2">
            {["✅ Tasks", "🤝 CRM", "📅 Content", "🐞 Bugs", "👥 Hiring"].map((x) => (
              <span key={x} className="rounded-full bg-primary-foreground/10 px-4 py-2 text-sm ring-1 ring-primary-foreground/15">{x}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
