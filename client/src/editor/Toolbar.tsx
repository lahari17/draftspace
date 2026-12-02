import { useEditorState, type Editor } from '@tiptap/react';
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import {
  BoldIcon,
  BulletListIcon,
  ItalicIcon,
  OrderedListIcon,
  RedoIcon,
  UnderlineIcon,
  UndoIcon,
} from '../components/Icons';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl+';

type BlockType = 'paragraph' | 'h1' | 'h2' | 'h3';

function ToolbarButton({
  label,
  shortcut,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      // Keep the editor selection while clicking toolbar buttons.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? 'bg-blue-100 text-blue-800' : 'text-slate-700 hover:bg-slate-100'
      }`}
    >
      {children}
    </button>
  );
}

const Divider = () => <span aria-hidden="true" className="mx-1 h-5 w-px bg-slate-200" />;

export function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      bulletList: e.isActive('bulletList'),
      orderedList: e.isActive('orderedList'),
      block: (e.isActive('heading', { level: 1 })
        ? 'h1'
        : e.isActive('heading', { level: 2 })
          ? 'h2'
          : e.isActive('heading', { level: 3 })
            ? 'h3'
            : 'paragraph') as BlockType,
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  // ARIA toolbar pattern: the toolbar is a single Tab stop and arrow keys move between its controls
  // (roving tabindex). The most recently focused control stays the Tab stop while it is enabled.
  const toolbarRef = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const items = () =>
    Array.from(toolbarRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled)') ?? []);
  const setTabStop = (target: HTMLElement | undefined) => {
    // Includes disabled controls, so one that becomes enabled never arrives as a stale Tab stop.
    for (const el of toolbarRef.current?.querySelectorAll<HTMLElement>('button, select') ?? []) {
      el.tabIndex = el === target ? 0 : -1;
    }
  };
  useLayoutEffect(() => {
    // Runs after every render, since enabling/disabling Undo and Redo changes the item list.
    const list = items();
    setTabStop(lastFocused.current && list.includes(lastFocused.current) ? lastFocused.current : list[0]);
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const list = items();
    const index = list.indexOf(event.target as HTMLElement);
    if (index === -1) return;
    event.preventDefault(); // also stops Left/Right from changing the Text style select's value
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? list.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
    list[next]?.focus();
  };

  const setBlock = (value: BlockType) => {
    const chain = editor.chain().focus();
    if (value === 'paragraph') chain.setParagraph().run();
    else chain.setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run();
  };

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label="Formatting"
      aria-orientation="horizontal"
      onKeyDown={handleKeyDown}
      onFocus={(event) => {
        if (event.target === event.currentTarget) return;
        lastFocused.current = event.target;
        setTabStop(event.target);
      }}
      className="flex flex-wrap items-center gap-0.5"
    >
      <ToolbarButton label="Undo" shortcut={`${MOD}Z`} disabled={!state.canUndo} onClick={() => editor.chain().focus().undo().run()}>
        <UndoIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Redo"
        shortcut={isMac ? '⌘⇧Z' : 'Ctrl+Y'}
        disabled={!state.canRedo}
        onClick={() => editor.chain().focus().redo().run()}
      >
        <RedoIcon />
      </ToolbarButton>

      <Divider />

      <label className="sr-only" htmlFor="block-type">
        Text style
      </label>
      <select
        id="block-type"
        value={state.block}
        onChange={(e) => setBlock(e.target.value as BlockType)}
        className="h-8 rounded-md border border-transparent bg-transparent px-2 text-sm text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <option value="paragraph">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>

      <Divider />

      <ToolbarButton label="Bold" shortcut={`${MOD}B`} active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
        <BoldIcon />
      </ToolbarButton>
      <ToolbarButton label="Italic" shortcut={`${MOD}I`} active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <ItalicIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Underline"
        shortcut={`${MOD}U`}
        active={state.underline}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
      >
        <UnderlineIcon />
      </ToolbarButton>

      <Divider />

      <ToolbarButton
        label="Bulleted list"
        shortcut={isMac ? '⌘⇧8' : 'Ctrl+Shift+8'}
        active={state.bulletList}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        <BulletListIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Numbered list"
        shortcut={isMac ? '⌘⇧7' : 'Ctrl+Shift+7'}
        active={state.orderedList}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      >
        <OrderedListIcon />
      </ToolbarButton>
    </div>
  );
}
