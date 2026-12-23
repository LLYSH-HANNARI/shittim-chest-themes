# 什亭之匣 · ChatGPT / Codex 桌面端适配器

> 老师，Windows 微软商店版 **ChatGPT / Codex 桌面端** 也有专属的「零改包」什亭之匣方案。
> 它不碰官方安装目录里的任何一个文件，从专属桌面快捷方式启动就进入夏莱教室；从托盘退出后点回原版图标，立刻就是 100% 纯净官方界面。

> [!NOTE]
> **分支提示**：完整的可运行代码目前维护在仓库的 **`codex` 分支**，尚未合并到 `main`。如果你停留在其他分支，指向仓库的桌面快捷方式可能会因为找不到 `adapters/codex/start.py` 而无法启动，请先切回 `codex` 分支：
> ```powershell
> git checkout codex
> ```

---

## 这套零改包版能带来什么？

- **全套什亭之匣观感**：昼夜教室背景、1:1 启动入场动画、圆角悬浮玻璃侧栏、漂浮三角与夏莱水印、斜切项目文件夹、空会话阿罗娜/普拉娜首页、助手回复头像光环、15 枚输入框蜡笔涂鸦、菜单贴纸以及蔚蓝档案鼠标特效。
- **五档界面动效与性能**：提供「静态关闭 / 仅悬停 / 智能休眠 / 仅后台休眠 / 制约解除」5 档（默认智能休眠，窗口失焦即停、静置 5 秒自动休眠，高不透明度自动关磨砂），核显或轻薄本也能按需平衡视效与功耗。
- **随时可调的轻巧控制卡**：在界面右下角提供一枚迷你阿罗娜/普拉娜按钮，也支持 **`Ctrl + Shift + A`** 随时呼出弹出式控制面板，调整透明度和各项装饰不遮挡聊天内容。
- **零侵入、随时回退**：不修改微软商店安装包与数字签名，也不改动你的官方快捷方式；绝不读取聊天正文、账号凭据或网络请求。

---

## 三步上手（切换至 `codex` 分支后执行）

环境要求：Windows 10 / 11、已安装微软商店版 ChatGPT / Codex 桌面端、Python 3.11+（无需安装任何第三方依赖包）。

```powershell
# 1. 先做一次隔离环境体检，不影响你当前登录态
python -B adapters/codex/manage.py check

# 2. 在桌面生成独立快捷方式「什亭之匣 · ChatGPT.lnk」
python -B adapters/codex/manage.py install

# 3. 不想用了随时一键移除快捷方式（加 --purge-config 可顺带清掉个人设置）
python -B adapters/codex/manage.py uninstall
```

---

## 使用前知道的几个小细节

- **单实例提醒**：如果后台已经开着原版 ChatGPT，启动器会弹窗提醒你先从系统托盘完全退出再点「重试」，绝不会强行杀掉正在进行的任务。
- **右上角窗口按钮保持系统原样**：最小化、最大化与关闭按钮由系统主进程绘制，零改包方案不会去动它。
- **启动动画在窗口出来后播放**：因为没有修改客户端安装包，开屏动画会在界面就绪后立即覆盖播放，按 `Esc` 即可静默跳过。

<details>
<summary>展开查看：零改包安全机制与开发测试命令</summary>

### 架构与安全边界

- **零修改主安装**：绝不触碰 `C:\Program Files\WindowsApps\OpenAI.Codex_*`、`app.asar`、`webview.asar` 与官方快捷方式。
- **零开放本地端口**：不监听 `127.0.0.1` TCP 调试端口，也不生成 `DevToolsActivePort` 文件，仅通过 Win32 匿名继承管道与当次拉起的官方执行别名 `chatgpt-desktop.exe` 通信。
- **隔离上下文执行**：所有前端逻辑运行在 Chromium 独立的隔离世界中，不污染宿主主环境，本地素材均由 `core/assets/` 只读打包为页面内联资源；配置独立保存在 `%LOCALAPPDATA%\ShittimChest\codex-config.json`。

### 单元测试与冒烟排查（`codex` 分支）

```powershell
# 运行 Python 单元测试
python -B -m unittest discover -s adapters/codex/test -v

# 运行隔离空白 profile 冒烟并输出截屏
python -B adapters/codex/manage.py check --screenshot temp-probe.png
```

</details>
