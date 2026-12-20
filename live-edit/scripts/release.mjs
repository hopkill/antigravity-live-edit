import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pkgRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(pkgRoot, '..');
const releaseDir = path.join(pkgRoot, 'release');

const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf-8'));
const pluginManifest = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'plugin.json'), 'utf-8'));
if (pkg.version !== pluginManifest.version) {
  throw new Error(`Version mismatch: package.json (${pkg.version}) != plugin.json (${pluginManifest.version})`);
}

const version = pkg.version;
const zipName = `live-edit-v${version}-plugin.zip`;
const zipPath = path.join(releaseDir, zipName);
const checksumPath = path.join(releaseDir, 'SHA256SUMS.txt');

// 1. Ensure fresh dist/ build unless --skip-build is passed
if (!process.argv.includes('--skip-build')) {
  console.log('[release] Running fresh build...');
  execFileSync(process.execPath, [path.join(pkgRoot, 'scripts', 'build.mjs')], {
    cwd: pkgRoot,
    stdio: 'inherit',
  });
}

for (const reqFile of ['dist/app.html', 'dist/server.mjs', 'plugin.json', 'mcp_config.json']) {
  const fp = path.join(pkgRoot, reqFile);
  if (!fs.existsSync(fp)) {
    throw new Error(`Missing required release artifact: ${fp}`);
  }
}

// Verify source mcp_config.json has no hardcoded personal paths
const mcpRaw = fs.readFileSync(path.join(pkgRoot, 'mcp_config.json'), 'utf-8');
const mcpObj = JSON.parse(mcpRaw);
const envKeys = Object.keys(mcpObj?.mcpServers?.editor?.env ?? {});
if (envKeys.length > 0) {
  throw new Error(`Refusing to package release: live-edit/mcp_config.json contains non-empty env keys: ${envKeys.join(', ')}`);
}

// 2. Generate zero-dependency prebuilt installers (Windows PowerShell + macOS/Linux bash)
const installPs1 = `param(
  [string]$Root = "",
  [string]$StartDir = ""
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$targetDir = Join-Path $env:USERPROFILE ".gemini\\config\\plugins\\live-edit"
New-Item -ItemType Directory -Force -Path $targetDir | Out-Null

# Preserve existing LIVE_EDIT_ROOT when upgrading without explicit -Root
$targetMcp = Join-Path $targetDir "mcp_config.json"
$prevRoot = ""
$prevStart = ""
if (Test-Path $targetMcp) {
  try {
    $prev = Get-Content -Raw -Encoding UTF8 $targetMcp | ConvertFrom-Json
    if ($prev.mcpServers.editor.env.LIVE_EDIT_ROOT) { $prevRoot = [string]$prev.mcpServers.editor.env.LIVE_EDIT_ROOT }
    if ($prev.mcpServers.editor.env.LIVE_EDIT_START_DIR) { $prevStart = [string]$prev.mcpServers.editor.env.LIVE_EDIT_START_DIR }
  } catch {}
}

$resolvedRoot = if ($Root) { (Resolve-Path -LiteralPath $Root).Path } elseif ($prevRoot) { $prevRoot } else { $env:USERPROFILE }
$resolvedStart = if ($StartDir) { (Resolve-Path -LiteralPath $StartDir).Path } elseif ($prevStart -and (Test-Path $prevStart)) { $prevStart } else { "" }

foreach ($entry in @("plugin.json", "README.md", "README_EN.md", "LICENSE", "THIRD_PARTY_NOTICES.md", "assets", "skills", "dist")) {
  $src = Join-Path $scriptDir $entry
  if (-not (Test-Path $src)) { continue }
  $dst = Join-Path $targetDir $entry
  if (Test-Path $dst) { Remove-Item -LiteralPath $dst -Recurse -Force }
  Copy-Item -LiteralPath $src -Destination $dst -Recurse -Force
}

$cfg = Get-Content -Raw -Encoding UTF8 (Join-Path $scriptDir "mcp_config.json") | ConvertFrom-Json
$envMap = @{ LIVE_EDIT_ROOT = $resolvedRoot }
if ($resolvedStart) { $envMap["LIVE_EDIT_START_DIR"] = $resolvedStart }
$cfg.mcpServers.editor.env = $envMap
$jsonOut = $cfg | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText($targetMcp, $jsonOut + "\`n", (New-Object System.Text.UTF8Encoding($false)))

Write-Host "Installed LiveEdit v${version} to $targetDir" -ForegroundColor Green
Write-Host "LIVE_EDIT_ROOT = $resolvedRoot"
if (-not $Root -and -not $prevRoot) {
  Write-Host 'Tip: re-run ".\\install.ps1 -Root D:\\YourWorkspace" to scope LiveEdit to a specific folder.' -ForegroundColor Yellow
}
Write-Host "Next: open Antigravity -> Plugins -> Installed -> enable LiveEdit (restart app if newly added)."
`;

const installSh = `#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR=""
START_DIR=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --root) ROOT_DIR="$2"; shift 2 ;;
    --start-dir) START_DIR="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="$HOME/.gemini/config/plugins/live-edit"
mkdir -p "$TARGET_DIR"

for entry in plugin.json README.md README_EN.md LICENSE THIRD_PARTY_NOTICES.md assets skills dist; do
  if [[ -e "$SCRIPT_DIR/$entry" ]]; then
    rm -rf "$TARGET_DIR/$entry"
    cp -R "$SCRIPT_DIR/$entry" "$TARGET_DIR/$entry"
  fi
done

node - "$SCRIPT_DIR/mcp_config.json" "$TARGET_DIR/mcp_config.json" "$ROOT_DIR" "$START_DIR" <<'NODE'
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const [tplPath, dstPath, cliRoot, cliStart] = process.argv.slice(2);
let prevEnv = {};
if (fs.existsSync(dstPath)) {
  try { prevEnv = JSON.parse(fs.readFileSync(dstPath, 'utf-8'))?.mcpServers?.editor?.env ?? {}; } catch {}
}
const cfg = JSON.parse(fs.readFileSync(tplPath, 'utf-8'));
const resolvedRoot = path.resolve(cliRoot || prevEnv.LIVE_EDIT_ROOT || os.homedir());
const env = { LIVE_EDIT_ROOT: resolvedRoot };
if (cliStart) env.LIVE_EDIT_START_DIR = path.resolve(cliStart);
else if (prevEnv.LIVE_EDIT_START_DIR && fs.existsSync(prevEnv.LIVE_EDIT_START_DIR)) env.LIVE_EDIT_START_DIR = prevEnv.LIVE_EDIT_START_DIR;
cfg.mcpServers.editor.env = env;
fs.writeFileSync(dstPath, JSON.stringify(cfg, null, 2) + '\\n', 'utf-8');
console.log('Configured LIVE_EDIT_ROOT =', resolvedRoot);
NODE

echo "Installed LiveEdit v${version} to $TARGET_DIR"
echo "Next: open Antigravity -> Plugins -> Installed -> enable LiveEdit."
`;

// 3. Assemble clean portable ZIP archive using JSZip (cross-platform, zero external zip dependency)
fs.mkdirSync(releaseDir, { recursive: true });
const zip = new JSZip();
const prefix = 'live-edit';

function addFile(srcPath, zipRelPath, unixPermissions) {
  if (!fs.existsSync(srcPath)) return;
  const buf = fs.readFileSync(srcPath);
  zip.file(`${prefix}/${zipRelPath}`, buf, unixPermissions ? { unixPermissions } : undefined);
}

function addDir(srcDir, zipRelDir) {
  if (!fs.existsSync(srcDir)) return;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const full = path.join(srcDir, entry.name);
    const rel = `${zipRelDir}/${entry.name}`;
    if (entry.isDirectory()) addDir(full, rel);
    else addFile(full, rel);
  }
}

addFile(path.join(pkgRoot, 'plugin.json'), 'plugin.json');
addFile(path.join(pkgRoot, 'mcp_config.json'), 'mcp_config.json');
addFile(path.join(repoRoot, 'README.md'), 'README.md');
addFile(path.join(repoRoot, 'README_EN.md'), 'README_EN.md');
addFile(path.join(repoRoot, 'INSTALL.md'), 'INSTALL.md');
addFile(path.join(repoRoot, 'LICENSE'), 'LICENSE');
addFile(path.join(repoRoot, 'THIRD_PARTY_NOTICES.md'), 'THIRD_PARTY_NOTICES.md');
addDir(path.join(pkgRoot, 'assets'), 'assets');
addDir(path.join(pkgRoot, 'skills'), 'skills');
addDir(path.join(pkgRoot, 'dist'), 'dist');

zip.file(`${prefix}/install.ps1`, Buffer.from(installPs1, 'utf-8'));
zip.file(`${prefix}/install.sh`, Buffer.from(installSh, 'utf-8'), { unixPermissions: '755' });

const zipBuf = await zip.generateAsync({
  type: 'nodebuffer',
  compression: 'DEFLATE',
  compressionOptions: { level: 9 },
  platform: 'UNIX',
});
fs.writeFileSync(zipPath, zipBuf);

const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
fs.writeFileSync(checksumPath, `${sha256}  ${zipName}\n`, 'utf-8');

console.log(`[release] Created ${zipPath} (${(zipBuf.length / 1024).toFixed(1)} KB)`);
console.log(`[release] SHA256: ${sha256}`);
