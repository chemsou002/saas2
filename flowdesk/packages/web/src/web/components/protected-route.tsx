import { Redirect } from "wouter";
import { authClient } from "../lib/auth";
import { Spinner } from "./ui/bits";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = authClient.useSession();

  if (isPending)
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Spinner className="size-7 text-primary" />
      </div>
    );
  if (!session) return <Redirect to="/sign-in" />;
  return <>{children}</>;
}
