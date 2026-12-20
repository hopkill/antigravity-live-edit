# LiveEdit v0.6.0 测试文档

这是一个用于在 **Antigravity 预览界面** 中直接编辑并实时预览的 Markdown 示例。

## 核心能力清单

- [x] **CodeMirror 6 离线编辑**：`.py` / `.json` / `.md` 编辑态实时高亮、折叠与 `Ctrl+/` 注释
- [x] **Word (`.docx`) 保排版进阶**：段落与表格直改、克隆增删行、页眉页脚编辑、批量模板填表与跨文件对比
- [x] **Python 沙箱试运行 (`F5`)**：自动发现本地 `.venv` / PyCharm / Conda / 系统解释器，支持 `stdin` 与报错定位
- [ ] **勾选试试我**：在右侧预览区直接点这个复选框，左侧源码会自动同步变成 `[x]`！

## 离线 KaTeX 数学公式示例

香农信道容量公式（行内公式）：$C = B \log_2(1 + \mathrm{SNR})$

离散傅里叶变换（块级公式）：

$$
X[k] = \sum_{n=0}^{N-1} x[n] e^{-j \frac{2\pi}{N} k n}, \quad k = 0, 1, \dots, N-1
$$

## 实验参数对照表

| 模块 | 输入格式 | 核心增强 |
| :--- | :--- | :--- |
| Markdown | `.md` / `.markdown` | KaTeX 公式、大纲目录、复选框反写、导出 HTML/DOCX |
| Word | `.docx` | 页眉页脚、克隆表格行、富文本格式、改动 Diff |
| Python | `.py` | AST 语法快检、`def`/`class` 符号大纲 |
| JSON | `.json` | 格式化/压缩/键排序、树形双击改值 |

```python
def greet(name: str) -> str:
    return f"Hello, {name} from LiveEdit v0.6.0!"

print(greet("Antigravity"))
```

> 提示：选中任意段落点击顶栏 **「✨ AI 改写」** 可一键附带精确行号发给 AI 润色。
