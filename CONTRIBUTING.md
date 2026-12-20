# Contributing to LiveEdit

欢迎为 **LiveEdit** 贡献代码、文档或问题反馈！

---

## 本地开发流程

1. 克隆仓库并安装依赖：
   ```bash
   cd agy-modify
   npm install
   ```
2. 类型检查、离线单文件打包与自动化冒烟测试：
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```
3. 同步到本地 Antigravity 插件目录进行联调：
   ```bash
   npm run install:plugin -- --root "<你的本地测试工作区路径>"
   ```

> Windows PowerShell 环境下请将 `npm` 替换为 `npm.cmd`。

---

## 架构约束（提交 PR 前请务必遵守）

- **严格 4 格式范围**：不擅自扩大文件白名单（仅 `.md`、`.markdown`、`.docx`、`.py`、`.json`）。
- **无全局侧边栏侵入**：不添加 `global` 入口点，不设置 `open_editor` 为 `eager`。
- **严格离线 CSP**：严禁在 `src/ui/index.html`、`styles.css` 或 `app.ts` 中引入任何外部 CDN 脚本、样式或字体链接；`dist/app.html` 必须保持 `< 9.5 MiB`。
- **零隐私硬编码**：切勿将个人磁盘绝对路径（如 `C:\Users\...`、`D:\...`）、个人姓名/学号、API Key 或真实私人文档提交到仓库或 `mcp_config.json` 中。

---

## 代码提交前检查清单

- [ ] `npm run typecheck` 通过且 0 报错
- [ ] `npm run build` 成功生成离线单文件 `dist/app.html` 与 `dist/server.mjs`
- [ ] `npm test` 全部通过
- [ ] `git diff` 中无任何本机绝对路径、用户名、Token 或临时备份文件
