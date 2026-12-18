# Link Opener 设计方案

- 状态：已实现（2026-12-18）；`herdr-app check` 通过，23 项离线测试通过；等待用户在 Herdr 窗口做真实 Cmd+点击验收。
- 项目目录：`/Users/wanghaifeng/Documents/MiniMax/link-opener`

## 1. 目标与边界

- 只作用于 Herdr 终端里的 Cmd/Ctrl+点击文件链接：按用户配置的规则用指定应用打开。
- 未命中规则或指定应用打开失败时，回退到系统默认打开方式。
- 不修改 macOS 全局默认应用，不修改 Herdr 自带模组。
- 只新增个人模组 `link-opener`，只接入当前个人 layout `agent-groups-v3`。

## 2. 决策总览

| 主题 | 结论 |
| --- | --- |
| 链接范围 | 只处理本机终端（`source.machine === null`）的本地文件链接：`link.kind === "file"` 且 `link.path` 非空。URL、`path` 为 null（远程/未解析/非 UTF-8）、远程机器终端链接一律返回 `"pass"`，不进入规则匹配。 |
| 交互模型 | 纯静态规则表，命中直接打开；不弹选择器，不支持修饰键临时换应用。 |
| 匹配维度 | 每条规则由可选 `ext`（扩展名，大小写不敏感，带不带前导点都接受）和可选 `path`（正则字符串）组成，同一规则内条件取「且」，至少填一个匹配条件；`app` 必填。 |
| 规则优先级 | 按数组顺序自上而下匹配，第一条命中的规则生效。 |
| 行列号 | 忽略 `:line` / `:line:column`，只把 `link.path` 传给应用。 |
| 配置载体 | 独立手动修改的 JSON 文件 `~/.config/herdr-app/link-opener.json`；每次点击时读取，改完即生效；模组只读不写。 |
| 打开失败 | `open -a <app> <path>` 失败（命令抛错或返回非 0 退出码）时，弹一条 warning toast，然后返回 `"pass"` 交给系统默认打开。 |
| 模组命名与接入 | 模组名 `link-opener`，运行文件放仓库 `mod/` 子目录，`~/.config/herdr-app/mods/link-opener` 用符号链接指向它（若实测 Herdr 不跟随符号链接，退化为复制脚本）。 |
| Herdr 声明 | `mod.json` 用 `link_handlers: [{"kind": "file", "pattern": "."}]` 接收所有文件链接，不声明 URL；是否处理完全由配置决定，新增文件类型不改代码。 |
| 生效范围 | 仅 `agent-groups-v3.json` 根部 `link_handlers` 加入 `"link-opener"`，其它 layout 不动。 |
| 初始规则 | PDF → Skim；常见图片 → Preview；Markdown → MarkText；HTML → Google Chrome；LaTeX / bib / txt / log / 代码与配置 → Visual Studio Code（2026-12-18 按用户偏好调整）；「偏正文 PDF → Preview」暂不放入，写法示例见 3.4。 |
| 版本管理 | 实现时 `git init`，`.gitignore` 忽略 Herdr 自动生成到 `mod/` 的类型/配置文件与 `.DS_Store`，完成后做首次提交。 |

## 3. 配置规范

### 3.1 文件与结构

- 路径：`~/.config/herdr-app/link-opener.json`
- 顶层只允许一个键 `rules`，值为规则数组（允许为空数组）。
- 每条规则是一个对象，只允许以下字段：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `ext` | 字符串数组 | 否 | 非空数组，每项为非空字符串；大小写不敏感，带不带前导 `.` 等价（`pdf` 与 `.PDF` 等价）。匹配文件 basename 的最后一个扩展名。 |
| `path` | 字符串 | 否 | JS 正则模式字符串（不含首尾 `/`），按 `new RegExp(pattern, "i")` 做「包含匹配」，不自动加首尾锚点。匹配对象是完整绝对路径 `link.path`（可覆盖文件夹、文件名、路径关键词）。 |
| `app` | 字符串 | 是 | 非空；原样作为 `open -a <app>` 的应用参数（可用应用名，如 `Skim`、`Preview`）。 |
| `note` | 字符串 | 否 | 仅给人看的注释，不参与匹配。 |

- 同一规则内 `ext` 与 `path` 同时存在时取「且」；至少要有 `ext` 或 `path` 之一。
- 未知字段（顶层或规则内）一律视为配置错误，避免拼写错误导致规则静默失效。

### 3.2 初始配置

```json
{
  "rules": [
    {"ext": ["pdf"], "app": "Skim", "note": "PDF 用 Skim"},
    {"ext": ["png", "jpg", "jpeg", "gif", "webp", "heic", "tif", "tiff", "bmp"], "app": "Preview", "note": "图片用预览"},
    {"ext": ["md", "markdown"], "app": "MarkText", "note": "Markdown"},
    {"ext": ["html", "htm"], "app": "Google Chrome", "note": "网页"},
    {"ext": ["tex", "latex", "sty", "cls", "bib", "txt", "log", "json", "yml", "yaml", "toml", "ini", "py", "c", "h", "cpp", "hpp", "js", "ts", "sh", "zsh"], "app": "Visual Studio Code", "note": "LaTeX / 参考文献 / 纯文本 / 代码与配置"}
  ]
}
```

其余未列出的类型不配置：未命中时返回 `"pass"`，行为与系统默认一致。

### 3.3 校验规则

- 文件必须能按 UTF-8 读取并解析为 JSON 对象。
- 顶层必须为对象且只含 `rules`；`rules` 必须为数组。
- 每条规则必须为对象，只含 `ext` / `path` / `app` / `note`。
- `app` 必填且为非空字符串（去掉首尾空白后非空）。
- `ext` 若存在：必须为非空数组，元素均为非空字符串。
- `path` 若存在：必须为非空字符串且能成功编译为正则。
- `ext`、`path` 至少存在一个。
- 校验通过后规范化：`ext` 去前导点转小写；`path` 预编译为 `RegExp(pattern, "i")`。

### 3.4 以后添加「偏正文 PDF → Preview」

把一条带 `path` 的规则放在 PDF → Skim 之前即可，例如：

```json
{"ext": ["pdf"], "path": "正文|译文", "app": "Preview", "note": "偏正文 PDF 用 Preview"}
```

模组不识别 PDF 内容、不猜文件类型，完全靠这条 `path` 正则表达；关键词或目录确定后由用户自行加入配置。初始配置不包含该条。

## 4. 配置读取与错误处理

- 每次点击都读取配置文件（`readTextFile`），不做进程内长期缓存；改完保存即生效。
- 文件不存在：视为空规则（`[]`），静默 `"pass"`，不弹提示、不自动创建。
- 读取失败、JSON 语法错、字段/正则校验失败：继续使用上一次成功加载的规则（从未成功过则用空规则）。
- 错误提示：通过 `notify({ title: "Link Opener", level: "warning", ... })` 弹出，内容包含配置文件路径和具体原因；同一条错误文案只弹一次，错误内容变化时再弹；配置恢复合法后重置错误状态。
- 模组绝不自动创建或改写配置文件；初始配置由实现步骤一次性写入。

## 5. 点击处理流程（`link.js` 的 `handleLink(click)`）

1. 判断范围：`link.kind === "file"`、`typeof link.path === "string"` 且非空、`source.machine === null`；任一不满足返回 `"pass"`。
2. 读取并解析配置文件，得到当前可用规则表（失败时按第 4 节回退到上次可用规则）。
3. 按顺序遍历规则：`ext` 条件匹配文件扩展名（大小写不敏感），`path` 条件用预编译正则测试 `link.path`；全部条件满足即命中。
4. 未命中任何规则：返回 `"pass"`。
5. 命中后执行 `exec("open", ["-a", rule.app, link.path])`：
   - resolve 且 `code === 0`：返回 `"handled"`。
   - resolve 但 `code !== 0`，或 `exec` reject：捕获异常，不向外抛（Herdr 规定 handler 抛错会直接中止点击、不自动回退），弹 warning toast（包含应用名、文件名或路径、失败原因），返回 `"pass"`。

## 6. 实现结构与接入

### 6.1 仓库结构

```text
link-opener/
├── README.md
├── DESIGN.md
├── .gitignore
├── package.json          # 仅用于本地 node 测试（type: module，npm test）
├── mod/
│   ├── mod.json          # {"place":"none","link_handlers":[{"kind":"file","pattern":"."}]}
│   ├── link.js           # 导出 handleLink：向 handler 注入真实 herdr 函数
│   ├── handler.js        # 点击处理流程（依赖注入，可离线测试）
│   └── matcher.js        # 纯函数：配置解析、校验、规则匹配（不 import "herdr"）
└── tests/
    ├── matcher.test.mjs  # 配置与匹配逻辑离线用例
    └── handler.test.mjs  # 配置回退、执行失败、提示去重等流程用例
```

### 6.2 运行位置

- 符号链接：`~/.config/herdr-app/mods/link-opener` → `/Users/wanghaifeng/Documents/MiniMax/link-opener/mod`
- 配置文件：`~/.config/herdr-app/link-opener.json`（按 3.2 写入）
- layout：在 `~/.config/herdr-app/layouts/agent-groups-v3.json` 根部增加 `"link_handlers": ["link-opener"]`，其余内容保持不动。
- Herdr 自动生成在 `mod/` 下的 `jsconfig.json`、`gpui-kit.d.ts` 等加入 `.gitignore`。

## 7. 验收标准

1. `herdr-app check ~/.config/herdr-app/mods/link-opener` 通过。（已完成）
2. 用本机 node 跑离线用例，覆盖：
   - 有序首条命中（前置规则覆盖后面的通用规则）；
   - `ext` 大小写不敏感、带点/不带点等价；
   - `path` 正则包含匹配、大小写不敏感、无锚点；
   - `ext` + `path` 取「且」；
   - 无匹配、非本地终端、URL、`path` 为 null 均返回 `"pass"`；
   - 配置缺失（静默空规则）、配置损坏（保留上次规则、仅提示一次、错误变化再提示、恢复后重置）；
   - `exec` 非 0 或抛错时发 warning toast 并返回 `"pass"`。（已完成，23 项通过）
3. 用户在 Herdr 窗口做真实 Cmd+点击验收（待完成）：普通 PDF → Skim、图片 → Preview、未配置类型（如 md）走系统默认、失败回退（可临时配一个不存在的应用名验证提示与回退）。

## 8. 后续扩展（暂不实现）

- 配置中加一条靠前的 `path` 正则规则，实现「偏正文 PDF → Preview」。
- URL 规则支持。
- 点击时按键/选择器临时换应用。