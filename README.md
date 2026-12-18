# Link Opener（Herdr 模组项目）

## 一句话目标

做一个只作用于 Herdr 终端的链接处理模组：用户按「文件类型 / 路径规则 → 应用」自由配置，Cmd/Ctrl+点击文件链接时用指定应用打开；未命中规则时回退到系统默认应用，不修改 macOS 全局默认设置。

## 安装与使用

1. 把模组目录链接到 Herdr：

   ```sh
   ln -s "$(pwd)/mod" ~/.config/herdr-app/mods/link-opener
   ```

2. 准备配置文件（可自行修改规则）：

   ```sh
   cp config.example.json ~/.config/herdr-app/link-opener.json
   ```

3. 在个人 layout 根部的 `link_handlers` 中加入 `"link-opener"`，例如 `~/.config/herdr-app/layouts/agent-groups-v3.json`：

   ```json
   {
     "link_handlers": ["link-opener"]
   }
   ```

4. 校验模组并测试：

   ```sh
   herdr-app check ~/.config/herdr-app/mods/link-opener
   node --test tests/*.test.mjs
   ```

配置文件 `~/.config/herdr-app/link-opener.json` 每次点击时读取，改完保存即生效；字段与示例见 [`DESIGN.md`](DESIGN.md)。

## 初始想法

- 仅作用于 Herdr 终端里的 Cmd/Ctrl+点击：比如 PDF → Skim，Finder 等其它地方仍保持系统默认的 PDFgear。
- 用户希望「不同应用 ↔ 不同文件」可以自由配置，后续增加新类型不需要改代码。
- 示例场景：Herdr 里普通 PDF 用 Skim；某些「偏正文」的 PDF 可以单独用 Preview 打开（具体区分方式待对齐）。
- 图片等其它文件类型可以分别指定应用，例如图片用预览（Preview）打开。
- 没有规则匹配、或指定应用启动失败时，退回系统默认打开方式作为保底。
- 不对 macOS 全局默认应用做修改，不修改 Herdr 自带模组；只新增一个小模组并接入个人 layout。

## 已调研的技术依据

- Herdr 原生行为：当前个人 layout 没有配置 `link_handlers`，终端本地文件链接直接交给 macOS 默认应用打开。
- 当前 macOS 默认应用：`pdf` → PDFgear，`md`/`markdown` → MarkText，`png`/`jpg` → 预览，`tex` → TeXShop，`html` → Google Chrome，`txt` → 文本编辑。
- Herdr 支持终端链接模组：
  - `mods/<name>/link.js` 导出 `handleLink(click)`，可异步；返回 `"handled"` 表示已处理，返回 `"pass"` 交给下一个处理模组或系统默认打开。
  - `link` 为文件时包含 `raw`、`path`（远程/未解析/非 UTF-8 时为 `null`）、可选的 `line`/`column`；为 URL 时包含 `raw`、`url`。
  - `source` 提供触发点击的终端上下文：`terminal`、`machine`、`cwd`、`pane`、`tab`、`space`。
  - `mods/<name>/mod.json` 用 `link_handlers` 声明该模组接收哪些链接（按 Rust 正则匹配文件路径或完整 URL），个人 layout 根部的 `link_handlers` 数组负责启用并排序这些模组。
  - `link.js` 可以调用 Herdr 提供的 `exec` 等函数，例如 `exec("open", ["-a", "Skim", path])` 调指定 macOS 应用打开文件。
- 当前使用的个人 layout：`~/.config/herdr-app/layouts/agent-groups-v3.json`，尚无 `link_handlers` 字段。
- 本机已安装的相关应用：Skim、PDFgear、MarkText、预览、TeXShop、Google Chrome。

## 设计决策（已对齐）

全部设计决策已按轮次对齐并固化在 [`DESIGN.md`](DESIGN.md)，包括：配置载体与字段语义、规则匹配维度与优先级、首版范围（仅本机终端本地文件、不含 URL）、「偏正文 PDF」判定方式、失败回退与提示、静态规则交互、生效 layout（仅 `agent-groups-v3`）、模组命名与接入方式、初始规则表、git 初始化与验收方式。

原「待对齐的设计问题」均已关闭；初始配置暂不放「偏正文 PDF → Preview」规则，写法示例见 `DESIGN.md` 第 3.4 节。

## 当前状态

- 已按 `DESIGN.md` 完成实现（2026-12-18）：
  - 模组代码：`mod/`（经符号链接 `~/.config/herdr-app/mods/link-opener` 接入）
  - 初始配置：`~/.config/herdr-app/link-opener.json`（PDF → Skim；图片 → Preview；md → MarkText；html → Google Chrome；LaTeX / bib / txt / 代码与配置 → Visual Studio Code）
  - layout：`agent-groups-v3.json` 根部已加入 `"link_handlers": ["link-opener"]`
  - 校验：`herdr-app check` 通过；node 离线测试 23 项通过
- 待用户验收：在 Herdr 窗口里真实 Cmd+点击验证普通 PDF → Skim、图片 → Preview、未配置类型走系统默认、失败回退提示。