import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import katex from 'katex';
import { CodeMirrorWrapper } from './cmEditor';
import {
  DocxBlock,
  DocxDiffItem,
  DocxDocumentEngine,
  DocxFormField,
  DocxPageModel,
  DocxParagraphFormat,
  DocxParagraphModel,
  DocxRunInfo,
  DocxTableModel,
} from './docxEngine';
import {
  exportMarkdownToSimpleDocxBase64,
  exportMarkdownToStandaloneHtml,
  extractMarkdownHeadings,
  getMarkdownSnippetTransform,
  renderMarkdown,
  toggleTaskCheckboxInMarkdown,
} from './mdEngine';
import {
  computeLineDiff,
  computeSideBySideDiff,
  detectLanguageFromName,
  escapeHtml,
  extractPythonSymbols,
  highlightCodeToHtml,
  renderJsonTree,
  sortJsonKeysDeep,
} from './codeEngine';

const WriteResultSchema = z.any();
const SUPPORTED_EXTS = new Set(['md', 'markdown', 'docx', 'py', 'json']);

type EditorKind = 'docx' | 'markdown' | 'code';
type SurfaceMode = 'workspace' | 'file';

interface FileEntryItem {
  name: string;
  fullPath: string;
  isDir: boolean;
  kind?: EditorKind | 'other';
  size?: number;
}

interface WorkspaceInitPayload {
  mode: 'workspace';
  rootDir: string;
  allowedRoot: string;
  samplesDir: string;
  initialFilePath?: string | null;
}

interface FileInitPayload {
  mode: 'file';
  file: {
    name: string;
    resourceUri: string;
  };
}

type ToolPayload = WorkspaceInitPayload | FileInitPayload;

interface ActiveFileState {
  mode: SurfaceMode;
  kind: EditorKind;
  name: string;
  language: string;
  filePath?: string;
  resourceUri?: string;
  mtimeMs?: number;
  originalText: string;
  currentText: string;
  docxEngine?: DocxDocumentEngine;
  dirty: boolean;
  canWrite: boolean;
}

interface AiRewriteContext {
  locationLabel: string;
  snippet: string;
}

interface PythonEnvOption {
  id: string;
  label: string;
  pythonPath: string;
  version: string;
  source: 'custom' | 'venv' | 'pycharm' | 'conda' | 'system';
  envName: string;
  isConda: boolean;
}

interface PythonRunResult {
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  errorLine: number | null;
  pythonPath: string;
  envLabel: string;
}

interface CompareBaseline {
  label: string;
  kind: EditorKind;
  text?: string;
  docxEngine?: DocxDocumentEngine;
}

interface WorkspaceCompareEntry {
  name: string;
  relPath: string;
  fullPath: string;
  kind: EditorKind;
  size: number;
  mtimeMs: number;
}

function inferKindFromName(name: string): EditorKind {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'docx') return 'docx';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  return 'code';
}

function decodeBase64ToUtf8(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function formatSize(bytes?: number): string {
  if (bytes === undefined || bytes === null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

class LiveEditApp {
  private app = new App({ name: 'LiveEdit', version: '0.6.0' }, {}, { autoResize: true });
  private connected = false;
  private isDarkTheme = false;
  private fxEnabled = true;
  private autoSaveEnabled = false;
  private autoSaveTimer: number | null = null;
  private pollTimer: number | null = null;
  private pendingAction: (() => void) | null = null;
  private loadingResourceUri: string | null = null;
  private externalChangedMtime: number | null = null;

  private surfaceMode: SurfaceMode = 'workspace';
  private allowedRoot = '';
  private samplesDir = '';
  private currentDir = '';
  private dirItems: FileEntryItem[] = [];
  private activeFile: ActiveFileState | null = null;

  // Sub-views & UI toggles
  private mdMode: 'split' | 'edit' | 'preview' | 'diff' = 'split';
  private codeMode: 'edit' | 'tree' | 'diff' = 'edit';
  private docxMode: 'doc' | 'compare' | 'native' | 'tables' | 'diff' | 'xml' = 'doc';
  private docxDarkPaper = false;
  private docxTruePaper = true;
  private docxFormOpen = false;
  private docxFormFilter: 'all' | 'empty' | 'placeholder' | 'underline' | 'table_kv' = 'all';
  private docxFormDrafts = new Map<string, string>();
  private outlineOpen = false;
  private wordNativePages: { pageCount: number; totalPages: number; pages: string[]; cached: boolean } | null = null;
  private wordNativeLoading = false;
  private docxResizeObserver: ResizeObserver | null = null;

  // Python lightweight safe sandbox runner state
  private pythonEnvs: PythonEnvOption[] = [];
  private pythonEnvsLoaded = false;
  private pythonEnvsLoading = false;
  private selectedPythonPath = '';
  private pyRunnerTimeoutSec = 10;
  private pyRunnerStdin = '';
  private pyRunnerShowStdin = false;
  private pyRunnerOpen = false;
  private pyRunning = false;
  private pyRunResult: PythonRunResult | null = null;

  // Cross-file & backup version diff state
  private compareBaseline: CompareBaseline | null = null;
  private diffLayout: 'split' | 'unified' = 'split';
  private diffOnlyChanges = false;
  private compareWorkspaceFiles: WorkspaceCompareEntry[] = [];

  // Active editor references
  private cmEditor: CodeMirrorWrapper | null = null;
  private activeMdPreview: HTMLElement | null = null;
  private lastFocusedDocxPid: string | null = null;
  private findLastIndex = 0;
  private aiContext: AiRewriteContext | null = null;
  private mdImageCache = new Map<string, string>();

  // DOM Elements
  private elAurora = document.getElementById('auroraBar')!;
  private elSidebar = document.getElementById('sidebar')!;
  private elOutlinePane = document.getElementById('outlinePane')!;
  private elOutlineTitle = document.getElementById('outlineTitle')!;
  private elOutlineList = document.getElementById('outlineList')!;
  private elStage = document.getElementById('stage')!;
  private elFileTitle = document.getElementById('fileTitle')!;
  private elFileTypeBadge = document.getElementById('fileTypeBadge')!;
  private elRwBadge = document.getElementById('rwBadge')!;
  private elDirtyBadge = document.getElementById('dirtyBadge')!;
  private elViewSwitcher = document.getElementById('viewSwitcher')!;
  private elStatusMsg = document.getElementById('statusMsg')!;
  private elStatusCursor = document.getElementById('statusCursor')!;
  private elStatusMeta = document.getElementById('statusMeta')!;
  private elDirPath = document.getElementById('dirPathLabel')!;
  private elFileList = document.getElementById('fileList')!;
  private elFileFilter = document.getElementById('fileFilterInput') as HTMLInputElement;
  private elFindBar = document.getElementById('findBar')!;
  private elFindInput = document.getElementById('findInput') as HTMLInputElement;
  private elReplaceInput = document.getElementById('replaceInput') as HTMLInputElement;
  private elFindCase = document.getElementById('findCase') as HTMLInputElement;
  private elFindStatus = document.getElementById('findStatus')!;
  private elExternalBanner = document.getElementById('externalBanner')!;
  private elBackupsModal = document.getElementById('backupsModal')!;
  private elBackupsList = document.getElementById('backupsList')!;
  private elCompareModal = document.getElementById('compareFileModal')!;
  private elCompareFilter = document.getElementById('compareFilterInput') as HTMLInputElement;
  private elCompareList = document.getElementById('compareFileList')!;
  private elCompareLocalInput = document.getElementById('compareLocalFileInput') as HTMLInputElement;
  private elAiModal = document.getElementById('aiModal')!;
  private elShortcutsModal = document.getElementById('shortcutsModal')!;
  private elAiTargetLabel = document.getElementById('aiTargetLabel')!;
  private elAiSnippet = document.getElementById('aiSnippetPreview')!;
  private elAiInput = document.getElementById('aiInstructionInput') as HTMLTextAreaElement;
  private elToastStack = document.getElementById('toastStack')!;

  private btnToggleSidebar = document.getElementById('btnToggleSidebar') as HTMLButtonElement;
  private btnToggleOutline = document.getElementById('btnToggleOutline') as HTMLButtonElement;
  private btnPyRun = document.getElementById('btnPyRun') as HTMLButtonElement;
  private btnPyCheck = document.getElementById('btnPyCheck') as HTMLButtonElement;
  private btnFormatJson = document.getElementById('btnFormatJson') as HTMLButtonElement;
  private btnMinifyJson = document.getElementById('btnMinifyJson') as HTMLButtonElement;
  private btnSortJson = document.getElementById('btnSortJson') as HTMLButtonElement;
  private btnExportHtml = document.getElementById('btnExportHtml') as HTMLButtonElement;
  private btnExportDocx = document.getElementById('btnExportDocx') as HTMLButtonElement;
  private btnCrossDiff = document.getElementById('btnCrossDiff') as HTMLButtonElement;
  private btnUndo = document.getElementById('btnUndo') as HTMLButtonElement;
  private btnRedo = document.getElementById('btnRedo') as HTMLButtonElement;
  private btnOpenInWord = document.getElementById('btnOpenInWord') as HTMLButtonElement;
  private btnFind = document.getElementById('btnFind') as HTMLButtonElement;
  private btnAiRewrite = document.getElementById('btnAiRewrite') as HTMLButtonElement;
  private btnAutoSave = document.getElementById('btnAutoSave') as HTMLButtonElement;
  private btnBackups = document.getElementById('btnBackups') as HTMLButtonElement;
  private btnReload = document.getElementById('btnReload') as HTMLButtonElement;
  private btnShortcuts = document.getElementById('btnShortcuts') as HTMLButtonElement;
  private btnSave = document.getElementById('btnSave') as HTMLButtonElement;
  private btnToggleFx = document.getElementById('btnToggleFx') as HTMLButtonElement;

  async init(): Promise<void> {
    window.addEventListener('error', (ev) => {
      this.setStatus(`页面运行异常：${ev.message}`, 'err');
    });
    window.addEventListener('unhandledrejection', (ev) => {
      const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason);
      this.setStatus(`异步操作异常：${reason}`, 'err');
    });

    this.bindGlobalEvents();
    this.registerAppHandlers();

    try {
      await this.app.connect();
      this.connected = true;
      this.applyHostTheme();
      this.updateCapabilityButtons();
      this.setStatus('已连接 Antigravity 宿主', 'ok');
      if (this.pendingAction) {
        const fn = this.pendingAction;
        this.pendingAction = null;
        fn();
      }
      this.startExternalPolling();
    } catch (err) {
      this.connected = false;
      this.setStatus(`独立预览模式（未检测到 MCP 宿主）：${(err as Error).message}`, 'warn');
    }
  }

  private runWhenConnected(fn: () => void): void {
    if (this.connected) fn();
    else this.pendingAction = fn;
  }

  private applyHostTheme(): void {
    const ctx = this.app.getHostContext();
    if (ctx?.theme) {
      applyDocumentTheme(ctx.theme);
      this.isDarkTheme = ctx.theme === 'dark';
      this.cmEditor?.setTheme(this.isDarkTheme);
    }
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  }

  private updateCapabilityButtons(): void {
    const caps = this.app.getHostCapabilities();
    const canAi = Boolean(caps?.updateModelContext || caps?.message);
    this.btnAiRewrite.style.display = canAi ? 'inline-flex' : 'none';
    const btnSendNow = document.getElementById('btnAiSendNow') as HTMLButtonElement;
    const btnAttach = document.getElementById('btnAiAttachContext') as HTMLButtonElement;
    btnSendNow.style.display = caps?.message ? 'inline-flex' : 'none';
    btnAttach.style.display = caps?.updateModelContext ? 'inline-flex' : 'none';
  }

  private isHostFileWriteAllowed(): boolean {
    const ctx = this.app.getHostContext() as Record<string, unknown> | undefined;
    const caps = this.app.getHostCapabilities() as Record<string, unknown> | undefined;
    const ctxRes = ctx?.['com.google.antigravity/resources'] as { write?: boolean } | undefined;
    const ctxExt = (ctx?.extensions as Record<string, unknown> | undefined)?.[
      'com.google.antigravity/resources'
    ] as { write?: boolean } | undefined;
    const capsRes = caps?.['com.google.antigravity/resources'] as { write?: boolean } | undefined;
    const capsExt = (caps?.extensions as Record<string, unknown> | undefined)?.[
      'com.google.antigravity/resources'
    ] as { write?: boolean } | undefined;
    return Boolean(ctxRes?.write ?? ctxExt?.write ?? capsRes?.write ?? capsExt?.write);
  }

  private extractFileArg(raw: unknown): { name: string; resourceUri: string } | null {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const candidate = (obj.file && typeof obj.file === 'object' ? obj.file : obj) as Record<string, unknown>;
    if (typeof candidate.name === 'string' && typeof candidate.resourceUri === 'string') {
      return { name: candidate.name, resourceUri: candidate.resourceUri };
    }
    return null;
  }

  private registerAppHandlers(): void {
    this.app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) {
        applyDocumentTheme(ctx.theme);
        this.isDarkTheme = ctx.theme === 'dark';
        this.cmEditor?.setTheme(this.isDarkTheme);
      }
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
      if (this.activeFile?.mode === 'file') {
        const nextCanWrite = this.isHostFileWriteAllowed();
        if (nextCanWrite !== this.activeFile.canWrite) {
          this.activeFile.canWrite = nextCanWrite;
          this.cmEditor?.setReadOnly(!nextCanWrite);
          if (this.activeFile.kind === 'docx') this.renderStage();
        }
        this.syncToolbarState();
      }
    };

    this.app.ontoolinput = ({ arguments: args }) => {
      const fileObj = this.extractFileArg(args);
      if (fileObj) {
        this.runWhenConnected(() => void this.openHostFileView(fileObj.name, fileObj.resourceUri));
        return;
      }
      this.setStatus('正在加载视图...');
    };

    this.app.ontoolresult = (result) => {
      const sc = result?.structuredContent as ToolPayload | undefined;
      if (!sc || typeof sc !== 'object') return;
      if (sc.mode === 'file') {
        const fileObj = this.extractFileArg(sc);
        if (fileObj) {
          if (this.activeFile?.mode === 'file' && this.activeFile.resourceUri === fileObj.resourceUri) {
            return;
          }
          this.runWhenConnected(() => void this.openHostFileView(fileObj.name, fileObj.resourceUri));
        }
      } else if (sc.mode === 'workspace') {
        this.runWhenConnected(() => void this.initWorkspaceMode(sc));
      }
    };

    this.app.ontoolcancelled = () => {
      this.setStatus('操作已取消', 'warn');
    };
  }

  private bindGlobalEvents(): void {
    this.btnToggleSidebar.onclick = () => this.elSidebar.classList.toggle('hidden');
    this.btnToggleOutline.onclick = () => {
      this.outlineOpen = !this.outlineOpen;
      this.elOutlinePane.classList.toggle('hidden', !this.outlineOpen);
      this.btnToggleOutline.classList.toggle('active-toggle', this.outlineOpen);
      if (this.outlineOpen) this.refreshOutline();
    };
    document.getElementById('btnCloseOutline')!.onclick = () => {
      this.outlineOpen = false;
      this.elOutlinePane.classList.add('hidden');
      this.btnToggleOutline.classList.remove('active-toggle');
    };

    this.btnSave.onclick = () => void this.saveCurrentFile();
    this.btnReload.onclick = () => void this.reloadCurrentFile();
    this.btnFind.onclick = () => this.toggleFindBar();
    this.btnAiRewrite.onclick = () => this.openAiModalFromSelection();
    this.btnBackups.onclick = () => void this.openBackupsModal();
    this.btnPyRun.onclick = () => void this.runPythonInSandbox();
    this.btnPyCheck.onclick = () => void this.runPythonSyntaxCheck();
    this.btnFormatJson.onclick = () => this.transformJson('format');
    this.btnMinifyJson.onclick = () => this.transformJson('minify');
    this.btnSortJson.onclick = () => this.transformJson('sort');
    this.btnExportHtml.onclick = () => void this.exportMarkdown('html');
    this.btnExportDocx.onclick = () => void this.exportMarkdown('docx');
    this.btnCrossDiff.onclick = () => void this.openCompareModal();

    document.getElementById('btnCloseCompareModal')!.onclick = () => this.elCompareModal.classList.remove('open');
    this.elCompareModal.onclick = (e) => {
      if (e.target === this.elCompareModal) this.elCompareModal.classList.remove('open');
    };
    this.elCompareFilter.oninput = () => this.renderCompareFileList();
    this.elCompareLocalInput.onchange = () => void this.handleLocalCompareFileSelected();

    this.btnAutoSave.onclick = () => {
      this.autoSaveEnabled = !this.autoSaveEnabled;
      this.btnAutoSave.textContent = `自动保存:${this.autoSaveEnabled ? '开' : '关'}`;
      this.btnAutoSave.classList.toggle('active-toggle', this.autoSaveEnabled);
      this.showToast(this.autoSaveEnabled ? '已开启防抖自动保存（1.5s）' : '已关闭自动保存', 'info');
    };

    this.btnToggleFx.onclick = () => {
      this.fxEnabled = !this.fxEnabled;
      document.body.classList.toggle('no-fx', !this.fxEnabled);
      this.btnToggleFx.textContent = `✨ 特效:${this.fxEnabled ? '开' : '关'}`;
    };

    this.btnUndo.onclick = () => this.performUndo();
    this.btnRedo.onclick = () => this.performRedo();
    this.btnOpenInWord.onclick = () => void this.openCurrentInDesktopWord();
    this.btnShortcuts.onclick = () => this.elShortcutsModal.classList.toggle('open');
    document.getElementById('btnCloseShortcuts')!.onclick = () => this.elShortcutsModal.classList.remove('open');
    this.elShortcutsModal.onclick = (e) => {
      if (e.target === this.elShortcutsModal) this.elShortcutsModal.classList.remove('open');
    };

    document.getElementById('btnSyncExternal')!.onclick = () => {
      this.elExternalBanner.classList.remove('open');
      this.externalChangedMtime = null;
      if (this.activeFile?.filePath) void this.openWorkspaceFile(this.activeFile.filePath);
    };
    document.getElementById('btnDismissExternal')!.onclick = () => {
      this.elExternalBanner.classList.remove('open');
    };

    document.getElementById('btnCloseFind')!.onclick = () => this.toggleFindBar(false);
    document.getElementById('btnFindNext')!.onclick = () => this.runFindNext();
    document.getElementById('btnReplaceAll')!.onclick = () => this.runReplaceAll();

    document.getElementById('btnCloseBackups')!.onclick = () => this.elBackupsModal.classList.remove('open');
    this.elBackupsModal.onclick = (e) => {
      if (e.target === this.elBackupsModal) this.elBackupsModal.classList.remove('open');
    };

    // AI modal bindings
    document.getElementById('btnCloseAiModal')!.onclick = () => this.elAiModal.classList.remove('open');
    this.elAiModal.onclick = (e) => {
      if (e.target === this.elAiModal) this.elAiModal.classList.remove('open');
    };
    document.querySelectorAll('.preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const prompt = (chip as HTMLElement).dataset.prompt ?? '';
        this.elAiInput.value = prompt;
        this.elAiInput.focus();
      });
    });
    document.getElementById('btnAiAttachContext')!.onclick = () => void this.submitAiModal('context');
    document.getElementById('btnAiSendNow')!.onclick = () => void this.submitAiModal('message');

    document.getElementById('btnUpDir')!.onclick = () => {
      if (!this.currentDir) return;
      const normalized = this.currentDir.replace(/[\\/]+$/, '');
      const idx = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
      if (idx > 0) {
        const parent = normalized.slice(0, idx);
        if (parent.length >= this.allowedRoot.replace(/[\\/]+$/, '').length) {
          void this.loadDirectory(parent);
        }
      }
    };
    document.getElementById('btnSamplesDir')!.onclick = () => {
      if (this.samplesDir) void this.loadDirectory(this.samplesDir);
    };
    document.getElementById('btnRootDir')!.onclick = () => {
      if (this.allowedRoot) void this.loadDirectory(this.allowedRoot);
    };
    this.elFileFilter.oninput = () => this.renderFileList();

    window.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const target = e.target as HTMLElement | null;
      const isPlainInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement;

      if (e.key === 'F1') {
        e.preventDefault();
        this.elShortcutsModal.classList.toggle('open');
        return;
      }

      if (e.key === 'F5' && this.activeFile?.language === 'python') {
        e.preventDefault();
        void this.runPythonInSandbox();
        return;
      }

      if (e.key === 'Escape') {
        if (this.elFindBar.classList.contains('open')) this.toggleFindBar(false);
        this.elAiModal.classList.remove('open');
        this.elBackupsModal.classList.remove('open');
        this.elCompareModal.classList.remove('open');
        this.elShortcutsModal.classList.remove('open');
        return;
      }

      if (mod && key === 's') {
        e.preventDefault();
        void this.saveCurrentFile();
        return;
      }

      if (mod && key === 'f') {
        e.preventDefault();
        this.toggleFindBar(true);
        return;
      }

      if (mod && key === 'h') {
        e.preventDefault();
        this.toggleFindBar(true);
        this.elReplaceInput.focus();
        this.elReplaceInput.select();
        return;
      }

      if (mod && e.shiftKey && key === 'o') {
        e.preventDefault();
        if (this.btnToggleOutline.style.display !== 'none') this.btnToggleOutline.click();
        return;
      }

      if (mod && e.shiftKey && key === 'a') {
        e.preventDefault();
        if (this.btnAiRewrite.style.display !== 'none') this.openAiModalFromSelection();
        return;
      }

      if (mod && e.shiftKey && key === 'p' && this.activeFile?.kind === 'docx') {
        e.preventDefault();
        this.docxMode = this.docxMode === 'native' ? 'doc' : 'native';
        this.renderStage();
        this.syncToolbarState();
        return;
      }

      if (e.altKey && !mod && ['1', '2', '3', '4', '5'].includes(e.key)) {
        const segBtns = Array.from(this.elViewSwitcher.querySelectorAll('.seg-btn')) as HTMLButtonElement[];
        const idx = Number(e.key) - 1;
        if (segBtns[idx]) {
          e.preventDefault();
          segBtns[idx].click();
          return;
        }
      }

      // Never hijack undo/redo inside standard form inputs (find box / AI prompt input)
      if (isPlainInput) return;

      // Undo / Redo across BOTH Word (.docx) and CodeMirror (when focus is outside editor)
      if (mod && !e.shiftKey && key === 'z') {
        if (this.activeFile?.kind === 'docx') {
          if (this.shouldUseDocxEngineUndo(target)) {
            e.preventDefault();
            this.performUndo();
          }
        } else if (this.cmEditor && !this.cmEditor.hasFocus()) {
          e.preventDefault();
          this.cmEditor.execUndo();
        }
        return;
      }

      if (mod && (key === 'y' || (e.shiftKey && key === 'z'))) {
        if (this.activeFile?.kind === 'docx') {
          if (this.shouldUseDocxEngineUndo(target)) {
            e.preventDefault();
            this.performRedo();
          }
        } else if (this.cmEditor && !this.cmEditor.hasFocus()) {
          e.preventDefault();
          this.cmEditor.execRedo();
        }
        return;
      }

      // Word (.docx) native-like formatting & paragraph shortcuts
      if (this.activeFile?.kind === 'docx' && this.activeFile.canWrite && this.activeFile.docxEngine) {
        const pid = this.resolveActiveDocxPid(target);
        if (!pid) return;

        if (mod && !e.shiftKey && ['b', 'i', 'u'].includes(key)) {
          e.preventDefault();
          const styleKey = key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline';
          const label = key === 'b' ? '加粗' : key === 'i' ? '斜体' : '下划线';
          this.flushPendingDocxEdit();
          const cur = this.activeFile.docxEngine.getParagraphModel(pid);
          const curOn = cur?.runs?.[0]?.[styleKey] ?? false;
          if (this.activeFile.docxEngine.formatParagraph(pid, { [styleKey]: !curOn })) {
            this.wordNativePages = null;
            this.markDirty();
            this.renderStage();
            this.focusDocxPid(pid);
            this.showToast(`${label}${!curOn ? '开' : '关'}`, 'info');
          }
          return;
        }

        if (mod && !e.shiftKey && ['l', 'e', 'r', 'j'].includes(key)) {
          e.preventDefault();
          const alignMap: Record<string, 'left' | 'center' | 'right' | 'justify'> = {
            l: 'left', e: 'center', r: 'right', j: 'justify',
          };
          const labelMap: Record<string, string> = {
            l: '左对齐', e: '居中对齐', r: '右对齐', j: '两端对齐',
          };
          this.flushPendingDocxEdit();
          if (this.activeFile.docxEngine.formatParagraph(pid, { align: alignMap[key] })) {
            this.wordNativePages = null;
            this.markDirty();
            this.renderStage();
            this.focusDocxPid(pid);
            this.showToast(labelMap[key], 'info');
          }
          return;
        }

        if (mod && e.key === 'Enter') {
          e.preventDefault();
          this.flushPendingDocxEdit();
          const newPid = this.activeFile.docxEngine.insertParagraphAfter(pid, '');
          if (newPid) {
            this.wordNativePages = null;
            this.markDirty();
            this.renderStage();
            this.focusDocxPid(newPid);
            this.showToast('已插入新段落', 'info');
          }
          return;
        }
      }
    });
  }

  private resolveActiveDocxPid(target: HTMLElement | null): string | null {
    const editable = target?.closest?.('.docx-p-editable') as HTMLElement | null;
    if (editable?.dataset?.pid) return editable.dataset.pid;
    return this.lastFocusedDocxPid;
  }

  private shouldUseDocxEngineUndo(target: HTMLElement | null): boolean {
    const engine = this.activeFile?.docxEngine;
    if (!engine) return false;
    const editable = target?.closest?.('.docx-p-editable') as HTMLElement | null;
    if (editable?.dataset?.pid) {
      const raw = editable.innerText ?? '';
      const liveText = raw === '\n' ? '' : raw.replace(/\r\n/g, '\n');
      const committed = engine.getParagraphText(editable.dataset.pid);
      // If user has uncommitted typing inside this exact box, let native browser undo revert those chars first
      if (liveText !== committed) return false;
    }
    return true;
  }

  private focusDocxPid(pid: string): void {
    const el = this.elStage.querySelector(`[data-pid="${pid}"]`) as HTMLElement | null;
    if (el) {
      el.focus();
      this.lastFocusedDocxPid = pid;
    }
  }

  private performUndo(): void {
    const f = this.activeFile;
    if (!f) return;
    if (f.kind === 'docx' && f.docxEngine) {
      if (f.docxEngine.undo()) {
        this.wordNativePages = null;
        this.markDirty();
        this.renderStage();
        this.syncToolbarState();
        this.showToast('已撤销 (Ctrl+Z)', 'info');
      } else {
        this.showToast('没有可撤销的操作', 'info');
      }
    } else if (this.cmEditor) {
      this.cmEditor.execUndo();
    }
  }

  private performRedo(): void {
    const f = this.activeFile;
    if (!f) return;
    if (f.kind === 'docx' && f.docxEngine) {
      if (f.docxEngine.redo()) {
        this.wordNativePages = null;
        this.markDirty();
        this.renderStage();
        this.syncToolbarState();
        this.showToast('已重做 (Ctrl+Y)', 'info');
      } else {
        this.showToast('没有可重做的操作', 'info');
      }
    } else if (this.cmEditor) {
      this.cmEditor.execRedo();
    }
  }

  private async openCurrentInDesktopWord(): Promise<void> {
    if (!this.activeFile?.filePath || !this.connected) return;
    try {
      const res = await this.app.callServerTool({
        name: 'app_open_in_word',
        arguments: { filePath: this.activeFile.filePath },
      });
      if (res.isError) throw new Error(this.extractToolError(res));
      this.showToast('已在 Microsoft Word 中打开 ✓', 'ok');
    } catch (err) {
      this.setStatus(`打开 Word 失败：${(err as Error).message}`, 'err');
      this.showToast(`打开 Word 失败：${(err as Error).message}`, 'err');
    }
  }

  private setBusy(busy: boolean): void {
    this.elAurora.classList.toggle('busy', busy);
  }

  private setStatus(msg: string, tone: '' | 'ok' | 'err' | 'warn' = ''): void {
    this.elStatusMsg.textContent = msg;
    this.elStatusMsg.className = `status-msg ${tone}`.trim();
  }

  private showToast(msg: string, tone: 'ok' | 'err' | 'info' = 'ok'): void {
    const t = document.createElement('div');
    t.className = `toast ${tone}`;
    t.textContent = msg;
    this.elToastStack.appendChild(t);
    setTimeout(() => t.remove(), 2550);
  }

  private triggerSaveSparkles(): void {
    if (!this.fxEnabled) return;
    this.btnSave.classList.add('saved-pulse');
    setTimeout(() => this.btnSave.classList.remove('saved-pulse'), 620);

    const rect = this.btnSave.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const colors = ['#3b82f6', '#22c55e', '#a855f7', '#f59e0b', '#06b6d4'];

    for (let i = 0; i < 12; i++) {
      const dot = document.createElement('span');
      dot.className = 'sparkle-dot';
      const angle = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.3;
      const dist = 22 + Math.random() * 24;
      dot.style.left = `${cx}px`;
      dot.style.top = `${cy}px`;
      dot.style.background = colors[i % colors.length];
      dot.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      dot.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
      document.body.appendChild(dot);
      setTimeout(() => dot.remove(), 600);
    }
  }

  private markDirty(): void {
    if (!this.activeFile) return;
    this.activeFile.dirty = true;
    this.wordNativePages = null;
    this.syncToolbarState();
    if (this.autoSaveEnabled && this.activeFile.canWrite) {
      if (this.autoSaveTimer !== null) window.clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = window.setTimeout(() => {
        this.autoSaveTimer = null;
        if (this.activeFile?.dirty) void this.saveCurrentFile(false, true);
      }, 1500);
    }
  }

  private startExternalPolling(): void {
    if (this.pollTimer !== null) window.clearInterval(this.pollTimer);
    this.pollTimer = window.setInterval(async () => {
      if (document.hidden || !this.connected) return;
      const f = this.activeFile;
      if (!f || f.mode !== 'workspace' || !f.filePath || !f.mtimeMs) return;
      try {
        const res = await this.app.callServerTool({
          name: 'app_stat_file',
          arguments: { filePath: f.filePath },
        });
        if (res.isError) return;
        const st = res.structuredContent as { exists?: boolean; mtimeMs?: number } | undefined;
        if (st?.exists && st.mtimeMs && Math.abs(st.mtimeMs - f.mtimeMs) > 600) {
          if (this.externalChangedMtime !== st.mtimeMs) {
            this.externalChangedMtime = st.mtimeMs;
            this.elExternalBanner.classList.add('open');
          }
        }
      } catch {
        // Silent background check
      }
    }, 3500);
  }

  private async initWorkspaceMode(payload: WorkspaceInitPayload): Promise<void> {
    this.surfaceMode = 'workspace';
    this.allowedRoot = payload.allowedRoot;
    this.samplesDir = payload.samplesDir || payload.rootDir;
    this.currentDir = payload.rootDir;
    this.elSidebar.classList.remove('hidden');
    this.btnToggleSidebar.style.display = 'inline-flex';

    await this.loadDirectory(this.currentDir);
    if (payload.initialFilePath) {
      await this.openWorkspaceFile(payload.initialFilePath);
    }
  }

  private async openHostFileView(name: string, resourceUri: string): Promise<void> {
    if (this.loadingResourceUri === resourceUri) return;
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    if (!SUPPORTED_EXTS.has(ext)) {
      this.setStatus(`仅支持 MD / Word (.docx) / Python (.py) / JSON (.json)，已跳过：${name}`, 'warn');
      return;
    }

    this.loadingResourceUri = resourceUri;
    this.surfaceMode = 'file';
    this.elSidebar.classList.add('hidden');
    this.btnToggleSidebar.style.display = 'none';
    this.elExternalBanner.classList.remove('open');
    this.setBusy(true);
    this.setStatus(`正在读取文件：${name}...`);

    try {
      const res = await this.app.readServerResource({ uri: resourceUri });
      const first = res.contents?.[0];
      if (!first) throw new Error('宿主未返回文件内容');

      const kind = inferKindFromName(name);
      const canWrite = this.isHostFileWriteAllowed();

      if (kind === 'docx') {
        if (!('blob' in first) || !first.blob) throw new Error('未获取到 .docx 二进制内容');
        const engine = new DocxDocumentEngine();
        await engine.loadFromBase64(first.blob);
        this.activeFile = {
          mode: 'file',
          kind: 'docx',
          name,
          language: 'docx',
          resourceUri,
          originalText: '',
          currentText: '',
          docxEngine: engine,
          dirty: false,
          canWrite,
        };
      } else {
        const text = 'text' in first && typeof first.text === 'string'
          ? first.text
          : ('blob' in first && first.blob ? decodeBase64ToUtf8(first.blob) : '');
        this.activeFile = {
          mode: 'file',
          kind,
          name,
          language: detectLanguageFromName(name),
          resourceUri,
          originalText: text,
          currentText: text,
          dirty: false,
          canWrite,
        };
      }

      this.codeMode = 'edit';
      this.mdMode = 'split';
      this.docxMode = 'doc';
      this.docxFormOpen = false;
      this.docxFormDrafts.clear();
      this.wordNativePages = null;
      this.compareBaseline = null;
      this.pyRunResult = null;
      this.pyRunnerOpen = false;
      if (this.activeFile.language === 'python') void this.loadPythonEnvs(false);
      this.renderStage();
      this.syncToolbarState();
      if (this.outlineOpen) this.refreshOutline();
      this.setStatus(`已加载 ${name}${canWrite ? '（可直接编辑并按 Ctrl+S 保存）' : '（只读视图）'}`, 'ok');
    } catch (err) {
      this.setStatus(`读取失败：${(err as Error).message}`, 'err');
      this.elStage.innerHTML = `<div class="empty-state"><h2>无法打开文件</h2><p>${escapeHtml((err as Error).message)}</p></div>`;
    } finally {
      this.loadingResourceUri = null;
      this.setBusy(false);
    }
  }

  private async loadDirectory(dirPath: string): Promise<void> {
    if (!this.connected) return;
    try {
      const res = await this.app.callServerTool({ name: 'app_list_dir', arguments: { dirPath } });
      if (res.isError) throw new Error(this.extractToolError(res));
      const data = res.structuredContent as { dirPath: string; items: FileEntryItem[] };
      this.currentDir = data.dirPath;
      this.dirItems = data.items ?? [];
      this.elDirPath.textContent = this.currentDir;
      this.elDirPath.title = this.currentDir;
      this.renderFileList();
    } catch (err) {
      this.setStatus(`读取目录失败：${(err as Error).message}`, 'err');
    }
  }

  private renderFileList(): void {
    const query = this.elFileFilter.value.trim().toLowerCase();
    const filtered = query
      ? this.dirItems.filter((it) => it.name.toLowerCase().includes(query))
      : this.dirItems;

    this.elFileList.innerHTML = '';
    if (filtered.length === 0) {
      this.elFileList.innerHTML = `<div style="padding:12px;color:var(--text-tertiary);font-size:12px">当前目录无可显示项</div>`;
      return;
    }

    for (const item of filtered) {
      const row = document.createElement('div');
      const isActive = !item.isDir && this.activeFile?.filePath === item.fullPath;
      row.className = `file-item${isActive ? ' active' : ''}`;
      const icon = item.isDir ? '📁' : item.kind === 'docx' ? '📘' : item.kind === 'markdown' ? '📝' : '💻';
      const tag = item.isDir ? '' : (item.name.split('.').pop()?.toUpperCase() ?? '');
      row.innerHTML = `
        <span>${icon}</span>
        <span class="file-item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
        ${tag ? `<span class="file-tag">${escapeHtml(tag)}</span>` : ''}
      `;
      row.onclick = () => {
        if (item.isDir) {
          void this.loadDirectory(item.fullPath);
        } else {
          if (this.activeFile?.dirty && !confirm(`当前文件 "${this.activeFile.name}" 有未保存修改，确定切换吗？`)) {
            return;
          }
          void this.openWorkspaceFile(item.fullPath);
        }
      };
      this.elFileList.appendChild(row);
    }
  }

  private async openWorkspaceFile(filePath: string): Promise<void> {
    this.setBusy(true);
    this.elExternalBanner.classList.remove('open');
    this.externalChangedMtime = null;
    this.setStatus(`正在打开 ${filePath}...`);

    try {
      const res = await this.app.callServerTool({ name: 'app_read_file', arguments: { filePath } });
      if (res.isError) throw new Error(this.extractToolError(res));
      const data = res.structuredContent as {
        kind: EditorKind;
        name: string;
        filePath: string;
        language?: string;
        mtimeMs: number;
        size: number;
        text?: string;
        base64?: string;
      };

      if (data.kind === 'docx') {
        if (!data.base64) throw new Error('未返回 .docx 二进制数据');
        const engine = new DocxDocumentEngine();
        await engine.loadFromBase64(data.base64);
        this.activeFile = {
          mode: 'workspace',
          kind: 'docx',
          name: data.name,
          language: 'docx',
          filePath: data.filePath,
          mtimeMs: data.mtimeMs,
          originalText: '',
          currentText: '',
          docxEngine: engine,
          dirty: false,
          canWrite: true,
        };
      } else {
        const text = data.text ?? '';
        this.activeFile = {
          mode: 'workspace',
          kind: data.kind,
          name: data.name,
          language: data.language ?? detectLanguageFromName(data.name),
          filePath: data.filePath,
          mtimeMs: data.mtimeMs,
          originalText: text,
          currentText: text,
          dirty: false,
          canWrite: true,
        };
      }

      this.codeMode = 'edit';
      this.mdMode = 'split';
      this.docxMode = 'doc';
      this.docxFormOpen = false;
      this.docxFormDrafts.clear();
      this.wordNativePages = null;
      this.compareBaseline = null;
      this.pyRunResult = null;
      this.pyRunnerOpen = false;
      if (this.activeFile.language === 'python') void this.loadPythonEnvs(false);
      this.renderFileList();
      this.renderStage();
      this.syncToolbarState();
      if (this.outlineOpen) this.refreshOutline();
      this.setStatus(`已打开 ${data.name}（${formatSize(data.size)}）`, 'ok');
    } catch (err) {
      this.setStatus(`打开失败：${(err as Error).message}`, 'err');
    } finally {
      this.setBusy(false);
    }
  }

  private async reloadCurrentFile(): Promise<void> {
    if (!this.activeFile) {
      if (this.currentDir) await this.loadDirectory(this.currentDir);
      return;
    }
    if (this.activeFile.dirty && !confirm('有未保存修改，重新加载将丢弃本地改动，继续吗？')) {
      return;
    }
    if (this.activeFile.mode === 'file' && this.activeFile.resourceUri) {
      await this.openHostFileView(this.activeFile.name, this.activeFile.resourceUri);
    } else if (this.activeFile.filePath) {
      await this.openWorkspaceFile(this.activeFile.filePath);
    }
  }

  private extractEditableDocxText(el: HTMLElement): string {
    const clone = el.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.docx-list-marker, .docx-math, .docx-field').forEach((n) => n.remove());
    const raw = clone.innerText ?? clone.textContent ?? '';
    return raw === '\n' ? '' : raw.replace(/\r\n/g, '\n');
  }

  private flushPendingDocxEdit(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && active.classList.contains('docx-p-editable') && active.dataset.pid && this.activeFile?.docxEngine) {
      const pid = active.dataset.pid;
      const nextText = this.extractEditableDocxText(active);
      if (this.activeFile.docxEngine.updateParagraph(pid, nextText, true)) {
        this.activeFile.dirty = true;
      }
    }
  }

  private async saveCurrentFile(force = false, isAuto = false): Promise<void> {
    if (!this.activeFile || !this.activeFile.canWrite) return;
    if (this.autoSaveTimer !== null) {
      window.clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }

    if (this.activeFile.kind === 'docx') {
      this.flushPendingDocxEdit();
    }

    this.btnSave.disabled = true;
    this.setBusy(true);
    this.setStatus(`${isAuto ? '自动保存' : '正在保存'} ${this.activeFile.name}...`);

    try {
      if (this.activeFile.mode === 'file' && this.activeFile.resourceUri) {
        const params = this.activeFile.kind === 'docx' && this.activeFile.docxEngine
          ? { uri: this.activeFile.resourceUri, blob: await this.activeFile.docxEngine.exportBase64() }
          : { uri: this.activeFile.resourceUri, text: this.activeFile.currentText };

        const writeRes = await this.app.request(
          { method: 'com.google.antigravity/resources/write', params },
          WriteResultSchema
        ) as { isError?: boolean; message?: string; error?: string } | null | undefined;

        if (writeRes && typeof writeRes === 'object' && writeRes.isError) {
          throw new Error(writeRes.message || writeRes.error || '宿主拒绝写入文件');
        }

        if (this.activeFile.kind === 'docx' && this.activeFile.docxEngine) {
          this.activeFile.docxEngine.clearModifiedFlags();
          if (!isAuto) this.renderStage();
        }
        this.activeFile.originalText = this.activeFile.currentText;
        this.activeFile.dirty = false;
        this.syncToolbarState();
        this.setStatus(`${isAuto ? '已自动保存' : '已保存'} ${this.activeFile.name}`, 'ok');
        if (!isAuto) {
          this.triggerSaveSparkles();
          this.showToast(`已保存 ${this.activeFile.name} ✓`, 'ok');
        }
      } else if (this.activeFile.filePath) {
        const args: Record<string, unknown> = {
          filePath: this.activeFile.filePath,
          createBackup: true,
        };
        if (!force && this.activeFile.mtimeMs) {
          args.expectedMtimeMs = this.activeFile.mtimeMs;
        }
        if (this.activeFile.kind === 'docx' && this.activeFile.docxEngine) {
          args.base64 = await this.activeFile.docxEngine.exportBase64();
        } else {
          args.text = this.activeFile.currentText;
        }

        const res = await this.app.callServerTool({ name: 'app_save_file', arguments: args });
        if (res.isError) {
          const msg = this.extractToolError(res);
          if (msg.includes('CONFLICT_MODIFIED') && !force && !isAuto) {
            if (confirm('磁盘上的文件已被外部（或 AI）更新。要强制覆盖保存吗？（原文件会自动备份）')) {
              await this.saveCurrentFile(true, false);
              return;
            }
          }
          throw new Error(msg);
        }

        const saved = res.structuredContent as { mtimeMs: number; size: number; backupName?: string };
        if (this.activeFile.kind === 'docx' && this.activeFile.docxEngine) {
          this.activeFile.docxEngine.clearModifiedFlags();
          if (!isAuto) this.renderStage();
        }
        this.activeFile.mtimeMs = saved.mtimeMs;
        this.externalChangedMtime = null;
        this.elExternalBanner.classList.remove('open');
        this.activeFile.originalText = this.activeFile.currentText;
        this.activeFile.dirty = false;
        this.syncToolbarState();
        const hint = saved.backupName ? '（已自动备份）' : '';
        this.setStatus(`${isAuto ? '已自动保存' : '已保存'} ${this.activeFile.name}${hint}`, 'ok');
        if (!isAuto) {
          this.triggerSaveSparkles();
          this.showToast(`已保存 ${this.activeFile.name} ✓`, 'ok');
        }
      }
    } catch (err) {
      this.setStatus(`保存失败：${(err as Error).message}`, 'err');
      this.showToast(`保存失败：${(err as Error).message}`, 'err');
    } finally {
      this.setBusy(false);
      this.syncToolbarState();
    }
  }

  private async runPythonSyntaxCheck(): Promise<void> {
    const f = this.activeFile;
    if (!f || f.language !== 'python') return;
    if (!this.connected) {
      this.showToast('未连接服务端，无法执行 Python AST 检查', 'err');
      return;
    }
    this.setBusy(true);
    try {
      const res = await this.app.callServerTool({
        name: 'app_check_python',
        arguments: { code: f.currentText },
      });
      const out = res.structuredContent as { ok: boolean; line?: number; message: string } | undefined;
      if (!out) throw new Error('检查未返回结果');
      if (out.ok) {
        this.setStatus(out.message, 'ok');
        this.showToast('Python AST 语法检查通过 ✓', 'ok');
      } else {
        this.setStatus(out.message, 'err');
        this.showToast(out.message, 'err');
        if (out.line && this.cmEditor) {
          this.cmEditor.jumpToLine(out.line);
        }
      }
    } catch (err) {
      this.setStatus(`语法检查失败：${(err as Error).message}`, 'err');
    } finally {
      this.setBusy(false);
    }
  }

  private transformJson(mode: 'format' | 'minify' | 'sort'): void {
    const f = this.activeFile;
    if (!f || f.language !== 'json' || !f.canWrite) return;
    try {
      const parsed = JSON.parse(f.currentText);
      const nextText =
        mode === 'minify'
          ? JSON.stringify(parsed)
          : mode === 'sort'
            ? JSON.stringify(sortJsonKeysDeep(parsed), null, 2) + '\n'
            : JSON.stringify(parsed, null, 2) + '\n';
      f.currentText = nextText;
      this.cmEditor?.setValue(nextText);
      if (this.codeMode === 'tree') this.renderStage();
      this.markDirty();
      const label = mode === 'minify' ? '已压缩为单行 JSON' : mode === 'sort' ? '已按 Key 递归排序 JSON' : 'JSON 格式化完成';
      this.showToast(`${label} ✓`, 'ok');
      this.setStatus(label, 'ok');
    } catch (err) {
      const msg = `JSON 语法错误：${(err as Error).message}`;
      this.setStatus(msg, 'err');
      this.showToast(msg, 'err');
    }
  }

  private async exportMarkdown(format: 'html' | 'docx'): Promise<void> {
    const f = this.activeFile;
    if (!f || f.kind !== 'markdown') return;
    this.setBusy(true);
    try {
      const baseName = f.name.replace(/\.(md|markdown)$/i, '');
      if (format === 'html') {
        const htmlText = exportMarkdownToStandaloneHtml(baseName, f.currentText);
        if (f.mode === 'workspace' && f.filePath && this.connected) {
          const res = await this.app.callServerTool({
            name: 'app_export_file',
            arguments: { sourceFilePath: f.filePath, format: 'html', text: htmlText },
          });
          if (res.isError) throw new Error(this.extractToolError(res));
          const saved = res.structuredContent as { outPath: string };
          this.showToast(`已导出 HTML：${saved.outPath}`, 'ok');
          this.setStatus(`已导出至 ${saved.outPath}`, 'ok');
        } else {
          this.downloadBlob(new Blob([htmlText], { type: 'text/html;charset=utf-8' }), `${baseName}.html`);
          this.showToast(`已下载 ${baseName}.html`, 'ok');
        }
      } else {
        const b64 = await exportMarkdownToSimpleDocxBase64(f.currentText);
        if (f.mode === 'workspace' && f.filePath && this.connected) {
          const res = await this.app.callServerTool({
            name: 'app_export_file',
            arguments: { sourceFilePath: f.filePath, format: 'docx', base64: b64 },
          });
          if (res.isError) throw new Error(this.extractToolError(res));
          const saved = res.structuredContent as { outPath: string };
          this.showToast(`已导出 DOCX：${saved.outPath}`, 'ok');
          this.setStatus(`已导出至 ${saved.outPath}`, 'ok');
        } else {
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          this.downloadBlob(
            new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
            `${baseName}.docx`
          );
          this.showToast(`已下载 ${baseName}.docx`, 'ok');
        }
      }
    } catch (err) {
      this.setStatus(`导出失败：${(err as Error).message}`, 'err');
      this.showToast(`导出失败：${(err as Error).message}`, 'err');
    } finally {
      this.setBusy(false);
    }
  }

  private downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  private validateJsonStatus(text: string): string {
    try {
      JSON.parse(text);
      return 'JSON 有效';
    } catch (err) {
      return `JSON 错误: ${(err as Error).message}`;
    }
  }

  private syncToolbarState(): void {
    const f = this.activeFile;
    if (!f) {
      this.elFileTitle.textContent = 'LiveEdit';
      this.elFileTypeBadge.style.display = 'none';
      this.elRwBadge.style.display = 'none';
      this.elDirtyBadge.style.display = 'none';
      this.btnSave.disabled = true;
      this.btnToggleOutline.style.display = 'none';
      this.btnPyRun.style.display = 'none';
      this.btnPyCheck.style.display = 'none';
      this.btnFormatJson.style.display = 'none';
      this.btnMinifyJson.style.display = 'none';
      this.btnSortJson.style.display = 'none';
      this.btnExportHtml.style.display = 'none';
      this.btnExportDocx.style.display = 'none';
      this.btnCrossDiff.style.display = 'none';
      this.btnBackups.style.display = 'none';
      this.btnOpenInWord.style.display = 'none';
      this.btnUndo.style.display = 'none';
      this.btnRedo.style.display = 'none';
      this.elViewSwitcher.innerHTML = '';
      this.elStatusMeta.textContent = '';
      this.elStatusCursor.textContent = '';
      return;
    }

    this.elFileTitle.textContent = f.name;
    this.elFileTitle.title = f.filePath ?? f.resourceUri ?? f.name;

    this.elFileTypeBadge.style.display = 'inline-flex';
    if (f.kind === 'docx') {
      this.elFileTypeBadge.className = 'badge badge-docx';
      this.elFileTypeBadge.textContent = 'Word .docx';
    } else if (f.kind === 'markdown') {
      this.elFileTypeBadge.className = 'badge badge-md';
      this.elFileTypeBadge.textContent = 'Markdown';
    } else {
      this.elFileTypeBadge.className = 'badge badge-code';
      this.elFileTypeBadge.textContent = f.language.toUpperCase();
    }

    this.elRwBadge.style.display = 'inline-flex';
    this.elRwBadge.className = `badge ${f.canWrite ? 'badge-rw' : 'badge-ro'}`;
    this.elRwBadge.textContent = f.canWrite ? '可保存' : '只读';

    this.elDirtyBadge.style.display = f.dirty ? 'inline-flex' : 'none';
    this.btnSave.disabled = !f.canWrite || !f.dirty;

    const hasOutline = f.kind === 'docx' || f.kind === 'markdown' || f.language === 'python';
    this.btnToggleOutline.style.display = hasOutline ? 'inline-flex' : 'none';
    this.btnPyRun.style.display = f.language === 'python' ? 'inline-flex' : 'none';
    this.btnPyRun.disabled = this.pyRunning;
    this.btnPyRun.textContent = this.pyRunning ? '⏳ 运行中...' : '▶ 试运行';
    this.btnPyCheck.style.display = f.language === 'python' ? 'inline-flex' : 'none';
    const isJsonEditable = f.language === 'json' && f.canWrite;
    this.btnFormatJson.style.display = isJsonEditable ? 'inline-flex' : 'none';
    this.btnMinifyJson.style.display = isJsonEditable ? 'inline-flex' : 'none';
    this.btnSortJson.style.display = isJsonEditable ? 'inline-flex' : 'none';
    this.btnExportHtml.style.display = f.kind === 'markdown' ? 'inline-flex' : 'none';
    this.btnExportDocx.style.display = f.kind === 'markdown' ? 'inline-flex' : 'none';
    this.btnCrossDiff.style.display = 'inline-flex';
    this.btnCrossDiff.classList.toggle('active-toggle', Boolean(this.compareBaseline));
    this.btnBackups.style.display = f.mode === 'workspace' ? 'inline-flex' : 'none';
    this.btnOpenInWord.style.display = f.kind === 'docx' && f.mode === 'workspace' ? 'inline-flex' : 'none';

    if (f.kind === 'docx' && f.docxEngine) {
      this.btnUndo.style.display = 'inline-flex';
      this.btnRedo.style.display = 'inline-flex';
      this.btnUndo.disabled = !f.docxEngine.canUndo();
      this.btnRedo.disabled = !f.docxEngine.canRedo();
      const st = f.docxEngine.getStats();
      const pl = f.docxEngine.getPageLayout();
      this.elStatusCursor.textContent = `${Math.round(pl.widthPt / 2.8346)}×${Math.round(pl.heightPt / 2.8346)}mm · ${st.pages}页`;
      this.elStatusMeta.textContent = `段落 ${st.paragraphs} · 表格 ${st.tables} · 图片 ${st.images} · 已改 ${st.modifiedCount}`;
    } else {
      this.btnUndo.style.display = 'inline-flex';
      this.btnRedo.style.display = 'inline-flex';
      this.btnUndo.disabled = !f.canWrite;
      this.btnRedo.disabled = !f.canWrite;
      const lines = f.currentText.split('\n').length;
      const jsonNote = f.language === 'json' ? ` · ${this.validateJsonStatus(f.currentText)}` : '';
      this.elStatusMeta.textContent = `${lines} 行 · ${f.currentText.length} 字符${jsonNote}`;
    }

    this.renderViewSwitcher();
  }

  private renderViewSwitcher(): void {
    const f = this.activeFile;
    this.elViewSwitcher.innerHTML = '';
    if (!f) return;

    const seg = document.createElement('div');
    seg.className = 'segmented';

    const makeBtn = (label: string, active: boolean, onClick: () => void) => {
      const b = document.createElement('button');
      b.className = `seg-btn${active ? ' active' : ''}`;
      b.textContent = label;
      b.onclick = onClick;
      seg.appendChild(b);
    };

    if (f.kind === 'markdown') {
      makeBtn('分栏', this.mdMode === 'split', () => { this.mdMode = 'split'; this.renderStage(); this.syncToolbarState(); });
      makeBtn('编辑', this.mdMode === 'edit', () => { this.mdMode = 'edit'; this.renderStage(); this.syncToolbarState(); });
      makeBtn('预览', this.mdMode === 'preview', () => { this.mdMode = 'preview'; this.renderStage(); this.syncToolbarState(); });
      makeBtn('对比 Diff', this.mdMode === 'diff', () => { this.mdMode = 'diff'; this.renderStage(); this.syncToolbarState(); });
    } else if (f.kind === 'code') {
      makeBtn('编辑', this.codeMode === 'edit', () => { this.codeMode = 'edit'; this.renderStage(); this.syncToolbarState(); });
      if (f.language === 'json') {
        makeBtn('树形编辑', this.codeMode === 'tree', () => { this.codeMode = 'tree'; this.renderStage(); this.syncToolbarState(); });
      }
      makeBtn('改动 Diff', this.codeMode === 'diff', () => { this.codeMode = 'diff'; this.renderStage(); this.syncToolbarState(); });
    } else if (f.kind === 'docx') {
      makeBtn('排版直改', this.docxMode === 'doc', () => { this.docxMode = 'doc'; this.renderStage(); this.syncToolbarState(); });
      makeBtn('Word对照', this.docxMode === 'compare', () => { this.docxMode = 'compare'; this.renderStage(); this.syncToolbarState(); });
      makeBtn('Word真机', this.docxMode === 'native', () => { this.docxMode = 'native'; this.renderStage(); this.syncToolbarState(); });
      makeBtn('仅看表格', this.docxMode === 'tables', () => { this.docxMode = 'tables'; this.renderStage(); this.syncToolbarState(); });
      makeBtn('改动对比', this.docxMode === 'diff', () => { this.docxMode = 'diff'; this.renderStage(); this.syncToolbarState(); });
      makeBtn('OOXML', this.docxMode === 'xml', () => { this.docxMode = 'xml'; this.renderStage(); this.syncToolbarState(); });
    }

    this.elViewSwitcher.appendChild(seg);
  }

  private refreshOutline(): void {
    const f = this.activeFile;
    this.elOutlineList.innerHTML = '';
    if (!f) return;

    if (f.kind === 'markdown') {
      this.elOutlineTitle.textContent = 'Markdown 目录';
      const headings = extractMarkdownHeadings(f.currentText);
      if (headings.length === 0) {
        this.elOutlineList.innerHTML = `<div style="padding:10px;color:var(--text-tertiary);font-size:12px">暂无标题</div>`;
        return;
      }
      for (const h of headings) {
        const item = document.createElement('div');
        item.className = 'outline-item';
        item.style.paddingLeft = `${8 + (h.level - 1) * 12}px`;
        item.innerHTML = `<span class="file-tag">H${h.level}</span><span class="outline-text">${escapeHtml(h.text)}</span>`;
        item.onclick = () => {
          this.cmEditor?.jumpToLine(h.line);
          const target = this.activeMdPreview?.querySelector(`[data-heading-idx="${h.index}"]`) as HTMLElement | null;
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            this.flashElement(target);
          }
        };
        this.elOutlineList.appendChild(item);
      }
    } else if (f.kind === 'docx' && f.docxEngine) {
      this.elOutlineTitle.textContent = 'Word 标题大纲';
      const headings = f.docxEngine.getHeadings();
      if (headings.length === 0) {
        this.elOutlineList.innerHTML = `<div style="padding:10px;color:var(--text-tertiary);font-size:12px">文档未设置标题样式</div>`;
        return;
      }
      for (const h of headings) {
        const item = document.createElement('div');
        item.className = 'outline-item';
        item.style.paddingLeft = `${8 + h.level * 10}px`;
        item.innerHTML = `<span class="file-tag">${h.level === 0 ? '题' : 'H' + h.level}</span><span class="outline-text">${escapeHtml(h.text)}</span>`;
        item.onclick = () => {
          if (this.docxMode !== 'doc') {
            this.docxMode = 'doc';
            this.renderStage();
            this.syncToolbarState();
          }
          const target = this.elStage.querySelector(`[data-pid="${h.pid}"]`) as HTMLElement | null;
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            this.flashElement(target);
          }
        };
        this.elOutlineList.appendChild(item);
      }
    } else if (f.language === 'python') {
      this.elOutlineTitle.textContent = 'Python 符号大纲';
      const symbols = extractPythonSymbols(f.currentText);
      if (symbols.length === 0) {
        this.elOutlineList.innerHTML = `<div style="padding:10px;color:var(--text-tertiary);font-size:12px">未检测到 class / def</div>`;
        return;
      }
      for (const s of symbols) {
        const item = document.createElement('div');
        item.className = 'outline-item';
        item.style.paddingLeft = `${8 + Math.min(24, s.indent * 3)}px`;
        item.innerHTML = `<span class="file-tag">${s.kind === 'class' ? 'C' : 'ƒ'}</span><span class="outline-text">${escapeHtml(s.name)}</span><span style="font-size:10px;color:var(--text-tertiary)">:${s.line}</span>`;
        item.onclick = () => {
          if (this.codeMode !== 'edit') {
            this.codeMode = 'edit';
            this.renderStage();
            this.syncToolbarState();
          }
          this.cmEditor?.jumpToLine(s.line);
        };
        this.elOutlineList.appendChild(item);
      }
    }
  }

  private flashElement(el: HTMLElement): void {
    if (!this.fxEnabled) return;
    el.classList.remove('jump-flash');
    void el.offsetWidth;
    el.classList.add('jump-flash');
  }

  private destroyCodeMirror(): void {
    if (this.cmEditor) {
      this.cmEditor.destroy();
      this.cmEditor = null;
    }
    if (this.docxResizeObserver) {
      this.docxResizeObserver.disconnect();
      this.docxResizeObserver = null;
    }
  }

  private renderStage(): void {
    this.destroyCodeMirror();
    this.activeMdPreview = null;

    const f = this.activeFile;
    if (!f) return;

    if (f.kind === 'docx') {
      this.renderDocxStage(f);
    } else if (f.kind === 'markdown') {
      this.renderMarkdownStage(f);
    } else {
      this.renderCodeStage(f);
    }
  }

  private async loadPythonEnvs(forceRefresh = false): Promise<void> {
    if (!this.connected || this.pythonEnvsLoading) return;
    if (!forceRefresh && this.pythonEnvsLoaded && this.pythonEnvs.length > 0) return;
    this.pythonEnvsLoading = true;
    try {
      const res = await this.app.callServerTool({
        name: 'app_list_python_envs',
        arguments: {
          filePath: this.activeFile?.filePath,
          forceRefresh,
        },
      });
      if (!res.isError) {
        const data = res.structuredContent as { envs?: PythonEnvOption[] } | undefined;
        this.pythonEnvs = data?.envs ?? [];
        this.pythonEnvsLoaded = true;
        if (!this.selectedPythonPath && this.pythonEnvs.length > 0) {
          this.selectedPythonPath = this.pythonEnvs[0].pythonPath;
        }
        if (this.activeFile?.language === 'python' && this.codeMode === 'edit') {
          this.updatePythonEnvBarSelect();
        }
        if (forceRefresh) {
          this.showToast(`已扫描到 ${this.pythonEnvs.length} 个 Python / Conda / PyCharm 环境`, 'ok');
        }
      }
    } catch {
      // Non-fatal
    } finally {
      this.pythonEnvsLoading = false;
    }
  }

  private updatePythonEnvBarSelect(): void {
    const sel = this.elStage.querySelector('#pyEnvSelect') as HTMLSelectElement | null;
    if (!sel) return;
    sel.innerHTML = '';
    if (this.pythonEnvs.length === 0) {
      const opt = document.createElement('option');
      opt.value = this.selectedPythonPath;
      opt.textContent = this.selectedPythonPath
        ? `自定义: ${this.selectedPythonPath}`
        : (this.pythonEnvsLoading ? '正在扫描 PyCharm / Conda / 系统 Python...' : '未检测到环境（可点击自定义）');
      sel.appendChild(opt);
      return;
    }
    const hasSelected = this.pythonEnvs.some((e) => e.pythonPath === this.selectedPythonPath);
    if (this.selectedPythonPath && !hasSelected) {
      const customOpt = document.createElement('option');
      customOpt.value = this.selectedPythonPath;
      customOpt.textContent = `自定义 · ${this.selectedPythonPath}`;
      sel.appendChild(customOpt);
    }
    for (const env of this.pythonEnvs) {
      const opt = document.createElement('option');
      opt.value = env.pythonPath;
      opt.textContent = env.label;
      opt.title = env.pythonPath;
      sel.appendChild(opt);
    }
    sel.value = this.selectedPythonPath || this.pythonEnvs[0].pythonPath;
  }

  private async runPythonInSandbox(): Promise<void> {
    const f = this.activeFile;
    if (!f || f.language !== 'python') return;
    if (!this.connected) {
      this.showToast('未连接服务端，无法试运行 Python', 'err');
      return;
    }
    if (this.pyRunning) return;

    if (this.codeMode !== 'edit') {
      this.codeMode = 'edit';
      this.renderStage();
      this.syncToolbarState();
    }

    this.pyRunning = true;
    this.pyRunnerOpen = true;
    this.setBusy(true);
    this.syncToolbarState();
    this.renderPythonRunnerDrawer();
    this.setStatus(`正在安全沙箱中试运行 ${f.name}...`);

    try {
      const res = await this.app.callServerTool({
        name: 'app_run_python',
        arguments: {
          code: f.currentText,
          filePath: f.filePath,
          pythonPath: this.selectedPythonPath || undefined,
          timeoutSec: this.pyRunnerTimeoutSec,
          stdin: this.pyRunnerStdin || undefined,
        },
      });
      if (res.isError) throw new Error(this.extractToolError(res));
      this.pyRunResult = res.structuredContent as unknown as PythonRunResult;
      if (this.pyRunResult.ok) {
        this.setStatus(`试运行成功（耗时 ${this.pyRunResult.durationMs}ms · ${this.pyRunResult.envLabel}）`, 'ok');
        this.showToast(`Python 试运行完成 (${this.pyRunResult.durationMs}ms) ✓`, 'ok');
      } else if (this.pyRunResult.timedOut) {
        this.setStatus(`试运行超时（>${this.pyRunnerTimeoutSec}s 已安全终止）`, 'warn');
        this.showToast(`运行超过 ${this.pyRunnerTimeoutSec}s 已安全终止`, 'err');
      } else {
        const lineTip = this.pyRunResult.errorLine ? ` · 第 ${this.pyRunResult.errorLine} 行` : '';
        this.setStatus(`运行退出码 ${this.pyRunResult.exitCode}${lineTip}`, 'err');
        this.showToast(`Python 运行报错${lineTip}`, 'err');
      }
    } catch (err) {
      this.pyRunResult = {
        ok: false,
        exitCode: -1,
        timedOut: false,
        durationMs: 0,
        stdout: '',
        stderr: (err as Error).message,
        stdoutTruncated: false,
        stderrTruncated: false,
        errorLine: null,
        pythonPath: this.selectedPythonPath,
        envLabel: '启动失败',
      };
      this.setStatus(`试运行失败：${(err as Error).message}`, 'err');
      this.showToast(`试运行失败：${(err as Error).message}`, 'err');
    } finally {
      this.pyRunning = false;
      this.setBusy(false);
      this.syncToolbarState();
      this.renderPythonRunnerDrawer();
    }
  }

  private renderPythonRunnerDrawer(): void {
    const host = this.elStage.querySelector('#pyRunnerDrawerHost') as HTMLElement | null;
    if (!host) return;
    host.innerHTML = '';
    if (!this.pyRunnerOpen) return;

    const drawer = document.createElement('div');
    drawer.className = 'py-output-drawer';

    const hdr = document.createElement('div');
    hdr.className = 'py-output-header';

    const left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap';

    const r = this.pyRunResult;
    if (this.pyRunning) {
      left.innerHTML = `<span class="badge badge-dirty">⏳ 运行中...</span><span style="font-size:11.5px;color:var(--text-secondary)">超时上限 ${this.pyRunnerTimeoutSec}s · UTF-8 / MPLBACKEND=Agg 隔离模式</span>`;
    } else if (r) {
      const pillCls = r.ok ? 'badge-rw' : r.timedOut ? 'badge-dirty' : 'badge-ro';
      const pillTxt = r.ok ? `✓ EXIT 0 · ${r.durationMs}ms` : r.timedOut ? `⏱ TIMEOUT · ${r.durationMs}ms` : `✕ EXIT ${r.exitCode ?? '?'} · ${r.durationMs}ms`;
      left.innerHTML = `<span class="badge ${pillCls}">${escapeHtml(pillTxt)}</span><span style="font-size:11px;color:var(--text-secondary)" title="${escapeHtml(r.pythonPath)}">${escapeHtml(r.envLabel)}</span>`;
    } else {
      left.innerHTML = `<span class="badge">沙箱就绪</span><span style="font-size:11.5px;color:var(--text-secondary)">按 F5 或点击「▶ 试运行」执行当前脚本</span>`;
    }

    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:4px;flex-wrap:wrap';

    if (r?.errorLine) {
      const btnJump = document.createElement('button');
      btnJump.className = 'btn btn-sm';
      btnJump.textContent = `🎯 定位第 ${r.errorLine} 行`;
      btnJump.onclick = () => this.cmEditor?.jumpToLine(r.errorLine!);
      right.appendChild(btnJump);
    }

    if (r && !r.ok && this.activeFile) {
      const caps = this.app.getHostCapabilities();
      if (caps?.updateModelContext || caps?.message) {
        const btnAiFix = document.createElement('button');
        btnAiFix.className = 'btn btn-sm btn-ai';
        btnAiFix.textContent = '✨ AI 修报错';
        btnAiFix.onclick = () => {
          this.openAiModal({
            locationLabel: `${this.activeFile!.name}（Python 试运行报错${r.errorLine ? ` · 第 ${r.errorLine} 行` : ''}）`,
            snippet: `解释器：${r.envLabel}\n\n报错输出：\n${r.stderr.slice(0, 1200)}\n\n代码片段：\n${this.activeFile!.currentText.slice(0, 1500)}`,
          });
        };
        right.appendChild(btnAiFix);
      }
    }

    const btnStdin = document.createElement('button');
    btnStdin.className = `btn btn-sm${this.pyRunnerShowStdin ? ' active-toggle' : ''}`;
    btnStdin.textContent = 'stdin 输入';
    btnStdin.title = '为脚本里的 input() 提供测试标准输入';
    btnStdin.onclick = () => {
      this.pyRunnerShowStdin = !this.pyRunnerShowStdin;
      this.renderPythonRunnerDrawer();
    };
    right.appendChild(btnStdin);

    const btnClear = document.createElement('button');
    btnClear.className = 'btn btn-sm btn-ghost';
    btnClear.textContent = '清空';
    btnClear.onclick = () => {
      this.pyRunResult = null;
      this.renderPythonRunnerDrawer();
    };
    right.appendChild(btnClear);

    const btnClose = document.createElement('button');
    btnClose.className = 'btn btn-sm btn-ghost';
    btnClose.textContent = '✕';
    btnClose.onclick = () => {
      this.pyRunnerOpen = false;
      this.renderPythonRunnerDrawer();
    };
    right.appendChild(btnClose);

    hdr.appendChild(left);
    hdr.appendChild(right);
    drawer.appendChild(hdr);

    if (this.pyRunnerShowStdin) {
      const stdinBox = document.createElement('div');
      stdinBox.className = 'py-stdin-row';
      const ta = document.createElement('textarea');
      ta.className = 'py-stdin-input';
      ta.rows = 2;
      ta.placeholder = '输入提供给脚本 input() 的测试数据（多行用回车分隔）...';
      ta.value = this.pyRunnerStdin;
      ta.oninput = () => { this.pyRunnerStdin = ta.value; };
      stdinBox.appendChild(ta);
      drawer.appendChild(stdinBox);
    }

    const body = document.createElement('div');
    body.className = 'py-output-body';
    if (r) {
      if (r.stdout) {
        const preOut = document.createElement('pre');
        preOut.className = 'py-stdout';
        preOut.textContent = r.stdout + (r.stdoutTruncated ? '\n...[输出超过 64KB 已自动截断]' : '');
        body.appendChild(preOut);
      }
      if (r.stderr) {
        const preErr = document.createElement('pre');
        preErr.className = 'py-stderr';
        preErr.textContent = r.stderr + (r.stderrTruncated ? '\n...[错误输出超过 64KB 已自动截断]' : '');
        body.appendChild(preErr);
      }
      if (!r.stdout && !r.stderr) {
        body.innerHTML = `<div style="color:var(--text-tertiary);font-size:12px">（脚本执行完成，无标准输出）</div>`;
      }
    }
    drawer.appendChild(body);
    host.appendChild(drawer);
  }

  private renderTextDiffView(f: ActiveFileState): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'diff-stage-wrap';

    const baseText = this.compareBaseline && this.compareBaseline.kind !== 'docx'
      ? (this.compareBaseline.text ?? '')
      : f.originalText;
    const baseLabel = this.compareBaseline ? this.compareBaseline.label : '上次保存版本';
    const currLabel = `${f.name}（当前内容）`;

    const sbs = computeSideBySideDiff(baseText, f.currentText);
    const uni = computeLineDiff(baseText, f.currentText);

    const bar = document.createElement('div');
    bar.className = 'diff-toolbar';
    bar.innerHTML = `
      <span class="badge ${this.compareBaseline ? 'badge-md' : ''}">基准：${escapeHtml(baseLabel)}</span>
      <span style="font-size:12px;color:var(--text-secondary)">
        ${uni.added === 0 && uni.removed === 0
          ? '内容完全一致'
          : `<strong style="color:var(--success)">+${uni.added}</strong> / <strong style="color:var(--danger)">-${uni.removed}</strong> 行`}
      </span>
    `;

    const barActions = document.createElement('div');
    barActions.style.cssText = 'display:flex;align-items:center;gap:6px;margin-left:auto;flex-wrap:wrap';

    const btnPick = document.createElement('button');
    btnPick.className = 'btn btn-sm';
    btnPick.textContent = '⇄ 切换对比文件';
    btnPick.onclick = () => void this.openCompareModal();
    barActions.appendChild(btnPick);

    if (this.compareBaseline) {
      const btnReset = document.createElement('button');
      btnReset.className = 'btn btn-sm btn-ghost';
      btnReset.textContent = '恢复对比「上次保存」';
      btnReset.onclick = () => {
        this.compareBaseline = null;
        this.renderStage();
        this.syncToolbarState();
      };
      barActions.appendChild(btnReset);
    }

    const btnLayout = document.createElement('button');
    btnLayout.className = 'btn btn-sm';
    btnLayout.textContent = this.diffLayout === 'split' ? '并排视图' : '统一视图';
    btnLayout.onclick = () => {
      this.diffLayout = this.diffLayout === 'split' ? 'unified' : 'split';
      this.renderStage();
    };
    barActions.appendChild(btnLayout);

    const lblOnly = document.createElement('label');
    lblOnly.className = 'find-check';
    const cbOnly = document.createElement('input');
    cbOnly.type = 'checkbox';
    cbOnly.checked = this.diffOnlyChanges;
    cbOnly.onchange = () => {
      this.diffOnlyChanges = cbOnly.checked;
      this.renderStage();
    };
    lblOnly.appendChild(cbOnly);
    lblOnly.appendChild(document.createTextNode('仅看差异'));
    barActions.appendChild(lblOnly);

    bar.appendChild(barActions);
    wrap.appendChild(bar);

    const box = document.createElement('div');
    box.className = 'diff-view';

    if (this.diffLayout === 'split') {
      const head = document.createElement('div');
      head.className = 'sbs-head';
      head.innerHTML = `<div class="sbs-head-cell">${escapeHtml(baseLabel)}</div><div class="sbs-head-cell">${escapeHtml(currLabel)}</div>`;
      box.appendChild(head);

      const rows = this.diffOnlyChanges ? sbs.rows.filter((r) => r.kind !== 'same') : sbs.rows;
      if (rows.length === 0) {
        box.innerHTML += `<div style="padding:20px;text-align:center;color:var(--text-tertiary);font-family:var(--font-ui)">两边内容完全一致，无差异行。</div>`;
      } else {
        for (const r of rows) {
          const rowEl = document.createElement('div');
          rowEl.className = `sbs-row ${r.kind}`;
          const lCls = r.kind === 'del' || r.kind === 'modified' ? 'del' : r.kind === 'add' ? 'empty' : '';
          const rCls = r.kind === 'add' || r.kind === 'modified' ? 'add' : r.kind === 'del' ? 'empty' : '';
          rowEl.innerHTML = `
            <div class="sbs-cell ${lCls}"><span class="hl-ln">${r.leftLine ?? ''}</span><span class="sbs-code">${escapeHtml(r.leftText || ' ')}</span></div>
            <div class="sbs-cell ${rCls}"><span class="hl-ln">${r.rightLine ?? ''}</span><span class="sbs-code">${escapeHtml(r.rightText || ' ')}</span></div>
          `;
          box.appendChild(rowEl);
        }
      }
    } else {
      const lines = this.diffOnlyChanges ? uni.lines.filter((l) => l.type !== 'same') : uni.lines;
      if (lines.length === 0) {
        box.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-tertiary);font-family:var(--font-ui)">两边内容完全一致，无差异行。</div>`;
      } else {
        for (const line of lines) {
          const row = document.createElement('div');
          row.className = `diff-line ${line.type}`;
          const sign = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
          const ln = line.newLine ?? line.oldLine ?? '';
          row.innerHTML = `<span class="hl-ln">${ln}</span><span class="diff-sign">${sign}</span><span>${escapeHtml(line.text || ' ')}</span>`;
          box.appendChild(row);
        }
      }
    }

    wrap.appendChild(box);
    return wrap;
  }

  private renderCodeStage(f: ActiveFileState): void {
    this.elStage.innerHTML = '';

    if (this.codeMode === 'diff') {
      this.elStage.appendChild(this.renderTextDiffView(f));
      return;
    }

    if (this.codeMode === 'tree' && f.language === 'json') {
      const box = document.createElement('div');
      box.className = 'json-tree-view';
      try {
        const parsed = JSON.parse(f.currentText);
        const hint = document.createElement('div');
        hint.style.cssText = 'font-family:var(--font-ui);font-size:12px;color:var(--text-secondary);margin-bottom:10px';
        hint.textContent = f.canWrite
          ? '💡 点击箭头可折叠/展开嵌套节点，双击任意叶子值可直接修改并同步回 JSON。'
          : '只读树形浏览模式。';
        box.appendChild(hint);

        const treeRoot = document.createElement('div');
        renderJsonTree(treeRoot, parsed, f.canWrite, (nextRoot) => {
          f.currentText = JSON.stringify(nextRoot, null, 2) + '\n';
          this.markDirty();
          this.renderStage();
          this.showToast('已更新 JSON 节点值', 'info');
        });
        box.appendChild(treeRoot);
      } catch (err) {
        box.innerHTML = `<div style="color:var(--danger);font-family:var(--font-ui)">JSON 语法错误，无法构建树形视图：${escapeHtml((err as Error).message)}</div>`;
      }
      this.elStage.appendChild(box);
      return;
    }

    // Python interpreter & trial-run control bar (auto-discovers PyCharm / Conda / venv / system!)
    if (f.language === 'python') {
      const envBar = document.createElement('div');
      envBar.className = 'py-env-bar';

      const lbl = document.createElement('span');
      lbl.style.cssText = 'font-size:11.5px;font-weight:600;color:var(--text-secondary)';
      lbl.textContent = '🐍 解释器:';
      envBar.appendChild(lbl);

      const sel = document.createElement('select');
      sel.id = 'pyEnvSelect';
      sel.className = 'py-env-select';
      sel.onchange = () => {
        this.selectedPythonPath = sel.value;
        const found = this.pythonEnvs.find((e) => e.pythonPath === sel.value);
        if (found) this.showToast(`已切换解释器：${found.label}`, 'info');
      };
      envBar.appendChild(sel);

      const btnRescan = document.createElement('button');
      btnRescan.className = 'btn btn-sm';
      btnRescan.textContent = '🔄 扫描环境';
      btnRescan.title = '自动扫描本机 PyCharm、Conda、项目 .venv 与系统 Python（换电脑零配置自动发现）';
      btnRescan.onclick = () => void this.loadPythonEnvs(true);
      envBar.appendChild(btnRescan);

      const btnCustom = document.createElement('button');
      btnCustom.className = 'btn btn-sm';
      btnCustom.textContent = '⚙ 自定义路径';
      btnCustom.title = '手动指定任意 python.exe 绝对路径';
      btnCustom.onclick = () => {
        const input = prompt('输入本机 python.exe（或 POSIX python3）的完整路径：', this.selectedPythonPath || '');
        if (input && input.trim()) {
          this.selectedPythonPath = input.trim();
          this.updatePythonEnvBarSelect();
          this.showToast(`已指定自定义解释器：${this.selectedPythonPath}`, 'info');
        }
      };
      envBar.appendChild(btnCustom);

      const selTimeout = document.createElement('select');
      selTimeout.className = 'py-timeout-select';
      selTimeout.title = '安全沙箱超时上限';
      for (const sec of [5, 10, 20, 30]) {
        const o = document.createElement('option');
        o.value = String(sec);
        o.textContent = `超时 ${sec}s`;
        selTimeout.appendChild(o);
      }
      selTimeout.value = String(this.pyRunnerTimeoutSec);
      selTimeout.onchange = () => { this.pyRunnerTimeoutSec = Number(selTimeout.value) || 10; };
      envBar.appendChild(selTimeout);

      const btnRunInline = document.createElement('button');
      btnRunInline.className = 'btn btn-sm btn-run';
      btnRunInline.textContent = this.pyRunning ? '⏳ 运行中...' : '▶ 试运行 (F5)';
      btnRunInline.disabled = this.pyRunning;
      btnRunInline.onclick = () => void this.runPythonInSandbox();
      envBar.appendChild(btnRunInline);

      const btnToggleDrawer = document.createElement('button');
      btnToggleDrawer.className = `btn btn-sm${this.pyRunnerOpen ? ' active-toggle' : ''}`;
      btnToggleDrawer.textContent = '输出面板';
      btnToggleDrawer.onclick = () => {
        this.pyRunnerOpen = !this.pyRunnerOpen;
        btnToggleDrawer.classList.toggle('active-toggle', this.pyRunnerOpen);
        this.renderPythonRunnerDrawer();
      };
      envBar.appendChild(btnToggleDrawer);

      this.elStage.appendChild(envBar);
    }

    const host = document.createElement('div');
    host.className = 'cm-host';
    this.elStage.appendChild(host);

    if (f.language === 'python') {
      const drawerHost = document.createElement('div');
      drawerHost.id = 'pyRunnerDrawerHost';
      this.elStage.appendChild(drawerHost);
      this.updatePythonEnvBarSelect();
      this.renderPythonRunnerDrawer();
      if (!this.pythonEnvsLoaded && !this.pythonEnvsLoading) {
        void this.loadPythonEnvs(false);
      }
    }

    this.cmEditor = new CodeMirrorWrapper({
      parent: host,
      value: f.currentText,
      language: f.language === 'json' ? 'json' : 'python',
      dark: this.isDarkTheme,
      readOnly: !f.canWrite,
      onChange: (nextVal) => {
        f.currentText = nextVal;
        if (f.currentText !== f.originalText) {
          this.markDirty();
        } else {
          f.dirty = false;
          this.syncToolbarState();
        }
        if (this.outlineOpen && f.language === 'python') this.refreshOutline();
      },
      onCursor: (line, col) => {
        this.elStatusCursor.textContent = `行 ${line}, 列 ${col}`;
      },
      onSave: () => void this.saveCurrentFile(),
      onFormatJson: f.language === 'json' ? () => this.transformJson('format') : undefined,
    });
  }

  private renderMarkdownStage(f: ActiveFileState): void {
    this.elStage.innerHTML = '';

    if (this.mdMode === 'diff') {
      this.elStage.appendChild(this.renderTextDiffView(f));
      return;
    }

    if (this.mdMode !== 'preview' && f.canWrite) {
      const bar = document.createElement('div');
      bar.className = 'md-toolbar';
      const tools: Array<{ label: string; action: Parameters<typeof getMarkdownSnippetTransform>[0] }> = [
        { label: 'H1', action: 'h1' },
        { label: 'H2', action: 'h2' },
        { label: 'H3', action: 'h3' },
        { label: 'B 粗体', action: 'bold' },
        { label: 'I 斜体', action: 'italic' },
        { label: '`代码`', action: 'code' },
        { label: '代码块', action: 'codeblock' },
        { label: '∑ 公式', action: 'math' },
        { label: '列表', action: 'list' },
        { label: '待办', action: 'task' },
        { label: '引用', action: 'quote' },
        { label: '表格', action: 'table' },
        { label: '链接', action: 'link' },
      ];
      for (const t of tools) {
        const b = document.createElement('button');
        b.className = 'btn btn-sm';
        b.textContent = t.label;
        b.onclick = () => {
          if (!this.cmEditor) return;
          const next = this.cmEditor.insertSnippet(getMarkdownSnippetTransform(t.action));
          f.currentText = next;
          this.markDirty();
          this.updateMarkdownPreview(f);
        };
        bar.appendChild(b);
      }
      this.elStage.appendChild(bar);
    }

    const split = document.createElement('div');
    split.className = `md-split mode-${this.mdMode}`;

    const editorPane = document.createElement('div');
    editorPane.className = 'md-editor-pane';
    const cmHost = document.createElement('div');
    cmHost.className = 'cm-host';
    editorPane.appendChild(cmHost);

    const previewPane = document.createElement('div');
    previewPane.className = 'md-preview-pane';
    this.activeMdPreview = previewPane;

    // Interactive checkbox toggling in Markdown preview -> writes back to source!
    previewPane.addEventListener('change', (ev) => {
      const target = ev.target as HTMLInputElement;
      if (!target || !target.classList.contains('md-task-cb') || !f.canWrite) return;
      const idx = Number(target.dataset.taskIdx);
      if (Number.isNaN(idx)) return;
      const nextText = toggleTaskCheckboxInMarkdown(f.currentText, idx, target.checked);
      if (nextText !== f.currentText) {
        f.currentText = nextText;
        this.cmEditor?.setValue(nextText);
        this.markDirty();
        this.showToast(target.checked ? '已完成待办项 ✓' : '已取消勾选待办项', 'info');
      }
    });

    split.appendChild(editorPane);
    split.appendChild(previewPane);
    this.elStage.appendChild(split);

    this.cmEditor = new CodeMirrorWrapper({
      parent: cmHost,
      value: f.currentText,
      language: 'markdown',
      dark: this.isDarkTheme,
      readOnly: !f.canWrite,
      onChange: (nextVal) => {
        f.currentText = nextVal;
        if (f.currentText !== f.originalText) {
          this.markDirty();
        } else {
          f.dirty = false;
          this.syncToolbarState();
        }
        this.updateMarkdownPreview(f);
        if (this.outlineOpen) this.refreshOutline();
      },
      onCursor: (line, col) => {
        this.elStatusCursor.textContent = `行 ${line}, 列 ${col}`;
      },
      onScrollRatio: (ratio) => {
        if (this.mdMode !== 'split') return;
        previewPane.scrollTop = ratio * Math.max(0, previewPane.scrollHeight - previewPane.clientHeight);
      },
      onSave: () => void this.saveCurrentFile(),
      onMdAction: (action) => {
        if (!this.cmEditor || !f.canWrite) return;
        const next = this.cmEditor.insertSnippet(getMarkdownSnippetTransform(action));
        f.currentText = next;
        this.markDirty();
        this.updateMarkdownPreview(f);
      },
    });

    this.updateMarkdownPreview(f);
  }

  private updateMarkdownPreview(f: ActiveFileState): void {
    if (!this.activeMdPreview) return;
    this.activeMdPreview.innerHTML = renderMarkdown(f.currentText);
    if (f.mode === 'workspace' && f.filePath && this.connected) {
      void this.resolveMarkdownLocalImages(f.filePath, this.activeMdPreview);
    }
  }

  private async resolveMarkdownLocalImages(baseFilePath: string, container: HTMLElement): Promise<void> {
    const imgs = Array.from(container.querySelectorAll('img'));
    for (const img of imgs) {
      const rawSrc = img.getAttribute('src') ?? '';
      if (!rawSrc || /^(https?:|data:|blob:)/i.test(rawSrc)) continue;
      const cacheKey = `${baseFilePath}::${rawSrc}`;
      if (this.mdImageCache.has(cacheKey)) {
        img.src = this.mdImageCache.get(cacheKey)!;
        continue;
      }
      try {
        const res = await this.app.callServerTool({
          name: 'app_read_asset_data_url',
          arguments: { baseFilePath, relativePath: rawSrc },
        });
        if (!res.isError) {
          const data = res.structuredContent as { dataUrl?: string } | undefined;
          if (data?.dataUrl) {
            this.mdImageCache.set(cacheKey, data.dataUrl);
            img.src = data.dataUrl;
          }
        }
      } catch {
        // Ignore missing/unreadable relative image
      }
    }
  }

  private async loadWordNativePreview(f: ActiveFileState, forceRefresh = false): Promise<void> {
    if (!f.docxEngine || !this.connected) return;
    if (this.wordNativeLoading) return;
    if (!forceRefresh && this.wordNativePages) return;

    this.wordNativeLoading = true;
    this.setBusy(true);
    this.setStatus('正在调用本机 Microsoft Word 渲染 100% 原生高保真页面...');
    this.renderStage();

    try {
      this.flushPendingDocxEdit();
      const base64 = await f.docxEngine.exportBase64();
      const res = await this.app.callServerTool({
        name: 'app_render_docx_word_pages',
        arguments: { base64 },
      });
      if (res.isError) throw new Error(this.extractToolError(res));
      this.wordNativePages = res.structuredContent as {
        pageCount: number;
        totalPages: number;
        pages: string[];
        cached: boolean;
      };
      this.setStatus(
        `Word 真机渲染完成（共 ${this.wordNativePages.pageCount}/${this.wordNativePages.totalPages} 页${this.wordNativePages.cached ? ' · 命中缓存' : ''}）`,
        'ok'
      );
    } catch (err) {
      this.setStatus(`Word 真机渲染失败：${(err as Error).message}`, 'err');
      this.showToast(`Word 真机渲染失败：${(err as Error).message}`, 'err');
      this.wordNativePages = null;
    } finally {
      this.wordNativeLoading = false;
      this.setBusy(false);
      if (this.docxMode === 'native' || this.docxMode === 'compare') this.renderStage();
    }
  }

  private renderDocxStage(f: ActiveFileState): void {
    this.elStage.innerHTML = '';
    const engine = f.docxEngine;
    if (!engine) return;

    if (this.docxMode === 'native') {
      const wrap = document.createElement('div');
      wrap.className = 'word-native-wrap';

      const bar = document.createElement('div');
      bar.className = 'word-native-bar';
      const info = document.createElement('span');
      info.textContent = this.wordNativeLoading
        ? '⏳ 正在调用本机 Microsoft Word 导出真实分页预览（基于当前编辑内容，不锁定原文件）...'
        : this.wordNativePages
          ? `✅ 由本机 Microsoft Word 像素级渲染（显示 ${this.wordNativePages.pageCount} / 共 ${this.wordNativePages.totalPages} 页，与直接用 Word 打开 100% 一致）`
          : '点击「立即渲染」调用本机 Microsoft Word 生成像素级真实页面预览';
      bar.appendChild(info);

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:6px';
      const btnBack = document.createElement('button');
      btnBack.className = 'btn btn-sm';
      btnBack.textContent = '返回排版直改 (Ctrl+Shift+P)';
      btnBack.onclick = () => {
        this.docxMode = 'doc';
        this.renderStage();
        this.syncToolbarState();
      };
      const btnRefreshNative = document.createElement('button');
      btnRefreshNative.className = 'btn btn-sm btn-primary';
      btnRefreshNative.textContent = this.wordNativeLoading ? '渲染中...' : '重新渲染最新内容';
      btnRefreshNative.disabled = this.wordNativeLoading;
      btnRefreshNative.onclick = () => void this.loadWordNativePreview(f, true);

      actions.appendChild(btnBack);
      actions.appendChild(btnRefreshNative);
      bar.appendChild(actions);
      wrap.appendChild(bar);

      if (!this.wordNativePages && !this.wordNativeLoading) {
        void this.loadWordNativePreview(f, false);
      }

      if (this.wordNativePages) {
        this.wordNativePages.pages.forEach((src, idx) => {
          const card = document.createElement('div');
          card.className = 'word-native-page';
          card.innerHTML = `<img src="${src}" alt="Word 第 ${idx + 1} 页" /><div class="word-page-num">第 ${idx + 1} / ${this.wordNativePages!.totalPages} 页</div>`;
          wrap.appendChild(card);
        });
      }

      this.elStage.appendChild(wrap);
      return;
    }

    if (this.docxMode === 'xml') {
      const box = document.createElement('div');
      box.className = 'highlight-view';
      box.innerHTML = highlightCodeToHtml(engine.getRawDocumentXmlPreview(), 'xml');
      this.elStage.appendChild(box);
      return;
    }

    if (this.docxMode === 'diff') {
      const wrap = document.createElement('div');
      wrap.className = 'diff-stage-wrap';

      const isCross = Boolean(this.compareBaseline?.docxEngine);
      const baseLabel = isCross ? this.compareBaseline!.label : '上次保存版本';
      const diffs: DocxDiffItem[] = isCross
        ? DocxDocumentEngine.diffEngines(this.compareBaseline!.docxEngine!, engine)
        : engine.getDiffItems();

      const bar = document.createElement('div');
      bar.className = 'diff-toolbar';
      bar.innerHTML = `
        <span class="badge ${isCross ? 'badge-docx' : ''}">基准：${escapeHtml(baseLabel)}</span>
        <span style="font-size:12px;color:var(--text-secondary)">
          ${diffs.length === 0 ? '内容完全一致' : `共检测到 <strong>${diffs.length}</strong> 处段落/表格差异`}
        </span>
      `;
      const barActions = document.createElement('div');
      barActions.style.cssText = 'display:flex;align-items:center;gap:6px;margin-left:auto';

      const btnPick = document.createElement('button');
      btnPick.className = 'btn btn-sm';
      btnPick.textContent = '⇄ 对比另一份 Word';
      btnPick.onclick = () => void this.openCompareModal();
      barActions.appendChild(btnPick);

      if (isCross) {
        const btnReset = document.createElement('button');
        btnReset.className = 'btn btn-sm btn-ghost';
        btnReset.textContent = '恢复对比「上次保存」';
        btnReset.onclick = () => {
          this.compareBaseline = null;
          this.renderStage();
          this.syncToolbarState();
        };
        barActions.appendChild(btnReset);
      }
      bar.appendChild(barActions);
      wrap.appendChild(bar);

      const list = document.createElement('div');
      list.className = 'docx-diff-list';
      if (diffs.length === 0) {
        list.innerHTML = `<div class="empty-state"><h2>暂无 Word 差异</h2><p>${
          isCross
            ? `当前文档与「${escapeHtml(baseLabel)}」的段落、表格及页眉页脚文本完全一致。`
            : '当前文档内容与上次保存时一致。修改任意段落/表格或点击右上角「⇄ 对比另一份 Word」可进行跨文档版本对比。'
        }</p></div>`;
      } else {
        for (const d of diffs) {
          const card = document.createElement('div');
          card.className = 'docx-diff-card';
          const statusLabel = d.status === 'added' ? '新增' : d.status === 'removed' ? '删除' : '修改';
          card.innerHTML = `
            <div class="docx-diff-loc"><span>${escapeHtml(d.location)}</span><span class="file-tag">${statusLabel}</span></div>
            ${d.before ? `<div class="docx-diff-before">${escapeHtml(d.before)}</div>` : ''}
            ${d.after ? `<div class="docx-diff-after">${escapeHtml(d.after)}</div>` : ''}
          `;
          list.appendChild(card);
        }
      }
      wrap.appendChild(list);
      this.elStage.appendChild(wrap);
      return;
    }

    // Word formatting & paper-mode sticky toolbar
    if (f.canWrite) {
      this.elStage.appendChild(this.buildDocxToolbar(f, engine));
    }

    if (this.docxMode === 'compare') {
      const split = document.createElement('div');
      split.className = 'docx-compare-split';

      const leftPane = document.createElement('div');
      leftPane.className = 'docx-compare-pane';
      leftPane.appendChild(this.buildDocxPaperCanvas(f, engine, false));

      const rightPane = document.createElement('div');
      rightPane.className = 'docx-compare-pane docx-compare-native';
      rightPane.appendChild(this.buildWordNativePane(f, true));

      split.appendChild(leftPane);
      split.appendChild(rightPane);
      this.elStage.appendChild(split);
      return;
    }

    if (this.docxMode === 'doc' && this.docxFormOpen) {
      const formLayout = document.createElement('div');
      formLayout.className = 'docx-form-layout';
      formLayout.appendChild(this.buildDocxPaperCanvas(f, engine, false));
      formLayout.appendChild(this.buildDocxFormDrawer(f, engine));
      this.elStage.appendChild(formLayout);
      return;
    }

    this.elStage.appendChild(this.buildDocxPaperCanvas(f, engine, this.docxMode === 'tables'));
  }

  private buildDocxFormDrawer(f: ActiveFileState, engine: DocxDocumentEngine): HTMLElement {
    const drawer = document.createElement('aside');
    drawer.className = 'docx-form-drawer';

    const allFields = engine.extractFormFields();
    const filtered = allFields.filter((fld) => {
      if (this.docxFormFilter === 'empty') return fld.isEmpty;
      if (this.docxFormFilter === 'placeholder') return fld.kind === 'placeholder';
      if (this.docxFormFilter === 'underline') return fld.kind === 'underline';
      if (this.docxFormFilter === 'table_kv') return fld.kind === 'table_kv';
      return true;
    });

    const hdr = document.createElement('div');
    hdr.className = 'docx-form-header';
    hdr.innerHTML = `<span>📋 模板批量填表 <span class="badge">${allFields.length} 项</span></span>`;
    const btnClose = document.createElement('button');
    btnClose.className = 'btn btn-sm btn-ghost';
    btnClose.textContent = '✕';
    btnClose.onclick = () => {
      this.docxFormOpen = false;
      this.renderStage();
    };
    hdr.appendChild(btnClose);
    drawer.appendChild(hdr);

    // Filter chips
    const filters = document.createElement('div');
    filters.className = 'docx-form-filters';
    const filterDefs: Array<{ key: 'all' | 'empty' | 'placeholder' | 'underline' | 'table_kv'; label: string }> = [
      { key: 'all', label: `全部(${allFields.length})` },
      { key: 'empty', label: `空白(${allFields.filter((x) => x.isEmpty).length})` },
      { key: 'placeholder', label: '占位符' },
      { key: 'underline', label: '下划线' },
      { key: 'table_kv', label: '表格项' },
    ];
    for (const fd of filterDefs) {
      const chip = document.createElement('button');
      chip.className = `preset-chip${this.docxFormFilter === fd.key ? ' active-chip' : ''}`;
      chip.textContent = fd.label;
      chip.onclick = () => {
        this.docxFormFilter = fd.key;
        this.renderStage();
      };
      filters.appendChild(chip);
    }
    drawer.appendChild(filters);

    // Reusable JSON profile import/export bar
    const jsonBar = document.createElement('div');
    jsonBar.className = 'docx-form-json-bar';
    const btnImportJson = document.createElement('button');
    btnImportJson.className = 'btn btn-sm';
    btnImportJson.textContent = '📥 JSON 批量导入';
    btnImportJson.title = '粘贴如 {"专业":"自动化","姓名":"张三"} 的 JSON 自动按字段名填入';
    btnImportJson.onclick = () => {
      const raw = prompt('粘贴 JSON 键值对（例如 {"专业":"自动化","班级":"2401","姓名":"张三"}）：');
      if (!raw) return;
      try {
        const obj = JSON.parse(raw) as Record<string, unknown>;
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          throw new Error('请输入 JSON 对象');
        }
        let matched = 0;
        for (const fld of allFields) {
          for (const [k, v] of Object.entries(obj)) {
            if (k.trim() === fld.label || (fld.token && k.trim() === fld.token)) {
              this.docxFormDrafts.set(fld.id, String(v ?? ''));
              matched++;
              break;
            }
          }
        }
        this.renderStage();
        this.showToast(`已从 JSON 自动匹配 ${matched} 个字段，点击底部「批量回填」生效`, 'ok');
      } catch (err) {
        this.showToast(`JSON 解析失败：${(err as Error).message}`, 'err');
      }
    };

    const btnExportJson = document.createElement('button');
    btnExportJson.className = 'btn btn-sm';
    btnExportJson.textContent = '📤 导出模板 JSON';
    btnExportJson.title = '导出当前表单字段 JSON，方便复用到其他 Word 报告/表格';
    btnExportJson.onclick = () => {
      const obj: Record<string, string> = {};
      for (const fld of allFields) {
        obj[fld.label] = this.docxFormDrafts.get(fld.id) ?? fld.currentValue;
      }
      const jsonStr = JSON.stringify(obj, null, 2);
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(jsonStr);
        this.showToast('已复制表单模板 JSON 到剪贴板 ✓', 'ok');
      } else {
        this.downloadBlob(new Blob([jsonStr], { type: 'application/json;charset=utf-8' }), `${f.name}.fields.json`);
        this.showToast('已导出表单模板 JSON 文件 ✓', 'ok');
      }
    };
    jsonBar.appendChild(btnImportJson);
    jsonBar.appendChild(btnExportJson);
    drawer.appendChild(jsonBar);

    // Form field list
    const list = document.createElement('div');
    list.className = 'docx-form-list';
    if (filtered.length === 0) {
      list.innerHTML = `<div style="padding:16px;color:var(--text-tertiary);font-size:12px;text-align:center">当前筛选条件下未检测到可填字段。<br/>支持 <code>{{占位符}}</code>、<code>姓名：____</code> 与表格键值项。</div>`;
    } else {
      for (const fld of filtered) {
        const item = document.createElement('div');
        item.className = 'docx-form-item';

        const top = document.createElement('div');
        top.className = 'docx-form-item-top';
        const kindTag = fld.kind === 'placeholder'
          ? `占位符${fld.pids.length > 1 ? ` ×${fld.pids.length}` : ''}`
          : fld.kind === 'underline'
            ? '下划线填空'
            : '表格项';

        const lblSpan = document.createElement('span');
        lblSpan.className = 'docx-form-label';
        lblSpan.textContent = fld.label;
        lblSpan.title = `${fld.location}${fld.token ? ` · ${fld.token}` : ''}（点击定位）`;
        lblSpan.onclick = () => {
          const target = this.elStage.querySelector(`[data-pid="${fld.pid}"]`) as HTMLElement | null;
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            this.flashElement(target);
          }
        };

        const badge = document.createElement('span');
        badge.className = `file-tag${fld.isEmpty ? ' tag-empty' : ''}`;
        badge.textContent = kindTag;

        top.appendChild(lblSpan);
        top.appendChild(badge);
        item.appendChild(top);

        const val = this.docxFormDrafts.get(fld.id) ?? fld.currentValue;
        const useTextarea = val.length > 42 || val.includes('\n');
        const inputEl = useTextarea ? document.createElement('textarea') : document.createElement('input');
        inputEl.className = 'docx-form-input';
        if (inputEl instanceof HTMLTextAreaElement) inputEl.rows = 2;
        else inputEl.type = 'text';
        inputEl.value = val;
        inputEl.placeholder = fld.token ? `替换 ${fld.token}...` : `填写「${fld.label}」...`;
        inputEl.disabled = !f.canWrite;
        inputEl.onfocus = () => {
          const target = this.elStage.querySelector(`[data-pid="${fld.pid}"]`) as HTMLElement | null;
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            this.flashElement(target);
          }
        };
        inputEl.oninput = () => {
          this.docxFormDrafts.set(fld.id, inputEl.value);
        };
        item.appendChild(inputEl);
        list.appendChild(item);
      }
    }
    drawer.appendChild(list);

    // Sticky apply footer
    const foot = document.createElement('div');
    foot.className = 'docx-form-footer';

    const btnReset = document.createElement('button');
    btnReset.className = 'btn btn-sm';
    btnReset.textContent = '重置草稿';
    btnReset.onclick = () => {
      this.docxFormDrafts.clear();
      this.renderStage();
    };

    const btnApply = document.createElement('button');
    btnApply.className = 'btn btn-sm btn-primary';
    btnApply.textContent = '✅ 批量回填到 Word';
    btnApply.disabled = !f.canWrite;
    btnApply.onclick = () => {
      this.flushPendingDocxEdit();
      const updates: Array<{ id: string; value: string }> = [];
      for (const [id, value] of this.docxFormDrafts.entries()) {
        updates.push({ id, value });
      }
      const count = engine.applyFormFieldBatch(updates);
      if (count > 0) {
        this.docxFormDrafts.clear();
        this.wordNativePages = null;
        this.markDirty();
        this.renderStage();
        this.showToast(`已批量回填 ${count} 处内容（可 Ctrl+Z 一键撤销）✓`, 'ok');
      } else {
        this.showToast('暂无需要更新的字段内容', 'info');
      }
    };

    foot.appendChild(btnReset);
    foot.appendChild(btnApply);
    drawer.appendChild(foot);
    return drawer;
  }

  private buildWordNativePane(f: ActiveFileState, compact: boolean): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = `word-native-wrap${compact ? ' compact' : ''}`;

    const bar = document.createElement('div');
    bar.className = 'word-native-bar';
    const info = document.createElement('span');
    info.textContent = this.wordNativeLoading
      ? '⏳ 正在调用本机 Microsoft Word 渲染...'
      : this.wordNativePages
        ? `✅ Word 原貌（${this.wordNativePages.pageCount}/${this.wordNativePages.totalPages} 页${this.wordNativePages.cached ? ' · 缓存' : ''}）`
        : '等待本机 Microsoft Word 渲染...';
    bar.appendChild(info);

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:6px';
    const btnRefreshNative = document.createElement('button');
    btnRefreshNative.className = 'btn btn-sm btn-primary';
    btnRefreshNative.textContent = this.wordNativeLoading ? '渲染中...' : '🔄 同步最新改动';
    btnRefreshNative.disabled = this.wordNativeLoading;
    btnRefreshNative.onclick = () => void this.loadWordNativePreview(f, true);
    actions.appendChild(btnRefreshNative);
    bar.appendChild(actions);
    wrap.appendChild(bar);

    if (!this.wordNativePages && !this.wordNativeLoading) {
      void this.loadWordNativePreview(f, false);
    }

    if (this.wordNativePages) {
      this.wordNativePages.pages.forEach((src, idx) => {
        const card = document.createElement('div');
        card.className = 'word-native-page';
        card.innerHTML = `<img src="${src}" alt="Word 第 ${idx + 1} 页" /><div class="word-page-num">第 ${idx + 1} / ${this.wordNativePages!.totalPages} 页</div>`;
        wrap.appendChild(card);
      });
    }
    return wrap;
  }

  private buildDocxToolbar(f: ActiveFileState, engine: DocxDocumentEngine): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'docx-toolbar';

    const applyFmt = (fmt: DocxParagraphFormat, label: string) => {
      if (!this.lastFocusedDocxPid) {
        this.showToast('请先点击要设置格式的段落或单元格', 'info');
        return;
      }
      const pid = this.lastFocusedDocxPid;
      this.flushPendingDocxEdit();
      if (engine.formatParagraph(pid, fmt)) {
        this.wordNativePages = null;
        this.markDirty();
        this.renderStage();
        this.focusDocxPid(pid);
        this.showToast(`已应用格式：${label}`, 'info');
      }
    };

    const addBtn = (text: string, title: string, onClick: () => void, active = false) => {
      const b = document.createElement('button');
      b.className = `btn btn-sm${active ? ' active-toggle' : ''}`;
      b.textContent = text;
      b.title = title;
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = onClick;
      bar.appendChild(b);
    };

    const toggleRunStyle = (key: 'bold' | 'italic' | 'underline', label: string) => {
      if (!this.lastFocusedDocxPid) {
        this.showToast('请先点击要设置格式的段落或单元格', 'info');
        return;
      }
      const cur = engine.getParagraphModel(this.lastFocusedDocxPid);
      const curOn = cur?.runs?.[0]?.[key] ?? false;
      applyFmt({ [key]: !curOn }, `${label}${!curOn ? '开' : '关'}`);
    };

    addBtn('B', '加粗 (Ctrl+B)', () => toggleRunStyle('bold', '加粗'));
    addBtn('I', '斜体 (Ctrl+I)', () => toggleRunStyle('italic', '斜体'));
    addBtn('U', '下划线 (Ctrl+U)', () => toggleRunStyle('underline', '下划线'));

    const sep1 = document.createElement('span');
    sep1.className = 'toolbar-sep';
    bar.appendChild(sep1);

    const colors: Array<{ hex: string | null; label: string; bg: string }> = [
      { hex: null, label: '默认黑色', bg: '#111827' },
      { hex: '#1D4ED8', label: '深蓝', bg: '#1D4ED8' },
      { hex: '#DC2626', label: '红色', bg: '#DC2626' },
      { hex: '#15803D', label: '深绿', bg: '#15803D' },
      { hex: '#7C3AED', label: '紫色', bg: '#7C3AED' },
    ];
    for (const c of colors) {
      const sw = document.createElement('button');
      sw.className = 'color-swatch';
      sw.style.background = c.bg;
      sw.title = `文字颜色：${c.label}`;
      sw.onmousedown = (e) => e.preventDefault();
      sw.onclick = () => applyFmt({ color: c.hex }, `颜色 ${c.label}`);
      bar.appendChild(sw);
    }

    const sep2 = document.createElement('span');
    sep2.className = 'toolbar-sep';
    bar.appendChild(sep2);

    addBtn('左对齐', '左对齐 (Ctrl+L)', () => applyFmt({ align: 'left' }, '左对齐'));
    addBtn('居中', '居中对齐 (Ctrl+E)', () => applyFmt({ align: 'center' }, '居中'));
    addBtn('右对齐', '右对齐 (Ctrl+R)', () => applyFmt({ align: 'right' }, '右对齐'));
    addBtn('两端', '两端对齐 (Ctrl+J)', () => applyFmt({ align: 'justify' }, '两端对齐'));

    const sep3 = document.createElement('span');
    sep3.className = 'toolbar-sep';
    bar.appendChild(sep3);

    const fieldCount = engine.extractFormFields().length;
    addBtn(
      `📋 填表${fieldCount > 0 ? `(${fieldCount})` : ''}`,
      '打开右侧批量占位符/下划线/表格键值填表模式',
      () => {
        if (this.docxMode !== 'doc') this.docxMode = 'doc';
        this.docxFormOpen = !this.docxFormOpen;
        this.renderStage();
        this.syncToolbarState();
      },
      this.docxFormOpen && this.docxMode === 'doc'
    );

    addBtn(
      this.docxTruePaper ? '📐 真实纸张' : '↔ 自适应宽',
      '在真实 Word 纸张尺寸/页边距与自适应栏宽之间切换',
      () => {
        this.docxTruePaper = !this.docxTruePaper;
        this.renderStage();
      },
      this.docxTruePaper
    );

    addBtn(this.docxDarkPaper ? '☀ 白纸模式' : '🌙 护眼暗纸', '切换 Word 纸张背景', () => {
      this.docxDarkPaper = !this.docxDarkPaper;
      this.renderStage();
    });

    return bar;
  }

  private buildDocxPaperCanvas(f: ActiveFileState, engine: DocxDocumentEngine, tablesOnly: boolean): HTMLElement {
    const canvas = document.createElement('div');
    canvas.className = `docx-canvas${this.docxDarkPaper ? ' dark-paper' : ''}`;

    const pagesToRender: DocxPageModel[] = tablesOnly
      ? [{
          pageNumber: 1,
          totalPages: 1,
          sectionIndex: 0,
          layout: engine.getPageLayout(),
          header: null,
          footer: null,
          blocks: engine.getBlocks().filter((b) => b.kind === 'table'),
        }]
      : engine.getPages();

    const sheetsToZoom: Array<{ sheet: HTMLElement; widthPt: number }> = [];

    for (const page of pagesToRender) {
      const layout = page.layout;
      const sheetWrap = document.createElement('div');
      sheetWrap.className = 'docx-sheet-scaler';

      const sheet = document.createElement('div');
      sheet.className = `docx-sheet${this.docxTruePaper ? '' : ' fit-width'}`;
      sheet.style.fontFamily = layout.defaultFontFamily;
      sheet.style.fontSize = `${layout.defaultFontSizePt}pt`;
      sheet.style.lineHeight = layout.defaultLineHeight;

      if (this.docxTruePaper) {
        sheet.style.width = `${layout.widthPt}pt`;
        sheet.style.minHeight = `${layout.heightPt}pt`;
        sheet.style.padding = `${layout.marginTopPt}pt ${layout.marginRightPt}pt ${layout.marginBottomPt}pt ${layout.marginLeftPt}pt`;
        sheetsToZoom.push({ sheet, widthPt: layout.widthPt });
      }

      const pageCtx = { pageNumber: page.pageNumber, totalPages: page.totalPages };

      // Section-aware Header positioned inside real Word top margin (zero body offset, zero fake border!)
      if (!tablesOnly && page.header && page.header.hasVisibleContent) {
        const hdrBox = document.createElement('div');
        hdrBox.className = `docx-paper-header${this.docxTruePaper ? ' in-margin' : ''}`;
        if (this.docxTruePaper) {
          hdrBox.style.top = `${layout.headerPt}pt`;
          hdrBox.style.left = `${layout.marginLeftPt}pt`;
          hdrBox.style.right = `${layout.marginRightPt}pt`;
        }
        const pill = document.createElement('div');
        pill.className = 'docx-hf-pill';
        pill.textContent = `${page.header.label} · 点击直改`;
        hdrBox.appendChild(pill);
        for (const p of page.header.paragraphs) {
          hdrBox.appendChild(this.buildDocxParagraphElement(p, f, pageCtx));
        }
        sheet.appendChild(hdrBox);
      }

      const bodyFlow = document.createElement('div');
      bodyFlow.className = 'docx-body-flow';

      if (page.blocks.length === 0 && pagesToRender.length === 1) {
        bodyFlow.innerHTML = `<div style="color:#64748b;text-align:center;padding:36px">${
          tablesOnly ? '该 Word 文档中没有检测到表格。' : '文档为空。'
        }</div>`;
      } else {
        for (const blk of page.blocks) {
          if (blk.kind === 'paragraph') {
            bodyFlow.appendChild(this.buildDocxParagraphElement(blk.paragraph, f, pageCtx));
          } else {
            bodyFlow.appendChild(this.buildDocxTableElement(blk, f, engine, pageCtx));
          }
        }
      }
      sheet.appendChild(bodyFlow);

      // Section-aware Footer positioned inside real Word bottom margin
      if (!tablesOnly && page.footer && page.footer.hasVisibleContent) {
        const ftrBox = document.createElement('div');
        ftrBox.className = `docx-paper-footer${this.docxTruePaper ? ' in-margin' : ''}`;
        if (this.docxTruePaper) {
          ftrBox.style.bottom = `${layout.footerPt}pt`;
          ftrBox.style.left = `${layout.marginLeftPt}pt`;
          ftrBox.style.right = `${layout.marginRightPt}pt`;
        }
        const pill = document.createElement('div');
        pill.className = 'docx-hf-pill';
        pill.textContent = `${page.footer.label} · 点击直改`;
        ftrBox.appendChild(pill);
        for (const p of page.footer.paragraphs) {
          ftrBox.appendChild(this.buildDocxParagraphElement(p, f, pageCtx));
        }
        sheet.appendChild(ftrBox);
      }

      sheetWrap.appendChild(sheet);
      if (pagesToRender.length > 1) {
        const pgTag = document.createElement('div');
        pgTag.className = 'docx-page-divider-tag';
        pgTag.textContent = `第 ${page.pageNumber} / ${page.totalPages} 页`;
        sheetWrap.appendChild(pgTag);
      }
      canvas.appendChild(sheetWrap);
    }

    if (this.docxTruePaper && sheetsToZoom.length > 0) {
      const applyZoom = () => {
        const availW = canvas.clientWidth - 36;
        for (const item of sheetsToZoom) {
          const sheetPx = (item.widthPt * 96) / 72;
          if (availW > 180 && sheetPx > availW) {
            const z = Math.max(0.42, Math.min(1, availW / sheetPx));
            (item.sheet.style as unknown as { zoom?: string }).zoom = z.toFixed(3);
          } else {
            (item.sheet.style as unknown as { zoom?: string }).zoom = '1';
          }
        }
      };
      applyZoom();
      this.docxResizeObserver = new ResizeObserver(applyZoom);
      this.docxResizeObserver.observe(canvas);
    }

    return canvas;
  }

  private buildDocxTableElement(
    blk: DocxTableModel,
    f: ActiveFileState,
    engine: DocxDocumentEngine,
    pageCtx: { pageNumber: number; totalPages: number }
  ): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'docx-table-wrap';
    const tbl = document.createElement('table');
    tbl.className = 'docx-table';

    const gridSumPt = blk.colWidthsPt.reduce((s, w) => s + w, 0);
    if (this.docxTruePaper) {
      if (blk.widthCss) tbl.style.width = blk.widthCss;
      else if (gridSumPt > 0) tbl.style.width = `${gridSumPt}pt`;
      else tbl.style.width = '100%';
    } else {
      tbl.style.width = '100%';
    }

    if (blk.align === 'center') {
      tbl.style.marginLeft = 'auto';
      tbl.style.marginRight = 'auto';
    } else if (blk.align === 'right') {
      tbl.style.marginLeft = 'auto';
    } else if (this.docxTruePaper && blk.indentPt !== 0) {
      tbl.style.marginLeft = `${blk.indentPt}pt`;
    }

    if (blk.colWidthsPt.length > 0) {
      tbl.style.tableLayout = 'fixed';
      const cg = document.createElement('colgroup');
      for (const wPt of blk.colWidthsPt) {
        const col = document.createElement('col');
        col.style.width = this.docxTruePaper
          ? `${wPt}pt`
          : gridSumPt > 0
            ? `${((wPt / gridSumPt) * 100).toFixed(2)}%`
            : `${wPt}pt`;
        cg.appendChild(col);
      }
      tbl.appendChild(cg);
    }

    blk.rows.forEach((row) => {
      const tr = document.createElement('tr');
      if (row.heightPt) {
        tr.style.height = `${row.heightPt}pt`;
      }

      row.cells.forEach((cell, cIdx) => {
        const td = document.createElement('td');
        if (cell.colspan > 1) td.colSpan = cell.colspan;
        if (cell.rowspan > 1) td.rowSpan = cell.rowspan;
        if (cell.widthPt && blk.colWidthsPt.length === 0) td.style.width = `${cell.widthPt}pt`;
        if (cell.fill && !this.docxDarkPaper) td.style.backgroundColor = cell.fill;
        td.style.verticalAlign = cell.vAlign;
        if (cell.paddingCss) td.style.padding = cell.paddingCss;
        if (cell.borders.top) td.style.borderTop = this.adaptBorderForDarkPaper(cell.borders.top);
        if (cell.borders.right) td.style.borderRight = this.adaptBorderForDarkPaper(cell.borders.right);
        if (cell.borders.bottom) td.style.borderBottom = this.adaptBorderForDarkPaper(cell.borders.bottom);
        if (cell.borders.left) td.style.borderLeft = this.adaptBorderForDarkPaper(cell.borders.left);

        const contentHost = cell.textDirection !== 'lrTb' ? document.createElement('div') : td;
        if (cell.textDirection === 'tbRl') contentHost.className = 'docx-cell-vertical';
        else if (cell.textDirection === 'btLr') contentHost.className = 'docx-cell-vertical-btlr';

        for (const p of cell.paragraphs) {
          contentHost.appendChild(this.buildDocxParagraphElement(p, f, pageCtx));
        }
        for (const nt of cell.nestedTables) {
          contentHost.appendChild(this.buildDocxTableElement(nt, f, engine, pageCtx));
        }
        if (contentHost !== td) td.appendChild(contentHost);

        if (f.canWrite && cIdx === row.cells.length - 1) {
          const floatOps = document.createElement('div');
          floatOps.className = 'docx-row-float-ops';

          const btnClone = document.createElement('button');
          btnClone.className = 'docx-mini-btn';
          btnClone.textContent = '+行';
          btnClone.title = '克隆此行样式并在下方插入新行';
          btnClone.onmousedown = (e) => e.preventDefault();
          btnClone.onclick = () => {
            this.flushPendingDocxEdit();
            if (engine.cloneTableRowAfter(blk.tid, row.origRowIdx)) {
              this.wordNativePages = null;
              this.markDirty();
              this.renderStage();
              this.showToast('已在下方克隆新增表格行', 'info');
            }
          };

          const btnDelRow = document.createElement('button');
          btnDelRow.className = 'docx-mini-btn danger';
          btnDelRow.textContent = '删行';
          btnDelRow.title = '删除此表格行';
          btnDelRow.disabled = blk.rowCount <= 1;
          btnDelRow.onmousedown = (e) => e.preventDefault();
          btnDelRow.onclick = () => {
            this.flushPendingDocxEdit();
            if (engine.deleteTableRow(blk.tid, row.origRowIdx)) {
              this.wordNativePages = null;
              this.markDirty();
              this.renderStage();
              this.showToast('已删除表格行', 'info');
            }
          };

          floatOps.appendChild(btnClone);
          floatOps.appendChild(btnDelRow);
          td.appendChild(floatOps);
        }

        tr.appendChild(td);
      });
      tbl.appendChild(tr);
    });

    wrap.appendChild(tbl);
    return wrap;
  }

  private adaptBorderForDarkPaper(borderCss: string): string {
    if (!this.docxDarkPaper || borderCss === 'none') return borderCss;
    return borderCss.replace(/#000000|#111827|#000\b/gi, '#64748b');
  }

  private applyImageEffects(img: HTMLImageElement, grayscale: boolean, brightness: number | null): void {
    const filters: string[] = [];
    if (grayscale) filters.push('grayscale(100%)');
    if (brightness !== null && Math.abs(brightness - 1) > 0.02) {
      if (brightness > 1) {
        // Use opacity on white paper so white PNG backgrounds stay pure #FFFFFF (no gray box!)
        const lift = Math.min(0.85, brightness - 1);
        img.style.opacity = String(Math.max(0.25, Math.round((1 - lift * 1.15) * 100) / 100));
      } else {
        filters.push(`brightness(${brightness})`);
      }
    }
    if (filters.length > 0) img.style.filter = filters.join(' ');
  }

  private appendStyledRunSpans(
    editable: HTMLElement,
    run: DocxRunInfo,
    pageCtx: { pageNumber: number; totalPages: number }
  ): void {
    if (run.mathLatex) {
      const mSpan = document.createElement('span');
      mSpan.className = 'docx-math';
      mSpan.contentEditable = 'false';
      try {
        mSpan.innerHTML = katex.renderToString(run.mathLatex, { throwOnError: false, strict: false });
      } catch {
        mSpan.textContent = run.mathLatex;
      }
      editable.appendChild(mSpan);
      return;
    }

    const applyCommonStyle = (span: HTMLElement, fontFamily: string | null) => {
      if (fontFamily) span.style.fontFamily = fontFamily;
      if (run.fontSizePt) span.style.fontSize = `${run.fontSizePt}pt`;
      if (run.bold) span.style.fontWeight = '700';
      if (run.italic) span.style.fontStyle = 'italic';
      const decos: string[] = [];
      if (run.underline) decos.push('underline');
      if (run.strike) decos.push('line-through');
      if (decos.length > 0) span.style.textDecoration = decos.join(' ');
      if (run.vertAlign === 'superscript') {
        span.style.verticalAlign = 'super';
        span.style.fontSize = run.fontSizePt ? `${(run.fontSizePt * 0.72).toFixed(1)}pt` : '0.72em';
      } else if (run.vertAlign === 'subscript') {
        span.style.verticalAlign = 'sub';
        span.style.fontSize = run.fontSizePt ? `${(run.fontSizePt * 0.72).toFixed(1)}pt` : '0.72em';
      }
      if (run.letterSpacingPt !== null) span.style.letterSpacing = `${run.letterSpacingPt}pt`;
      if (run.color && !(this.docxDarkPaper && run.color.toLowerCase() === '#000000')) {
        span.style.color = run.color;
      }
      if (run.bgColor && !this.docxDarkPaper) {
        span.style.backgroundColor = run.bgColor;
      }
    };

    if (run.fieldType) {
      const fSpan = document.createElement('span');
      fSpan.className = 'docx-field';
      fSpan.contentEditable = 'false';
      fSpan.textContent = run.fieldType === 'PAGE' ? String(pageCtx.pageNumber) : String(pageCtx.totalPages);
      applyCommonStyle(fSpan, run.asciiFontFamily ?? run.eastAsiaFontFamily);
      editable.appendChild(fSpan);
      return;
    }

    // Split ASCII vs East-Asia characters so Chromium/Windows ALWAYS picks primary SimSun/FangSong/SimHei for Chinese
    // instead of hijacking secondary fallback SimSun to Microsoft YaHei!
    const needSplit =
      Boolean(run.asciiFontFamily) &&
      Boolean(run.eastAsiaFontFamily) &&
      run.asciiFontFamily !== run.eastAsiaFontFamily;

    if (!needSplit) {
      const span = document.createElement('span');
      span.textContent = run.text;
      applyCommonStyle(span, run.eastAsiaFontFamily ?? run.asciiFontFamily);
      editable.appendChild(span);
      return;
    }

    const segments = run.text.match(/[\x00-\x7F]+|[^\x00-\x7F]+/g) ?? [run.text];
    for (const seg of segments) {
      const span = document.createElement('span');
      span.textContent = seg;
      const isAscii = /^[\x00-\x7F]+$/.test(seg);
      const isPureSpace = /^[ \t]+$/.test(seg);
      const ff =
        !isAscii || (isPureSpace && run.preferEastAsiaForSpace)
          ? run.eastAsiaFontFamily
          : run.asciiFontFamily;
      applyCommonStyle(span, ff);
      editable.appendChild(span);
    }
  }

  private buildDocxParagraphElement(
    p: DocxParagraphModel,
    f: ActiveFileState,
    pageCtx: { pageNumber: number; totalPages: number } = { pageNumber: 1, totalPages: 1 }
  ): HTMLElement {
    const row = document.createElement('div');
    row.className = `docx-p-row${p.modified ? ' modified' : ''}`;

    // Real Word paragraph spacing, negative/positive indents, borders (<w:pBdr>), and shading (<w:shd>)
    if (p.spacing.beforePt !== null) row.style.marginTop = `${p.spacing.beforePt}pt`;
    if (p.spacing.afterPt !== null) row.style.marginBottom = `${p.spacing.afterPt}pt`;
    if (p.spacing.leftIndentPt !== null) row.style.marginLeft = `${p.spacing.leftIndentPt}pt`;
    if (p.spacing.rightIndentPt !== null) row.style.marginRight = `${p.spacing.rightIndentPt}pt`;

    if (p.borders) {
      if (p.borders.top && p.borders.top !== 'none') row.style.borderTop = this.adaptBorderForDarkPaper(p.borders.top);
      if (p.borders.right && p.borders.right !== 'none') row.style.borderRight = this.adaptBorderForDarkPaper(p.borders.right);
      if (p.borders.bottom && p.borders.bottom !== 'none') row.style.borderBottom = this.adaptBorderForDarkPaper(p.borders.bottom);
      if (p.borders.left && p.borders.left !== 'none') row.style.borderLeft = this.adaptBorderForDarkPaper(p.borders.left);
      if (p.borders.spaceTopPt) row.style.paddingTop = `${p.borders.spaceTopPt}pt`;
      if (p.borders.spaceRightPt) row.style.paddingRight = `${p.borders.spaceRightPt}pt`;
      if (p.borders.spaceBottomPt) row.style.paddingBottom = `${p.borders.spaceBottomPt}pt`;
      if (p.borders.spaceLeftPt) row.style.paddingLeft = `${p.borders.spaceLeftPt}pt`;
    }
    if (p.shadingFill && !this.docxDarkPaper) {
      row.style.backgroundColor = p.shadingFill;
    }

    const floatingImages = p.images.filter((im) => im.floating);
    const inlineImages = p.images.filter((im) => !im.floating);

    // Floating anchored images (<wp:anchor behindDoc="1" / wrapNone>) take 0px flow height!
    for (const imgInfo of floatingImages) {
      const img = document.createElement('img');
      img.className = 'docx-float-img';
      img.src = imgInfo.src;
      img.alt = 'Word 浮动图片';
      if (imgInfo.widthPt) img.style.width = `${imgInfo.widthPt}pt`;
      if (imgInfo.heightPt) img.style.height = `${imgInfo.heightPt}pt`;
      if (imgInfo.posXPt !== null) img.style.left = `${imgInfo.posXPt}pt`;
      else if (imgInfo.alignH === 'center') {
        img.style.left = '50%';
        img.style.transform = 'translateX(-50%)';
      } else if (imgInfo.alignH === 'right') {
        img.style.right = '0';
      } else {
        img.style.left = '0';
      }
      img.style.top = imgInfo.posYPt !== null ? `${imgInfo.posYPt}pt` : '0';
      img.style.zIndex = imgInfo.behindDoc ? '0' : '3';
      this.applyImageEffects(img, imgInfo.grayscale, imgInfo.brightness);
      row.appendChild(img);
    }

    if (inlineImages.length > 0) {
      const imgWrap = document.createElement('div');
      imgWrap.className = 'docx-images';
      if (p.align === 'center') imgWrap.style.justifyContent = 'center';
      else if (p.align === 'right') imgWrap.style.justifyContent = 'flex-end';
      for (const imgInfo of inlineImages) {
        const img = document.createElement('img');
        img.src = imgInfo.src;
        img.alt = 'Word 内嵌图片';
        if (imgInfo.widthPt) img.style.width = `${imgInfo.widthPt}pt`;
        if (imgInfo.heightPt && !imgInfo.widthPt) img.style.height = `${imgInfo.heightPt}pt`;
        this.applyImageEffects(img, imgInfo.grayscale, imgInfo.brightness);
        imgWrap.appendChild(img);
      }
      row.appendChild(imgWrap);
    }

    const editable = document.createElement('div');
    editable.className = 'docx-p-editable';
    editable.dataset.pid = p.pid;
    editable.style.textAlign = p.align;
    editable.style.lineHeight = p.effectiveLineHeightCss;
    if (p.spacing.firstLineIndent) {
      editable.style.textIndent = p.spacing.firstLineIndent;
    }

    if (p.isList && p.listMarker) {
      const mk = document.createElement('span');
      mk.className = 'docx-list-marker';
      mk.contentEditable = 'false';
      mk.textContent = p.listMarker;
      const firstRun = p.runs[0];
      if (firstRun?.asciiFontFamily) mk.style.fontFamily = firstRun.asciiFontFamily;
      if (firstRun?.fontSizePt) mk.style.fontSize = `${firstRun.fontSizePt}pt`;
      if (firstRun?.color) mk.style.color = firstRun.color;
      editable.appendChild(mk);
    }

    if (p.runs.length > 0) {
      for (const run of p.runs) {
        this.appendStyledRunSpans(editable, run, pageCtx);
      }
    } else if (inlineImages.length === 0) {
      // Exact Word empty-paragraph line height (zero collapse, zero bloat!)
      editable.style.fontSize = `${p.emptyFontSizePt}pt`;
      editable.style.minHeight = p.effectiveLineHeightCss;
    }

    if (f.canWrite && !p.hasFieldOnly) {
      editable.contentEditable = 'true';
      editable.spellcheck = false;

      editable.onfocus = () => {
        this.lastFocusedDocxPid = p.pid;
      };

      editable.onpaste = (e) => {
        e.preventDefault();
        const text = e.clipboardData?.getData('text/plain') ?? '';
        document.execCommand('insertText', false, text);
      };

      editable.oninput = () => {
        this.wordNativePages = null;
        this.markDirty();
      };

      editable.onblur = () => {
        const nextText = this.extractEditableDocxText(editable);
        if (f.docxEngine?.updateParagraph(p.pid, nextText, true)) {
          this.wordNativePages = null;
          row.classList.add('modified');
          this.markDirty();
          if (this.outlineOpen) this.refreshOutline();
        }
      };
    }

    row.appendChild(editable);

    const caps = this.app.getHostCapabilities();
    const canAi = Boolean(caps?.updateModelContext || caps?.message);

    if (f.canWrite || canAi) {
      const actions = document.createElement('div');
      actions.className = 'docx-p-actions';

      if (canAi) {
        const btnAi = document.createElement('button');
        btnAi.className = 'docx-mini-btn ai';
        btnAi.textContent = '✨ AI改';
        btnAi.title = '将该段落交由 AI 润色或修改';
        btnAi.onmousedown = (e) => e.preventDefault();
        btnAi.onclick = () => {
          this.flushPendingDocxEdit();
          this.openAiModal({
            locationLabel: `${f.name} · 段落 ${p.pid}`,
            snippet: f.docxEngine?.getParagraphText(p.pid) || p.text,
          });
        };
        actions.appendChild(btnAi);
      }

      if (f.canWrite) {
        const btnAdd = document.createElement('button');
        btnAdd.className = 'docx-mini-btn';
        btnAdd.textContent = '+段落';
        btnAdd.title = '在下方插入新段落（继承当前字体样式）';
        btnAdd.onmousedown = (e) => e.preventDefault();
        btnAdd.onclick = () => {
          this.flushPendingDocxEdit();
          const newPid = f.docxEngine?.insertParagraphAfter(p.pid, '');
          if (newPid) {
            this.markDirty();
            this.renderStage();
            const newEl = this.elStage.querySelector(`[data-pid="${newPid}"]`) as HTMLElement | null;
            newEl?.focus();
          }
        };

        const btnDel = document.createElement('button');
        btnDel.className = 'docx-mini-btn danger';
        btnDel.textContent = '删除';
        btnDel.title = p.inTable ? '清空/删除此单元格段落' : '删除此段落';
        btnDel.onmousedown = (e) => e.preventDefault();
        btnDel.onclick = () => {
          this.flushPendingDocxEdit();
          if (f.docxEngine?.deleteParagraph(p.pid)) {
            this.markDirty();
            this.renderStage();
          }
        };

        actions.appendChild(btnAdd);
        actions.appendChild(btnDel);
      }

      row.appendChild(actions);
    }

    return row;
  }

  private toggleFindBar(force?: boolean): void {
    const next = force !== undefined ? force : !this.elFindBar.classList.contains('open');
    this.elFindBar.classList.toggle('open', next);
    if (next) {
      this.elFindInput.focus();
      this.elFindInput.select();
    } else {
      this.elFindStatus.textContent = '';
    }
  }

  private runFindNext(): void {
    const query = this.elFindInput.value;
    if (!query || !this.activeFile) return;

    if (this.activeFile.kind === 'docx') {
      const nodes = Array.from(this.elStage.querySelectorAll('.docx-p-editable')) as HTMLElement[];
      const needle = this.elFindCase.checked ? query : query.toLowerCase();
      const matches = nodes.filter((el) => {
        const txt = el.innerText ?? '';
        return (this.elFindCase.checked ? txt : txt.toLowerCase()).includes(needle);
      });
      if (matches.length === 0) {
        this.elFindStatus.textContent = '无匹配';
        return;
      }
      const target = matches[this.findLastIndex % matches.length];
      this.findLastIndex++;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      this.flashElement(target);
      target.focus();
      this.elFindStatus.textContent = `匹配 ${((this.findLastIndex - 1) % matches.length) + 1} / ${matches.length} 段落`;
      return;
    }

    if (!this.cmEditor) return;
    const res = this.cmEditor.findNext(query, this.elFindCase.checked);
    this.elFindStatus.textContent = res.found ? `已定位至第 ${res.line} 行` : '无匹配';
  }

  private runReplaceAll(): void {
    const query = this.elFindInput.value;
    const replacement = this.elReplaceInput.value;
    if (!query || !this.activeFile || !this.activeFile.canWrite) return;

    if (this.activeFile.kind === 'docx' && this.activeFile.docxEngine) {
      this.flushPendingDocxEdit();
      const count = this.activeFile.docxEngine.replaceAll(query, replacement, this.elFindCase.checked);
      if (count > 0) {
        this.markDirty();
        this.renderStage();
      }
      this.elFindStatus.textContent = `已替换 ${count} 处`;
      return;
    }

    const flags = this.elFindCase.checked ? 'g' : 'gi';
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, flags);
    const matches = this.activeFile.currentText.match(re);
    const count = matches ? matches.length : 0;
    if (count > 0) {
      this.activeFile.currentText = this.activeFile.currentText.replace(re, replacement);
      this.cmEditor?.setValue(this.activeFile.currentText);
      if (this.activeFile.kind === 'markdown') this.updateMarkdownPreview(this.activeFile);
      this.markDirty();
    }
    this.elFindStatus.textContent = `已替换 ${count} 处`;
  }

  private openAiModalFromSelection(): void {
    const f = this.activeFile;
    if (!f) return;

    let locationLabel = f.filePath ?? f.name;
    let snippet = '';

    if (this.cmEditor) {
      const sel = this.cmEditor.getSelectionInfo();
      if (sel.text.trim()) {
        snippet = sel.text;
        locationLabel = `${f.filePath ?? f.name}（第 ${sel.startLine}–${sel.endLine} 行）`;
      }
    }
    if (!snippet) {
      snippet = window.getSelection()?.toString().trim() ?? '';
    }
    if (!snippet && f.kind === 'docx' && this.lastFocusedDocxPid && f.docxEngine) {
      snippet = f.docxEngine.getParagraphText(this.lastFocusedDocxPid);
      locationLabel = `${f.filePath ?? f.name}（段落 ${this.lastFocusedDocxPid}）`;
    }
    if (!snippet) {
      snippet = f.kind === 'docx'
        ? `[当前打开的 Word 文档：${f.name}]`
        : f.currentText.slice(0, 1400);
    }

    this.openAiModal({ locationLabel, snippet });
  }

  private openAiModal(ctx: AiRewriteContext): void {
    this.aiContext = ctx;
    this.elAiTargetLabel.textContent = `目标位置：${ctx.locationLabel}`;
    this.elAiSnippet.textContent = ctx.snippet;
    this.elAiInput.value = '';
    this.elAiModal.classList.add('open');
    this.elAiInput.focus();
  }

  private async submitAiModal(mode: 'context' | 'message'): Promise<void> {
    if (!this.activeFile || !this.aiContext || !this.connected) return;
    const instruction = this.elAiInput.value.trim();
    const fullText = [
      `文件位置：${this.aiContext.locationLabel}`,
      instruction ? `修改要求：${instruction}` : '',
      `原文内容：\n\`\`\`\n${this.aiContext.snippet}\n\`\`\``,
    ].filter(Boolean).join('\n\n');

    try {
      if (mode === 'context') {
        const label = `LiveEdit: ${this.activeFile.name}`;
        await this.app.updateModelContext({
          content: [
            {
              type: 'text',
              text: fullText,
              _meta: { 'com.google.antigravity/ui': { label } },
            } as unknown as { type: 'text'; text: string },
          ],
        });
        this.showToast('已附带到 AI 对话上下文 ✓', 'ok');
      } else {
        const prompt = instruction
          ? `${instruction}\n\n${fullText}`
          : `请帮我审阅并提出改进建议：\n\n${fullText}`;
        await this.app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: prompt }],
        });
        this.showToast('已发送修改指令给 AI ✨', 'ok');
      }
      this.elAiModal.classList.remove('open');
    } catch (err) {
      this.setStatus(`AI 联动失败：${(err as Error).message}`, 'err');
      this.showToast(`发送失败：${(err as Error).message}`, 'err');
    }
  }

  private async openBackupsModal(): Promise<void> {
    if (!this.activeFile?.filePath || !this.connected) return;
    this.elBackupsList.innerHTML = `<div style="color:var(--text-secondary)">加载备份列表...</div>`;
    this.elBackupsModal.classList.add('open');

    try {
      const res = await this.app.callServerTool({
        name: 'app_list_backups',
        arguments: { filePath: this.activeFile.filePath },
      });
      if (res.isError) throw new Error(this.extractToolError(res));
      const data = res.structuredContent as {
        backups: Array<{ backupName: string; mtimeIso: string; size: number }>;
      };

      this.elBackupsList.innerHTML = '';
      if (!data.backups || data.backups.length === 0) {
        this.elBackupsList.innerHTML = `<div style="color:var(--text-tertiary)">该文件暂无历史备份。每次保存时都会自动创建一份备份。</div>`;
        return;
      }

      for (const bk of data.backups) {
        const row = document.createElement('div');
        row.className = 'backup-row';
        row.innerHTML = `
          <div>
            <div style="font-weight:600;font-size:12px">${escapeHtml(bk.mtimeIso)}</div>
            <div style="font-size:11px;color:var(--text-tertiary)">${escapeHtml(bk.backupName)} (${formatSize(bk.size)})</div>
          </div>
        `;
        const btnGroup = document.createElement('div');
        btnGroup.style.cssText = 'display:flex;gap:6px;flex-shrink:0';

        const btnDiffBk = document.createElement('button');
        btnDiffBk.className = 'btn btn-sm';
        btnDiffBk.textContent = '对比当前';
        btnDiffBk.title = '将该历史备份与当前编辑器内容做版本 Diff 对比';
        btnDiffBk.onclick = async () => {
          if (!this.activeFile?.filePath) return;
          this.setBusy(true);
          try {
            const r = await this.app.callServerTool({
              name: 'app_read_backup',
              arguments: { filePath: this.activeFile.filePath, backupName: bk.backupName },
            });
            if (r.isError) throw new Error(this.extractToolError(r));
            const payload = r.structuredContent as { kind: EditorKind; text?: string; base64?: string };
            await this.activateCompareBaseline(`备份 ${bk.mtimeIso}`, payload.kind, payload.text, payload.base64);
            this.elBackupsModal.classList.remove('open');
          } catch (err) {
            this.showToast(`读取备份失败：${(err as Error).message}`, 'err');
          } finally {
            this.setBusy(false);
          }
        };

        const btn = document.createElement('button');
        btn.className = 'btn btn-sm';
        btn.textContent = '恢复此版本';
        btn.onclick = async () => {
          if (!this.activeFile?.filePath) return;
          if (!confirm(`确定恢复到备份 ${bk.mtimeIso} 吗？（当前版本也会先备份）`)) return;
          const r = await this.app.callServerTool({
            name: 'app_restore_backup',
            arguments: { filePath: this.activeFile.filePath, backupName: bk.backupName },
          });
          if (r.isError) {
            this.setStatus(`恢复失败：${this.extractToolError(r)}`, 'err');
            return;
          }
          this.elBackupsModal.classList.remove('open');
          await this.openWorkspaceFile(this.activeFile.filePath);
          this.showToast(`已恢复至备份 ${bk.mtimeIso}`, 'ok');
        };
        btnGroup.appendChild(btnDiffBk);
        btnGroup.appendChild(btn);
        row.appendChild(btnGroup);
        this.elBackupsList.appendChild(row);
      }
    } catch (err) {
      this.elBackupsList.innerHTML = `<div style="color:var(--danger)">加载失败：${escapeHtml((err as Error).message)}</div>`;
    }
  }

  private async openCompareModal(): Promise<void> {
    const f = this.activeFile;
    if (!f) return;

    this.elCompareFilter.value = '';
    this.elCompareLocalInput.accept =
      f.kind === 'docx' ? '.docx' : f.kind === 'markdown' ? '.md,.markdown' : '.py,.json';
    this.elCompareList.innerHTML = `<div style="padding:10px;color:var(--text-secondary);font-size:12px">正在加载工作区同类型文件...</div>`;
    this.elCompareModal.classList.add('open');

    if (!this.connected) {
      this.compareWorkspaceFiles = [];
      this.renderCompareFileList();
      return;
    }

    try {
      const res = await this.app.callServerTool({
        name: 'app_list_workspace_files',
        arguments: { kind: f.kind, limit: 100 },
      });
      if (res.isError) throw new Error(this.extractToolError(res));
      const data = res.structuredContent as { files?: WorkspaceCompareEntry[] };
      this.compareWorkspaceFiles = (data.files ?? []).filter((it) => it.fullPath !== f.filePath);
      this.renderCompareFileList();
    } catch (err) {
      this.elCompareList.innerHTML = `<div style="padding:10px;color:var(--text-tertiary);font-size:12px">工作区列表暂不可用（可直接点击上方「📂 选本地文件」对比）：${escapeHtml((err as Error).message)}</div>`;
    }
  }

  private renderCompareFileList(): void {
    const q = this.elCompareFilter.value.trim().toLowerCase();
    const list = q
      ? this.compareWorkspaceFiles.filter((it) => it.relPath.toLowerCase().includes(q) || it.name.toLowerCase().includes(q))
      : this.compareWorkspaceFiles;

    this.elCompareList.innerHTML = '';
    if (list.length === 0) {
      this.elCompareList.innerHTML = `<div style="padding:12px;color:var(--text-tertiary);font-size:12px">暂无匹配的同类型工作区文件，可点击右上角「📂 选本地文件」直接选取任意文件对比。</div>`;
      return;
    }

    for (const item of list) {
      const row = document.createElement('div');
      row.className = 'backup-row';
      row.innerHTML = `
        <div style="min-width:0;flex:1">
          <div style="font-weight:600;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(item.name)}</div>
          <div style="font-size:11px;color:var(--text-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(item.relPath)}">${escapeHtml(item.relPath)} (${formatSize(item.size)})</div>
        </div>
      `;
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm btn-primary';
      btn.textContent = '对比';
      btn.onclick = async () => {
        this.setBusy(true);
        try {
          const r = await this.app.callServerTool({
            name: 'app_read_file',
            arguments: { filePath: item.fullPath },
          });
          if (r.isError) throw new Error(this.extractToolError(r));
          const data = r.structuredContent as { kind: EditorKind; name: string; text?: string; base64?: string };
          await this.activateCompareBaseline(`跨文件：${data.name}`, data.kind, data.text, data.base64);
          this.elCompareModal.classList.remove('open');
        } catch (err) {
          this.showToast(`加载对比文件失败：${(err as Error).message}`, 'err');
        } finally {
          this.setBusy(false);
        }
      };
      row.appendChild(btn);
      this.elCompareList.appendChild(row);
    }
  }

  private async handleLocalCompareFileSelected(): Promise<void> {
    const file = this.elCompareLocalInput.files?.[0];
    this.elCompareLocalInput.value = '';
    if (!file || !this.activeFile) return;

    this.setBusy(true);
    try {
      if (this.activeFile.kind === 'docx') {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        await this.activateCompareBaseline(`本地文件：${file.name}`, 'docx', undefined, btoa(binary));
      } else {
        const txt = await file.text();
        await this.activateCompareBaseline(`本地文件：${file.name}`, this.activeFile.kind, txt, undefined);
      }
      this.elCompareModal.classList.remove('open');
    } catch (err) {
      this.showToast(`读取本地对比文件失败：${(err as Error).message}`, 'err');
    } finally {
      this.setBusy(false);
    }
  }

  private async activateCompareBaseline(
    label: string,
    kind: EditorKind,
    text?: string,
    base64?: string
  ): Promise<void> {
    const f = this.activeFile;
    if (!f) return;
    if (f.kind === 'docx') {
      if (!base64) throw new Error('对比 Word 文件缺少二进制内容');
      const baseEngine = new DocxDocumentEngine();
      await baseEngine.loadFromBase64(base64);
      this.compareBaseline = { label, kind: 'docx', docxEngine: baseEngine };
      this.docxMode = 'diff';
    } else {
      this.compareBaseline = { label, kind, text: text ?? '' };
      if (f.kind === 'markdown') this.mdMode = 'diff';
      else this.codeMode = 'diff';
    }
    this.renderStage();
    this.syncToolbarState();
    this.showToast(`已切换版本对比基准：${label}`, 'ok');
  }

  private extractToolError(res: { content?: Array<{ type?: string; text?: string }> }): string {
    const txt = res.content?.find((c) => c.type === 'text')?.text;
    return txt || '未知服务端错误';
  }
}

const controller = new LiveEditApp();
void controller.init();
