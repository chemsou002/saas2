import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { db } from "../database";
import * as schema from "../database/schema";
import { requireAuth } from "../middleware/auth";
import { atLeast, getRole, workspaceOfCollection, workspaceOfRecord } from "../lib/access";

type Env = { Variables: { user: { id: string; name: string; email: string } | null } };

export const records = new Hono<Env>()
  .use("*", requireAuth)
  // list records in a collection
  .get("/", async (c) => {
    const user = c.get("user")!;
    const collectionId = c.req.query("collectionId");
    if (!collectionId) return c.json({ message: "collectionId required" }, 400);
    const ws = await workspaceOfCollection(collectionId);
    if (!ws) return c.json({ message: "Not found" }, 404);
    const role = await getRole(ws, user.id);
    if (!role) return c.json({ message: "Forbidden" }, 403);
    const recs = await db
      .select()
      .from(schema.records)
      .where(eq(schema.records.collectionId, collectionId))
      .orderBy(asc(schema.records.position));
    return c.json({ records: recs }, 200);
  })
  // create record
  .post("/", async (c) => {
    const user = c.get("user")!;
    const { collectionId, data } = await c.req.json<{ collectionId: string; data?: Record<string, unknown> }>();
    const ws = await workspaceOfCollection(collectionId);
    if (!ws) return c.json({ message: "Not found" }, 404);
    const role = await getRole(ws, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    const existing = await db.select().from(schema.records).where(eq(schema.records.collectionId, collectionId));
    const [rec] = await db
      .insert(schema.records)
      .values({ collectionId, data: data || {}, position: existing.length, createdBy: user.id })
      .returning();
    return c.json({ record: rec }, 201);
  })
  // update a record's data (partial merge)
  .patch("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const info = await workspaceOfRecord(id);
    if (!info) return c.json({ message: "Not found" }, 404);
    const role = await getRole(info.workspaceId, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    const body = await c.req.json<{ data?: Record<string, unknown>; position?: number }>();
    const [current] = await db.select().from(schema.records).where(eq(schema.records.id, id));
    const merged = body.data ? { ...(current.data as object), ...body.data } : current.data;
    const [rec] = await db
      .update(schema.records)
      .set({
        data: merged as never,
        ...(body.position !== undefined ? { position: body.position } : {}),
        updatedAt: new Date(),
      })
      .where(eq(schema.records.id, id))
      .returning();
    return c.json({ record: rec }, 200);
  })
  // reorder / bulk move (kanban drag)
  .post("/reorder", async (c) => {
    const user = c.get("user")!;
    const { updates } = await c.req.json<{ updates: { id: string; position: number; data?: Record<string, unknown> }[] }>();
    if (!updates?.length) return c.json({ ok: true }, 200);
    const info = await workspaceOfRecord(updates[0].id);
    if (!info) return c.json({ message: "Not found" }, 404);
    const role = await getRole(info.workspaceId, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    for (const u of updates) {
      if (u.data) {
        const [current] = await db.select().from(schema.records).where(eq(schema.records.id, u.id));
        const merged = { ...(current.data as object), ...u.data };
        await db.update(schema.records).set({ position: u.position, data: merged as never }).where(eq(schema.records.id, u.id));
      } else {
        await db.update(schema.records).set({ position: u.position }).where(eq(schema.records.id, u.id));
      }
    }
    return c.json({ ok: true }, 200);
  })
  // delete record
  .delete("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const info = await workspaceOfRecord(id);
    if (!info) return c.json({ message: "Not found" }, 404);
    const role = await getRole(info.workspaceId, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    await db.delete(schema.records).where(eq(schema.records.id, id));
    return c.json({ ok: true }, 200);
  });
