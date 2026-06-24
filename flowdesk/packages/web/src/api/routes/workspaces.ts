import { Hono } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../database";
import * as schema from "../database/schema";
import { requireAuth } from "../middleware/auth";
import { atLeast, getRole } from "../lib/access";

type Env = { Variables: { user: { id: string; name: string; email: string } | null } };

export const workspaces = new Hono<Env>()
  .use("*", requireAuth)
  // list workspaces the user belongs to
  .get("/", async (c) => {
    const user = c.get("user")!;
    const memberships = await db
      .select()
      .from(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.userId, user.id));
    const ids = memberships.map((m) => m.workspaceId);
    if (ids.length === 0) return c.json({ workspaces: [] }, 200);
    const ws = await db
      .select()
      .from(schema.workspaces)
      .where(inArray(schema.workspaces.id, ids));
    const result = ws.map((w) => ({
      ...w,
      role: memberships.find((m) => m.workspaceId === w.id)?.role ?? "viewer",
    }));
    return c.json({ workspaces: result }, 200);
  })
  // create a workspace
  .post("/", async (c) => {
    const user = c.get("user")!;
    const { name, icon } = await c.req.json<{ name: string; icon?: string }>();
    if (!name?.trim()) return c.json({ message: "Name required" }, 400);
    const [ws] = await db
      .insert(schema.workspaces)
      .values({ name: name.trim(), icon: icon || "🗂️", ownerId: user.id })
      .returning();
    await db.insert(schema.workspaceMembers).values({
      workspaceId: ws.id,
      userId: user.id,
      role: "owner",
    });
    return c.json({ workspace: { ...ws, role: "owner" } }, 201);
  })
  // workspace detail with members
  .get("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const role = await getRole(id, user.id);
    if (!role) return c.json({ message: "Forbidden" }, 403);
    const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, id));
    if (!ws) return c.json({ message: "Not found" }, 404);
    const members = await db
      .select({
        id: schema.workspaceMembers.id,
        role: schema.workspaceMembers.role,
        userId: schema.workspaceMembers.userId,
        name: schema.user.name,
        email: schema.user.email,
      })
      .from(schema.workspaceMembers)
      .innerJoin(schema.user, eq(schema.user.id, schema.workspaceMembers.userId))
      .where(eq(schema.workspaceMembers.workspaceId, id));
    const invites = await db
      .select()
      .from(schema.invitations)
      .where(and(eq(schema.invitations.workspaceId, id), eq(schema.invitations.status, "pending")));
    return c.json({ workspace: { ...ws, role }, members, invitations: invites }, 200);
  })
  // update workspace
  .patch("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const role = await getRole(id, user.id);
    if (!atLeast(role, "admin")) return c.json({ message: "Forbidden" }, 403);
    const body = await c.req.json<{ name?: string; icon?: string }>();
    const [ws] = await db
      .update(schema.workspaces)
      .set({ ...(body.name ? { name: body.name } : {}), ...(body.icon ? { icon: body.icon } : {}) })
      .where(eq(schema.workspaces.id, id))
      .returning();
    return c.json({ workspace: ws }, 200);
  })
  // delete workspace (owner only)
  .delete("/:id", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const role = await getRole(id, user.id);
    if (role !== "owner") return c.json({ message: "Forbidden" }, 403);
    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, id));
    return c.json({ ok: true }, 200);
  })
  // invite member by email
  .post("/:id/invitations", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const role = await getRole(id, user.id);
    if (!atLeast(role, "admin")) return c.json({ message: "Forbidden" }, 403);
    const { email, role: inviteRole } = await c.req.json<{ email: string; role?: string }>();
    if (!email?.trim()) return c.json({ message: "Email required" }, 400);
    // if user already exists, add directly
    const [existing] = await db.select().from(schema.user).where(eq(schema.user.email, email.trim().toLowerCase()));
    if (existing) {
      const already = await getRole(id, existing.id);
      if (already) return c.json({ message: "Already a member" }, 400);
      await db.insert(schema.workspaceMembers).values({
        workspaceId: id,
        userId: existing.id,
        role: inviteRole || "editor",
      });
      return c.json({ added: true }, 201);
    }
    const [inv] = await db
      .insert(schema.invitations)
      .values({ workspaceId: id, email: email.trim().toLowerCase(), role: inviteRole || "editor", invitedBy: user.id })
      .returning();
    return c.json({ invitation: inv }, 201);
  })
  // change member role
  .patch("/:id/members/:memberId", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const memberId = c.req.param("memberId");
    const role = await getRole(id, user.id);
    if (!atLeast(role, "admin")) return c.json({ message: "Forbidden" }, 403);
    const { role: newRole } = await c.req.json<{ role: string }>();
    const [m] = await db.select().from(schema.workspaceMembers).where(eq(schema.workspaceMembers.id, memberId));
    if (!m) return c.json({ message: "Not found" }, 404);
    if (m.role === "owner") return c.json({ message: "Cannot change owner" }, 400);
    await db.update(schema.workspaceMembers).set({ role: newRole }).where(eq(schema.workspaceMembers.id, memberId));
    return c.json({ ok: true }, 200);
  })
  // remove member
  .delete("/:id/members/:memberId", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const memberId = c.req.param("memberId");
    const role = await getRole(id, user.id);
    if (!atLeast(role, "admin")) return c.json({ message: "Forbidden" }, 403);
    const [m] = await db.select().from(schema.workspaceMembers).where(eq(schema.workspaceMembers.id, memberId));
    if (!m) return c.json({ message: "Not found" }, 404);
    if (m.role === "owner") return c.json({ message: "Cannot remove owner" }, 400);
    await db.delete(schema.workspaceMembers).where(eq(schema.workspaceMembers.id, memberId));
    return c.json({ ok: true }, 200);
  })
  // revoke invite
  .delete("/:id/invitations/:invId", async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const invId = c.req.param("invId");
    const role = await getRole(id, user.id);
    if (!atLeast(role, "admin")) return c.json({ message: "Forbidden" }, 403);
    await db.delete(schema.invitations).where(eq(schema.invitations.id, invId));
    return c.json({ ok: true }, 200);
  });
