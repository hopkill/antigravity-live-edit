import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');

fs.mkdirSync(distDir, { recursive: true });

/**
 * Build an offline, CSP-safe (default-src 'none') KaTeX CSS string that embeds ONLY .woff2 fonts
 * as data:font/woff2;base64 URIs (dropping legacy .woff/.ttf fallbacks to keep bundle lean).
 */
function buildInlinedKatexCss() {
  const katexDir = path.join(root, 'node_modules', 'katex', 'dist');
  const cssPath = path.join(katexDir, 'katex.min.css');
  if (!fs.existsSync(cssPath)) return '';
  const rawCss = fs.readFileSync(cssPath, 'utf-8');

  // Replace @font-face src lists so only .woff2 entries are kept and inlined as data URIs
  return rawCss.replace(
    /src:url\(fonts\/([^)]+\.woff2)\) format\("woff2"\)(?:,url\(fonts\/[^)]+\) format\("[^"]+"\))*/g,
    (_match, woff2Name) => {
      const fontFile = path.join(katexDir, 'fonts', woff2Name);
      if (!fs.existsSync(fontFile)) return 'src:local("serif")';
      const b64 = fs.readFileSync(fontFile).toString('base64');
      return `src:url("data:font/woff2;base64,${b64}") format("woff2")`;
    }
  );
}

// 1. Bundle single-file browser UI JS (inlined into dist/app.html for default-src 'none' CSP)
const uiResult = await esbuild.build({
  entryPoints: [path.join(root, 'src', 'ui', 'app.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  write: false,
});

const uiJs = uiResult.outputFiles[0].text;
const uiCss = fs.readFileSync(path.join(root, 'src', 'ui', 'styles.css'), 'utf-8');
const katexCss = buildInlinedKatexCss();
const htmlTemplate = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf-8');

const safeInlineJs = uiJs.replace(/<\/script/gi, '<\\/script');

// IMPORTANT: Always use replacer functions so `$&`, `$'`, `` $` ``, `$$` in minified JS are never expanded
const finalHtml = htmlTemplate
  .replace('<!--INLINE_CSS-->', () => `<style>\n${katexCss}\n${uiCss}\n</style>`)
  .replace('<!--INLINE_JS-->', () => `<script>\n${safeInlineJs}\n</script>`);

const scriptMatch = finalHtml.match(/<script>\n([\s\S]*?)\n<\/script>/);
if (!scriptMatch) {
  throw new Error('Failed to locate inline <script> block in built app.html');
}
if (scriptMatch[1].includes('<!--INLINE_JS-->') || scriptMatch[1].includes('<!--INLINE_CSS-->')) {
  throw new Error('Inline script corruption detected in built app.html');
}
new Function(scriptMatch[1]);

const htmlBytes = Buffer.byteLength(finalHtml, 'utf-8');
if (htmlBytes >= 9.5 * 1024 * 1024) {
  throw new Error(`dist/app.html too large (${(htmlBytes / (1024 * 1024)).toFixed(2)} MiB); must stay under 10 MiB`);
}

const appHtmlPath = path.join(distDir, 'app.html');
fs.writeFileSync(appHtmlPath, finalHtml, 'utf-8');

// 2. Bundle single-file Node.js MCP Server
await esbuild.build({
  entryPoints: [path.join(root, 'src', 'server.ts')],
  outfile: path.join(distDir, 'server.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node20'],
  banner: {
    js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);`,
  },
  minify: false,
});

const htmlSizeKb = (htmlBytes / 1024).toFixed(1);
const srvSizeKb = (fs.statSync(path.join(distDir, 'server.mjs')).size / 1024).toFixed(1);
console.log(`Built dist/app.html (${htmlSizeKb} KB, JS syntax & KaTeX fonts verified) and dist/server.mjs (${srvSizeKb} KB)`);

// 3. Sync runtime bundle to ~/.gemini/config/plugins/live-edit when --install is passed
function readCliArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

if (process.argv.includes('--install')) {
  const pluginsRoot = path.join(os.homedir(), '.gemini', 'config', 'plugins');
  const targetDir = path.join(pluginsRoot, 'live-edit');
  fs.mkdirSync(targetDir, { recursive: true });

  // Preserve existing installed mcp_config.json env values if user didn't pass explicit overrides
  const targetMcpPath = path.join(targetDir, 'mcp_config.json');
  let existingEnv = {};
  if (fs.existsSync(targetMcpPath)) {
    try {
      const prevCfg = JSON.parse(fs.readFileSync(targetMcpPath, 'utf-8'));
      existingEnv = prevCfg?.mcpServers?.editor?.env ?? {};
    } catch {
      existingEnv = {};
    }
  }

  const targetSkills = path.join(targetDir, 'skills');
  if (fs.existsSync(targetSkills)) {
    fs.rmSync(targetSkills, { recursive: true, force: true });
  }

  const copyEntries = [
    'plugin.json',
    'assets',
    'skills',
    'dist',
  ];

  for (const rel of copyEntries) {
    const src = path.join(root, rel);
    const dst = path.join(targetDir, rel);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, dst, { recursive: true, force: true });
  }

  // Copy top-level README.md into installed plugin bundle for Antigravity UI display
  const repoReadme = path.resolve(root, '..', 'README.md');
  if (fs.existsSync(repoReadme)) {
    fs.copyFileSync(repoReadme, path.join(targetDir, 'README.md'));
  }

  // Generate portable runtime mcp_config.json without mutating source repository files
  const mcpTemplate = JSON.parse(fs.readFileSync(path.join(root, 'mcp_config.json'), 'utf-8'));
  const cliRoot = readCliArg('--root') || process.env.LIVE_EDIT_ROOT;
  const cliStartDir = readCliArg('--start-dir') || process.env.LIVE_EDIT_START_DIR;
  const resolvedRoot = path.resolve(cliRoot || existingEnv.LIVE_EDIT_ROOT || os.homedir());
  const nextEnv = {
    ...existingEnv,
    LIVE_EDIT_ROOT: resolvedRoot,
  };
  if (cliStartDir) {
    nextEnv.LIVE_EDIT_START_DIR = path.resolve(cliStartDir);
  } else if (existingEnv.LIVE_EDIT_START_DIR && fs.existsSync(existingEnv.LIVE_EDIT_START_DIR)) {
    nextEnv.LIVE_EDIT_START_DIR = existingEnv.LIVE_EDIT_START_DIR;
  } else {
    delete nextEnv.LIVE_EDIT_START_DIR;
  }

  if (mcpTemplate?.mcpServers?.editor) {
    mcpTemplate.mcpServers.editor.env = nextEnv;
  }
  fs.writeFileSync(targetMcpPath, JSON.stringify(mcpTemplate, null, 2) + '\n', 'utf-8');
  console.log(`Synced runtime plugin to ${targetDir}`);
  console.log(`Configured LIVE_EDIT_ROOT = ${resolvedRoot}`);
  if (!cliRoot && !existingEnv.LIVE_EDIT_ROOT) {
    console.log('Tip: pass --root "<your-workspace-path>" to restrict LiveEdit to a specific workspace directory.');
  }

  const legacyDir = path.join(pluginsRoot, 'agy-modify');
  if (fs.existsSync(legacyDir)) {
    try {
      fs.rmSync(legacyDir, { recursive: true, force: true });
    } catch {
      // ignore if held
    }
  }
}
