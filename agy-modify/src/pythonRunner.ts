import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';

export type PythonEnvSource = 'custom' | 'venv' | 'pycharm' | 'conda' | 'system';

export interface PythonEnvInfo {
  id: string;
  label: string;
  pythonPath: string;
  version: string;
  source: PythonEnvSource;
  envName: string;
  isConda: boolean;
  envDir: string;
}

export interface RunPythonOptions {
  code: string;
  pythonPath?: string;
  filePath?: string;
  allowedRoot: string;
  timeoutSec?: number;
  stdin?: string;
}

export interface RunPythonResult {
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

const MAX_OUTPUT_BYTES = 64 * 1024;
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedEnvs: { ts: number; contextKey: string; envs: PythonEnvInfo[] } | null = null;

function isWindows(): boolean {
  return process.platform === 'win32';
}

function isWindowsStoreStub(p: string): boolean {
  return isWindows() && /\\Microsoft\\WindowsApps\\python[\d.]*\.exe$/i.test(p);
}

function isValidPythonBasename(p: string): boolean {
  const base = path.basename(p);
  return /^python(\d+(\.\d+)*)?(\.exe)?$/i.test(base);
}

function normalizePathKey(p: string): string {
  const resolved = path.resolve(p);
  return isWindows() ? resolved.toLowerCase() : resolved;
}

function resolveEnvPython(dirPath: string): string | null {
  const candidates = isWindows()
    ? [
        path.join(dirPath, 'python.exe'),
        path.join(dirPath, 'Scripts', 'python.exe'),
      ]
    : [
        path.join(dirPath, 'bin', 'python3'),
        path.join(dirPath, 'bin', 'python'),
        path.join(dirPath, 'python3'),
      ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile() && !isWindowsStoreStub(c)) {
        return path.resolve(c);
      }
    } catch {
      // ignore unreadable candidate
    }
  }
  return null;
}

function detectEnvDir(pythonPath: string): { envDir: string; isConda: boolean; envName: string } {
  const dir = path.dirname(pythonPath);
  const parent = path.dirname(dir);
  const dirBase = path.basename(dir).toLowerCase();
  const envDir = dirBase === 'scripts' || dirBase === 'bin' ? parent : dir;
  const isConda =
    fs.existsSync(path.join(envDir, 'conda-meta')) ||
    fs.existsSync(path.join(dir, 'conda-meta'));
  const condaDir = fs.existsSync(path.join(dir, 'conda-meta')) ? dir : envDir;
  let envName = path.basename(condaDir);
  if (isConda && /^(anaconda\d*|miniconda\d*|miniforge\d*|mambaforge\d*|anacond\d*|conda)$/i.test(envName)) {
    envName = 'base';
  }
  return { envDir: condaDir, isConda, envName };
}

function execFileText(cmd: string, args: string[], timeoutMs = 2500): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
      if (err && !stdout && !stderr) {
        resolve('');
        return;
      }
      resolve((stdout || stderr || '').trim());
    });
  });
}

async function probePythonVersion(pythonPath: string): Promise<string | null> {
  const out = await execFileText(pythonPath, ['--version'], 2500);
  const m = out.match(/Python\s+(\d+\.\d+(?:\.\d+)?)/i);
  return m ? m[1] : null;
}

interface CandidateEntry {
  pythonPath: string;
  source: PythonEnvSource;
  hintName?: string;
}

function scanProjectVenvs(contextFilePath: string | undefined, allowedRoot: string): CandidateEntry[] {
  const out: CandidateEntry[] = [];
  if (!contextFilePath) return out;
  const rootNorm = normalizePathKey(allowedRoot);
  let cur = path.dirname(path.resolve(contextFilePath));
  const venvNames = ['.venv', 'venv', '.conda', 'env'];

  for (let depth = 0; depth < 6; depth++) {
    for (const vn of venvNames) {
      const candidateDir = path.join(cur, vn);
      const py = resolveEnvPython(candidateDir);
      if (py) {
        out.push({ pythonPath: py, source: 'venv', hintName: `${path.basename(cur)}/${vn}` });
      }
    }
    if (normalizePathKey(cur) === rootNorm) break;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return out;
}

function scanJetBrainsPyCharm(): CandidateEntry[] {
  const out: CandidateEntry[] = [];
  const home = os.homedir();
  const jetbrainsRoots: string[] = [];

  if (isWindows() && process.env.APPDATA) {
    jetbrainsRoots.push(path.join(process.env.APPDATA, 'JetBrains'));
  } else if (process.platform === 'darwin') {
    jetbrainsRoots.push(path.join(home, 'Library', 'Application Support', 'JetBrains'));
  } else {
    jetbrainsRoots.push(path.join(home, '.config', 'JetBrains'));
  }

  for (const jbRoot of jetbrainsRoots) {
    if (!fs.existsSync(jbRoot)) continue;
    let ideDirs: string[] = [];
    try {
      ideDirs = fs.readdirSync(jbRoot)
        .filter((d) => /^(PyCharm|IdeaIC|IntelliJIdea|DataSpell)/i.test(d))
        .sort()
        .reverse(); // newest IDE version first
    } catch {
      continue;
    }

    for (const ideDir of ideDirs) {
      const jdkTable = path.join(jbRoot, ideDir, 'options', 'jdk.table.xml');
      if (!fs.existsSync(jdkTable)) continue;
      try {
        const xml = fs.readFileSync(jdkTable, 'utf-8');
        const jdkBlocks = xml.match(/<jdk\b[\s\S]*?<\/jdk>/g) ?? [];
        for (const blk of jdkBlocks) {
          if (!/<type\s+value="Python SDK"/i.test(blk)) continue;
          const nameMatch = blk.match(/<name\s+value="([^"]+)"/i);
          const homeMatch = blk.match(/<homePath\s+value="([^"]+)"/i);
          if (!homeMatch) continue;

          let rawPath = homeMatch[1]
            .replace(/\$USER_HOME\$/g, home.replace(/\\/g, '/'))
            .replace(/&amp;/g, '&');
          rawPath = path.normalize(rawPath);

          // PyCharm sometimes points to pythonw.exe on Windows (which hides stdout/stderr!) -> swap to sibling python.exe
          if (isWindows() && /pythonw\.exe$/i.test(rawPath)) {
            const consolePy = rawPath.replace(/pythonw\.exe$/i, 'python.exe');
            if (fs.existsSync(consolePy)) rawPath = consolePy;
          }

          if (fs.existsSync(rawPath) && !isWindowsStoreStub(rawPath) && isValidPythonBasename(rawPath)) {
            out.push({
              pythonPath: path.resolve(rawPath),
              source: 'pycharm',
              hintName: nameMatch ? nameMatch[1].trim() : undefined,
            });
          }
        }
      } catch {
        // ignore unreadable jdk.table.xml
      }
    }
  }
  return out;
}

async function scanCondaEnvs(): Promise<CandidateEntry[]> {
  const out: CandidateEntry[] = [];
  const home = os.homedir();
  const envDirs = new Set<string>();

  const addEnvDir = (dir: string) => {
    const clean = dir.trim();
    if (!clean) return;
    try {
      if (fs.existsSync(clean) && fs.statSync(clean).isDirectory()) {
        envDirs.add(path.resolve(clean));
      }
    } catch {
      // ignore
    }
  };

  // 1. Standard ~/.conda/environments.txt (works across Windows/macOS/Linux even for custom install folder names!)
  const envTxtPath = path.join(home, '.conda', 'environments.txt');
  if (fs.existsSync(envTxtPath)) {
    try {
      const lines = fs.readFileSync(envTxtPath, 'utf-8').split(/\r?\n/);
      for (const line of lines) addEnvDir(line);
    } catch {
      // ignore
    }
  }

  // 2. Active CONDA_PREFIX / CONDA_EXE environment variables
  if (process.env.CONDA_PREFIX) addEnvDir(process.env.CONDA_PREFIX);
  if (process.env.CONDA_EXE) {
    const baseDir = path.resolve(path.dirname(process.env.CONDA_EXE), '..');
    addEnvDir(baseDir);
  }

  // 3. Locate `conda` on PATH and inspect its parent base + envs/
  const whereCmd = isWindows() ? 'where.exe' : 'which';
  const condaFound = await execFileText(whereCmd, ['conda'], 2000);
  if (condaFound) {
    for (const line of condaFound.split(/\r?\n/)) {
      const p = line.trim();
      if (!p) continue;
      const baseCandidate = path.resolve(path.dirname(p), '..', '..');
      const altCandidate = path.resolve(path.dirname(p), '..');
      if (fs.existsSync(path.join(altCandidate, 'conda-meta'))) addEnvDir(altCandidate);
      else if (fs.existsSync(path.join(baseCandidate, 'conda-meta'))) addEnvDir(baseCandidate);
    }
  }

  // 4. Common Conda install roots across OSes + ~/.conda/envs/*
  const commonRoots = isWindows()
    ? [
        path.join(home, 'anaconda3'),
        path.join(home, 'miniconda3'),
        path.join(home, 'miniforge3'),
        path.join(home, 'mambaforge'),
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'anaconda3') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'miniconda3') : '',
        'C:\\ProgramData\\anaconda3',
        'C:\\ProgramData\\miniconda3',
        'C:\\anaconda3',
        'C:\\miniconda3',
        'D:\\anaconda3',
        'D:\\miniconda3',
        'D:\\conda',
      ]
    : [
        path.join(home, 'anaconda3'),
        path.join(home, 'miniconda3'),
        path.join(home, 'miniforge3'),
        path.join(home, 'mambaforge'),
        '/opt/anaconda3',
        '/opt/miniconda3',
        '/opt/homebrew/Caskroom/miniconda/base',
      ];

  for (const r of commonRoots) {
    if (r) addEnvDir(r);
  }

  // Expand `envs/*` under every discovered Conda base plus `~/.conda/envs`
  const envsParentDirs = new Set<string>([path.join(home, '.conda', 'envs')]);
  for (const dir of envDirs) {
    envsParentDirs.add(path.join(dir, 'envs'));
  }
  for (const ep of envsParentDirs) {
    if (!fs.existsSync(ep)) continue;
    try {
      for (const entry of fs.readdirSync(ep, { withFileTypes: true })) {
        if (entry.isDirectory()) addEnvDir(path.join(ep, entry.name));
      }
    } catch {
      // ignore
    }
  }

  for (const dir of envDirs) {
    const py = resolveEnvPython(dir);
    if (py) {
      out.push({ pythonPath: py, source: 'conda' });
    }
  }
  return out;
}

async function scanSystemPythons(): Promise<CandidateEntry[]> {
  const out: CandidateEntry[] = [];

  if (process.env.LIVE_EDIT_PYTHON && fs.existsSync(process.env.LIVE_EDIT_PYTHON)) {
    out.push({ pythonPath: path.resolve(process.env.LIVE_EDIT_PYTHON), source: 'custom', hintName: 'LIVE_EDIT_PYTHON' });
  }

  if (isWindows()) {
    // Windows Python Launcher `py -0p` lists all registry-registered Pythons instantaneously!
    const pyOut = await execFileText('py', ['-0p'], 2500);
    for (const line of pyOut.split(/\r?\n/)) {
      const m = line.match(/([A-Za-z]:\\[^\r\n]+python[\d.]*\.exe)/i);
      if (m) {
        const p = m[1].trim();
        if (fs.existsSync(p) && !isWindowsStoreStub(p)) {
          out.push({ pythonPath: path.resolve(p), source: 'system' });
        }
      }
    }
    const whereOut = await execFileText('where.exe', ['python'], 2000);
    for (const line of whereOut.split(/\r?\n/)) {
      const p = line.trim();
      if (p && fs.existsSync(p) && !isWindowsStoreStub(p) && isValidPythonBasename(p)) {
        out.push({ pythonPath: path.resolve(p), source: 'system' });
      }
    }
  } else {
    for (const bin of ['python3', 'python']) {
      const whichOut = await execFileText('which', ['-a', bin], 2000);
      for (const line of whichOut.split(/\r?\n/)) {
        const p = line.trim();
        if (p && fs.existsSync(p) && isValidPythonBasename(p)) {
          out.push({ pythonPath: path.resolve(p), source: 'system' });
        }
      }
    }
  }
  return out;
}

const SOURCE_PRIORITY: Record<PythonEnvSource, number> = {
  custom: 0,
  venv: 1,
  pycharm: 2,
  conda: 3,
  system: 4,
};

const SOURCE_TAG: Record<PythonEnvSource, string> = {
  custom: '自定义',
  venv: '项目 venv',
  pycharm: 'PyCharm',
  conda: 'Conda',
  system: '系统 Python',
};

export async function discoverPythonEnvs(
  allowedRoot: string,
  contextFilePath?: string,
  forceRefresh = false
): Promise<PythonEnvInfo[]> {
  const contextKey = contextFilePath ? path.dirname(path.resolve(contextFilePath)) : '';
  if (
    !forceRefresh &&
    cachedEnvs &&
    cachedEnvs.contextKey === contextKey &&
    Date.now() - cachedEnvs.ts < CACHE_TTL_MS
  ) {
    return cachedEnvs.envs;
  }

  const [condaList, systemList] = await Promise.all([scanCondaEnvs(), scanSystemPythons()]);
  const rawCandidates: CandidateEntry[] = [
    ...scanProjectVenvs(contextFilePath, allowedRoot),
    ...scanJetBrainsPyCharm(),
    ...condaList,
    ...systemList,
  ];

  // Deduplicate by normalized real path while keeping highest-priority source & PyCharm hint
  const deduped = new Map<string, CandidateEntry>();
  for (const c of rawCandidates) {
    const key = normalizePathKey(c.pythonPath);
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, c);
    } else if (SOURCE_PRIORITY[c.source] < SOURCE_PRIORITY[existing.source]) {
      deduped.set(key, {
        pythonPath: c.pythonPath,
        source: c.source,
        hintName: c.hintName ?? existing.hintName,
      });
    } else if (!existing.hintName && c.hintName) {
      existing.hintName = c.hintName;
    }
  }

  const entries = Array.from(deduped.values()).slice(0, 24);
  const probed = await Promise.all(
    entries.map(async (entry): Promise<PythonEnvInfo | null> => {
      const version = await probePythonVersion(entry.pythonPath);
      if (!version) return null;
      const meta = detectEnvDir(entry.pythonPath);
      // If Conda env was also registered inside PyCharm, show clear tag like `PyCharm · Conda(pytorch)`
      const envName = entry.hintName || meta.envName;
      const tag = entry.source === 'pycharm' && meta.isConda
        ? `PyCharm/Conda · ${meta.envName}`
        : `${SOURCE_TAG[entry.source]} · ${envName}`;
      return {
        id: crypto.createHash('sha1').update(normalizePathKey(entry.pythonPath)).digest('hex').slice(0, 10),
        label: `${tag} (Python ${version})`,
        pythonPath: entry.pythonPath,
        version,
        source: entry.source,
        envName,
        isConda: meta.isConda,
        envDir: meta.envDir,
      };
    })
  );

  const valid = probed
    .filter((x): x is PythonEnvInfo => x !== null)
    .sort((a, b) => SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source] || a.label.localeCompare(b.label));

  cachedEnvs = { ts: Date.now(), contextKey, envs: valid };
  return valid;
}

function buildIsolatedPythonEnv(pythonPath: string): NodeJS.ProcessEnv {
  const { envDir, isConda, envName } = detectEnvDir(pythonPath);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    MPLBACKEND: 'Agg',
    LIVE_EDIT_SANDBOX: '1',
  };

  if (isConda) {
    env.CONDA_PREFIX = envDir;
    env.CONDA_DEFAULT_ENV = envName;
    const sep = isWindows() ? ';' : ':';
    const extraBins = isWindows()
      ? [
          envDir,
          path.join(envDir, 'Library', 'mingw-w64', 'bin'),
          path.join(envDir, 'Library', 'usr', 'bin'),
          path.join(envDir, 'Library', 'bin'),
          path.join(envDir, 'Scripts'),
          path.join(envDir, 'bin'),
        ]
      : [path.join(envDir, 'bin')];
    const existingBins = extraBins.filter((b) => fs.existsSync(b));
    if (existingBins.length > 0) {
      env.PATH = `${existingBins.join(sep)}${sep}${env.PATH ?? ''}`;
    }
  }
  return env;
}

function extractTracebackLine(stderr: string, tempScriptPath: string): number | null {
  const escapedBase = path.basename(tempScriptPath).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exactRe = new RegExp(`File "[^"]*${escapedBase}", line (\\d+)`, 'gi');
  let lastLine: number | null = null;
  let m: RegExpExecArray | null;
  while ((m = exactRe.exec(stderr)) !== null) {
    lastLine = Number(m[1]);
  }
  if (lastLine !== null) return lastLine;
  const fallback = stderr.match(/File "<(?:string|stdin)>", line (\d+)/i);
  return fallback ? Number(fallback[1]) : null;
}

function killProcessTree(pid: number): void {
  if (!pid || pid <= 0) return;
  try {
    if (isWindows()) {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    // ignore already exited
  }
}

export async function runPythonSandbox(opts: RunPythonOptions): Promise<RunPythonResult> {
  const envs = await discoverPythonEnvs(opts.allowedRoot, opts.filePath, false);
  let chosenPath = opts.pythonPath?.trim();
  let envLabel = '';

  if (chosenPath) {
    // Support custom user-specified interpreter path (strictly verified to be an actual python executable!)
    const resolved = path.resolve(chosenPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`指定的 Python 解释器不存在：${resolved}`);
    }
    if (!isValidPythonBasename(resolved) || isWindowsStoreStub(resolved)) {
      throw new Error(`安全校验未通过：仅允许执行标准 python / python3 可执行文件（禁止 WindowsApps 占位程序或其他命令）`);
    }
    chosenPath = resolved;
    const matched = envs.find((e) => normalizePathKey(e.pythonPath) === normalizePathKey(resolved));
    envLabel = matched ? matched.label : `自定义 · ${path.basename(path.dirname(resolved))} (${resolved})`;
  } else if (envs.length > 0) {
    chosenPath = envs[0].pythonPath;
    envLabel = envs[0].label;
  } else {
    throw new Error('未在本机检测到可用的 Python / Conda / PyCharm 解释器，请点击「手动指定」填写 python.exe 路径');
  }

  const timeoutSec = Math.max(1, Math.min(30, Math.round(opts.timeoutSec ?? 10)));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'liveedit-py-'));
  const scriptPath = path.join(tmpDir, 'liveedit_run.py');
  fs.writeFileSync(scriptPath, opts.code, 'utf-8');

  let runCwd = tmpDir;
  if (opts.filePath) {
    const resolvedFile = path.resolve(opts.filePath);
    const rootNorm = normalizePathKey(opts.allowedRoot);
    const fileNorm = normalizePathKey(resolvedFile);
    const dir = path.dirname(resolvedFile);
    if ((fileNorm === rootNorm || fileNorm.startsWith(rootNorm + path.sep)) && fs.existsSync(dir)) {
      runCwd = dir;
    }
  }

  const startedAt = Date.now();
  return new Promise<RunPythonResult>((resolve) => {
    let stdoutBuf = '';
    let stderrBuf = '';
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let finished = false;

    const child = spawn(chosenPath!, ['-u', '-X', 'utf8', scriptPath], {
      cwd: runCwd,
      env: buildIsolatedPythonEnv(chosenPath!),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      if (finished) return;
      timedOut = true;
      if (child.pid) killProcessTree(child.pid);
    }, timeoutSec * 1000);

    const finalize = (exitCode: number | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup failure
      }
      const durationMs = Date.now() - startedAt;
      const errorLine = exitCode !== 0 ? extractTracebackLine(stderrBuf, scriptPath) : null;
      resolve({
        ok: !timedOut && exitCode === 0,
        exitCode,
        timedOut,
        durationMs,
        stdout: stdoutBuf,
        stderr: stderrBuf,
        stdoutTruncated,
        stderrTruncated,
        errorLine,
        pythonPath: chosenPath!,
        envLabel,
      });
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdoutBuf.length < MAX_OUTPUT_BYTES) {
        const s = chunk.toString('utf-8');
        const remain = MAX_OUTPUT_BYTES - stdoutBuf.length;
        if (s.length > remain) {
          stdoutBuf += s.slice(0, remain);
          stdoutTruncated = true;
        } else {
          stdoutBuf += s;
        }
      } else {
        stdoutTruncated = true;
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < MAX_OUTPUT_BYTES) {
        const s = chunk.toString('utf-8');
        const remain = MAX_OUTPUT_BYTES - stderrBuf.length;
        if (s.length > remain) {
          stderrBuf += s.slice(0, remain);
          stderrTruncated = true;
        } else {
          stderrBuf += s;
        }
      } else {
        stderrTruncated = true;
      }
    });

    child.on('error', (err) => {
      stderrBuf += `\n启动解释器失败：${err.message}`;
      finalize(-1);
    });

    child.on('close', (code) => {
      finalize(code);
    });

    if (child.stdin) {
      if (opts.stdin && opts.stdin.length > 0) {
        child.stdin.write(opts.stdin);
      }
      child.stdin.end();
    }
  });
}
