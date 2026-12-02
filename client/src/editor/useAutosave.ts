import { useQueryClient } from '@tanstack/react-query';
import type { JSONContent } from '@tiptap/core';
import { useEffect, useState } from 'react';
import { documentKeys, saveDocumentContent } from '../api/documents';
import { isApiError } from '../api/client';
import { AutosaveController, type AutosaveState } from './autosave';

/** Autosave for one document: binds an AutosaveController to React state and the page lifecycle. */
export function useAutosave(documentId: string, initialVersion: number) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AutosaveState>({ status: 'saved', lastSavedAt: null });

  const [controller] = useState(
    () =>
      new AutosaveController<JSONContent>({
        initialVersion,
        save: async (content, version) => {
          const next = await saveDocumentContent(documentId, content, version);
          // Dashboard lists show "last edited"; mark them stale (refetched when next viewed).
          void queryClient.invalidateQueries({ queryKey: documentKeys.lists() });
          return next;
        },
        isConflict: (err) => isApiError(err, 409),
        onChange: setState,
      }),
  );

  useEffect(() => {
    // Warn before closing the tab with unsaved edits.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (controller.hasUnsavedChanges()) event.preventDefault();
    };
    // Ctrl/Cmd+S saves immediately instead of opening the browser's "Save page" dialog.
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void controller.flush();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('keydown', onKeyDown);
      // Leaving the editor (in-app navigation): save anything still pending.
      void controller.flush();
      controller.dispose();
    };
  }, [controller]);

  return { ...state, controller };
}
