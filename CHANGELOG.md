# Changelog

所有对 **LiveEdit** 的重要变更均记录在本文件中。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [0.6.0] - 2026-12-20

### Added
- **跨电脑零配置 Python 解释器自动发现**：按 `LIVE_EDIT_PYTHON` → 项目 `.venv`/`venv`/`.conda` → JetBrains PyCharm `jdk.table.xml` → Conda `~/.conda/environments.txt`/常见根目录 → 系统 `py -0p`/`PATH` 五级自动扫描，支持手动自定义路径。
- **Python 轻量安全沙箱试运行（`F5`）**：支持可调 `1–30s` 超时进程树强杀、64 KB 输出限流、`stdin` 输入、Conda `Library\bin` 自动注入、`MPLBACKEND=Agg` 无弹窗、报错行一键定位及「✨ AI 修报错」。
- **Word 批量模板占位符填表模式（`📋 填表`）**：自动识别 `{{placeholder}}` / `${var}` / `【请填写...】`、封面下划线填空（保留 `<w:u>` 下划线格式）及表格键值项，支持 JSON 方案导入导出与单步 `Ctrl+Z` 整体撤销。
- **跨文件与历史备份版本 Diff（`⇄ 跨文件对比`）**：支持与工作区同类文件、本地文件或历史自动快照进行并排 / 统一对比（含 `.docx` 段落/表格 LCS 精准对齐 Diff）。
- **开源工程化与可移植安装**：源码 `mcp_config.json` 去除硬编码本机路径；`scripts/build.mjs --install` 新增 `--root` / `--start-dir` 参数并自动保留已有运行配置；完善跨平台冒烟测试与全套开源文档。

## [0.5.0] - 2026-12-19

### Added
- **高保真 Word（`.docx`）排版引擎重构**：ASCII/CJK 分离字体渲染修复 Windows Chromium 宋体回退偏差、`word/fontTable.xml` `altName` 替代映射、`w:default="1"` 默认样式继承、`<w:docGrid>` 网格行高、`<w:pBdr>` 段落边框、负缩进与表格样式继承、竖排单元格、跨页表格行自动拆分、分节页眉页脚与动态 `PAGE`/`NUMPAGES` 页码、浮动 `<wp:anchor>` 图片及 `<a:lum>` 亮度无灰底渲染。
- **「Word 对照」双栏模式 & 像素级「Word 真机」预览（`Ctrl+Shift+P`）**：通过 Windows 本机 Microsoft Word COM 静默渲染临时副本并启用内容哈希缓存。

## [0.4.0] - 2026-12-19

### Added
- 编辑器常用快捷键增强（`Ctrl+S` / `Ctrl+Z` / `Ctrl+Y` / `Ctrl+F` / `Ctrl+/`）与视觉微交互特效开关（顶栏流光条、保存星光微粒动效、Toast 反馈）。
- 自动防抖保存开关与外部/AI 修改实时检测重载条。

## [0.3.0] - 2026-12-19

### Added
- 接入 **CodeMirror 6** 离线语法高亮编辑（`.py` / `.json` / `.md`）。
- 集成 **离线 KaTeX**（内嵌 `.woff2` 字体）数学公式渲染与 Markdown 复选框预览区双向勾选反写。
- 新增 Python 纯 AST 零执行语法快检与符号大纲、JSON 键排序与交互式树形编辑视图、Markdown 一键导出 HTML / 简版 `.docx`、Word 页眉页脚编辑与表格行样式克隆。

## [0.2.0] - 2026-12-19

### Changed
- 正式更名为 **LiveEdit**（插件 ID `live-edit`）。
- 移除 `global` 左上角侧边栏全局入口，严格限定仅在 `.md` / `.markdown` / `.docx` / `.py` / `.json` 文件上触发。

## [0.1.0] - 2026-12-19

### Added
- 初始版本：基于 Google Antigravity MCP Apps（`SEP-1865` + `com.google.antigravity/ui`）实现本地文件预览、直接修改与保存前自动备份回滚。
