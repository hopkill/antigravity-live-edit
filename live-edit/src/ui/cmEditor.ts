import { Compartment, EditorState, Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import {
  copyLineDown,
  defaultKeymap,
  deleteLine,
  history,
  historyKeymap,
  indentWithTab,
  moveLineDown,
  moveLineUp,
  redo,
  toggleComment,
  undo,
} from '@codemirror/commands';
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import {
  highlightSelectionMatches,
  searchKeymap,
  selectNextOccurrence,
} from '@codemirror/search';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { tags } from '@lezer/highlight';

const lightHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: '#7c3aed', fontWeight: '600' },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: '#0f172a' },
  { tag: [tags.propertyName], color: '#0369a1' },
  { tag: [tags.function(tags.variableName), tags.labelName], color: '#2563eb' },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: '#b45309' },
  { tag: [tags.definition(tags.name), tags.separator], color: '#0f172a' },
  { tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace], color: '#d97706' },
  { tag: [tags.operator, tags.operatorKeyword, tags.url, tags.escape, tags.regexp, tags.link, tags.special(tags.string)], color: '#0891b2' },
  { tag: [tags.meta, tags.comment], color: '#64748b', fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.heading, fontWeight: '700', color: '#1d4ed8' },
  { tag: [tags.atom, tags.bool, tags.special(tags.variableName)], color: '#9333ea' },
  { tag: [tags.processingInstruction, tags.string, tags.inserted], color: '#059669' },
  { tag: tags.invalid, color: '#dc2626' },
]);

const baseTheme = EditorView.theme({
  '&': {
    height: '100%',
    width: '100%',
    fontSize: '12.5px',
    fontFamily: 'var(--font-mono)',
    backgroundColor: 'transparent',
  },
  '.cm-scroller': {
    overflow: 'auto',
    lineHeight: '1.6',
    fontFamily: 'var(--font-mono)',
  },
  '.cm-content': {
    padding: '10px 0',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-secondary)',
    borderRight: '1px solid var(--border-primary)',
    color: 'var(--text-tertiary)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--bg-tertiary)',
    color: 'var(--text-primary)',
  },
  '.cm-activeLine': {
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
});

export interface CmEditorOptions {
  parent: HTMLElement;
  value: string;
  language: 'python' | 'json' | 'markdown';
  dark: boolean;
  readOnly: boolean;
  onChange: (nextVal: string) => void;
  onCursor?: (line: number, col: number) => void;
  onScrollRatio?: (ratio: number) => void;
  onSave?: () => void;
  onFormatJson?: () => void;
  onMdAction?: (action: 'bold' | 'italic' | 'link' | 'math') => void;
}

export class CodeMirrorWrapper {
  private view: EditorView;
  private themeCompartment = new Compartment();
  private readOnlyCompartment = new Compartment();
  private suppressChange = false;

  constructor(opts: CmEditorOptions) {
    const langExt: Extension =
      opts.language === 'python'
        ? python()
        : opts.language === 'json'
          ? json()
          : markdown();

    const customBindings = [
      { key: 'Mod-s', preventDefault: true, run: () => { opts.onSave?.(); return true; } },
      { key: 'Mod-z', preventDefault: true, run: undo },
      { key: 'Mod-y', preventDefault: true, run: redo },
      { key: 'Mod-Shift-z', preventDefault: true, run: redo },
      { key: 'Mod-/', preventDefault: true, run: toggleComment },
      { key: 'Mod-d', preventDefault: true, run: selectNextOccurrence },
      { key: 'Alt-ArrowUp', preventDefault: true, run: moveLineUp },
      { key: 'Alt-ArrowDown', preventDefault: true, run: moveLineDown },
      { key: 'Shift-Alt-ArrowDown', preventDefault: true, run: copyLineDown },
      { key: 'Mod-Shift-k', preventDefault: true, run: deleteLine },
    ];

    if (opts.language === 'markdown' && opts.onMdAction) {
      customBindings.push(
        { key: 'Mod-b', preventDefault: true, run: () => { opts.onMdAction?.('bold'); return true; } },
        { key: 'Mod-i', preventDefault: true, run: () => { opts.onMdAction?.('italic'); return true; } },
        { key: 'Mod-k', preventDefault: true, run: () => { opts.onMdAction?.('link'); return true; } },
        { key: 'Mod-Shift-m', preventDefault: true, run: () => { opts.onMdAction?.('math'); return true; } }
      );
    }

    if (opts.language === 'json' && opts.onFormatJson) {
      customBindings.push({
        key: 'Alt-Shift-f',
        preventDefault: true,
        run: () => {
          opts.onFormatJson?.();
          return true;
        },
      });
    }

    const state = EditorState.create({
      doc: opts.value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightSelectionMatches(),
        langExt,
        baseTheme,
        this.themeCompartment.of(opts.dark ? oneDark : syntaxHighlighting(lightHighlightStyle)),
        this.readOnlyCompartment.of([
          EditorState.readOnly.of(opts.readOnly),
          EditorView.editable.of(!opts.readOnly),
        ]),
        keymap.of(customBindings),
        keymap.of([
          ...closeBracketsKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...defaultKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !this.suppressChange) {
            opts.onChange(update.state.doc.toString());
          }
          if (update.selectionSet && opts.onCursor) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            opts.onCursor(line.number, head - line.from + 1);
          }
        }),
      ],
    });

    this.view = new EditorView({
      state,
      parent: opts.parent,
    });

    if (opts.onScrollRatio) {
      const scroller = this.view.scrollDOM;
      scroller.addEventListener('scroll', () => {
        const denom = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
        opts.onScrollRatio?.(scroller.scrollTop / denom);
      });
    }
  }

  hasFocus(): boolean {
    return this.view.hasFocus;
  }

  execUndo(): boolean {
    return undo(this.view);
  }

  execRedo(): boolean {
    return redo(this.view);
  }

  getValue(): string {
    return this.view.state.doc.toString();
  }

  setValue(nextText: string): void {
    const current = this.getValue();
    if (current === nextText) return;
    this.suppressChange = true;
    try {
      this.view.dispatch({
        changes: { from: 0, to: current.length, insert: nextText },
      });
    } finally {
      this.suppressChange = false;
    }
  }

  setTheme(dark: boolean): void {
    this.view.dispatch({
      effects: this.themeCompartment.reconfigure(
        dark ? oneDark : syntaxHighlighting(lightHighlightStyle)
      ),
    });
  }

  setReadOnly(readOnly: boolean): void {
    this.view.dispatch({
      effects: this.readOnlyCompartment.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }

  getSelectionInfo(): { text: string; startLine: number; endLine: number } {
    const sel = this.view.state.selection.main;
    const doc = this.view.state.doc;
    return {
      text: doc.sliceString(sel.from, sel.to),
      startLine: doc.lineAt(sel.from).number,
      endLine: doc.lineAt(sel.to).number,
    };
  }

  insertSnippet(
    transform: (selected: string) => { text: string; selStartOffset: number; selEndOffset: number }
  ): string {
    const sel = this.view.state.selection.main;
    const selected = this.view.state.doc.sliceString(sel.from, sel.to);
    const { text, selStartOffset, selEndOffset } = transform(selected);
    this.view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: text },
      selection: {
        anchor: sel.from + selStartOffset,
        head: sel.from + selEndOffset,
      },
    });
    this.view.focus();
    return this.getValue();
  }

  jumpToLine(lineNumber: number): void {
    const doc = this.view.state.doc;
    const clamped = Math.max(1, Math.min(doc.lines, lineNumber));
    const line = doc.line(clamped);
    this.view.dispatch({
      selection: { anchor: line.from, head: line.to },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    });
    this.view.focus();
  }

  findNext(query: string, caseSensitive: boolean): { found: boolean; line?: number } {
    if (!query) return { found: false };
    const docStr = this.getValue();
    const hay = caseSensitive ? docStr : docStr.toLowerCase();
    const needle = caseSensitive ? query : query.toLowerCase();
    const fromPos = this.view.state.selection.main.to;
    let idx = hay.indexOf(needle, fromPos);
    if (idx === -1) idx = hay.indexOf(needle, 0);
    if (idx === -1) return { found: false };
    const line = this.view.state.doc.lineAt(idx).number;
    this.view.dispatch({
      selection: { anchor: idx, head: idx + query.length },
      effects: EditorView.scrollIntoView(idx, { y: 'center' }),
    });
    this.view.focus();
    return { found: true, line };
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.view.destroy();
  }
}
