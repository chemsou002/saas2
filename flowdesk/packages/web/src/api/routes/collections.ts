import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { db } from "../database";
import * as schema from "../database/schema";
import { requireAuth } from "../middleware/auth";
import { atLeast, getRole, workspaceOfCollection } from "../lib/access";
import { getTemplate, TEMPLATES } from "../lib/templates";

type Env = { Variables: { user: { id: string; name: string; email: string } | null } };

export const collections = new Hono<Env>()
  .use("*", requireAuth)
  // list templates catalog
  .get("/templates", (c) => {
    return c.json({ templates: TEMPLATES }, 200);
  })
  // list collections in a workspace
  .get("/", async (c) => {
    const user = c.get("user")!;
    const workspaceId = c.req.query("workspaceId");
    if (!workspaceId) return c.json({ message: "workspaceId required" }, 400);
    const role = await getRole(workspaceId, user.id);
    if (!role) return c.json({ message: "Forbidden" }, 403);
    const cols = await db
      .select()
      .from(schema.collections)
      .where(eq(schema.collections.workspaceId, workspaceId))
      .orderBy(asc(schema.collections.position));
    return c.json({ collections: cols }, 200);
  })
  // create a collection from a template
  .post("/", async (c) => {
    const user = c.get("user")!;
    const { workspaceId, templateId, lang } = await c.req.json<{
      workspaceId: string;
      templateId: string;
      lang?: "en" | "ar";
    }>();
    const role = await getRole(workspaceId, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    const tpl = getTemplate(templateId);
    if (!tpl) return c.json({ message: "Unknown template" }, 400);

    const existing = await db.select().from(schema.collections).where(eq(schema.collections.workspaceId, workspaceId));
    const [col] = await db
      .insert(schema.collections)
      .values({
        workspaceId,
        name: lang === "ar" ? tpl.collectionNameAr : tpl.collectionName,
        icon: tpl.icon,
        position: existing.length,
      })
      .returning();

    // create fields
    const fieldRows = await db
      .insert(schema.fields)
      .values(
        tpl.fields.map((f, i) => ({
          collectionId: col.id,
          name: lang === "ar" ? f.nameAr : f.name,
          type: f.type,
          config: f.options ? { options: f.options } : {},
          position: i,
        })),
      )
      .returning();

    // resolve kanban field
    if (tpl.kanbanField) {
      const idx = tpl.fields.findIndex((f) => f.name === tpl.kanbanField);
      if (idx >= 0) {
        await db.update(schema.collections).set({ kanbanFieldId: fieldRows[idx].id }).where(eq(schema.collections.id, col.id));
        col.kanbanFieldId = fieldRows[idx].id;
      }
    }

    // seed records — map template field names to generated field ids
    if (tpl.seed.length) {
      const nameToId = new Map<string, string>();
      tpl.fields.forEach((f, i) => {
        const displayName = lang === "ar" ? f.nameAr : f.name;
        nameToId.set(f.name, fieldRows[i].id);
        nameToId.set(displayName, fieldRows[i].id);
      });
      await db.insert(schema.records).values(
        tpl.seed.map((rec, i) => {
          const data: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(rec)) {
            const fid = nameToId.get(k);
            if (fid) data[fid] = v;
          }
          return { collectionId: col.id, data, position: i, createdBy: user.id };
        }),
      );
    }

    return c.json({ collection: col }, 201);
  })
  // get a collection with its fields
  .get("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const ws = await workspaceOfCollection(id);
    if (!ws) return c.json({ message: "Not found" }, 404);
    const role = await getRole(ws, user.id);
    if (!role) return c.json({ message: "Forbidden" }, 403);
    const [col] = await db.select().from(schema.collections).where(eq(schema.collections.id, id));
    const flds = await db
      .select()
      .from(schema.fields)
      .where(eq(schema.fields.collectionId, id))
      .orderBy(asc(schema.fields.position));
    return c.json({ collection: col, fields: flds, role }, 200);
  })
  // rename / set kanban field
  .patch("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const ws = await workspaceOfCollection(id);
    if (!ws) return c.json({ message: "Not found" }, 404);
    const role = await getRole(ws, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    const body = await c.req.json<{ name?: string; icon?: string; kanbanFieldId?: string | null }>();
    const [col] = await db
      .update(schema.collections)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.icon !== undefined ? { icon: body.icon } : {}),
        ...(body.kanbanFieldId !== undefined ? { kanbanFieldId: body.kanbanFieldId } : {}),
      })
      .where(eq(schema.collections.id, id))
      .returning();
    return c.json({ collection: col }, 200);
  })
  .delete("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const ws = await workspaceOfCollection(id);
    if (!ws) return c.json({ message: "Not found" }, 404);
    const role = await getRole(ws, user.id);
    if (!atLeast(role, "admin")) return c.json({ message: "Forbidden" }, 403);
    await db.delete(schema.collections).where(eq(schema.collections.id, id));
    return c.json({ ok: true }, 200);
  })
  // add a field
  .post("/:id/fields", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const ws = await workspaceOfCollection(id);
    if (!ws) return c.json({ message: "Not found" }, 404);
    const role = await getRole(ws, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    const body = await c.req.json<{ name: string; type: string; config?: unknown }>();
    const existing = await db.select().from(schema.fields).where(eq(schema.fields.collectionId, id));
    const [field] = await db
      .insert(schema.fields)
      .values({
        collectionId: id,
        name: body.name || "Field",
        type: body.type || "text",
        // biome-ignore lint: dynamic config
        config: (body.config as never) || {},
        position: existing.length,
      })
      .returning();
    return c.json({ field }, 201);
  })
  // update a field
  .patch("/:id/fields/:fieldId", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const fieldId = c.req.param("fieldId");
    const ws = await workspaceOfCollection(id);
    if (!ws) return c.json({ message: "Not found" }, 404);
    const role = await getRole(ws, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    const body = await c.req.json<{ name?: string; type?: string; config?: unknown }>();
    const [field] = await db
      .update(schema.fields)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.config !== undefined ? { config: body.config as never } : {}),
      })
      .where(eq(schema.fields.id, fieldId))
      .returning();
    return c.json({ field }, 200);
  })
  // delete a field
  .delete("/:id/fields/:fieldId", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const fieldId = c.req.param("fieldId");
    const ws = await workspaceOfCollection(id);
    if (!ws) return c.json({ message: "Not found" }, 404);
    const role = await getRole(ws, user.id);
    if (!atLeast(role, "editor")) return c.json({ message: "Forbidden" }, 403);
    await db.delete(schema.fields).where(eq(schema.fields.id, fieldId));
    return c.json({ ok: true }, 200);
  });
