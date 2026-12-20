# Security & Privacy Policy

## 1. 安全与合规设计原则

**LiveEdit** 严格遵循 Google Antigravity 官方 MCP Apps（`SEP-1865` + `com.google.antigravity/ui`）规范与最小权限原则：

1. **严格 4 格式扩展名白名单**  
   服务端与前端均强制限定仅允许处理 `.md`、`.markdown`、`.docx`、`.py`、`.json` 文件（含本地 Markdown 引用图片读取白名单），其他文件类型均被拒绝访问。
2. **工作区路径沙箱与符号链接逃逸防护**  
   所有磁盘读写均经过 `resolveSafePath()` 校验：先标准化相对路径并校验是否位于 `LIVE_EDIT_ROOT` 内，再通过 `fs.realpathSync()` 解析符号链接真实目标，阻止 `../` 目录穿越与符号链接越界读取。
3. **100% 离线单文件 UI（`default-src 'none'` CSP）**  
   构建脚本将全部前端 JavaScript、CSS 与 KaTeX `.woff2` 字体内嵌至单个 `dist/app.html`，不包含任何 `<script src=...>`、`<link rel="stylesheet">` 或远程字体/CDN URL。插件运行期间**零网络外联、零遥测、零数据上报**。
4. **Python 试运行轻量安全保护**  
   - **严格可执行文件白名单**：`app_run_python` 仅允许调用文件名匹配标准 `python` / `python3` 的真实解释器，拒绝任意系统命令（如 `cmd.exe`、`/bin/sh`）及 Windows Store 假占位程序（`WindowsApps\python.exe`）；
   - **临时脚本隔离**：试运行代码写入系统临时目录后执行，结束后自动清理临时文件；
   - **资源防失控**：强制限定超时范围 `1–30s`（超时自动终止整棵子进程树）、单通道输出截断上限 `64 KB`，并默认注入 `MPLBACKEND=Agg` 防止阻塞弹窗。
   > ⚠️ **重要提示**：Python 试运行使用用户本机已安装的 Python 解释器在本地进程中运行代码，**并非操作系统级容器/虚拟机隔离**。请仅对受信任的代码执行试运行（`F5`），不要运行来源不明的脚本。
5. **不修改宿主受保护状态**  
   插件安装与运行过程中绝不修改 `~/.gemini/config/config.json`、不绕过 Antigravity 权限策略或认证机制，所有工具调用与启用控制完全交由 Antigravity 宿主管理。

---

## 2. 漏洞反馈

如果你发现了安全隐患（例如路径穿越绕过、命令注入或 CSP 违规），请勿在公开 Issue 中直接披露可利用细节，建议通过仓库的 **GitHub Security Advisories（Private vulnerability reporting）** 或私信仓库维护者反馈，包含：

- 问题复现步骤与影响范围；
- 操作系统、Node.js 版本与 LiveEdit 版本号；
- 建议修复方案（如有）。
