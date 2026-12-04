<div align="center">

<img src="build/icon.png" width="96" height="96" alt="GemDeck Icon" />

# GemDeck

**Desktop workbench unifying Google AI cloud apps and the local Gemini CLI agent.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Electron](https://img.shields.io/badge/Electron-33%2B-47848F.svg)](https://www.electronjs.org/)
[![Version](https://img.shields.io/badge/Version-0.3.0-0b57d0.svg)](#)


https://github.com/user-attachments/assets/fe28a500-dc3e-42f8-b158-6902bf09240a




**English** | [简体中文](./README_ZH.md)

</div>

---

## Demo Video

<!-- Drop your rendered gemdeck-launch-film.mp4 directly here in GitHub's README editor to embed the launch film! -->
> *Launch film ready to be attached via GitHub README drag-and-drop.*

---

## Why GemDeck?

Using Google's AI ecosystem in a regular browser means constantly juggling dozens of scattered tabs, losing context across accounts, and switching back and forth between web research and local terminal coding.

**GemDeck** brings everything into one native, local-first Electron desktop workbench:

- **Cloud AI + Local Gemini CLI**: Embeds the official `@google/gemini-cli` in a real PTY terminal (`scripts/pty_bridge.py` + `xterm.js`) right beside cloud tools—with direct local repo/shell/MCP access, `API Key` / `Vertex AI` auth switching, workspace directory picker, and automatic proxy inheritance.
- **1:1 Google Multi-Account Sync**: Isolated Chromium partitions (`persist:*`) keep multiple Google accounts cleanly separated, with real-time `/u/0`, `/u/1` multi-login slot sync (names, emails, avatars) plus per-service account overrides.
- **19 Built-in Services Across 4 Groups**: Organized cleanly by workflow, with full add/edit/reorder/hide customization.
- **Dynamic Split View & 5 One-Click Workflows**: Side-by-side comparison (`Gemini + NotebookLM`, `Gemini + Gemini CLI`, `AI Studio + Colab`, `Gemini + Stitch`, `Gemini + Flow`) with a draggable `30%–70%` divider and right-click send-to-service / send-to-CLI.
- **Command Palette (`⌘K` / `Ctrl+K`) & Global Quick Launcher (`⌃⌘G`)**: Fuzzy search across English names, Chinese keywords, full Pinyin, and initials (`nlm` → NotebookLM, `yj` → Deep Research), plus `/` prompt snippets.
- **Smart Memory Governance & Network Resilience**: LRU keep-alive pool (`max 4` + critical-service whitelist), one-click background hibernation, built-in HTTP/SOCKS5 proxy settings, and connectivity diagnostics.
- **Native Polish & Privacy**: Material Design 3 Light/Dark themes, instant `简体中文` / `English` switching, macOS menu bar tray, and **100% local-first data storage** (`~/Library/Application Support/GemDeck`, zero telemetry).

---

## Built-in Services (19 Entries · 4 Groups)

| Group | Services |
| --- | --- |
| **Research & Thinking** | **Gemini** · **NotebookLM** · **AI Search** |
| **Build & Code** | **Gemini CLI** *(Local PTY)* · **AI Studio** · **Colab** · **Jules** · Firebase Studio* · Vertex AI Studio* |
| **Creative & Design** | **Flow** · **Stitch** · **Google Labs** |
| **Workspace AI** *(collapsible)* | **Drive** · **Docs** · **Gmail** · **Sheets** · Slides* · Calendar* · Vids* |

*\* Hidden by default — toggle any entry on in **Settings → Services**.*

### Preset Split Workflows

| Workflow | Left Pane | Right Pane |
| --- | --- | --- |
| Deep Research | Gemini | NotebookLM |
| Cloud + Local Dev | Gemini | Gemini CLI |
| AI R&D | AI Studio | Colab |
| Product Design | Gemini | Stitch |
| Creative Video | Gemini | Flow |

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20` (macOS, Windows, or Linux; macOS Apple Silicon / Intel recommended for best native polish)
- **Python 3** on PATH for the embedded Gemini CLI terminal. Its PTY bridge requires macOS or Linux.
- *(Optional)* Official Gemini CLI if you use the **Gemini CLI** terminal view:
  ```bash
  npm install -g @google/gemini-cli
  ```

### Run Locally

```bash
git clone https://github.com/Injet-Cheung/gemdeck.git
cd gemdeck
npm install
npm start
```

> **Network / Mirror Tip for Electron download**:
> ```bash
> ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
> # or with an HTTP proxy:
> HTTPS_PROXY=http://127.0.0.1:7890 npm install
> ```

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Control+Command+G` *(customizable)* | Toggle Global Quick Launcher |
| `⌘K` / `Ctrl+K` | Open Command Palette |
| `⌘1` ~ `⌘9` | Jump to top 9 visible sidebar services |
| `⌘\` / `Ctrl+\` | Toggle compact/expanded sidebar |
| `⌘R` / `Ctrl+R` | Reload active service (`⇧⌘R` force reload) |
| `⌘[` / `⌘]` | Back / Forward |
| `⌘F` / `Ctrl+F` | Find in page |
| `⌘,` | Open Settings |
| Right-click sidebar / selection | Open in Right Split, Standalone Window, Copy Link, or Send to Service / CLI |

---

## Project Structure

```text
src/
  main/
    index.js       App lifecycle, main window, legacy userData migration, --self-test
    views.js       WebContentsView pool, LRU hibernation, split-view layout, URL routing
    accounts.js    Isolated session partitions & 1:1 Google multi-account sync
    cli.js         Embedded Gemini CLI manager (Node discovery, auth config, proxy sync)
    ipc.js         Main/renderer IPC handlers & workflow orchestration
    menus.js       Native application & context menus
    tray.js        macOS menu bar / system tray
    quick.js       Global Quick Launcher window
    store.js       Persistent local settings & schema migrations (userData/settings.json)
    services.js    19 preset services, 5 split workflows & default prompt snippets
  preload/
    hub.cjs        Context-isolated IPC bridge
  renderer/
    index.html     Shell entry + xterm container
    app.js         Sidebar, toolbar, welcome view, command palette, settings & account UI
    cli-panel.js   xterm.js terminal UI + auth/directory/proxy controls
    i18n.js        Full Simplified Chinese & English localization dictionary
    styles.css     Material Design 3 Light/Dark design tokens
scripts/
  pty_bridge.py    Lightweight Python PTY bridge for Gemini CLI
  gen-icon.py      App icon & tray template generator (Pillow)
build/             App icon & tray assets
```

---

## Self-Test

Verify window creation, tray setup, and clean exit in headless automation mode:

```bash
npm run selftest
```

Outputs `SELFTEST windows-ready` and `SELFTEST-OK` on success.

---

## Privacy & Security

- **100% Local-First**: Google session partitions, preferences, and prompt snippets are stored strictly on your machine (`~/Library/Application Support/GemDeck` on macOS).
- **Zero Telemetry**: GemDeck includes no analytics, tracking, or third-party relay servers.
- **No Global Gemini Config Overwrite**: Embedded Gemini CLI isolation points `GEMINI_CLI_SYSTEM_SETTINGS_PATH` to a dedicated file inside `userData` without modifying your `~/.gemini/settings.json`.
- **One-Click Wipe**: Clear local session data, cookies, and cache anytime from **Settings → Data**.

---

## Disclaimer

GemDeck is an independent, community open-source desktop client and is **not affiliated with, endorsed by, or sponsored by Google LLC**. Google, Gemini, NotebookLM, AI Studio, Colab, and Google Workspace are trademarks of Google LLC.

## License

[MIT](./LICENSE) © 2026 GemDeck Contributors
