import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { JSONContent } from '@tiptap/core';
import { apiFetch } from './client';
import type { DocumentDetail, DocumentScope, DocumentSummary, DocumentUpdateResult } from './types';

export const documentKeys = {
  all: ['documents'] as const,
  lists: () => [...documentKeys.all, 'list'] as const,
  list: (scope: DocumentScope) => [...documentKeys.lists(), scope] as const,
  detail: (id: string) => [...documentKeys.all, 'detail', id] as const,
};

export function useDocuments(scope: DocumentScope) {
  return useQuery({
    queryKey: documentKeys.list(scope),
    queryFn: ({ signal }) =>
      apiFetch<{ documents: DocumentSummary[] }>(`/documents?scope=${scope}`, { signal }).then((r) => r.documents),
  });
}

export function useDocument(id: string) {
  return useQuery({
    queryKey: documentKeys.detail(id),
    queryFn: ({ signal }) =>
      apiFetch<{ document: DocumentDetail }>(`/documents/${encodeURIComponent(id)}`, { signal }).then((r) => r.document),
    // The editor owns the live content once loaded; always load fresh when (re)opening a document.
    gcTime: 0,
    staleTime: Infinity,
  });
}

export function useCreateDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (title?: string) =>
      apiFetch<{ document: DocumentDetail }>('/documents', { method: 'POST', body: title ? { title } : {} }).then(
        (r) => r.document,
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: documentKeys.lists() }),
  });
}

export interface ImportResult {
  document: DocumentDetail;
  /** Content the importer could not represent (e.g. "Images were not imported."). */
  notes: string[];
}

/** Uploads a .txt, .md or .docx file; the server converts it into a new document. */
export function useImportDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      // The title field carries the original name, since multipart file names are not reliably UTF-8.
      form.append('title', file.name.replace(/\.[^.]+$/, '').slice(0, 200));
      form.append('file', file);
      return apiFetch<ImportResult>('/documents/import', { method: 'POST', body: form });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: documentKeys.lists() }),
  });
}

export function useRenameDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      apiFetch<{ document: DocumentUpdateResult }>(`/documents/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { title },
      }).then((r) => r.document),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: documentKeys.lists() }),
  });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: documentKeys.lists() }),
  });
}

/** Saves editor content with optimistic concurrency; resolves to the new version. */
export async function saveDocumentContent(id: string, content: JSONContent, version: number): Promise<number> {
  const res = await apiFetch<{ document: DocumentUpdateResult }>(`/documents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { content, version },
  });
  return res.document.version;
}
