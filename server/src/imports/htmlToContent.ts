import { DOMParser as ProseMirrorDOMParser } from '@tiptap/pm/model';
import { Window } from 'happy-dom';
import { editorSchema } from '../documents/editorSchema.js';

type JSONNode = { type: string; content?: JSONNode[]; text?: string; [key: string]: unknown };

/**
 * happy-dom settings for parsing untrusted HTML. Every switch is set explicitly rather than
 * relying on library defaults, which have changed between happy-dom versions:
 * - no JavaScript evaluation (inline scripts and event handlers never run);
 * - no loading of scripts, stylesheets, images or iframes;
 * - no navigation (e.g. meta refresh, window.open);
 * - a fetch interceptor that refuses every request, as a backstop for any loader not listed above.
 */
export const SANDBOX_SETTINGS = {
  enableJavaScriptEvaluation: false,
  disableJavaScriptEvaluation: true,
  disableJavaScriptFileLoading: true,
  enableCSSFileLoading: false,
  disableCSSFileLoading: true,
  enableImageFileLoading: false,
  enableIframePageLoading: false,
  disableIframePageLoading: true,
  disableComputedStyleRendering: true,
  navigation: {
    disableMainFrameNavigation: true,
    disableChildFrameNavigation: true,
    disableChildPageNavigation: true,
    disableFallbackToSetURL: true,
  },
  fetch: {
    virtualServers: null,
    interceptor: {
      beforeAsyncRequest: async ({ window }) => new window.Response(null, { status: 403, statusText: 'Blocked' }),
      beforeSyncRequest: ({ request, window }) => ({
        status: 403,
        statusText: 'Blocked',
        ok: false,
        url: request.url,
        redirected: false,
        headers: new window.Headers(),
        body: null,
      }),
    },
  },
} satisfies ConstructorParameters<typeof Window>[0] extends infer O ? (O extends { settings?: infer S } ? S : never) : never;

/** Creates an isolated, inert window for parsing untrusted HTML. Callers must close it. */
export function createSandboxWindow(): Window {
  return new Window({ url: 'about:blank', settings: SANDBOX_SETTINGS });
}

/**
 * Parses HTML (from the Markdown or Word converters) into editor JSON. The HTML is only parsed
 * into an inert DOM, and the strict editor schema keeps nothing but known nodes and marks.
 */
export function htmlToContent(html: string): JSONNode {
  const window = createSandboxWindow();
  try {
    const doc = new window.DOMParser().parseFromString(
      `<!DOCTYPE html><html><body>${html}</body></html>`,
      'text/html',
    );
    return ProseMirrorDOMParser.fromSchema(editorSchema)
      .parse(doc.body as unknown as globalThis.Node)
      .toJSON() as JSONNode;
  } finally {
    void window.happyDOM.abort();
    void window.happyDOM.close();
  }
}
