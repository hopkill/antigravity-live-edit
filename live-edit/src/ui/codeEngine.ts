export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const KEYWORDS: Record<string, Set<string>> = {
  python: new Set([
    'def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not',
    'and', 'or', 'import', 'from', 'as', 'try', 'except', 'finally', 'with',
    'yield', 'async', 'await', 'lambda', 'pass', 'break', 'continue', 'raise',
    'True', 'False', 'None', 'global', 'nonlocal', 'assert', 'del',
  ]),
  json: new Set(['true', 'false', 'null']),
};

function getKeywordSet(lang: string): Set<string> {
  const l = lang.toLowerCase();
  if (l === 'py' || l === 'python') return KEYWORDS.python;
  if (l === 'json') return KEYWORDS.json;
  return new Set();
}

function getLineCommentPrefix(lang: string): string {
  const l = lang.toLowerCase();
  if (l === 'python' || l === 'py') return '#';
  return '';
}

export function highlightCodeToHtml(code: string, language: string): string {
  const kw = getKeywordSet(language);
  const commentPrefix = getLineCommentPrefix(language);
  const lines = code.split('\n');

  return lines
    .map((line, idx) => {
      const highlighted = highlightSingleLine(line, kw, commentPrefix, language);
      return `<div class="hl-line"><span class="hl-ln">${idx + 1}</span><span class="hl-code">${highlighted || ' '}</span></div>`;
    })
    .join('');
}

function highlightSingleLine(line: string, kw: Set<string>, commentPrefix: string, lang: string): string {
  let i = 0;
  const n = line.length;
  let out = '';

  while (i < n) {
    if (commentPrefix && line.startsWith(commentPrefix, i)) {
      out += `<span class="tok-comment">${escapeHtml(line.slice(i))}</span>`;
      break;
    }

    const ch = line[i];

    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (line[j] === '\\' && j + 1 < n) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      const strToken = line.slice(i, j);
      const isJsonKey = lang === 'json' && /^\s*:/.test(line.slice(j));
      const cls = isJsonKey ? 'tok-fn' : 'tok-string';
      out += `<span class="${cls}">${escapeHtml(strToken)}</span>`;
      i = j;
      continue;
    }

    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxXoObB._eE+-]/.test(line[j])) j++;
      out += `<span class="tok-number">${escapeHtml(line.slice(i, j))}</span>`;
      i = j;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (kw.has(word)) {
        out += `<span class="tok-kw">${escapeHtml(word)}</span>`;
      } else if (j < n && line[j] === '(') {
        out += `<span class="tok-fn">${escapeHtml(word)}</span>`;
      } else {
        out += escapeHtml(word);
      }
      i = j;
      continue;
    }

    out += escapeHtml(ch);
    i++;
  }

  return out;
}

export interface DiffLine {
  type: 'same' | 'add' | 'del';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export function computeLineDiff(beforeText: string, afterText: string): {
  lines: DiffLine[];
  added: number;
  removed: number;
} {
  const a = beforeText.split('\n');
  const b = afterText.split('\n');

  if (a.length * b.length > 1_200_000) {
    const out: DiffLine[] = [];
    const maxLen = Math.max(a.length, b.length);
    let added = 0;
    let removed = 0;
    for (let i = 0; i < maxLen; i++) {
      if (a[i] === b[i]) {
        out.push({ type: 'same', oldLine: i + 1, newLine: i + 1, text: a[i] });
      } else {
        if (i < a.length) {
          out.push({ type: 'del', oldLine: i + 1, text: a[i] });
          removed++;
        }
        if (i < b.length) {
          out.push({ type: 'add', newLine: i + 1, text: b[i] });
          added++;
        }
      }
    }
    return { lines: out, added, removed };
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ type: 'same', oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'del', oldLine: i + 1, text: a[i] });
      removed++;
      i++;
    } else {
      lines.push({ type: 'add', newLine: j + 1, text: b[j] });
      added++;
      j++;
    }
  }

  while (i < m) {
    lines.push({ type: 'del', oldLine: i + 1, text: a[i] });
    removed++;
    i++;
  }
  while (j < n) {
    lines.push({ type: 'add', newLine: j + 1, text: b[j] });
    added++;
    j++;
  }

  return { lines, added, removed };
}

export interface SideBySideRow {
  kind: 'same' | 'modified' | 'add' | 'del';
  leftLine?: number;
  leftText: string;
  rightLine?: number;
  rightText: string;
}

export function computeSideBySideDiff(
  leftText: string,
  rightText: string
): { rows: SideBySideRow[]; added: number; removed: number; modified: number } {
  const unified = computeLineDiff(leftText, rightText);
  const rows: SideBySideRow[] = [];
  let modified = 0;

  let i = 0;
  const lines = unified.lines;
  while (i < lines.length) {
    if (lines[i].type === 'same') {
      rows.push({
        kind: 'same',
        leftLine: lines[i].oldLine,
        leftText: lines[i].text,
        rightLine: lines[i].newLine,
        rightText: lines[i].text,
      });
      i++;
      continue;
    }

    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (i < lines.length && lines[i].type === 'del') {
      dels.push(lines[i++]);
    }
    while (i < lines.length && lines[i].type === 'add') {
      adds.push(lines[i++]);
    }

    const pairCount = Math.max(dels.length, adds.length);
    for (let k = 0; k < pairCount; k++) {
      const d = dels[k];
      const a = adds[k];
      if (d && a) {
        modified++;
        rows.push({
          kind: 'modified',
          leftLine: d.oldLine,
          leftText: d.text,
          rightLine: a.newLine,
          rightText: a.text,
        });
      } else if (d) {
        rows.push({
          kind: 'del',
          leftLine: d.oldLine,
          leftText: d.text,
          rightText: '',
        });
      } else if (a) {
        rows.push({
          kind: 'add',
          leftText: '',
          rightLine: a.newLine,
          rightText: a.text,
        });
      }
    }
  }

  return { rows, added: unified.added, removed: unified.removed, modified };
}

export function detectLanguageFromName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'py') return 'python';
  if (ext === 'json') return 'json';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'docx') return 'docx';
  return 'text';
}

export interface PythonSymbol {
  kind: 'class' | 'def';
  name: string;
  line: number;
  indent: number;
}

export function extractPythonSymbols(code: string): PythonSymbol[] {
  const lines = code.split('\n');
  const out: PythonSymbol[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)(async\s+def|def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (m) {
      out.push({
        kind: m[2] === 'class' ? 'class' : 'def',
        name: m[3],
        line: i + 1,
        indent: m[1].length,
      });
    }
  }
  return out;
}

export function sortJsonKeysDeep(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.map(sortJsonKeysDeep);
  }
  if (val !== null && typeof val === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort((a, b) => a.localeCompare(b))) {
      sorted[k] = sortJsonKeysDeep((val as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  return val;
}

function setValueAtPath(root: unknown, pathSegs: Array<string | number>, nextVal: unknown): unknown {
  if (pathSegs.length === 0) return nextVal;
  const clone = structuredClone(root);
  let cur: Record<string | number, unknown> = clone as Record<string | number, unknown>;
  for (let i = 0; i < pathSegs.length - 1; i++) {
    cur = cur[pathSegs[i]] as Record<string | number, unknown>;
  }
  cur[pathSegs[pathSegs.length - 1]] = nextVal;
  return clone;
}

function parseEditedLiteral(raw: string, oldVal: unknown): unknown {
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (typeof oldVal === 'number' && trimmed !== '' && !Number.isNaN(Number(trimmed))) {
    return Number(trimmed);
  }
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(trimmed) && typeof oldVal !== 'string') {
    return Number(trimmed);
  }
  return raw;
}

/**
 * Interactive collapsible JSON tree renderer with inline double-click editing for primitive values.
 */
export function renderJsonTree(
  container: HTMLElement,
  rootValue: unknown,
  canWrite: boolean,
  onMutate: (nextRoot: unknown) => void
): void {
  container.innerHTML = '';

  const buildNode = (
    keyLabel: string | null,
    val: unknown,
    pathSegs: Array<string | number>,
    depth: number
  ): HTMLElement => {
    const isObj = val !== null && typeof val === 'object';
    if (isObj) {
      const isArr = Array.isArray(val);
      const entries: Array<[string | number, unknown]> = isArr
        ? (val as unknown[]).map((v, idx) => [idx, v])
        : Object.entries(val as Record<string, unknown>);

      const details = document.createElement('details');
      details.className = 'json-branch';
      details.open = depth < 3;

      const summary = document.createElement('summary');
      summary.className = 'json-summary';
      const keyHtml = keyLabel !== null ? `<span class="tok-fn">${escapeHtml(keyLabel)}</span>: ` : '';
      const meta = isArr ? `[${entries.length}]` : `{${entries.length}}`;
      summary.innerHTML = `${keyHtml}<span class="json-brace">${meta}</span>`;
      details.appendChild(summary);

      const childrenBox = document.createElement('div');
      childrenBox.className = 'json-children';
      for (const [k, childVal] of entries) {
        childrenBox.appendChild(
          buildNode(isArr ? `[${k}]` : `"${String(k)}"`, childVal, [...pathSegs, k], depth + 1)
        );
      }
      details.appendChild(childrenBox);
      return details;
    }

    const leaf = document.createElement('div');
    leaf.className = 'json-leaf';
    const keySpan = document.createElement('span');
    keySpan.className = 'tok-fn';
    keySpan.textContent = keyLabel !== null ? `${keyLabel}: ` : '';

    const valSpan = document.createElement('span');
    const valCls =
      typeof val === 'string'
        ? 'tok-string'
        : typeof val === 'number'
          ? 'tok-number'
          : 'tok-kw';
    valSpan.className = `json-val ${valCls}${canWrite ? ' editable' : ''}`;
    valSpan.textContent = typeof val === 'string' ? `"${val}"` : String(val);
    if (canWrite) {
      valSpan.title = '双击直接修改此值';
      valSpan.ondblclick = () => {
        const input = document.createElement('input');
        input.className = 'json-inline-input';
        input.value = typeof val === 'string' ? val : String(val);
        valSpan.replaceWith(input);
        input.focus();
        input.select();

        const commit = () => {
          const parsed = parseEditedLiteral(input.value, val);
          onMutate(setValueAtPath(rootValue, pathSegs, parsed));
        };
        input.onblur = commit;
        input.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            input.blur();
          } else if (e.key === 'Escape') {
            renderJsonTree(container, rootValue, canWrite, onMutate);
          }
        };
      };
    }

    leaf.appendChild(keySpan);
    leaf.appendChild(valSpan);
    return leaf;
  };

  container.appendChild(buildNode(null, rootValue, [], 0));
}
