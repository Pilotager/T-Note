<p align="center">
  <img src="assets/T-Note.svg" width="88" height="88" alt="T-Note 图标" />
</p>

<h1 align="center">T-Note</h1>

<p align="center">
  <strong>专为 macOS 打造的本地优先 Markdown 笔记本 —— 极速、键盘驱动、原生支持 MCP。</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-macOS%20(Universal)-111827?style=flat-square&logo=apple&logoColor=white" alt="macOS Universal" />
  <img src="https://img.shields.io/badge/editor-CodeMirror%206-1f2937?style=flat-square" alt="CodeMirror 6" />
  <img src="https://img.shields.io/badge/storage-SQLite%20FTS5-0f766e?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite FTS5" />
  <img src="https://img.shields.io/badge/agents-MCP%20Ready-4f46e5?style=flat-square" alt="MCP Ready" />
  <img src="https://img.shields.io/badge/i18n-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%7C%20English-334155?style=flat-square" alt="简体中文与英文" />
</p>

<p align="center">
  <a href="#核心特性">核心特性</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#mcp-与-ai-编程助手">MCP 与 Agent</a> ·
  <a href="#常用快捷键">快捷键</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#项目架构">项目架构</a>
</p>

<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/media/hero-light.png" />
    <img src="docs/media/hero-dark.png" alt="T-Note macOS 分屏工作区预览" width="100%" />
  </picture>
</p>

---

## 简介

**T-Note** 是一款面向开发者、技术作者与研究者的桌面级本地 Markdown 笔记应用。所有笔记、附件、修订历史与全文索引均保存在本地 SQLite 数据库中，无云端锁定；同时融合了 macOS 原生毛玻璃视觉、深度定制的 CodeMirror 6 + Vim 写作体验、端到端加密同步，以及面向 AI Coding Agent 的本地 MCP 服务。

---

## 核心特性

[工作区使用指南](docs/workflows.md)涵盖任务中心、日记、智能笔记本、实时编辑、AI 修改审阅、备份恢复和性能测试。按 `⌘ K` 后输入 `> ` 查找命令。

### 写作与 Markdown 体验
- **CodeMirror 6 源码编辑器** —— 内置圆角语法高亮代码块卡片与悬浮一键复制、`` ``` `` 语言自动补全、GFM 表格卡片（支持单元格跳转、列对齐与行列移动），以及源码内直接点击切换的任务复选框。
- **实时分屏预览** —— 基于源码行号插值的精准同步滚动、顶部元信息与任务进度卡片（支持内联修改创建/更新时间）、行内代码一键复制、GitHub Alerts（`> [!NOTE]` / `> [!TIP]` / `> [!WARNING]`）、KaTeX 数学公式与可展开查看的 Mermaid 图表。
- **智能剪贴板与图片工作流** —— 粘贴网页富文本自动转为干净的 GFM Markdown（`⌘⌥⇧V` 可强制纯文本粘贴）；选字粘贴 URL 自动包裹为 `[文本](url)` 并支持抓取网页标题；内置编辑器内联图片预览、全屏图片灯箱（`Fit` / `0.5×` / `1×` / `2×`）及图片右键复制/另存为。
- **全场景智能补全** —— 支持 `/` 斜杠命令、`[[` 双链笔记补全与正文悬浮预览、`:emoji:`（1,900+ 表情）与 `> [!` 提示块补全。
- **完整键位模式** —— 原生支持 Vim 模式（Normal / Visual / Ex 命令、宏录制、相对行号与自定义映射）及可选 Sublime Text 组合键。
- **实时编辑与项目联动** 支持标题与提示块渲染、表格视觉对齐和拖拽调节图片宽度。笔记本可绑定本地 Git 仓库，代码块可查看最近提交并按行跳转 VS Code 或 Cursor。[设置与示例](docs/workflows.md#将代码块关联到本地-git-仓库)

### 知识组织与极速检索
- **SQLite FTS5 全文检索与反链索引** —— 基于 Trigram 分词实现中英文毫秒级子串检索，支持按笔记本、标签、状态与排除词组合查询，并自动维护双向引用反链索引。
- **Telescope 模糊命令面板（`⌘K`）** —— 一键模糊直达全库笔记、大纲标题、笔记本（`b `）、标签（`t `）、正文（`p `）与命令（`> `），逐字符高亮命中结果。跨笔记查找标题（`s `）、任务（`a `）、决策（`d `）、文件名（`f `）或代码（`c `）时可预览命中行，按 `⌘ Enter` 在新标签页打开。
- **相关笔记** 在检查器中根据共同文件、链接、标签和相似内容推荐笔记，显示每条推荐的依据。
- **高效整理与知识拆分** —— 列表按时间自动分组并展示迷你胶囊任务进度条；多选笔记提供内联批量编辑面板（批量移动笔记本、切换状态、增删标签）；支持从选中文本一键抽离为新笔记并自动回链，以及点击断链直接创建目标笔记。
- **增强型修订历史** —— 支持 **Diff 对比 / 渲染预览** 切换、标题/状态/标签元数据变更标记、一键复制与任意历史版本恢复。

### 本地可靠与 macOS 原生集成
- **三方无损合并与加密同步** —— 多窗口并发或离线编辑支持行级三方自动合并，避免误覆盖；可选接入自建 CouchDB 进行 AES-256-GCM 端到端加密同步，内置连通性诊断与从头全量重同步。
- **macOS 原生质感** —— 原生毛玻璃侧栏与高对比度阅读层、菜单栏后台常驻托盘模式、防截屏/防录屏隐私保护（`setContentProtection`）、系统原生三指查词与朗读，并支持 **简体中文 / English** 实时切换。
- **开放导入导出与插件扩展** —— 支持 Markdown 与 HTML 批量导入（自动提取标题、关键词标签、时间戳与内嵌图片）；支持导出为 Markdown、HTML 或可定制 PDF（纸张、页边距、横纵向、标题与元信息开关）；支持主题包、可热重载 JS 插件与内置浏览器网页剪藏扩展。

---

## 界面预览

<table>
  <tr>
    <td width="50%">
      <img src="docs/media/hero-dark.png" alt="Kanagawa Wave 深色模式" />
      <p align="center"><sub><strong>Kanagawa Wave（深色）</strong> —— 左右分屏、代码块与表格卡片、进度元信息卡</sub></p>
    </td>
    <td width="50%">
      <img src="docs/media/hero-light.png" alt="macOS 浅色模式" />
      <p align="center"><sub><strong>浅色主题</strong> —— 清爽明亮的日间排版与高对比度阅读表面</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/media/telescope.png" alt="Telescope 全局模糊搜索" />
      <p align="center"><sub><strong>Telescope（⌘K）</strong> —— 全库笔记、任务、笔记本、标签与命令模糊直达</sub></p>
    </td>
    <td width="50%">
      <img src="docs/media/preferences-themes.png" alt="主题预览卡片" />
      <p align="center"><sub><strong>主题画廊</strong> —— 带语法与侧栏缩略图的富预览卡片，支持跟随系统深浅色</sub></p>
    </td>
  </tr>
</table>

---

## MCP 与 AI 编程助手

在笔记的「⋮」菜单或列表右键菜单中选择「复制笔记引用给 AI」，即可把标题、笔记链接和完整 Markdown 粘贴到对话中。选中部分文字后右键选择「复制选段引用给 AI」，会复制选中的原文和定位链接。源码编辑器按选区行号定位，预览中的富文本可定位到所在的 Markdown 段落。连接 MCP 的助手也可以用 `resources/read` 读取链接中的行范围（如 `#L3-L5`）。

T-Note 内置仅监听本机回环地址（`127.0.0.1`）的 **MCP & HTTP 本地服务**，采用可轮换的 Bearer Token 鉴权，**默认只读**；你可在 **偏好设置 → 本地服务** 按需开启写入权限，一键复制 **Claude Code**、**Cursor**、**Claude Desktop** 与 **Codex** 的接入配置，并在界面中实时查看脱敏请求日志。

<p align="center">
  <img src="docs/media/preferences-mcp.png" alt="本地 MCP 服务配置向导与实时请求日志" width="760" />
</p>

```bash
# 示例：将 Claude Code 接入本机 T-Note 笔记库
claude mcp add --transport http t-note http://127.0.0.1:19845/mcp \
  --header "Authorization: Bearer <YOUR_TOKEN>"
```

---

## 常用快捷键

| 操作 | macOS 快捷键 |
| --- | --- |
| 新建笔记 / 独立窗口新建笔记 | `⌘ N` / `⌘ ⇧ N` |
| 打开 Telescope 命令面板 | `⌘ K` |
| 切换预览 / 左右分屏 | `⌘ E` / `⌘ P` |
| 折叠侧栏 / 专注模式 | `⌘ /` / `⌘ ⇧ D` |
| 笔记内查找 / 筛选列表 / 全库搜索 | `⌘ F` / `⌘ ⇧ F` / `⌘ ⌥ ⇧ F` |
| 粘贴为纯文本 | `⌘ ⌥ ⇧ V` |
| 复制当前笔记 / 移至回收站 | `⌘ D` / `⌘ ⌫` |
| 偏好设置 | `⌘ ,` |

全部快捷键均可在 **偏好设置 → 快捷键** 自由重映射。完整参考见 [macOS 快捷键说明](docs/mac-keybindings.md) 与 [Vim 操作指南](docs/vim.md)。

---

## 快速开始

### 环境要求
- **macOS**（支持 Apple Silicon 与 Intel）
- **Node.js** `24.15+`（使用内置 `node:sqlite`）

### 本地运行

```bash
git clone https://github.com/Pilotager/T-Note.git
cd T-Note
npm ci
npm start
```

### 测试与打包

```bash
# 运行单元测试
npm test

# 运行 Electron 桌面端 E2E 测试
npm run test:mac

# 打包本机架构 macOS DMG 安装包（默认当前架构，体积更小、启动更快；如需通用包可加 T_NOTE_ARCH=universal）
npm run package:mac
```

`npm run package:mac` 会生成当前本机架构（如 `arm64`）、经本机 ad-hoc 签名并可直接拖拽到「应用程序」安装的 `dist/T-Note-<version>-<arch>.dmg`（需要 Apple Silicon + Intel 双架构通用包时执行 `T_NOTE_ARCH=universal npm run package:mac`）。开发或测试时可通过环境变量 `T_NOTE_USER_DATA=/abs/path` 指定独立的数据目录。

---

## 项目架构

```text
T-Note/
├── assets/          # 应用图标资源（SVG / ICNS）
├── docs/            # 使用文档、快捷键说明与界面截图
├── integrations/    # 浏览器网页剪藏扩展（Web Clipper）
├── scripts/         # esbuild 构建与 macOS 通用打包脚本
├── src/
│   ├── main/        # Electron 主进程（SQLite 存储、IPC、同步、MCP 服务、托盘与导入导出）
│   ├── preload/     # 沙箱隔离的 contextBridge 预加载桥接
│   ├── renderer/    # React 19 界面、CodeMirror 6 扩展、Markdown 渲染与偏好设置
│   └── shared/      # 跨进程共享 IPC 通道、键位定义与多语言词库
└── tests/
    ├── unit/        # Node 原生单元测试
    ├── e2e/         # Playwright + Electron 桌面端 E2E 测试
    └── helpers/     # 测试启动与环境辅助模块
```

### 技术栈

| 层级 | 核心技术 |
| --- | --- |
| 桌面壳层 | Electron 44（沙箱预加载、原生毛玻璃与菜单栏托盘） |
| 界面与动效 | React 19、Lucide Icons、Motion |
| 编辑器引擎 | CodeMirror 6、Lezer Markdown/GFM、`@replit/codemirror-vim`、`mte-kernel` |
| 渲染与转换 | `markdown-it`、`highlight.js`、KaTeX、Mermaid、Turndown |
| 存储与检索 | Node 内置 `node:sqlite` + FTS5 Trigram 全文索引 + 行级三方 `diff` 合并 |
| 构建与测试 | esbuild、`@electron/packager`、Node Test Runner、Playwright |
