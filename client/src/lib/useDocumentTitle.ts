import { useEffect } from 'react';

/** Sets the browser tab title to "<title> – DraftSpace". */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} – DraftSpace` : 'DraftSpace';
  }, [title]);
}
