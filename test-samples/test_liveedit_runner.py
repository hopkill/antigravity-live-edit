"""LiveEdit v0.6.0 — Python 多环境安全沙箱试运行测试脚本

使用说明：
1. 在 Antigravity 中点击本文件打开 LiveEdit 预览直改界面；
2. 在顶部「🐍 解释器」下拉框切换 PyCharm / Conda (pytorch / base) / 系统 Python；
3. 按 F5 或点击「▶ 试运行」查看实时输出与耗时；
4. 取消下方注释即可顺带测试 stdin 输入、报错行跳转、AI 修报错与超时强杀。
"""

import os
import platform
import sys
import time


def inspect_environment() -> None:
    print("=" * 56)
    print("🚀 LiveEdit Python 沙箱试运行自检")
    print("=" * 56)
    print(f"Python 版本   : {sys.version.split()[0]} ({platform.architecture()[0]})")
    print(f"解释器路径    : {sys.executable}")
    print(f"Conda 环境    : {os.environ.get('CONDA_DEFAULT_ENV', '非 Conda 环境')}")
    print(f"当前工作目录  : {os.getcwd()}")
    print(f"沙箱标记      : LIVE_EDIT_SANDBOX={os.environ.get('LIVE_EDIT_SANDBOX', '0')}")


def check_packages() -> None:
    print("\n📦 当前环境常用科学计算 / 文档库探测：")
    candidates = [
        ("numpy", "NumPy 数值计算"),
        ("pandas", "Pandas 数据处理"),
        ("matplotlib", "Matplotlib 绘图 (Agg无弹窗)"),
        ("cv2", "OpenCV 图像处理"),
        ("torch", "PyTorch 深度学习"),
        ("docx", "python-docx Word处理"),
    ]
    for mod_name, desc in candidates:
        try:
            mod = __import__(mod_name)
            ver = getattr(mod, "__version__", "已安装")
            extra = ""
            if mod_name == "torch":
                cuda_ok = getattr(getattr(mod, "cuda", None), "is_available", lambda: False)()
                extra = f" | CUDA={'可用' if cuda_ok else 'CPU模式'}"
            print(f"  [✓] {mod_name:<12} ({desc}) -> {ver}{extra}")
        except Exception:
            print(f"  [ ] {mod_name:<12} ({desc}) -> 未安装")


def quick_math_demo(n: int = 10) -> None:
    t0 = time.perf_counter()
    fib = [0, 1]
    for _ in range(n - 2):
        fib.append(fib[-1] + fib[-2])
    elapsed_ms = (time.perf_counter() - t0) * 1000
    print(f"\n🧮 前 {n} 项斐波那契数列: {fib}")
    print(f"⏱ 计算耗时: {elapsed_ms:.3f} ms")


def main() -> None:
    inspect_environment()
    check_packages()
    quick_math_demo(12)

    # --- 可选测试 1：点击下方输出面板「stdin 输入」，输入名字后取消下一行注释 ---
    # user_name = input("请输入测试昵称: ").strip()
    # print(f"\n👋 你好，{user_name}！stdin 输入通道工作正常。")

    # --- 可选测试 2：取消下一行注释，测试报错「🎯 定位第 N 行」与「✨ AI 修报错」 ---
    # broken = 100 / 0

    # --- 可选测试 3：取消下一行注释，测试安全沙箱超时自动强杀（默认 10s） ---
    # time.sleep(15)

    print("\n✅ 试运行测试全部完成！")


if __name__ == "__main__":
    main()
