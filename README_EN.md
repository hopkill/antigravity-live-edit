# LiveEdit — Offline Live Preview & Direct Editor for Google Antigravity

[简体中文](README.md) | **English**

[![CI](https://github.com/hopkill/antigravity-live-edit/actions/workflows/ci.yml/badge.svg)](https://github.com/hopkill/antigravity-live-edit/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-0.6.0-blue.svg)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](INSTALL.md)
[![Offline First](https://img.shields.io/badge/CSP-100%25%20Offline-orange.svg)](SECURITY.md)

**LiveEdit** is a 100% offline local plugin built on the official **Google Antigravity MCP Apps (`SEP-1865` + `com.google.antigravity/ui`)** specification. It lets you **preview, directly edit, validate, test-run, and diff** local documents and scripts right inside the Antigravity preview pane — without switching back and forth to external editors.

> **Strictly Scoped & Privacy-First by Design**:
> - **4 File Types Only**: Markdown (`.md`, `.markdown`), Word (`.docx`), Python (`.py`), and JSON (`.json`). Never intercepts any other file format.
> - **Zero Sidebar Clutter**: Registers only the file viewer and auxiliary workbench pane — never injects an extra top-level navigation item into Antigravity's left sidebar.
> - **100% Offline Single-File UI**: Bundles all JavaScript, CSS, CodeMirror 6, and KaTeX `.woff2` math fonts into one offline `dist/app.html` compliant with strict `default-src 'none'` CSP. Zero external requests, zero telemetry, zero uploads.

---

## Visual Preview

| Word (`.docx`) Lossless OOXML Editing & Batch Form-Fill | Python (`F5`) Conda / PyCharm Sandbox Runner |
| :---: | :---: |
| ![Word OOXML Editing and Batch Form-Fill](docs/assets/demo-word-form.png) | ![Python Sandbox Runner](docs/assets/demo-python-runner.png) |

| Markdown CodeMirror 6 Split Editor & Offline KaTeX Math |
| :---: |
| ![Markdown Split Preview with Offline KaTeX](docs/assets/demo-markdown-katex.png) |

---

## Key Features

### 1. Word Documents (`.docx`)
- **Lossless In-Place OOXML Editing**: Edits text, headers/footers, and table cells directly inside `.docx` XML while preserving original fonts, colors, headings, borders, and column widths; supports style-preserving table row cloning & deletion.
- **High-Fidelity Multi-Page Layout Engine**: Splits ASCII vs. CJK font runs (avoiding Windows DirectWrite SimSun fallback glitches), resolves `word/fontTable.xml` `altName` fallbacks, `<w:docGrid>` line pitch, `<w:pBdr>` borders, section-aware headers/footers with dynamic `PAGE` numbers, multi-page table splitting, floating `<wp:anchor>` images, and OMML equations via offline KaTeX.
- **Batch Template Form-Fill Mode (`📋 填表`)**: Automatically detects `{{placeholder}}` / `${var}` / `【请填写...】`, underlined blanks (preserving `<w:u>` formatting), and table key-value fields. Fill everything from a structured side drawer with JSON profile import/export and single-step `Ctrl+Z` undo.
- **Side-by-Side Native Word Preview** (Windows + Microsoft Word): Press `Ctrl+Shift+P` to render a temporary copy via local Word COM (content-hash cached, never locks your original file).

### 2. Python (`.py`)
- **CodeMirror 6 Editor + Zero-Execution AST Syntax Check**: Live syntax highlighting, folding, `Ctrl+/` comments, `class`/`def` symbol outline, and instant `ast.parse` syntax validation.
- **Lightweight Local Sandbox Trial-Run (`F5`) & Zero-Config Portable Discovery**:
  - Auto-discovers interpreters across machines in 5 priority tiers: **`LIVE_EDIT_PYTHON` → project `.venv`/`venv`/`.conda` → JetBrains PyCharm `jdk.table.xml` → Conda `~/.conda/environments.txt` & common roots → system `py -0p` / `PATH`**;
  - Automatically filters Windows Store stubs (`WindowsApps\python.exe`), swaps PyCharm `pythonw.exe` to console `python.exe`, and injects Conda `Library\bin` DLL paths;
  - Enforces configurable `1–30s` process-tree timeout termination, `64 KB` output caps, `stdin` test input, `MPLBACKEND=Agg` headless plotting, one-click traceback line jump, and **"AI Fix Error"**.

### 3. Markdown (`.md`, `.markdown`)
- CodeMirror 6 split editor with offline **KaTeX** math (`.woff2` fonts base64-inlined), interactive checkbox sync back to source, safe local relative image rendering, outline navigation, and one-click export to standalone HTML or `.docx`.

### 4. JSON (`.json`)
- Real-time validation, one-click **Format / Minify / Sort Keys**, and a collapsible **Interactive Tree Editor** (double-click any leaf value to edit).

### 5. Cross-File Diff, Auto Backups & AI Rewrite
- **Cross-File & Backup Version Diff (`Ctrl+Shift+D`)**: Side-by-side or unified diff against any workspace sibling file, local file picker, or automatic timestamped backup snapshot (both text files and `.docx` LCS paragraph/table diff).
- **Auto Snapshot Backups**: Automatically snapshots files before saving (up to 20 revisions per file) with one-click restore.
- **Antigravity AI Integration**: Send any selected code block or Word paragraph directly to Antigravity for targeted rewrite, with live reload banners when external tools or AI update the file on disk.

---

## Quick Installation

### Option 1: Prebuilt Release Archive (Fastest — No Build Required)

1. Download `live-edit-v0.6.0-plugin.zip` from the [**GitHub Releases**](https://github.com/hopkill/antigravity-live-edit/releases) page and extract it.
2. Run the included installer and point `--root` / `-Root` to the workspace directory you allow LiveEdit to access:

**Windows (PowerShell):**
```powershell
cd live-edit
.\install.ps1 -Root "D:\YourWorkspace"
```

**macOS / Linux:**
```bash
cd live-edit
./install.sh --root "$HOME/Workspace"
```

### Option 2: Build & Install from Source

Requires **Node.js `>= 20.0.0`**.

**Windows (PowerShell):**
```powershell
git clone https://github.com/hopkill/antigravity-live-edit.git
cd antigravity-live-edit\live-edit
npm.cmd install
npm.cmd run install:plugin -- --root "D:\YourWorkspace"
```

**macOS / Linux:**
```bash
git clone https://github.com/hopkill/antigravity-live-edit.git
cd antigravity-live-edit/live-edit
npm install
npm run install:plugin -- --root "$HOME/Workspace"
```

3. Open Antigravity → **Plugins (`插件`) → Installed (`已安装`)** → enable **`LiveEdit`** (restart Antigravity once if it was just installed).

> For full cross-platform setup, workspace boundary tuning, upgrades, and troubleshooting, see **[INSTALL.md](INSTALL.md)**.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + S` / `Cmd + S` | Save current file (with automatic pre-save backup) |
| `Ctrl + Z` / `Ctrl + Y` | Undo / Redo (including atomic undo for Word batch form-fill) |
| `Ctrl + F` | Find & Replace |
| `Ctrl + /` | Toggle code comment |
| `F5` | Run current Python script in local sandbox |
| `Ctrl + Shift + P` | Toggle native Word preview / side-by-side comparison |
| `Ctrl + Shift + D` | Open Cross-File / Backup Diff modal |

---

## Security & Documentation

- **Installation & FAQ**: [INSTALL.md](INSTALL.md)
- **Security & Privacy Model**: [SECURITY.md](SECURITY.md)
- **Changelog**: [CHANGELOG.md](CHANGELOG.md)
- **Contributing**: [CONTRIBUTING.md](CONTRIBUTING.md)
- **Third-Party Notices**: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- **License**: [MIT License](LICENSE)
