import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export interface Workspace {
  id: string;
  name: string;
  icon: string;
  ownerId: string;
  role: string;
  createdAt: string;
}
export interface Member {
  id: string;
  role: string;
  userId: string;
  name: string;
  email: string;
}
export interface Invitation {
  id: string;
  email: string;
  role: string;
  status: string;
}
export interface Collection {
  id: string;
  workspaceId: string;
  name: string;
  icon: string;
  kanbanFieldId: string | null;
  position: number;
}
export interface SelectOption {
  label: string;
  color: string;
}
export interface FieldDef {
  id: string;
  collectionId: string;
  name: string;
  type: string;
  config: { options?: SelectOption[] };
  position: number;
}
export interface RecordRow {
  id: string;
  collectionId: string;
  data: Record<string, unknown>;
  position: number;
  createdAt: string;
}
export interface Comment {
  id: string;
  body: string;
  createdAt: string;
  authorId: string;
  authorName: string;
  authorEmail: string;
}

// ---- workspaces ----
export function useWorkspaces() {
  return useQuery({
    queryKey: ["workspaces"],
    queryFn: async () => {
      const r = await api.workspaces.$get();
      if (!r.ok) throw new Error("failed");
      const d = await r.json();
      return d.workspaces as Workspace[];
    },
  });
}

export function useWorkspace(id: string) {
  return useQuery({
    queryKey: ["workspace", id],
    enabled: !!id,
    queryFn: async () => {
      const r = await api.workspaces[":id"].$get({ param: { id } });
      if (!r.ok) throw new Error("failed");
      return (await r.json()) as { workspace: Workspace; members: Member[]; invitations: Invitation[] };
    },
  });
}

export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { name: string; icon?: string }) => {
      const r = await api.workspaces.$post({ json: v });
      if (!r.ok) throw new Error("failed");
      return await r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workspaces"] }),
  });
}

// ---- collections ----
export function useCollections(workspaceId: string) {
  return useQuery({
    queryKey: ["collections", workspaceId],
    enabled: !!workspaceId,
    queryFn: async () => {
      const r = await api.collections.$get({ query: { workspaceId } });
      if (!r.ok) throw new Error("failed");
      const d = await r.json();
      return d.collections as Collection[];
    },
  });
}

export function useCollection(id: string) {
  return useQuery({
    queryKey: ["collection", id],
    enabled: !!id,
    queryFn: async () => {
      const r = await api.collections[":id"].$get({ param: { id } });
      if (!r.ok) throw new Error("failed");
      return (await r.json()) as { collection: Collection; fields: FieldDef[]; role: string };
    },
  });
}

export interface TemplateInfo {
  id: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  icon: string;
  category: string;
  fields: { name: string; type: string }[];
}
export function useTemplates() {
  return useQuery({
    queryKey: ["templates"],
    queryFn: async () => {
      const r = await api.collections.templates.$get();
      if (!r.ok) throw new Error("failed");
      const d = await r.json();
      return d.templates as unknown as TemplateInfo[];
    },
  });
}

export function useRecords(collectionId: string) {
  return useQuery({
    queryKey: ["records", collectionId],
    enabled: !!collectionId,
    queryFn: async () => {
      const r = await api.records.$get({ query: { collectionId } });
      if (!r.ok) throw new Error("failed");
      const d = await r.json();
      return d.records as RecordRow[];
    },
  });
}

export function useComments(recordId: string | null) {
  return useQuery({
    queryKey: ["comments", recordId],
    enabled: !!recordId,
    queryFn: async () => {
      const r = await api.comments.$get({ query: { recordId: recordId! } });
      if (!r.ok) throw new Error("failed");
      const d = await r.json();
      return d.comments as Comment[];
    },
  });
}
