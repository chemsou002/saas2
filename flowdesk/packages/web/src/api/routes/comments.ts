import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { db } from "../database";
import * as schema from "../database/schema";
import { requireAuth } from "../middleware/auth";
import { atLeast, getRole, workspaceOfRecord } from "../lib/access";

type Env = { Variables: { user: { id: string; name: string; email: string } | null } };

export const comments = new Hono<Env>()
  .use("*", requireAuth)
  // list comments for a record
  .get("/", async (c) => {
    const user = c.get("user")!;
    const recordId = c.req.query("recordId");
    if (!recordId) return c.json({ message: "recordId required" }, 400);
    const info = await workspaceOfRecord(recordId);
    if (!info) return c.json({ message: "Not found" }, 404);
    const role = await getRole(info.workspaceId, user.id);
    if (!role) return c.json({ message: "Forbidden" }, 403);
    const rows = await db
      .select({
        id: schema.comments.id,
        body: schema.comments.body,
        createdAt: schema.comments.createdAt,
        authorId: schema.comments.authorId,
        authorName: schema.user.name,
        authorEmail: schema.user.email,
      })
      .from(schema.comments)
      .innerJoin(schema.user, eq(schema.user.id, schema.comments.authorId))
      .where(eq(schema.comments.recordId, recordId))
      .orderBy(asc(schema.comments.createdAt));
    return c.json({ comments: rows }, 200);
  })
  // add a comment (commenter+)
  .post("/", async (c) => {
    const user = c.get("user")!;
    const { recordId, body } = await c.req.json<{ recordId: string; body: string }>();
    if (!body?.trim()) return c.json({ message: "Empty comment" }, 400);
    const info = await workspaceOfRecord(recordId);
    if (!info) return c.json({ message: "Not found" }, 404);
    const role = await getRole(info.workspaceId, user.id);
    if (!atLeast(role, "commenter")) return c.json({ message: "Forbidden" }, 403);
    const [com] = await db
      .insert(schema.comments)
      .values({ recordId, authorId: user.id, body: body.trim() })
      .returning();
    return c.json(
      { comment: { ...com, authorName: user.name, authorEmail: user.email } },
      201,
    );
  })
  // delete own comment
  .delete("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const [com] = await db.select().from(schema.comments).where(eq(schema.comments.id, id));
    if (!com) return c.json({ message: "Not found" }, 404);
    if (com.authorId !== user.id) {
      const info = await workspaceOfRecord(com.recordId);
      const role = info ? await getRole(info.workspaceId, user.id) : null;
      if (!atLeast(role, "admin")) return c.json({ message: "Forbidden" }, 403);
    }
    await db.delete(schema.comments).where(eq(schema.comments.id, id));
    return c.json({ ok: true }, 200);
  });
