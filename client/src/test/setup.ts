import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// The editor page is lazy-loaded; the first import of its chunk can exceed the 1 s default when
// test files run in parallel.
configure({ asyncUtilTimeout: 5000 });

// jsdom does not implement modal dialogs; emulate the open/close behaviour the app relies on.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

// jsdom has no layout engine; ProseMirror calls these when focusing and scrolling the selection.
const emptyRect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
const emptyRectList = Object.assign([], { item: () => null }) as unknown as DOMRectList;
for (const proto of [Range.prototype, Text.prototype]) {
  const target = proto as unknown as { getClientRects?: () => DOMRectList; getBoundingClientRect?: () => DOMRect };
  target.getClientRects ??= () => emptyRectList;
  target.getBoundingClientRect ??= () => emptyRect as DOMRect;
}
document.elementFromPoint ??= () => null;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
