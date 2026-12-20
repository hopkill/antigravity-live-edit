import { marked } from 'marked';
import katex from 'katex';
import JSZip from 'jszip';

marked.setOptions({
  gfm: true,
  breaks: true,
});

export interface MarkdownHeading {
  line: number;
  level: number;
  text: string;
  index: number;
}

/**
 * Render Markdown with offline KaTeX math ($...$ and $$...$$),
 * interactive task list checkboxes, and strict HTML sanitization.
 */
export function renderMarkdown(source: string): string {
  const mathTokens: Array<{ placeholder: string; html: string }> = [];
  let tokenIdx = 0;

  const pushMath = (expr: string, displayMode: boolean): string => {
    const placeholder = `@@LIVEEDIT_MATH_${tokenIdx++}@@`;
    let html: string;
    try {
      html = katex.renderToString(expr.trim(), {
        displayMode,
        throwOnError: false,
        strict: false,
      });
    } catch {
      html = `<code>${expr}</code>`;
    }
    mathTokens.push({ placeholder, html });
    return displayMode ? `\n\n${placeholder}\n\n` : placeholder;
  };

  // Protect fenced code blocks and inline code spans before matching math
  const codeTokens: Array<{ placeholder: string; raw: string }> = [];
  let codeIdx = 0;
  let working = source.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g, (m) => {
    const ph = `@@LIVEEDIT_CODEBLOCK_${codeIdx++}@@`;
    codeTokens.push({ placeholder: ph, raw: m });
    return ph;
  });
  working = working.replace(/(`[^`\n]+`)/g, (m) => {
    const ph = `@@LIVEEDIT_CODEINLINE_${codeIdx++}@@`;
    codeTokens.push({ placeholder: ph, raw: m });
    return ph;
  });

  // Display math: $$...$$
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) => pushMath(expr, true));
  // Inline math: $...$ (avoid matching $100 currency with spaces/digits)
  working = working.replace(/(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$/g, (_m, expr) => pushMath(expr, false));

  // Restore code tokens
  for (const ct of codeTokens) {
    working = working.replace(ct.placeholder, () => ct.raw);
  }

  const rawHtml = marked.parse(working, { async: false }) as string;
  let safeHtml = sanitizeHtml(rawHtml);

  // Restore pre-rendered KaTeX HTML (trusted output from KaTeX)
  for (const mt of mathTokens) {
    safeHtml = safeHtml.replace(mt.placeholder, () => mt.html);
  }

  // Enable interactive checkboxes & tag headings with sequential indices for TOC jump
  const parser = new DOMParser();
  const doc = parser.parseFromString(safeHtml, 'text/html');
  let taskIdx = 0;
  doc.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.removeAttribute('disabled');
    cb.setAttribute('data-task-idx', String(taskIdx++));
    cb.classList.add('md-task-cb');
  });
  let hIdx = 0;
  doc.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
    h.setAttribute('data-heading-idx', String(hIdx++));
  });

  return doc.body.innerHTML;
}

export function sanitizeHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const blockedTags = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link',
  ]);

  const walk = (node: Element) => {
    const children = Array.from(node.children);
    for (const child of children) {
      const tag = child.tagName.toLowerCase();
      if (blockedTags.has(tag)) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on')) {
          child.removeAttribute(attr.name);
        } else if (
          (name === 'href' || name === 'src' || name === 'xlink:href') &&
          (val.startsWith('javascript:') || val.startsWith('vbscript:'))
        ) {
          child.removeAttribute(attr.name);
        }
      }
      if (tag === 'a') {
        child.setAttribute('rel', 'noopener noreferrer');
        child.setAttribute('target', '_blank');
      }
      walk(child);
    }
  };

  walk(doc.body);
  return doc.body.innerHTML;
}

export function extractMarkdownHeadings(source: string): MarkdownHeading[] {
  const lines = source.split('\n');
  const headings: MarkdownHeading[] = [];
  let inFence = false;
  let index = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = lines[i].match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (m) {
      headings.push({
        line: i + 1,
        level: m[1].length,
        text: m[2].replace(/[*_`~]/g, '').trim(),
        index: index++,
      });
    }
  }
  return headings;
}

export function toggleTaskCheckboxInMarkdown(source: string, targetTaskIdx: number, checked: boolean): string {
  const lines = source.split('\n');
  let inFence = false;
  let currentIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = lines[i].match(/^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\]\s.*)$/);
    if (match) {
      if (currentIdx === targetTaskIdx) {
        lines[i] = `${match[1]}${checked ? 'x' : ' '}${match[3]}`;
        break;
      }
      currentIdx++;
    }
  }
  return lines.join('\n');
}

export function getMarkdownSnippetTransform(
  action: 'bold' | 'italic' | 'code' | 'codeblock' | 'math' | 'h1' | 'h2' | 'h3' | 'list' | 'task' | 'quote' | 'table' | 'link'
): (selected: string) => { text: string; selStartOffset: number; selEndOffset: number } {
  return (selected: string) => {
    switch (action) {
      case 'bold': {
        const inner = selected || '粗体文字';
        return { text: `**${inner}**`, selStartOffset: 2, selEndOffset: 2 + inner.length };
      }
      case 'italic': {
        const inner = selected || '斜体文字';
        return { text: `*${inner}*`, selStartOffset: 1, selEndOffset: 1 + inner.length };
      }
      case 'code': {
        const inner = selected || 'code';
        return { text: `\`${inner}\``, selStartOffset: 1, selEndOffset: 1 + inner.length };
      }
      case 'codeblock': {
        const inner = selected || '# code here';
        return { text: `\n\`\`\`python\n${inner}\n\`\`\`\n`, selStartOffset: 11, selEndOffset: 11 + inner.length };
      }
      case 'math': {
        const inner = selected || 'E = mc^2';
        return { text: `\n$$\n${inner}\n$$\n`, selStartOffset: 4, selEndOffset: 4 + inner.length };
      }
      case 'h1':
      case 'h2':
      case 'h3': {
        const hashes = action === 'h1' ? '# ' : action === 'h2' ? '## ' : '### ';
        const inner = selected || '标题';
        return { text: `${hashes}${inner}`, selStartOffset: hashes.length, selEndOffset: hashes.length + inner.length };
      }
      case 'list': {
        const inner = selected || '列表项';
        const text = inner.split('\n').map((l) => `- ${l}`).join('\n');
        return { text, selStartOffset: 2, selEndOffset: text.length };
      }
      case 'task': {
        const inner = selected || '待办事项';
        const text = inner.split('\n').map((l) => `- [ ] ${l}`).join('\n');
        return { text, selStartOffset: 6, selEndOffset: text.length };
      }
      case 'quote': {
        const inner = selected || '引用内容';
        const text = inner.split('\n').map((l) => `> ${l}`).join('\n');
        return { text, selStartOffset: 2, selEndOffset: text.length };
      }
      case 'table': {
        return {
          text: `\n| 列 1 | 列 2 | 列 3 |\n| :--- | :--- | :--- |\n| 内容 | 内容 | 内容 |\n`,
          selStartOffset: 3,
          selEndOffset: 6,
        };
      }
      case 'link': {
        const inner = selected || '链接文字';
        const text = `[${inner}](https://example.com)`;
        return { text, selStartOffset: inner.length + 3, selEndOffset: text.length - 1 };
      }
    }
  };
}

export function exportMarkdownToStandaloneHtml(title: string, source: string): string {
  const rendered = renderMarkdown(source);
  const safeTitle = title.replace(/[<>&"]/g, '');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>${safeTitle}</title>
<style>
body{max-width:860px;margin:36px auto;padding:0 24px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;line-height:1.75;color:#111827}
h1,h2,h3{margin-top:1.4em;border-bottom:1px solid #e5e7eb;padding-bottom:4px}
h3{border-bottom:none}
table{border-collapse:collapse;width:100%;margin:14px 0}
th,td{border:1px solid #cbd5e1;padding:6px 10px;text-align:left}
th{background:#f8fafc}
pre{background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px;overflow-x:auto}
code{font-family:Consolas,monospace;background:#f1f5f9;padding:2px 4px;border-radius:4px}
pre code{background:transparent;padding:0}
blockquote{margin:12px 0;padding:8px 14px;border-left:4px solid #2563eb;background:#f8fafc;color:#475569}
img{max-width:100%}
</style>
</head>
<body>
${rendered}
</body>
</html>`;
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a clean, valid minimal OOXML .docx (base64) directly from Markdown
 * using JSZip in-browser (zero external network or native binary required).
 */
export async function exportMarkdownToSimpleDocxBase64(source: string): Promise<string> {
  const lines = source.split('\n');
  const bodyParts: string[] = [];
  let inCode = false;

  const makePara = (text: string, opts?: { bold?: boolean; sizeHalfPt?: number; color?: string; prefix?: string }) => {
    const rPrParts: string[] = [];
    if (opts?.bold) rPrParts.push('<w:b/>');
    if (opts?.sizeHalfPt) rPrParts.push(`<w:sz w:val="${opts.sizeHalfPt}"/><w:szCs w:val="${opts.sizeHalfPt}"/>`);
    if (opts?.color) rPrParts.push(`<w:color w:val="${opts.color}"/>`);
    const rPr = rPrParts.length ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
    const full = `${opts?.prefix ?? ''}${text}`;
    return `<w:p><w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(full)}</w:t></w:r></w:p>`;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      bodyParts.push(makePara(raw, { sizeHalfPt: 20, color: '334155' }));
      continue;
    }
    const hm = raw.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      const level = hm[1].length;
      const sz = level === 1 ? 36 : level === 2 ? 30 : level === 3 ? 26 : 24;
      bodyParts.push(makePara(hm[2].replace(/[*_`]/g, ''), { bold: true, sizeHalfPt: sz, color: '0F172A' }));
      continue;
    }
    if (/^[-*+]\s+\[([ xX])\]\s+/.test(trimmed)) {
      const checked = /^[-*+]\s+\[[xX]\]/.test(trimmed);
      const txt = trimmed.replace(/^[-*+]\s+\[[ xX]\]\s+/, '').replace(/[*_`]/g, '');
      bodyParts.push(makePara(txt, { prefix: checked ? '☑ ' : '☐ ', sizeHalfPt: 22 }));
      continue;
    }
    if (/^[-*+]\s+/.test(trimmed)) {
      bodyParts.push(makePara(trimmed.replace(/^[-*+]\s+/, '').replace(/[*_`]/g, ''), { prefix: '• ', sizeHalfPt: 22 }));
      continue;
    }
    if (trimmed.startsWith('>')) {
      bodyParts.push(makePara(trimmed.replace(/^>\s?/, '').replace(/[*_`]/g, ''), { color: '475569', sizeHalfPt: 22 }));
      continue;
    }
    bodyParts.push(makePara(raw.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1'), { sizeHalfPt: 22 }));
  }

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr/>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
}
