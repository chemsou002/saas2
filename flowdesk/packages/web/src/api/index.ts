import { Hono } from "hono";
import { cors } from "hono/cors";
import { auth } from "./auth";
import { authMiddleware } from "./middleware/auth";
import { workspaces } from "./routes/workspaces";
import { collections } from "./routes/collections";
import { records } from "./routes/records";
import { comments } from "./routes/comments";

type Env = {
  Variables: {
    user: { id: string; name: string; email: string } | null;
    session: unknown;
  };
};

const app = new Hono<Env>()
  .use(
    cors({
      origin: (origin) => origin ?? "*",
      credentials: true,
      exposeHeaders: ["set-auth-token"],
    }),
  )
  .on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw))
  .basePath("api")
  .use("*", authMiddleware)
  .get("/health", (c) => c.json({ status: "ok" }, 200))
  .get("/me", (c) => c.json({ user: c.get("user") }, 200))
  .route("/workspaces", workspaces)
  .route("/collections", collections)
  .route("/records", records)
  .route("/comments", comments);

export type AppType = typeof app;
export default app;
