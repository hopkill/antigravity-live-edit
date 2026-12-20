import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { discoverPythonEnvs, runPythonSandbox } from './pythonRunner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_URI = 'ui://live-edit/editor.html';
const APP_MIME = 'text/html;profile=mcp-app';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MiB (Antigravity MCP Apps limit)
const MAX_ASSET_BYTES = 3 * 1024 * 1024; // 3 MiB per embedded local image
const BACKUP_DIR_NAME = '.live-edit-backups';
const MAX_BACKUPS_PER_FILE = 20;

// Strictly limited to Markdown, Word (.docx), Python (.py), and JSON (.json)
const SUPPORTED_EXTENSIONS = ['.md', '.markdown', '.docx', '.py', '.json'] as const;
const SUPPORTED_EXT_SET = new Set<string>(SUPPORTED_EXTENSIONS);

const IMAGE_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
};

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.venv', 'venv', '__pycache__',
  BACKUP_DIR_NAME, '.idea', '.vscode', 'dist',
]);

const ALLOWED_ROOT = (() => {
  const configured = process.env.LIVE_EDIT_ROOT?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  const cwd = process.cwd();
  const geminiConfigDir = path.resolve(os.homedir(), '.gemini', 'config');
  if (cwd && fs.existsSync(cwd) && !isInsideRoot(path.resolve(cwd), geminiConfigDir)) {
    return path.resolve(cwd);
  }
  return path.resolve(os.homedir());
})();

const DEFAULT_START_DIR = (() => {
  const configured = process.env.LIVE_EDIT_START_DIR?.trim();
  if (configured && fs.existsSync(configured)) {
    const resolved = path.resolve(configured);
    if (isInsideRoot(resolved, ALLOWED_ROOT)) {
      return resolved;
    }
  }
  const fallbackSamples = path.resolve(__dirname, '..', '..', 'test-samples');
  if (fs.existsSync(fallbackSamples) && isInsideRoot(fallbackSamples, ALLOWED_ROOT)) {
    return fallbackSamples;
  }
  return ALLOWED_ROOT;
})();

function isInsideRoot(candidatePath: string, rootPath: string): boolean {
  const rel = path.relative(rootPath, candidatePath);
  if (rel === '') return true;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function resolveSafePath(rawPath: string): string {
  const resolved = path.isAbsolute(rawPath)
    ? path.resolve(rawPath)
    : path.resolve(ALLOWED_ROOT, rawPath);

  if (!isInsideRoot(resolved, ALLOWED_ROOT)) {
    throw new Error(`路径越界：仅允许访问工作区目录 (${ALLOWED_ROOT}) 内的文件`);
  }

  const realRoot = fs.existsSync(ALLOWED_ROOT) ? fs.realpathSync(ALLOWED_ROOT) : ALLOWED_ROOT;
  if (fs.existsSync(resolved)) {
    const realTarget = fs.realpathSync(resolved);
    if (!isInsideRoot(realTarget, realRoot)) {
      throw new Error('符号链接目标超出允许的工作区范围');
    }
  } else {
    const parent = path.dirname(resolved);
    if (fs.existsSync(parent)) {
      const realParent = fs.realpathSync(parent);
      if (!isInsideRoot(realParent, realRoot)) {
        throw new Error('父目录符号链接超出允许的工作区范围');
      }
    }
  }

  return resolved;
}

function classifyFile(fileName: string): { kind: 'docx' | 'markdown' | 'code' | 'other'; language: string } {
  const ext = path.extname(fileName).toLowerCase();
  if (!SUPPORTED_EXT_SET.has(ext)) {
    return { kind: 'other', language: 'text' };
  }
  if (ext === '.docx') return { kind: 'docx', language: 'docx' };
  if (ext === '.md' || ext === '.markdown') return { kind: 'markdown', language: 'markdown' };
  if (ext === '.py') return { kind: 'code', language: 'python' };
  if (ext === '.json') return { kind: 'code', language: 'json' };
  return { kind: 'other', language: 'text' };
}

function assertSupportedFile(filePath: string): { kind: 'docx' | 'markdown' | 'code'; language: string } {
  const { kind, language } = classifyFile(path.basename(filePath));
  if (kind === 'other') {
    throw new Error(`LiveEdit 仅支持打开/编辑 MD (.md)、Word (.docx)、Python (.py) 与 JSON (.json) 文件，不支持：${path.basename(filePath)}`);
  }
  return { kind, language };
}

function getBackupDir(): string {
  const dir = path.join(ALLOWED_ROOT, BACKUP_DIR_NAME);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function fileHashPrefix(filePath: string): string {
  const normalized = path.relative(ALLOWED_ROOT, filePath).replace(/\\/g, '/').toLowerCase();
  return crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 10);
}

function createBackupSnapshot(filePath: string): string | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  const backupDir = getBackupDir();
  const prefix = fileHashPrefix(filePath);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeBase = path.basename(filePath).replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]/g, '_');
  const backupName = `${prefix}__${stamp}__${safeBase}`;
  const backupPath = path.join(backupDir, backupName);
  fs.copyFileSync(filePath, backupPath);

  const allForFile = fs.readdirSync(backupDir)
    .filter((n) => n.startsWith(`${prefix}__`))
    .sort()
    .reverse();
  for (const stale of allForFile.slice(MAX_BACKUPS_PER_FILE)) {
    try {
      fs.unlinkSync(path.join(backupDir, stale));
    } catch {
      // Ignore cleanup errors
    }
  }

  return backupName;
}

function loadAppHtml(): string {
  const htmlPath = process.env.LIVE_EDIT_APP_HTML
    ? path.resolve(process.env.LIVE_EDIT_APP_HTML)
    : path.resolve(__dirname, 'app.html');
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`找不到前端 UI 文件：${htmlPath}（请先执行 npm run build）`);
  }
  const html = fs.readFileSync(htmlPath, 'utf-8');
  if (Buffer.byteLength(html, 'utf-8') > MAX_FILE_BYTES) {
    throw new Error('app.html 超过 10 MiB 限制');
  }
  return html;
}

function formatWriteError(err: unknown): string {
  const e = err as NodeJS.ErrnoException;
  if (e?.code === 'EBUSY' || e?.code === 'EPERM' || e?.code === 'EACCES') {
    return `写入被系统拒绝（${e.code}）：文件可能正被 Microsoft Word / WPS 等程序占用，请先关闭后重试。`;
  }
  return e?.message || String(err);
}

function runPythonAstCheck(code: string): Promise<{
  ok: boolean;
  line?: number;
  offset?: number;
  message: string;
}> {
  return new Promise((resolve) => {
    const pyScript = [
      'import ast, json, sys',
      'src = sys.stdin.read()',
      'try:',
      '    ast.parse(src)',
      '    print(json.dumps({"ok": True, "message": "Python AST 语法检查通过"}))',
      'except SyntaxError as e:',
      '    print(json.dumps({"ok": False, "line": e.lineno or 1, "offset": e.offset or 1, "message": f"第 {e.lineno} 行语法错误: {e.msg}"}))',
    ].join('\n');

    const child = execFile(
      'python',
      ['-I', '-c', pyScript],
      { timeout: 4000, maxBuffer: 256 * 1024 },
      (err, stdout, stderr) => {
        if (stdout && stdout.trim()) {
          try {
            resolve(JSON.parse(stdout.trim()));
            return;
          } catch {
            // fall through
          }
        }
        resolve({
          ok: false,
          message: err ? `无法调用本机 Python 检查：${stderr || err.message}` : 'Python 语法检查返回异常',
        });
      }
    );
    child.stdin?.end(code, 'utf-8');
  });
}

interface WordRenderResult {
  pageCount: number;
  totalPages: number;
  pages: string[];
  cached: boolean;
}

const wordRenderCache = new Map<string, { pageCount: number; totalPages: number; pages: string[] }>();

function execFileAsync(
  file: string,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr?.trim() || err.message));
      else resolve({ stdout, stderr });
    });
  });
}

async function renderDocxViaNativeWord(docxBytes: Buffer): Promise<WordRenderResult> {
  const hash = crypto.createHash('sha1').update(docxBytes).digest('hex');
  const cached = wordRenderCache.get(hash);
  if (cached) {
    return { ...cached, cached: true };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-edit-word-'));
  const tmpDocx = path.join(tmpDir, 'preview.docx');
  const tmpPdf = path.join(tmpDir, 'preview.pdf');

  try {
    fs.writeFileSync(tmpDocx, docxBytes);

    // 1. Export to PDF using hidden isolated local Microsoft Word COM (never locks user's original file!)
    const psScript = `
$ErrorActionPreference = 'Stop'
$word = $null
$doc = $null
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open('${tmpDocx.replace(/'/g, "''")}', $false, $true, $false)
  $doc.ExportAsFixedFormat('${tmpPdf.replace(/'/g, "''")}', 17)
} finally {
  if ($doc -ne $null) { try { $doc.Close($false) } catch {} }
  if ($word -ne $null) {
    try { $word.Quit($false) } catch {}
    try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) } catch {}
  }
}
`;
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      45000
    );

    if (!fs.existsSync(tmpPdf)) {
      throw new Error('Microsoft Word 未生成临时 PDF，请确认本机已安装 Microsoft Word');
    }

    // 2. Render PDF pages to crisp JPEG data URIs via PyMuPDF (capped to 20 pages for fast iframe transfer)
    const pyScript = [
      'import base64, json, sys, pymupdf',
      'doc = pymupdf.open(sys.argv[1])',
      'total = len(doc)',
      'limit = min(total, 20)',
      'pages = []',
      'mat = pymupdf.Matrix(1.6, 1.6)',
      'for i in range(limit):',
      '    pix = doc[i].get_pixmap(matrix=mat, alpha=False)',
      '    raw = pix.tobytes("jpeg", jpg_quality=88)',
      '    pages.append("data:image/jpeg;base64," + base64.b64encode(raw).decode("ascii"))',
      'doc.close()',
      'print(json.dumps({"pageCount": limit, "totalPages": total, "pages": pages}))',
    ].join('\n');

    const { stdout } = await execFileAsync('python', ['-I', '-c', pyScript, tmpPdf], 30000);
    const parsed = JSON.parse(stdout.trim()) as { pageCount: number; totalPages: number; pages: string[] };

    wordRenderCache.set(hash, parsed);
    if (wordRenderCache.size > 8) {
      const oldestKey = wordRenderCache.keys().next().value;
      if (oldestKey) wordRenderCache.delete(oldestKey);
    }

    return { ...parsed, cached: false };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup failure
    }
  }
}

const server = new McpServer(
  {
    name: 'live-edit',
    version: '0.6.0',
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

// 1. Register single-file UI resource
server.registerResource(
  'LiveEdit Editor UI',
  APP_URI,
  {
    description: 'Interactive preview & direct editor UI strictly for Markdown (.md), Word (.docx), Python (.py), and JSON (.json) files',
    mimeType: APP_MIME,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = loadAppHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  }
);

// 2. Tool 1: Side-pane ONLY (NO "global" entrypoint -> does NOT appear in top-left sidebar!)
server.registerTool(
  'open_editor',
  {
    title: 'LiveEdit',
    description:
      'Open LiveEdit in the side pane ONLY for Markdown (.md/.markdown), Word (.docx), Python (.py), or JSON (.json) files when explicitly requested.',
    inputSchema: {
      filePath: z
        .string()
        .optional()
        .describe('Path to a .md, .markdown, .docx, .py, or .json file to open.'),
      rootDir: z
        .string()
        .optional()
        .describe('Optional directory to browse for .md, .docx, .py, and .json files.'),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'ui/resourceUri': APP_URI,
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'LiveEdit', hideFloatingComposer: true },
        ],
      },
    },
  },
  async ({ filePath, rootDir }) => {
    try {
      let initialFilePath: string | null = null;
      let startDir = DEFAULT_START_DIR;

      if (filePath && filePath.trim()) {
        const resolvedFile = resolveSafePath(filePath.trim());
        if (!fs.existsSync(resolvedFile)) {
          throw new Error(`文件不存在：${resolvedFile}`);
        }
        const st = fs.statSync(resolvedFile);
        if (st.isDirectory()) {
          startDir = resolvedFile;
        } else {
          assertSupportedFile(resolvedFile);
          initialFilePath = resolvedFile;
          startDir = path.dirname(resolvedFile);
        }
      } else if (rootDir && rootDir.trim()) {
        const resolvedDir = resolveSafePath(rootDir.trim());
        if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
          throw new Error(`目录不存在：${resolvedDir}`);
        }
        startDir = resolvedDir;
      }

      const summary = initialFilePath
        ? `Opened LiveEdit for file: ${initialFilePath}`
        : `Opened LiveEdit workspace browser at: ${startDir}`;

      return {
        content: [{ type: 'text', text: summary }],
        structuredContent: {
          mode: 'workspace',
          rootDir: startDir,
          allowedRoot: ALLOWED_ROOT,
          samplesDir: DEFAULT_START_DIR,
          initialFilePath,
        },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

// 3. Tool 2: Host-invoked Custom File Viewer & Editor strictly for MD / Word / py / json
server.registerTool(
  'file_editor',
  {
    title: 'LiveEdit',
    description: 'Host-invoked custom file viewer and in-place editor strictly for .md, .markdown, .docx, .py, and .json files.',
    inputSchema: {
      file: z
        .object({
          name: z.string(),
          resourceUri: z.string(),
        })
        .optional(),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'ui/resourceUri': APP_URI,
      'com.google.antigravity/ui': {
        entrypoints: [
          {
            type: 'file',
            title: 'LiveEdit',
            extensions: [...SUPPORTED_EXTENSIONS],
          },
        ],
      },
    },
  },
  async ({ file }) => {
    if (file?.name) {
      assertSupportedFile(file.name);
    }
    return {
      content: [
        {
          type: 'text',
          text: file ? `Opened ${file.name} in LiveEdit.` : 'Opened LiveEdit file editor.',
        },
      ],
      structuredContent: {
        mode: 'file',
        file: file ?? null,
      },
    };
  }
);

// 4. App-only helper tools (hidden from the model)
const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

server.registerTool(
  'app_list_dir',
  {
    title: 'List workspace directory',
    description: 'App-only tool to list folders and supported (.md, .docx, .py, .json) files inside the allowed workspace root.',
    inputSchema: {
      dirPath: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ dirPath }) => {
    try {
      const targetDir = dirPath && dirPath.trim() ? resolveSafePath(dirPath.trim()) : DEFAULT_START_DIR;
      if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
        throw new Error(`目录不存在：${targetDir}`);
      }

      const dirents = fs.readdirSync(targetDir, { withFileTypes: true });
      const items = dirents
        .filter((d) => !(d.isDirectory() && IGNORED_DIRS.has(d.name)))
        .map((d) => {
          const fullPath = path.join(targetDir, d.name);
          if (d.isDirectory()) {
            return { name: d.name, fullPath, isDir: true };
          }
          let size = 0;
          try {
            size = fs.statSync(fullPath).size;
          } catch {
            // ignore
          }
          const { kind } = classifyFile(d.name);
          return { name: d.name, fullPath, isDir: false, kind, size };
        })
        .filter((it) => it.isDir || it.kind !== 'other')
        .sort((a, b) => {
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return a.name.localeCompare(b.name, 'zh-CN');
        });

      return {
        content: [{ type: 'text', text: `Listed ${items.length} entries in ${targetDir}` }],
        structuredContent: {
          dirPath: targetDir,
          allowedRoot: ALLOWED_ROOT,
          items,
        },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

server.registerTool(
  'app_stat_file',
  {
    title: 'Stat workspace file',
    description: 'App-only lightweight file mtime/size check for detecting external or AI edits.',
    inputSchema: {
      filePath: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath }) => {
    try {
      const resolved = resolveSafePath(filePath);
      assertSupportedFile(resolved);
      if (!fs.existsSync(resolved)) {
        return {
          content: [{ type: 'text', text: 'File missing' }],
          structuredContent: { exists: false, mtimeMs: 0, size: 0 },
        };
      }
      const st = fs.statSync(resolved);
      return {
        content: [{ type: 'text', text: `mtime=${st.mtimeMs}` }],
        structuredContent: { exists: true, mtimeMs: st.mtimeMs, size: st.size },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

server.registerTool(
  'app_read_file',
  {
    title: 'Read supported file',
    description: 'App-only tool to read a local .md, .docx, .py, or .json file.',
    inputSchema: {
      filePath: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath }) => {
    try {
      const resolved = resolveSafePath(filePath);
      if (!fs.existsSync(resolved)) {
        throw new Error(`文件不存在：${resolved}`);
      }
      const stat = fs.statSync(resolved);
      if (!stat.isFile()) {
        throw new Error(`目标不是普通文件：${resolved}`);
      }
      if (stat.size > MAX_FILE_BYTES) {
        throw new Error(`文件体积超过 10 MiB 上限（当前 ${(stat.size / (1024 * 1024)).toFixed(2)} MiB）`);
      }

      const name = path.basename(resolved);
      const { kind, language } = assertSupportedFile(resolved);

      if (kind === 'docx') {
        const buf = fs.readFileSync(resolved);
        return {
          content: [{ type: 'text', text: `Loaded docx ${name} (${stat.size} bytes)` }],
          structuredContent: {
            kind: 'docx',
            language: 'docx',
            name,
            filePath: resolved,
            mtimeMs: stat.mtimeMs,
            size: stat.size,
            base64: buf.toString('base64'),
          },
        };
      }

      const text = fs.readFileSync(resolved, 'utf-8');
      return {
        content: [{ type: 'text', text: `Loaded ${kind} ${name} (${stat.size} bytes)` }],
        structuredContent: {
          kind,
          language,
          name,
          filePath: resolved,
          mtimeMs: stat.mtimeMs,
          size: stat.size,
          text,
        },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

server.registerTool(
  'app_save_file',
  {
    title: 'Save supported file',
    description: 'App-only tool to save edits to .md, .docx, .py, or .json files with conflict check and automatic backup.',
    inputSchema: {
      filePath: z.string(),
      text: z.string().optional(),
      base64: z.string().optional(),
      expectedMtimeMs: z.number().optional(),
      createBackup: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath, text, base64, expectedMtimeMs, createBackup = true }) => {
    try {
      const resolved = resolveSafePath(filePath);
      const { kind } = assertSupportedFile(resolved);

      if (text === undefined && base64 === undefined) {
        throw new Error('必须提供 text 或 base64 内容');
      }

      if (expectedMtimeMs !== undefined && fs.existsSync(resolved)) {
        const curMtime = fs.statSync(resolved).mtimeMs;
        if (Math.abs(curMtime - expectedMtimeMs) > 500) {
          throw new Error('CONFLICT_MODIFIED: 磁盘文件已被外部修改');
        }
      }

      const buf = base64 !== undefined
        ? Buffer.from(base64, 'base64')
        : Buffer.from(text ?? '', 'utf-8');

      if (buf.byteLength > MAX_FILE_BYTES) {
        throw new Error('待保存内容超过 10 MiB 限制');
      }

      if (kind === 'docx') {
        if (buf.byteLength < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
          throw new Error('无效的 .docx 二进制数据（缺少 ZIP 文件头）');
        }
      }

      const backupName = createBackup ? createBackupSnapshot(resolved) : undefined;
      fs.writeFileSync(resolved, buf);
      const nextStat = fs.statSync(resolved);

      return {
        content: [{ type: 'text', text: `Saved ${resolved} (${nextStat.size} bytes)` }],
        structuredContent: {
          filePath: resolved,
          mtimeMs: nextStat.mtimeMs,
          size: nextStat.size,
          backupName,
        },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: formatWriteError(err) }],
      };
    }
  }
);

server.registerTool(
  'app_check_python',
  {
    title: 'Check Python syntax via AST',
    description: 'App-only zero-execution Python syntax check using ast.parse.',
    inputSchema: {
      code: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ code }) => {
    const result = await runPythonAstCheck(code);
    return {
      content: [{ type: 'text', text: result.message }],
      structuredContent: result,
    };
  }
);

server.registerTool(
  'app_read_asset_data_url',
  {
    title: 'Read local image asset as data URL',
    description: 'App-only tool to safely load a relative local image referenced by a Markdown document inside the workspace.',
    inputSchema: {
      baseFilePath: z.string(),
      relativePath: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ baseFilePath, relativePath }) => {
    try {
      const safeBase = resolveSafePath(baseFilePath);
      const decodedRel = decodeURIComponent(relativePath.split(/[?#]/)[0]);
      const candidate = path.resolve(path.dirname(safeBase), decodedRel);
      const safeImg = resolveSafePath(candidate);

      const ext = path.extname(safeImg).toLowerCase();
      const mime = IMAGE_MIME_MAP[ext];
      if (!mime) {
        throw new Error(`不支持的图片格式：${ext}`);
      }
      if (!fs.existsSync(safeImg)) {
        throw new Error(`图片不存在：${decodedRel}`);
      }
      const st = fs.statSync(safeImg);
      if (!st.isFile() || st.size > MAX_ASSET_BYTES) {
        throw new Error('图片超过 3 MiB 预览上限');
      }
      const b64 = fs.readFileSync(safeImg).toString('base64');
      return {
        content: [{ type: 'text', text: `Loaded image ${path.basename(safeImg)}` }],
        structuredContent: { dataUrl: `data:${mime};base64,${b64}` },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

server.registerTool(
  'app_export_file',
  {
    title: 'Export Markdown to HTML or DOCX',
    description: 'App-only tool to save an exported .html or .docx file alongside the source Markdown document inside the workspace.',
    inputSchema: {
      sourceFilePath: z.string(),
      format: z.enum(['html', 'docx']),
      text: z.string().optional(),
      base64: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ sourceFilePath, format, text, base64 }) => {
    try {
      const safeSrc = resolveSafePath(sourceFilePath);
      assertSupportedFile(safeSrc);
      const parsed = path.parse(safeSrc);
      const outPath = resolveSafePath(path.join(parsed.dir, `${parsed.name}.export.${format}`));
      const buf = base64 !== undefined
        ? Buffer.from(base64, 'base64')
        : Buffer.from(text ?? '', 'utf-8');
      if (buf.byteLength > MAX_FILE_BYTES) {
        throw new Error('导出文件超过 10 MiB 限制');
      }
      fs.writeFileSync(outPath, buf);
      return {
        content: [{ type: 'text', text: `Exported to ${outPath}` }],
        structuredContent: { outPath, size: buf.byteLength },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: formatWriteError(err) }],
      };
    }
  }
);

server.registerTool(
  'app_render_docx_word_pages',
  {
    title: 'Render DOCX pages via local Microsoft Word',
    description: 'App-only tool that exports a temporary copy of a .docx via local Word COM to PDF and renders high-fidelity page previews without locking the original file.',
    inputSchema: {
      filePath: z.string().optional(),
      base64: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath, base64 }) => {
    try {
      let buf: Buffer;
      if (base64) {
        buf = Buffer.from(base64, 'base64');
      } else if (filePath) {
        const resolved = resolveSafePath(filePath);
        const { kind } = assertSupportedFile(resolved);
        if (kind !== 'docx') throw new Error('仅支持对 .docx 文件执行 Word 真机预览');
        buf = fs.readFileSync(resolved);
      } else {
        throw new Error('必须提供 filePath 或 base64');
      }

      if (buf.byteLength > MAX_FILE_BYTES) {
        throw new Error('文件超过 10 MiB 上限');
      }

      const rendered = await renderDocxViaNativeWord(buf);
      return {
        content: [{ type: 'text', text: `Rendered ${rendered.pageCount}/${rendered.totalPages} Word pages` }],
        structuredContent: {
          pageCount: rendered.pageCount,
          totalPages: rendered.totalPages,
          pages: rendered.pages,
          cached: rendered.cached,
        },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Word 真机渲染失败：${(err as Error).message}` }],
      };
    }
  }
);

server.registerTool(
  'app_open_in_word',
  {
    title: 'Open DOCX in native desktop Word',
    description: 'App-only tool to open a workspace .docx file in the system default desktop Word application.',
    inputSchema: {
      filePath: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath }) => {
    try {
      const resolved = resolveSafePath(filePath);
      const { kind } = assertSupportedFile(resolved);
      if (kind !== 'docx') throw new Error('仅支持用 Word 打开 .docx 文件');
      if (!fs.existsSync(resolved)) throw new Error(`文件不存在：${resolved}`);

      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath '${resolved.replace(/'/g, "''")}'`],
        10000
      );
      return {
        content: [{ type: 'text', text: `Opened ${resolved} in desktop Word` }],
        structuredContent: { opened: true, filePath: resolved },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `打开本机 Word 失败：${(err as Error).message}` }],
      };
    }
  }
);

server.registerTool(
  'app_list_backups',
  {
    title: 'List backups for file',
    description: 'App-only tool to list automatic backup snapshots for a supported file.',
    inputSchema: {
      filePath: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath }) => {
    try {
      const resolved = resolveSafePath(filePath);
      assertSupportedFile(resolved);
      const backupDir = getBackupDir();
      const prefix = fileHashPrefix(resolved);

      const backups = fs.readdirSync(backupDir)
        .filter((n) => n.startsWith(`${prefix}__`))
        .map((backupName) => {
          const st = fs.statSync(path.join(backupDir, backupName));
          return {
            backupName,
            mtimeMs: st.mtimeMs,
            mtimeIso: new Date(st.mtimeMs).toLocaleString('zh-CN', { hour12: false }),
            size: st.size,
          };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      return {
        content: [{ type: 'text', text: `Found ${backups.length} backups for ${path.basename(resolved)}` }],
        structuredContent: { backups },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

server.registerTool(
  'app_restore_backup',
  {
    title: 'Restore file from backup',
    description: 'App-only tool to restore a supported file from a previously created automatic backup snapshot.',
    inputSchema: {
      filePath: z.string(),
      backupName: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath, backupName }) => {
    try {
      const resolved = resolveSafePath(filePath);
      assertSupportedFile(resolved);
      const prefix = fileHashPrefix(resolved);
      if (backupName.includes('..') || backupName.includes('/') || backupName.includes('\\')) {
        throw new Error('非法的备份文件名');
      }
      if (!backupName.startsWith(`${prefix}__`)) {
        throw new Error('该备份不属于当前文件');
      }

      const backupPath = path.join(getBackupDir(), backupName);
      if (!fs.existsSync(backupPath)) {
        throw new Error('备份文件不存在');
      }

      createBackupSnapshot(resolved);
      fs.copyFileSync(backupPath, resolved);
      const st = fs.statSync(resolved);

      return {
        content: [{ type: 'text', text: `Restored ${resolved} from ${backupName}` }],
        structuredContent: {
          filePath: resolved,
          mtimeMs: st.mtimeMs,
          size: st.size,
        },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: formatWriteError(err) }],
      };
    }
  }
);

server.registerTool(
  'app_read_backup',
  {
    title: 'Read backup content for version diff',
    description: 'App-only tool to read a backup snapshot content (text or base64 for .docx) so the UI can render side-by-side version diff against current edits.',
    inputSchema: {
      filePath: z.string(),
      backupName: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath, backupName }) => {
    try {
      const resolved = resolveSafePath(filePath);
      const { kind } = assertSupportedFile(resolved);
      const prefix = fileHashPrefix(resolved);
      if (backupName.includes('..') || backupName.includes('/') || backupName.includes('\\')) {
        throw new Error('非法的备份文件名');
      }
      if (!backupName.startsWith(`${prefix}__`)) {
        throw new Error('该备份不属于当前文件');
      }

      const backupPath = path.join(getBackupDir(), backupName);
      if (!fs.existsSync(backupPath)) throw new Error('备份文件不存在');
      const st = fs.statSync(backupPath);
      if (st.size > MAX_FILE_BYTES) throw new Error('备份文件超过 10 MiB 上限');

      if (kind === 'docx') {
        const base64 = fs.readFileSync(backupPath).toString('base64');
        return {
          content: [{ type: 'text', text: `Read backup ${backupName} (${st.size} bytes)` }],
          structuredContent: { backupName, kind, base64, size: st.size, mtimeMs: st.mtimeMs },
        };
      }

      const text = fs.readFileSync(backupPath, 'utf-8');
      return {
        content: [{ type: 'text', text: `Read backup ${backupName} (${st.size} bytes)` }],
        structuredContent: { backupName, kind, text, size: st.size, mtimeMs: st.mtimeMs },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

server.registerTool(
  'app_list_workspace_files',
  {
    title: 'List supported workspace files for cross-file diff',
    description: 'App-only tool to list supported files (.md, .docx, .py, .json) in the workspace for cross-file version comparison.',
    inputSchema: {
      dirPath: z.string().optional(),
      kind: z.enum(['code', 'markdown', 'docx']).optional(),
      limit: z.number().int().min(1).max(150).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ dirPath, kind, limit }) => {
    try {
      const rootDir = dirPath ? resolveSafePath(dirPath) : ALLOWED_ROOT;
      const maxCount = limit ?? 80;
      const results: Array<{
        name: string;
        relPath: string;
        fullPath: string;
        kind: 'code' | 'markdown' | 'docx';
        size: number;
        mtimeMs: number;
      }> = [];

      const walk = (dir: string, depth: number) => {
        if (depth > 4 || results.length >= maxCount * 2) return;
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const ent of entries) {
          if (ent.name.startsWith('.') || IGNORED_DIRS.has(ent.name)) continue;
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) {
            walk(full, depth + 1);
          } else if (ent.isFile()) {
            const ext = path.extname(ent.name).toLowerCase();
            if (!SUPPORTED_EXT_SET.has(ext)) continue;
            const fileKind: 'code' | 'markdown' | 'docx' =
              ext === '.docx' ? 'docx' : ext === '.md' || ext === '.markdown' ? 'markdown' : 'code';
            if (kind && fileKind !== kind) continue;
            try {
              const st = fs.statSync(full);
              if (st.size > MAX_FILE_BYTES) continue;
              results.push({
                name: ent.name,
                relPath: path.relative(ALLOWED_ROOT, full),
                fullPath: full,
                kind: fileKind,
                size: st.size,
                mtimeMs: st.mtimeMs,
              });
            } catch {
              // ignore unreadable file
            }
          }
        }
      };

      walk(rootDir, 0);
      results.sort((a, b) => b.mtimeMs - a.mtimeMs);
      const sliced = results.slice(0, maxCount);

      return {
        content: [{ type: 'text', text: `Found ${sliced.length} workspace files` }],
        structuredContent: { files: sliced },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

server.registerTool(
  'app_list_python_envs',
  {
    title: 'Discover local PyCharm, Conda, venv, and system Python interpreters',
    description: 'App-only tool that portably discovers Python interpreters across project .venv, JetBrains PyCharm jdk.table.xml, Conda environments.txt/roots, and system PATH/py launcher.',
    inputSchema: {
      filePath: z.string().optional(),
      forceRefresh: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ filePath, forceRefresh }) => {
    try {
      const safeFile = filePath ? resolveSafePath(filePath) : undefined;
      const envs = await discoverPythonEnvs(ALLOWED_ROOT, safeFile, Boolean(forceRefresh));
      return {
        content: [{ type: 'text', text: `Discovered ${envs.length} Python interpreter(s)` }],
        structuredContent: { envs },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `扫描 Python 环境失败：${(err as Error).message}` }],
      };
    }
  }
);

server.registerTool(
  'app_run_python',
  {
    title: 'Run Python snippet in lightweight safe sandbox',
    description: 'App-only tool to trial-run Python code using a selected PyCharm/Conda/venv/system interpreter with timeout, output caps, Conda DLL PATH isolation, and traceback line extraction.',
    inputSchema: {
      code: z.string(),
      filePath: z.string().optional(),
      pythonPath: z.string().optional(),
      timeoutSec: z.number().min(1).max(30).optional(),
      stdin: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ code, filePath, pythonPath, timeoutSec, stdin }) => {
    try {
      const safeFile = filePath ? resolveSafePath(filePath) : undefined;
      const result = await runPythonSandbox({
        code,
        filePath: safeFile,
        pythonPath,
        timeoutSec,
        stdin,
        allowedRoot: ALLOWED_ROOT,
      });
      return {
        content: [{ type: 'text', text: result.ok ? `Python exited 0 in ${result.durationMs}ms` : `Python exited ${result.exitCode} in ${result.durationMs}ms` }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Python 试运行失败：${(err as Error).message}` }],
      };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[live-edit] Fatal error:', err);
  process.exit(1);
});
