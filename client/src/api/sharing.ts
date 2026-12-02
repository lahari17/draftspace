import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './client';
import { documentKeys } from './documents';
import type { Share, ShareRole } from './types';

export const shareKeys = {
  list: (documentId: string) => ['shares', documentId] as const,
};

const sharesPath = (documentId: string) => `/documents/${encodeURIComponent(documentId)}/shares`;

/** Collaborators on a document (owner only). */
export function useShares(documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: shareKeys.list(documentId),
    queryFn: ({ signal }) => apiFetch<{ shares: Share[] }>(sharesPath(documentId), { signal }).then((r) => r.shares),
    enabled,
  });
}

/** Grants access by email, or changes an existing collaborator's role. */
export function useShareDocument(documentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; role: ShareRole }) =>
      apiFetch<{ share: Share }>(sharesPath(documentId), { method: 'PUT', body: input }).then((r) => r.share),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: shareKeys.list(documentId) });
      void queryClient.invalidateQueries({ queryKey: documentKeys.lists() });
    },
  });
}

/** Removes a collaborator (owner), or removes yourself from a shared document ("leave"). */
export function useRemoveShare(documentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      apiFetch<void>(`${sharesPath(documentId)}/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: shareKeys.list(documentId) });
      void queryClient.invalidateQueries({ queryKey: documentKeys.lists() });
    },
  });
}
