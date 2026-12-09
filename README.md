# dsh-mermaid-sketch

在 [DeepSeek Harness](https://github.com/deepseek-ai/dsh)（DSH）Web 对话流中，把 ` ```mermaid ` 围栏渲染成**手绘风格**（Excalidraw 观感）的 SVG 图形。

![手绘流程图与时序图](docs/preview.png)

> 复用 Mermaid 的解析与布局，只自研「重新落笔」的墨迹层 —— 因此**所有 Mermaid 图形类型**都可用，手绘观感来自对真实几何的重新描边，而不是换一套配色皮肤。

## 特性

- **接管 `mermaid` 围栏**：替换为独立的手绘图形卡片，随消息挂载 / 卸载。
- **图形 / 源码 切换**：随时看回原始 Mermaid 源码。
- **全屏查看器**：光标锚定的滚轮缩放（25%–400%）、**按住拖拽平移**、方向键（`Shift` 加速）平移、`+` / `-` / `0` 快捷键、适应窗口、`Esc` 关闭。
- **下载 SVG**：导出当前手绘图形为矢量文件。
- **跟随明暗主题**：自动在浅色 / 深色两套配色间重绘。
- **中文手写体**：内置 Xiaolai 子集，纯英文图不会下载这份字体。

## 安装

### 从 npm 安装（推荐）

在 DSH 的 **Plugins** 面板中搜索并安装 `@kezh/dsh-mermaid-sketch`，或使用 Plugin Manager 的安装入口。

手动操作：在 profile 目录执行

```bash
npm install @kezh/dsh-mermaid-sketch
```

然后把该包加入 profile 的 `dsh.profile.bundles`。

### 从本地目录安装

```bash
git clone git@github.com:shahow98/dsh-mermaid-sketch.git
cd dsh-mermaid-sketch
npm install     # esbuild + mermaid（仅构建期需要）
npm run build   # 生成 lib/ 产物
```

然后在 DSH **Plugins → Add plugin** 中选择该目录。

## 使用

在任意对话中写一个 `mermaid` 围栏：

````markdown
```mermaid
flowchart LR
  A[需求] --> B[设计]
  B --> C[实现]
```
````

围栏仍在流式输出时不接管，交还给普通代码块 —— 半截源码几乎必然解析失败。

## 兼容性

| 项 | 要求 |
| --- | --- |
| DSH | `>=0.2.2-rc.1`（声明于 `engines.dsh`） |
| Node.js | `>=24.9.0` |
| 平台 | Web（`dsh.client.platform: web`） |

## 开发

```bash
npm install
npm run build     # 打包 runtime + 内联字体子集 + 生成 lib/client.js
npm run check     # 语法自检
```

| 路径 | 说明 |
| --- | --- |
| `runtime/` | 手写源：手绘引擎、Mermaid 接入、Client 半区 |
| `scripts/build.mjs` | esbuild 打包 + 字体 data URI 内联 + 内容哈希 |
| `lib/` | **构建产物**，由 `npm run build` 生成，勿手改 |
| `assets/` | Excalifont 子集与 Xiaolai GB2312 子集（woff2） |
| `docs/DETAIL.md` | 插件详情页文档 |
| `locale/` | 8 种语言的标题与描述 |

## 发布

使用 **GitHub Actions + npm Trusted Publishing（OIDC）**，无需在仓库中保存 npm token。

### 0. 首次发布的引导（只做一次）

npm 无法为一个**尚不存在**的包配置 Trusted Publisher —— 包的设置页本身要先存在。二选一：

```bash
# 方案 A（推荐）：用 staged publish 创建占位版本，不产生可用代码
npm i -g npm@^11.15.0          # stage publish 需要 11.15.0+
npm stage publish              # 创建 0.0.0-stage 占位并进入暂存队列
```

```bash
# 方案 B：本地用 granular access token 真发一次，随后立即撤销该 token
npm login
npm publish --access public
```

包创建后，立刻在 npmjs.com 的包设置里绑定 Trusted Publisher，并在 **2 天内**完成一次成功的 OIDC 发布（新绑定关系闲置两天会失效）。

> **注意 `Allowed actions`**：2026-09-03 之后新建的 Trusted Publisher 默认**只**允许 `npm stage publish`，不允许 `npm publish`。本仓库的 workflow 用的是 `npm publish`，因此绑定时必须**额外勾选 "Allow npm publish"**，否则 CI 会报 `ENEEDAUTH` / 权限不足。

### 1. 常规发布

```bash
npm version patch        # 或 minor / major
git push --follow-tags
```

推送 `v*` 标签即触发 `.github/workflows/publish.yml` 自动发布；也可在 Actions 页面用 `workflow_dispatch` 手动触发（此时不校验 tag 与版本号）。

Trusted Publisher 绑定项：

- Publisher: **GitHub Actions**
- Organization or user: `shahow98`
- Repository: `shahow98/dsh-mermaid-sketch`
- Workflow filename: `publish.yml`
- Environment: 留空
- Allowed actions: 勾选 **Allow npm publish**（默认只勾选了 `npm stage publish`）

若只想保留更安全的暂存流程，可**不勾选** `Allow npm publish`，改为把 workflow 最后一步从 `npm publish --access public` 换成 `npm stage publish` —— 但那样每次发版都需人工在 npmjs.com 用 2FA 批准。

## 许可证

[MIT](LICENSE)。打包内含 Mermaid（MIT）、Excalifont（OFL-1.1）、Xiaolai（OFL-1.1），
完整声明见 [`lib/mermaid-sketch-runtime.LEGAL.txt`](lib/mermaid-sketch-runtime.LEGAL.txt)。

## English

Hand-drawn, Excalidraw-style rendering of Mermaid fences in DeepSeek Harness chat.
Mermaid keeps parsing and layout; this plugin re-inks the resulting geometry with a
sketch pass (jittered double strokes, hachure fills, handwritten fonts). Includes a
diagram/source toggle, a fullscreen viewer with cursor-anchored zoom (25%–400%),
drag-to-pan and arrow-key panning, SVG export, and light/dark theme following. A 3.5 MB runtime (bundling Mermaid) is
served by the Host and imported only when a diagram first appears. Requires DSH
`>=0.2.2-rc.1` and Node.js `>=24.9.0`.
