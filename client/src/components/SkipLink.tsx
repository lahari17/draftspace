import type { ReactNode } from 'react';

export const MAIN_CONTENT_ID = 'main-content';

/**
 * First focusable element on the page: lets keyboard and screen-reader users jump past the header
 * and navigation. Hidden until focused. `onActivate` can move focus somewhere more useful than the
 * <main> element itself (e.g. into the editor).
 */
export function SkipLink({ children, onActivate }: { children: ReactNode; onActivate?: () => void }) {
  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      onClick={(event) => {
        event.preventDefault();
        if (onActivate) return onActivate();
        document.getElementById(MAIN_CONTENT_ID)?.focus();
      }}
      className="sr-only rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:outline-2 focus:outline-offset-2 focus:outline-blue-600"
    >
      {children}
    </a>
  );
}
