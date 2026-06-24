import { and, eq } from "drizzle-orm";
import { db } from "../database";
import * as schema from "../database/schema";

export type Role = "owner" | "admin" | "editor" | "commenter" | "viewer";

const RANK: Record<Role, number> = {
  viewer: 0,
  commenter: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

/** Returns the user's role in a workspace, or null if not a member. */
export async function getRole(workspaceId: string, userId: string): Promise<Role | null> {
  const [m] = await db
    .select()
    .from(schema.workspaceMembers)
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, workspaceId),
        eq(schema.workspaceMembers.userId, userId),
      ),
    )
    .limit(1);
  return (m?.role as Role) ?? null;
}

export function atLeast(role: Role | null, min: Role): boolean {
  if (!role) return false;
  return RANK[role] >= RANK[min];
}

/** Resolve workspaceId from a collection id. */
export async function workspaceOfCollection(collectionId: string): Promise<string | null> {
  const [c] = await db
    .select({ workspaceId: schema.collections.workspaceId })
    .from(schema.collections)
    .where(eq(schema.collections.id, collectionId))
    .limit(1);
  return c?.workspaceId ?? null;
}

/** Resolve workspaceId from a record id. */
export async function workspaceOfRecord(recordId: string): Promise<{ workspaceId: string; collectionId: string } | null> {
  const [r] = await db
    .select({ collectionId: schema.records.collectionId })
    .from(schema.records)
    .where(eq(schema.records.id, recordId))
    .limit(1);
  if (!r) return null;
  const ws = await workspaceOfCollection(r.collectionId);
  if (!ws) return null;
  return { workspaceId: ws, collectionId: r.collectionId };
}
