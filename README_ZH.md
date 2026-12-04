

https://github.com/user-attachments/assets/3304be83-412b-4b20-9161-2f448e4ee51c

<div align="center">

<img src="build/icon.png" width="96" height="96" alt="GemDeck Icon" />

# GemDeck

**融合 Google 云端 AI 全家桶与本地 Gemini CLI 终端的桌面工作台。**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Electron](https://img.shields.io/badge/Electron-33%2B-47848F.svg)](https://www.electronjs.org/)
[![Version](https://img.shields.io/badge/Version-0.3.0-0b57d0.svg)](#)

[English](./README.md) | **简体中文**

</div>

---

## 演示视频

<!-- 在 GitHub 编辑本文件时，可直接将 gemdeck-launch-film.mp4 拖拽粘贴到此处自动托管播放 -->
> *发布短片待通过 GitHub README 拖拽上传嵌入。*

---

## 为什么做 GemDeck？

在普通浏览器里使用 Google AI 全生态时，19 个工具散落在无数标签页中，多账号切换容易串号重登，云端对话与本地终端写代码之间更是频繁割裂。

**GemDeck** 将全部能力收拢到同一个本地原生桌面工作台中：

- **云端 AI + 本地 Gemini CLI 协同**：内置官方 `@google/gemini-cli`（基于 `scripts/pty_bridge.py` 真实 PTY + `xterm.js`），直接读写本地仓库、执行 Shell 与 MCP，支持 `API Key` / `Vertex AI` 认证切换、工作目录选择与 Hub 代理自动继承。
- **Google 多账号 1:1 同步与隔离**：每个账号使用独立加密 Chromium 分区（`persist:*`），自动同步 Google `/u/0`、`/u/1` 多登录位（用户名、邮箱、头像），并支持为单个服务指定独立账号覆盖。
- **四大分组 19 个内置官方入口**：按真实工作流分组，支持自定义增删、改序、置顶与隐藏。
- **动态分屏与 5 大预设工作流**：支持 `30%–70%` 实时拖拽调节双屏比例，内置 5 条一键工作流；支持划词右键直发任意服务或本地 Gemini CLI。
- **命令面板（`⌘K`）与全局快速呼出（`⌃⌘G`）**：支持中英文关键词、全拼与拼音首字母模糊检索（输 `nlm` 直达 NotebookLM，输 `yj` 直达深度研究），输入 `/` 快速插入 Prompt 片段。
- **智能内存治理与网络自愈**：LRU 保活池（上限 4 个 + 核心服务白名单）+ 一键休眠后台视图；内置 HTTP/SOCKS5 代理配置与节点连通性探测，断连时显示清晰引导卡而非 Chrome 灰屏。
- **原生体验与本地隐私**：Material Design 3 浅/深双主题、`简体中文` / `English` 一键切换、macOS 菜单栏托盘，数据 **100% 留存本机**（零第三方统计与中转）。

---

## 内置服务清单（19 入口 · 4 分组）

| 分组 | 服务 |
| --- | --- |
| **思考与研究** | **Gemini** · **NotebookLM** · **AI 搜索** |
| **研发与构建** | **Gemini CLI** *(本地 PTY)* · **AI Studio** · **Colab** · **Jules** · Firebase Studio* · Vertex AI Studio* |
| **创意与设计** | **Flow** · **Stitch** · **Google Labs** |
| **Workspace AI** *(默认折叠)* | **Drive** · **Docs** · **Gmail** · **Sheets** · Slides* · Calendar* · Vids* |

*\* 默认隐藏，可在 **设置 → 服务** 中一键开启。*

### 预设双屏工作流

| 工作流 | 左半屏 | 右半屏 |
| --- | --- | --- |
| 深度研究流 | Gemini | NotebookLM |
| 云地协同流 | Gemini | Gemini CLI |
| AI 研发流 | AI Studio | Colab |
| 产品设计流 | Gemini | Stitch |
| 创意视频流 | Gemini | Flow |

---

## 快速开始

### 环境要求
- **Node.js** `>= 20`（支持 macOS / Windows / Linux；macOS 体验最佳）
- **Python 3**（内嵌 Gemini CLI 终端需在 PATH 中找到 Python 3，伪终端桥接支持 macOS 和 Linux。）
- *（可选）* 如需在应用内使用 **Gemini CLI** 本地终端，请全局安装官方 CLI：
  ```bash
  npm install -g @google/gemini-cli
  ```

### 本地启动

```bash
git clone https://github.com/Injet-Cheung/gemdeck.git
cd gemdeck
npm install
npm start
```

> **Electron 下载镜像 / 代理提示**：
> ```bash
> ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
> # 或通过本地代理安装：
> HTTPS_PROXY=http://127.0.0.1:7890 npm install
> ```

---

## 快捷键一览

| 快捷键 | 功能 |
| --- | --- |
| `Control+Command+G` *（可自定义）* | 全局呼出 / 收起快速启动器 |
| `⌘K` / `Ctrl+K` | 打开应用内命令面板 |
| `⌘1` ~ `⌘9` | 直达侧栏前 9 个可见服务 |
| `⌘\` / `Ctrl+\` | 切换紧凑 / 展开侧边栏 |
| `⌘R` / `Ctrl+R` | 刷新当前服务（`⇧⌘R` 强制刷新） |
| `⌘[` / `⌘]` | 后退 / 前进 |
| `⌘F` / `Ctrl+F` | 页面内查找 |
| `⌘,` | 打开设置 |
| 侧栏右键 / 划词右键 | 右半屏打开 · 独立窗口 · 复制链接 · 发送到服务 / Gemini CLI |

---

## 目录结构

```text
src/
  main/
    index.js       主进程入口：窗口、生命周期、旧版 userData 无损迁移、--self-test
    views.js       WebContentsView 视图池、LRU 休眠、动态分屏、外链安全策略
    accounts.js    独立会话分区管理与 Google 多账号 1:1 状态同步
    cli.js         内置 Gemini CLI 管理器（Node 自动探测、认证模式、代理继承）
    ipc.js         IPC 通信与工作流调度
    menus.js       原生应用菜单与右键上下文菜单
    tray.js        macOS 菜单栏 / 系统托盘
    quick.js       全局快速呼出悬浮窗
    store.js       本地配置持久化与版本迁移（userData/settings.json）
    services.js    19 项预置服务、5 大分屏工作流与默认 Prompt 片段
  preload/
    hub.cjs        contextBridge 安全预加载桥
  renderer/
    index.html     渲染层壳页面与 xterm 容器
    app.js         侧边栏、工具栏、欢迎页、命令面板、设置与账号交互
    cli-panel.js   xterm.js 终端界面与认证/目录/代理状态控制
    i18n.js        完整中英双语本地化词典
    styles.css     Material Design 3 浅/深双主题样式
scripts/
  pty_bridge.py    Gemini CLI 轻量 Python PTY 桥接脚本
  gen-icon.py      App Icon 与菜单栏模板图生成脚本（Pillow）
build/             应用图标与托盘视觉资产
```

---

## 自检模式

无人工干预验证主进程、窗口与托盘创建及清理退出：

```bash
npm run selftest
```

执行成功后输出 `SELFTEST windows-ready` 与 `SELFTEST-OK`。

---

## 数据与隐私

- **100% 本地优先**：所有 Google 会话分区、偏好设置与 Prompt 片段仅保存在本机用户目录（macOS：`~/Library/Application Support/GemDeck`）。
- **零遥测零上传**：应用不含任何埋点统计或第三方中转服务器。
- **不污染全局配置**：内嵌 Gemini CLI 通过 `GEMINI_CLI_SYSTEM_SETTINGS_PATH` 隔离读写 `userData` 内配置文件，不会改写你的 `~/.gemini/settings.json`。
- **一键清除**：可在 **设置 → 数据** 中随时清空本机 Cookie 与缓存。

---

## 免责声明

GemDeck 为独立开源桌面客户端项目，**与 Google LLC 无隶属、授权或赞助关系**。Google、Gemini、NotebookLM、AI Studio、Colab 与 Google Workspace 均为 Google LLC 的注册商标。

## 开源协议

[MIT](./LICENSE) © 2026 GemDeck Contributors
