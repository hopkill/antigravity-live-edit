# LiveEdit 安装与配置指南

本文档提供 **LiveEdit** 在 Windows、macOS 与 Linux 上的完整安装、工作区配置、更新与卸载步骤。

---

## 1. 环境准备

| 依赖项 | 最低要求 | 说明 |
| :--- | :--- | :--- |
| **Node.js** | `>= 20.0.0` | 用于构建插件与运行 MCP Server（包含 `npm`） |
| **Google Antigravity** | 桌面端或 CLI（支持 MCP Apps） | 插件宿主环境 |
| **Python 3**（可选） | `>= 3.8` | 启用 `.py` AST 语法快检与沙箱试运行 |
| **Microsoft Word**（可选） | Windows 桌面版 | 启用 `.docx` 像素级「Word 真机 / Word 对照」渲染 |

检查 Node.js 版本：

```bash
node -v
```

---

## 2. 安装方式（任选其一）

### 方式 A：下载 GitHub Release 预编译包（无需编译，30 秒装好）

1. 从 [**Releases 页面**](https://github.com/hopkill/antigravity-live-edit/releases) 下载 `live-edit-v0.6.0-plugin.zip`（可配合同页的 `SHA256SUMS.txt` 校验完整性）并解压；
2. 运行内置跨平台安装脚本（将工作区路径替换为允许 LiveEdit 读写的根目录）：

```powershell
# Windows (PowerShell)
cd live-edit
.\install.ps1 -Root "D:\Workspace"
```

```bash
# macOS / Linux
cd live-edit
./install.sh --root "$HOME/Workspace"
```

---

### 方式 B：克隆源码并本地构建安装

### Windows（PowerShell）

> Windows PowerShell 默认执行策略可能拦截 `npm.ps1`，建议直接使用 `npm.cmd`。

```powershell
# 1. 克隆仓库
git clone https://github.com/hopkill/antigravity-live-edit.git
cd antigravity-live-edit\live-edit

# 2. 安装依赖
npm.cmd install

# 3. 构建并同步安装到 %USERPROFILE%\.gemini\config\plugins\live-edit
# 强烈建议通过 --root 指定你允许 LiveEdit 读写的工作区根目录（例如 D:\Workspace）
npm.cmd run install:plugin -- --root "D:\Workspace"
```

### macOS / Linux

```bash
# 1. 克隆仓库
git clone https://github.com/hopkill/antigravity-live-edit.git
cd antigravity-live-edit/live-edit

# 2. 安装依赖
npm install

# 3. 构建并同步安装到 ~/.gemini/config/plugins/live-edit
npm run install:plugin -- --root "$HOME/Workspace"
```

### 安装脚本参数说明

`scripts/build.mjs --install` 会将编译产物与清单复制到 Antigravity 全局插件目录（`~/.gemini/config/plugins/live-edit`），并生成该机器专属的 `mcp_config.json`，**不会修改 Git 源码仓库中的任何文件**。

| 参数 / 环境变量 | 作用 | 默认行为 |
| :--- | :--- | :--- |
| `--root <path>` / `LIVE_EDIT_ROOT` | 限定 LiveEdit 可读写文件的安全根目录 | 首次安装未传参时默认使用当前用户主目录；后续重装自动保留已配置的 `LIVE_EDIT_ROOT` |
| `--start-dir <path>` / `LIVE_EDIT_START_DIR` | 侧边栏打开工作台时的默认起始目录 | 默认使用 `LIVE_EDIT_ROOT` |
| `LIVE_EDIT_PYTHON` | 可选：固定最高优先级的默认 Python 解释器路径 | 未设置时按 5 级策略自动发现本机解释器 |

---

## 3. 在 Antigravity 中启用插件

1. 打开 Antigravity 左侧栏的 **插件 (`Plugins`)** 或 **自定义 (`Customizations`)** 管理页面；
2. 在 **已安装 (`Installed`)** 列表中找到 **`LiveEdit`**；
3. 如果显示为关闭状态，点击开关将其启用；
4. 若刚刚首次安装且界面尚未刷出 `LiveEdit`，请刷新界面或重启一次 Antigravity 桌面端。

> **为什么没有出现在左上角导航栏？**  
> 这是刻意设计：LiveEdit 不会向左上角主导航注入全局入口，只在你点击打开 `.md`、`.markdown`、`.docx`、`.py`、`.json` 文件，或从右侧 **辅助面板 (`Side Panel`)** 打开工作台时按需加载。

---

## 4. 运行自检测试（推荐）

在 `live-edit` 目录下运行内置自动化测试，验证 MCP 协议握手、CSP 安全策略、4 格式白名单、Python 沙箱与 `.docx` 保排版往返读写：

```powershell
# Windows PowerShell
npm.cmd run typecheck
npm.cmd test
```

```bash
# macOS / Linux
npm run typecheck
npm test
```

看到 `ALL LIVE-EDIT v0.6.0 TESTS PASSED!` 即表示本地环境完全就绪。

---

## 5. 自定义修改工作区范围

如果你后续需要更换允许编辑的目录，有两种方式（任选其一）：

1. **推荐（重新执行安装命令覆盖参数）**：
   ```powershell
   npm.cmd run install:plugin -- --root "E:\MyProjects"
   ```
2. **手动编辑运行期配置**：打开 `~/.gemini/config/plugins/live-edit/mcp_config.json`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\live-edit\mcp_config.json`），修改 `mcpServers.editor.env.LIVE_EDIT_ROOT` 后重启插件即可。

---

## 6. 升级与卸载

### 升级到最新版本

```bash
git pull
cd live-edit
npm install
npm run install:plugin
```

> 升级时会自动保留你之前配置好的 `LIVE_EDIT_ROOT` 路径。若升级包含新增 MCP 后端工具，请在 Antigravity 中关闭再重新开启 `LiveEdit` 插件（或重启 Antigravity）使后端进程重新加载。

### 彻底卸载

1. 在 Antigravity **插件 (`Plugins`) → 已安装 (`Installed`) → `LiveEdit`** 页面点击卸载或禁用；
2. 若需手动清理残留运行文件，删除以下目录即可：
   - Windows：`%USERPROFILE%\.gemini\config\plugins\live-edit`
   - macOS / Linux：`~/.gemini/config/plugins/live-edit`
3. （可选）清理工作区下的历史备份文件夹 `<LIVE_EDIT_ROOT>/.live-edit-backups`。

---

## 7. 常见问题排查（FAQ）

- **Q：打开文件提示「路径越界：仅允许访问工作区目录内的文件」？**  
  A：目标文件不在 `LIVE_EDIT_ROOT` 目录内。请运行 `npm run install:plugin -- --root "<包含该文件的上级目录>"` 更新白名单根目录并重启插件。
- **Q：保存 Word（`.docx`）时提示 `EBUSY` / `EPERM`？**  
  A：文件正被 Microsoft Word 或 WPS 以独占方式打开。请先关闭外部 Word 窗口再保存（LiveEdit 内置的「Word 对照」使用临时副本，不会锁定原文件）。
- **Q：Python 解释器下拉框里没有显示我的 Conda / 虚拟环境？**  
  A：点击「🔄 刷新环境」；若该环境位于非常规路径且未记录在 `~/.conda/environments.txt` 或 PyCharm 中，点击「⚙ 自定义路径」直接指定对应 `python.exe` / `python3` 即可。
- **Q：Windows PowerShell 提示 `无法加载文件 npm.ps1`？**  
  A：使用 `npm.cmd` 代替 `npm`（例如 `npm.cmd install`、`npm.cmd run install:plugin`）。
