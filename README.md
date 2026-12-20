# LiveEdit — Antigravity 本地文件预览与直改插件

**简体中文** | [English](README_EN.md)

[![CI](https://github.com/hopkill/antigravity-live-edit/actions/workflows/ci.yml/badge.svg)](https://github.com/hopkill/antigravity-live-edit/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-0.6.0-blue.svg)](#版本与文档)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](INSTALL.md)
[![Offline First](https://img.shields.io/badge/CSP-100%25%20Offline-orange.svg)](SECURITY.md)

**LiveEdit** 是一款基于 Google Antigravity 官方 **MCP Apps（`SEP-1865` + `com.google.antigravity/ui`）** 规范开发的本地离线插件，用于在 Antigravity 预览窗格中**直接预览、编辑、校验、试运行与对比**本地文档与脚本。

> **严格克制的设计边界**：
> - **仅支持 4 类文件**：Markdown（`.md` / `.markdown`）、Word（`.docx`）、Python（`.py`）、JSON（`.json`），绝不接管其他文件类型；
> - **不占用主导航栏**：仅注册辅助面板与文件查看器入口，不向 Antigravity 左上角侧边栏注入全局目录项；
> - **100% 离线与零隐私外泄**：单文件 `dist/app.html` 满足 `default-src 'none'` 严格 CSP（所有脚本、样式与 KaTeX `.woff2` 字体全部内嵌），无外链、无遥测、不上传任何文件内容。

---

## 实景界面预览

| Word（`.docx`）保排版直改 & 批量填表模式 | Python（`F5`）Conda / PyCharm 沙箱试运行 |
| :---: | :---: |
| ![Word 保排版直改与批量填表](docs/assets/demo-word-form.png) | ![Python 多环境沙箱试运行](docs/assets/demo-python-runner.png) |

| Markdown CodeMirror 6 分栏 & 离线 KaTeX 数学公式 |
| :---: |
| ![Markdown 分栏与离线 KaTeX 公式](docs/assets/demo-markdown-katex.png) |

---

## 核心特性

### 1. Markdown（`.md` / `.markdown`）
- **CodeMirror 6 离线编辑**：语法高亮、代码折叠、`Ctrl+/` 快捷注释、查找替换与分栏实时预览。
- **离线 KaTeX 数学公式**：完整内嵌 `.woff2` 字体，行内 `$...$` 与块级 `$$...$$` 离线秒级渲染。
- **双向交互与导出**：右侧预览区直接勾选任务清单复选框反写源码；本地相对路径图片自动安全渲染；大纲目录跳转；一键导出独立 HTML 或简版 `.docx`。

### 2. Word 文档（`.docx`）
- **无损 OOXML 原位保排版编辑**：直接解析并原位回写 `.docx` 内部 XML，保留原有标题样式、字体字号、颜色、对齐、页眉页脚、表格列宽与边框；支持克隆表格行（继承列宽/边框）与删除行。
- **高保真多页排版引擎**：支持中英文 ASCII/CJK 分离字体渲染、`word/fontTable.xml` `altName` 替代映射、`<w:docGrid>` 网格行高、`<w:pBdr>` 段落边框、分节页眉页脚与动态 `PAGE` 页码、表格负缩进/竖排文字/跨页拆表、浮动图片定位及 OMML 公式 KaTeX 渲染。
- **📋 批量模板占位符填表模式**：自动扫描 `{{placeholder}}` / `${var}` / `【请填写...】`、封面下划线填空（如 `撰写人员：____`，回填时保留下划线 `<w:u>` 格式）与表格键值项，支持右侧结构化表单一键批量回填、JSON 方案导入导出及单步 `Ctrl+Z` 整体撤销。
- **「Word 对照」与 100% 像素级「Word 真机」预览**（Windows + 本机 Microsoft Word）：按 `Ctrl+Shift+P` 调用本机 Word COM 静默渲染临时副本，不锁定原文件并启用内容哈希缓存。

### 3. Python（`.py`）
- **CodeMirror 6 编辑与零执行语法快检**：基于本机 Python `ast.parse` 零执行检查语法错误，支持 `class` / `def` 符号大纲一键跳转。
- **🐍 轻量安全沙箱试运行（`F5`）与跨电脑零配置环境发现**：
  - 按 5 级优先级自动扫描本机解释器：**`LIVE_EDIT_PYTHON` 环境变量 → 项目 `.venv` / `venv` / `.conda` → JetBrains PyCharm `jdk.table.xml` → Conda `~/.conda/environments.txt` 与常见根目录 → 系统 `py -0p` / `PATH`**；
  - 自动排除 Windows Store 假占位程序（`WindowsApps\python.exe`），自动将 PyCharm 记录的 `pythonw.exe` 切换为同级 `python.exe`，运行 Conda 时自动注入 `Library\bin` DLL 搜索路径；
  - 内置 1–30s 超时进程树强杀、64 KB 输出限流、`stdin` 测试输入、`MPLBACKEND=Agg` 防 GUI 弹窗、报错行一键定位与「✨ AI 修报错」。

### 4. JSON（`.json`）
- **实时语法校验与格式化**：一键「格式化 / 压缩 / 键排序」。
- **交互式树形编辑视图**：可折叠展开节点，双击叶子节点直接修改值并同步回源码。

### 5. 跨文件版本 Diff、自动备份与 AI 联动
- **⇄ 跨文件与历史备份对比**：支持与工作区任意同类文件、本地文件选择器或历史自动备份进行并排 / 统一 Diff（文本与 `.docx` 均支持 LCS 对齐对比）。
- **保存前自动快照备份**：每次保存自动生成时间戳快照（每文件最多保留 20 份），支持随时对比或一键回滚。
- **AI 深度联动**：任意代码选区或 Word 段落支持「✨ AI 改写」发送给 Antigravity 助手；外部或 AI 修改文件时顶部实时弹出重载提示条。

---

## 快速安装

> 详细跨平台安装、权限配置、升级与排错步骤请参阅 **[安装指南 (INSTALL.md)](INSTALL.md)**。

### 方式一：GitHub Release 免编译一键安装（推荐普通用户）

1. 前往 [**Releases 页面**](https://github.com/hopkill/antigravity-live-edit/releases) 下载最新版 `live-edit-v0.6.0-plugin.zip` 并解压；
2. 进入解压后的 `live-edit` 目录运行一键安装脚本（将路径替换为你的工作区根目录）：

```powershell
# Windows (PowerShell)
.\install.ps1 -Root "D:\YourWorkspace"
```

```bash
# macOS / Linux
./install.sh --root "$HOME/Workspace"
```

### 方式二：源码克隆构建安装（推荐开发者）

### 前置条件
- **Node.js `>= 20.0.0`**（含 `npm`）
- **Google Antigravity** 桌面端或 CLI
- （可选）本地 Python / Conda / PyCharm 环境（用于 `.py` 语法快检与沙箱试运行）
- （可选）Windows + Microsoft Word（用于「Word 真机 / Word 对照」像素级渲染）

### 安装命令

**Windows（PowerShell）：**

```powershell
git clone https://github.com/hopkill/antigravity-live-edit.git
cd antigravity-live-edit\live-edit
npm.cmd install
# 将 <你的工作区绝对路径> 替换为允许 LiveEdit 读写的根目录（例如 D:\Workspace）
npm.cmd run install:plugin -- --root "<你的工作区绝对路径>"
```

**macOS / Linux：**

```bash
git clone https://github.com/hopkill/antigravity-live-edit.git
cd antigravity-live-edit/live-edit
npm install
# 将 <your-workspace-path> 替换为允许 LiveEdit 读写的根目录（例如 ~/Workspace）
npm run install:plugin -- --root "<your-workspace-path>"
```

安装完成后，在 Antigravity 左侧栏打开 **插件 (`Plugins`) → 已安装 (`Installed`)** 找到 **`LiveEdit`** 并启用（首次安装如未立即显示，刷新界面或重启一次 Antigravity 即可）。

---

## 换电脑零配置迁移（Python 解释器自动发现）

将本仓库克隆到任意新电脑后，直接运行上述安装命令即可，**无需手动改写任何代码中的编译器路径**：

1. 插件运行时按顺序自动探测：`LIVE_EDIT_PYTHON` → 当前项目 `.venv`/`venv` → PyCharm / IntelliJ / DataSpell 配置 → Conda 注册表（`~/.conda/environments.txt` 与常规安装根）→ 系统 `py -0p` / `PATH`；
2. 若你的自定义 Python 安装在非常规目录且未注册到系统/Conda/PyCharm，可随时在工具栏点击 **「⚙ 自定义路径」** 临时指定，或通过环境变量 `LIVE_EDIT_PYTHON` 固定默认解释器。

---

## 常用快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `Ctrl + S` / `Cmd + S` | 保存当前文件（保存前自动备份） |
| `Ctrl + Z` / `Ctrl + Y` | 撤销 / 重做（含 Word 批量填表一键整体撤销） |
| `Ctrl + F` | 查找 / 替换 |
| `Ctrl + /` | 代码编辑器注释 / 取消注释 |
| `F5` | Python 文件沙箱试运行 |
| `Ctrl + Shift + P` | Word 文档切换「Word 对照 / Word 真机」视图 |
| `Ctrl + Shift + D` | 打开跨文件 / 历史备份 Diff 对比 |

---

## 仓库目录结构

```text
.
├── README.md                 # 项目总览
├── INSTALL.md                # 详细安装、配置、升级与排错指南
├── SECURITY.md               # 安全边界、隐私承诺与合规说明
├── CHANGELOG.md              # 版本更新日志
├── CONTRIBUTING.md           # 本地开发与贡献指南
├── THIRD_PARTY_NOTICES.md    # 第三方开源依赖许可声明
├── LICENSE                   # MIT 开源许可证
├── live-edit/                # LiveEdit 插件源码与构建工程
│   ├── plugin.json           # Antigravity 插件清单
│   ├── mcp_config.json       # MCP Server 默认模板（零硬编码本机路径）
│   ├── package.json          # 依赖与构建脚本
│   ├── assets/logo.svg       # 插件图标
│   ├── skills/live-edit/     # Antigravity Skill 触发边界说明
│   ├── scripts/build.mjs     # 单文件离线构建 & 一键同步安装脚本
│   ├── src/                  # TypeScript 服务端与浏览器 UI 源码
│   └── test/smoke-test.mjs   # 端到端 MCP 协议与安全边界冒烟测试
└── test-samples/             # 开箱即用的 4 类格式测试示例文件
```

---

## 版本与文档

- 安装与排错：[INSTALL.md](INSTALL.md)
- 安全与合规模型：[SECURITY.md](SECURITY.md)
- 变更记录：[CHANGELOG.md](CHANGELOG.md)
- 开发与贡献：[CONTRIBUTING.md](CONTRIBUTING.md)
- 第三方许可：[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- 开源协议：[MIT License](LICENSE)
