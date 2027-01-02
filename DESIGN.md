# 命语 V2（Mingyu V2）· 时月东方（SYDF）设计系统规范（DESIGN.md）

> 权威来源：`src/styles/tokens.css`、`src/styles/tailwind.css`、`src/styles/app-controls.css`、`src/styles/app-effects.css`、`src/styles/app-workspace-responsive.css`、`src/styles/result-workbench.css`、`src/app/components/boards/shared/boards-common.css`、`src/web/remote-asset-manifest.ts`、`src/web/remote-skin-data.json`、`src/app/views/FoldableDuoDock.tsx` 及 `../sydf/assets/skins.json`。  
> 本规范**独立于 `orange-ui-web`**，专为高密度术数排盘工作台、AI 解读分栏与可换肤牌面生态定制；可直接上传注册为 Stitch Design System 节点。

---

## 1. 品牌定位与设计原则

- **双品牌解耦**（`src/brand-config.ts`）：开源标准构建为「**命语**」（印章字「命」，默认主色 `blossom` 朱砂）；通过构建期 `VITE_*` 环境变量（`VITE_APP_NAME`、`VITE_ASSET_ORIGIN`、`VITE_DEFAULT_THEME`、`VITE_CUSTOM_EDITION`）一键切换为「**时月东方**」等定制版。
- **气质定位**：温润东方纸感 + 现代工作台克制感。避免“黑底霓虹玄学风”或厚重复古花边；用低饱和宣纸/素底衬托高对比干支盘面与朱砂/松青/青黛/琥珀/紫檀五色点缀。
- **核心原则**：
  1. **语义令牌单一真源**：所有内置色盘与远程皮肤共用同一套语义 CSS 变量（`--surface-*`、`--text-*`、`--accent-*`、`--border-*`），组件不得硬编码死色值。
  2. **盘面优先、AI 协同**：结果页采用可折叠/可展开的双栏工作台（左盘右提示词/AI 对话），大屏与折叠屏双段视口并排，窄屏转为底栏 + 全屏 AI 层。
  3. **数字与干支绝对对齐**：所有日期、时刻、干支表格与宫位编号强制 `tabular-nums`。
  4. **隐私边界**：注册 Stitch 或做外部评审时**严禁**上传真实出生时间、个人档案、命例截图或密钥，一律使用虚构示例数据。

---

## 2. 色彩系统（5 套内置色盘 × 浅/深双模）

主题通过根节点属性切换：
- 亮/暗模式：`:root[data-theme='light']` / `:root[data-theme='dark']`；未显式设置时通过 `@media (prefers-color-scheme: dark)` 跟随系统。
- 色盘切换：默认 `blossom`（朱砂），其余 4 套通过 `:root[data-accent-theme='<id>']` 覆盖（定义于 `src/styles/tokens.css` 与 `src/web/workspace/workspace-preferences.ts`）。

### 2.1 中性文本与功能色（5 套内置色盘共享）

| 语义令牌 | 浅色模式 | 深色模式 | 用途 |
| :--- | :--- | :--- | :--- |
| `--text-strong` | `#1c1917` | `#f5f1ea` | 页面标题、核心干支与强强调文字 |
| `--text-primary` | `#292524` | `#e4ded4` | 正文、卡片主内容 |
| `--text-secondary` | `#57534e` | `#b5ada2` | 次级说明、次按钮文字 |
| `--text-muted` | `#6c655f` | `#a69d93` | 标签、弱化元信息、未选 Tab |
| `--text-soft` | `#736c63` | `#948b82` | 占位符、分隔符号 |
| `--danger-text` | `#b42318` | `#f98072` | 报错、警示徽标、忌神/凶象提示 |
| `--success-text` | `#266847` | `#6cd49f` | 成功状态、吉象/正共振提示 |
| `--accent-contrast` | `#ffffff` | `#ffffff` | 主按钮实心底色上的反白文字 |
| `--backdrop-scrim` | `rgba(24, 21, 18, 0.46)` | `rgba(10, 9, 8, 0.7)` | 弹窗与底部抽屉遮罩 |

### 2.2 五套内置色盘对比（`blossom` 为默认）

| 色盘 ID（名称） | 模式 | `--accent` | `--accent-strong` | `--accent-hover` | `--accent-deep` | `--secondary` | `--surface-page` → `end` | `--surface-base` | `--accent-surface-solid` | `--border-soft` | `--border-strong` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `blossom`（朱砂） | Light | `#b83b2b` | `#9e2d20` | `#832216` | `#7a2115` | `#9a7740` | `#f6f3ec` → `#eee9de` | `#fffdfa` | `#faf1ee` | `rgba(120,108,92,.12)` | `rgba(100,88,72,.22)` |
| `blossom`（朱砂） | Dark | `#e06b57` | `#c24632` | `#ab3b28` | `#f4a496` | `#c9a461` | `#111110` → `#171513` | `#1b1a18` | `#361a16` | `rgba(185,173,156,.12)` | `rgba(205,192,174,.22)` |
| `jade`（松青） | Light | `#1f6f5b` | `#185c4b` | `#12493b` | `#114235` | `#5d8a78` | `#f1f6f3` → `#e7f0eb` | `#fafdfb` | `#eaf5f0` | `rgba(74,110,96,.12)` | `rgba(58,92,78,.22)` |
| `jade`（松青） | Dark | `#68be9f` | `#226b54` | `#195643` | `#8adbc0` | `#92c2ae` | `#0e1412` → `#141d19` | `#151e1b` | `#193028` | `rgba(162,196,182,.12)` | `rgba(182,214,200,.22)` |
| `indigo`（青黛） | Light | `#2b5b84` | `#21496b` | `#183854` | `#163652` | `#5c82a3` | `#f1f5f9` → `#e6edf5` | `#fafcfe` | `#ecf3f9` | `rgba(78,102,126,.12)` | `rgba(62,86,110,.22)` |
| `indigo`（青黛） | Dark | `#7da9cf` | `#2d5c86` | `#23496b` | `#9cc6eb` | `#96b4cc` | `#0e1319` → `#141b24` | `#151c24` | `#1c2b3a` | `rgba(162,186,210,.12)` | `rgba(182,206,228,.22)` |
| `amber`（琥珀） | Light | `#a6621a` | `#8c4f12` | `#703d0c` | `#66370a` | `#b5893e` | `#f8f4ec` → `#f0e8d8` | `#fdfbf6` | `#f9f1e4` | `rgba(126,102,70,.12)` | `rgba(108,84,52,.22)` |
| `amber`（琥珀） | Dark | `#dba458` | `#9c6118` | `#814f11` | `#efc68b` | `#d1b27e` | `#14120e` → `#1c1812` | `#1d1a14` | `#36291a` | `rgba(206,186,154,.12)` | `rgba(222,202,170,.22)` |
| `violet`（紫檀） | Light | `#6c4678` | `#583563` | `#45274f` | `#3f2249` | `#8e6d9c` | `#f6f2f8` → `#ede6f2` | `#fcfafd` | `#f4eef7` | `rgba(112,92,122,.12)` | `rgba(94,74,104,.22)` |
| `violet`（紫檀） | Dark | `#b896c7` | `#734c82` | `#603d6e` | `#d8b8e6` | `#bfa3c9` | `#131017` → `#1a1520` | `#1b1721` | `#2d2234` | `rgba(190,175,206,.12)` | `rgba(208,194,224,.22)` |

> 背景画布采用双径向淡晕叠加线性渐变（`12% 0%` 主色晕 `36%` + `88% 0%` 辅色晕 `34%` + `--surface-page` → `--surface-page-end`）；深色主色 `accent` 相对亮色提高明度、`accent-strong` 保留实心按钮稳重感。  
> 交互状态统一由 `color-mix(in srgb, ...)` 派生：`--state-idle-surface`、`--state-hover-surface`、`--state-selected-surface`、`--state-selected-surface-strong`、`--state-selected-text: var(--accent-deep)`。

### 2.3 五行专属语义色（盘面通用）

| 五行 | 令牌 | 浅色 | 深色 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| 木 | `--wuxing-mu` | `#2d7a53` | `#68c996` | 绑定 `[data-wuxing='木']` |
| 火 | `--wuxing-huo` | `#dc2626` | `#ff5e54` | 绑定 `[data-wuxing='火']` |
| 土 | `--wuxing-tu` | `#754629` | `#b5835a` | 绑定 `[data-wuxing='土']` |
| 金 | `--wuxing-jin` | `#9a6a00` | `#f5cd45` | 绑定 `[data-wuxing='金']` |
| 水 | `--wuxing-shui` | `#2563eb` | `#4da6ff` | 绑定 `[data-wuxing='水']` |

> 用户可切换**单色模式**（`:root[data-wuxing-color='mono'] [data-wuxing] { color: inherit; }`），因此五行信息**绝不能只靠颜色传达**，必须同时展示干支/五行文字标签。

### 2.4 Tailwind CSS v4 语义映射（`src/styles/tailwind.css`）

通过 `@theme inline` 绑定 CSS 变量，确保 Tailwind 类（`bg-card`、`text-primary-strong`、`border-border-contrast` 等）随色盘与远程皮肤实时联动：
- `--color-background` → `--surface-page`；`--color-card` → `--surface-base`；`--color-popover` → `--surface-elevated-strong`
- `--color-foreground` → `--text-strong`；`--color-card-foreground` → `--text-primary`；`--color-content-secondary` → `--text-secondary`；`--color-muted-foreground` → `--text-muted`；`--color-subtle-foreground` → `--text-soft`
- `--color-primary` → `--accent`；`--color-primary-strong` → `--accent-strong`；`--color-primary-hover` → `--accent-hover`；`--color-primary-deep` → `--accent-deep`；`--color-primary-foreground` → `--accent-contrast`
- `--color-accent` → `--state-selected-surface-strong`；`--color-accent-foreground` → `--state-selected-text`；`--color-hover` → `--state-hover-surface`
- `--color-destructive` → `--danger-text`；`--color-border` / `border-strong` / `border-contrast`；`--color-ring` / `ring-soft`；`--color-scrim` → `--backdrop-scrim`

---

## 3. 远程皮肤协议（`sydf` × `mingyuv2`）

仅当配置 `VITE_ASSET_ORIGIN`（如 `https://assets.sydf.cc`）时启用远程皮肤，由 `src/web/remote-asset-manifest.ts` 拉取校验 `/theme-assets-manifest.json` 后动态注入 `<style id="mingyu-remote-skin-tokens">`。

- **白名单校验**：仅允许 `src/web/remote-skin-data.json` 中定义的 46 个令牌（涵盖 `--accent*`、`--secondary*`、`--highlight-soft`、`--surface-*`、`--ws-canvas`、`--border*`、`--backdrop-scrim`、`--text-*`、`--state-*`、`--danger-text`、`--success-text`）；颜色值须通过正则校验（hex / rgb / rgba / hsl / hsla / transparent / currentColor），`--surface-base-rgb` 须为 3 组数字；禁止注入任意 CSS 属性或 URL。
- **清单限额**：单文件 ≤ 8 MB、单包 ≤ 128 MB、包总数 ≤ 64、单包文件 ≤ 1024、总文件 ≤ 8192；路径强制匹配 `theme.json | (logo|banner).webp | cards/.../*.webp`。
- **当前 11 套远程皮肤概览**（源：`../sydf/assets/skins.json`）：

| 皮肤 ID | 展示名 | 三色色卡 (`swatches`) | 浅色底 / 主色 | 深色底 |
| :--- | :--- | :--- | :--- | :--- |
| `shi` | 时 | `#d97ca4` / `#b6815e` / `#fff4f8` | `#fff4f8` / `#d97ca4` | `#21181d` |
| `yue` | 月 | `#8368ab` / `#a98252` / `#f3f2f5` | `#f3f2f5` / `#8368ab` | `#1c1a20` |
| `dong` | 东 | `#a46f52` / `#a47948` / `#f2eee7` | `#f2eee7` / `#a46f52` | `#1d1b18` |
| `fang` | 方 | `#477c7b` / `#a17c49` / `#f5f1e8` | `#f5f1e8` / `#477c7b` | `#171e1d` |
| `shanhaijing` | 山海经 | `#3f7470` / `#a88349` / `#f4eedf` | `#f4eedf` / `#3f7470` | `#191d1b` |
| `sacred-milk-dragon` | 神圣奶龙 | `#e5a100` / `#4b9c5c` / `#fffbeb` | `#fffbee` / `#d48e00` | `#1c1810` |
| `lan-yu` | 大肥鱼 | `#4d6bfe` / `#6c63c7` / `#f5f7ff` | `#f5f7ff` / `#4d6bfe` | `#111522` |
| `doujie` | 豆姐 | `#2196f3` / `#d4846a` / `#f0f8ff` | `#eff7ff` / `#1e88e5` | `#0f1822` |
| `gpt` | 大白龙 | `#8468f0` / `#7b96bf` / `#f6f7fc` | `#f5f6fc` / `#7e62eb` | `#121421` |
| `claude` | 克劳德 | `#d45c2a` / `#c28c36` / `#fcf5ed` | `#fcf5ed` / `#d45c2a` | `#1d1613` |
| `linguang` | 粼光 | `#10b981` / `#c5a059` / `#f4fbf7` | `#f4fbf7` / `#10b981` | `#07120e` |

- **配套牌面规格**：每套皮肤打包 `logo.webp`（可选 `banner.webp`）及 5 组无边框无字满幅牌面，统一为 **`360 × 540` WebP（2:3 竖版）**：78 张塔罗、36 张雷诺曼、60 张甲子神谕卡、24 张卢恩符文牌、45 张紫微牌（28 星曜 + 4 四化 + 13 组合）。设计牌桌/抽牌槽位时须锁定 `aspect-[2/3]` 并保留回退默认牌面（「蛋姐的豹」内置于主仓）。

---

## 4. 字体排印与字阶

- **字体族**：
  - `--font-family-sans`：`system-ui, -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif`
  - `--font-family-serif`：当前**指向 `var(--font-family-sans)`**（统一为清晰无衬线现代阅读体验，避免跨端衬线发虚）
  - `--font-family-mono`：`'SFMono-Regular', ui-monospace, 'Cascadia Mono', 'Menlo', monospace`
- **基准字号与行高**：正文 `--text-body: 0.875rem`（14px），次级 `--text-sm: 0.8125rem`（13px），标题基准 `--text-heading: 1rem`（16px），全局 `line-height: 1.55`，`letter-spacing: 0`；标题使用 `text-wrap: balance`，段落使用 `text-wrap: pretty`。
- **场景字阶约定**：
  - 页面主标题（`h1` / `.ws-page-title`）：桌面 `21–22px`（`font-semibold`，`tracking-[-0.02em]`），平板/折叠屏 `18–19px`（单行不换行）。
  - 报告摘要与章节标题：`.report-summary h2` `1.15rem`、`.report-section-title` `1.04rem`、盘面标题 `.board-title` `16px`。
  - 控件与表单：桌面 `13px`；**`<=520px` 窄屏下 `input`/`textarea` 强制 `16px`**（防止 iOS 自动放大）。
  - 胶囊/微标/底栏标签：`10.5px`（移动底栏标签）– `12px`（药丸、表头提示、元数据标签）；避免正文低于 `12px`。
  - 等宽与提示词预览：`pre` `0.88rem`，`code` `0.88em`。
- **数字对齐**：`td, th, time, [data-date-value], [data-time-value], input[type='date'], input[type='time'], .wb-subtitle` 均强制 `tabular-nums`。

---

## 5. 圆角、阴影、玻璃材质、动效与层级

### 5.1 圆角体系

| 令牌 | 值 | 对应场景 |
| :--- | :--- | :--- |
| `--radius-compact` | `6px` | 行内代码、紧凑小徽标、分段控件内滑块 |
| `--radius-control` | `9px` | 按钮、输入框、下拉触发器（Tab 容器 `10px`） |
| `--radius-inner` | `12px` | 品牌小印章、内嵌卡片、下拉菜单、移动端表单卡片 |
| Tailwind `rounded-xl` | `14px` | 紧凑表面 `.workspace-ui-surface.is-compact` |
| `--radius-page-card` | `16px` | 标准页面卡片、盘面卡片 `.board-card`、报告块 |
| `--radius-modal` | `20px` | 弹窗、平板 `.panel`、底部抽屉顶部 `22px 22px 0 0` |
| `--radius-pill` | `999px` | 药丸按钮、徽标、滚动条滑块、指示点 |

### 5.2 阴影与玻璃层

- **标准层级阴影**：`--shadow-sm` / `--shadow-card` / `--shadow-md` / `--shadow-lg` + 内高光描边 `--surface-highlight-inset`（浅色 `rgba(255,255,255,0.65)`，深色 `rgba(255,255,255,0.06)`）。
- **玻璃工具类**（`src/styles/app-effects.css`）：
  - `ws-glass-chrome`：`82%` 面板底色 + `blur(18px) saturate(1.35)`（菜单、浮层）
  - `ws-duo-glass`：`linear-gradient` 高光透明底 + `blur(24px) saturate(1.8)` + 细高光边框（折叠屏右下角悬浮导航 `FoldableDuoDock`），并在 `@media (forced-colors: active)` 下回退为 `1px solid CanvasText`。

### 5.3 动效与滚动衰减

- **时长与曲线**：`--motion-fast: 140ms`、`--motion-base: 200ms`、`--motion-slow: 260ms`；`--ease-standard: cubic-bezier(0.22, 1, 0.36, 1)`、`--ease-enter: cubic-bezier(0.16, 1, 0.3, 1)`。
- **核心入场**：`ws-fade-in`、`ws-dialog-in`、`ws-drawer-in`、`ws-popover-in`、`ws-sheet-up`、`ws-app-push`、`ws-skeleton-pulse`（骨架屏）。
- **无障碍动效**：`@media (prefers-reduced-motion: reduce)` 下全局关闭动画与过渡，骨架屏退化为静态 `bg-muted`。
- **滚动渐变**：横向/纵向溢出容器使用 `.ws-scroll-fade-x` / `.ws-scroll-fade-y`（支持 `animation-timeline: scroll()` 并提供 JS/CSS 回退）。

### 5.4 Z-Index 层级栈

| 层级 | 用途 |
| :--- | :--- |
| `z-1` / `z-2` / `z-6` | 局部控件与激活结果层 |
| `z-30` | 移动端粘性操作栏 |
| `z-860` / `z-880` | 移动全屏 AI 舞台 / 仪式操作 Dock |
| `z-1100` | 平板/折叠屏打开详情弹层时的助手层 |
| `z-1640` / `z-1650` | 展开式提示词/AI 聊天遮罩与浮窗 |
| `z-2200` | 自定义下拉菜单与底部选择 Sheet |
| `z-2400` | 边缘右滑返回指示器 |

---

## 6. 布局画布、响应式断点与折叠屏铰链避让

### 6.1 画布与视口

- 桌面主画布：`--ws-canvas: 1200px`；表单聚焦画布：`--workspace-canvas-form: 760px`；展开式 AI 阅读宽度：`760px–920px`。
- `index.html` 视口元数据：`width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content`（允许双指缩放，软键盘弹出时自动收缩可视区）。
- 档案侧栏 TabBar 变量：`--workspace-case-tabbar-height` 在 `<680px` 为 `36px`，`>=680px` 为 `50px`。

### 6.2 四态核心断点矩阵

| 形态 | 媒体查询 | 导航壳 | 结果页分栏策略 | 关键细节 |
| :--- | :--- | :--- | :--- | :--- |
| **手机窄屏** | `< 680px`（细节含 `<=520px` / `<=640px` / `<=379px`） | 底部固定栏（首页/命盘/占卜/我的）+ 顶栏返回 + 右滑返回手势 | 单栏；AI 对话切入 `fixed inset-0` 全屏层，隐藏底栏与页眉 | 隐藏冗余页头标题；表单输入 `16px`；操作按钮 `is-sticky-mobile` 吸底避让 `safe-area-inset-bottom`；键盘弹出隐藏底栏与首页快捷条 |
| **折叠屏 / 平板竖屏** | `680px – 1023px`（细分 `820–1023px`） | 右下角 Liquid Glass 悬浮导航 **`FoldableDuoDock`**（参考 Duo 设计） | 独立双栏滚动：`1fr / 216–248px`（常规）、`0.88–0.90fr / 366–398px+`（AI 模式）、`244–304px / 1fr`（合参） | 当打开详情抽屉或弹窗时 `DuoDock` 自动淡出禁用点击；滚动留白预留 `68–74px + safe-area-inset-bottom` |
| **双段折叠屏展开态（铰链避让）** | `680px – 1023px` 且 `(horizontal-viewport-segments: 2)` | `FoldableDuoDock` | `grid-template-columns: minmax(0, env(viewport-segment-right 0 0, 50%)) minmax(0, 1fr)` + `column-gap: max(0px, calc(env(viewport-segment-left 1 0, 50%) - env(viewport-segment-right 0 0, 50%)))` | 仅在非命录、非折叠、非全屏展开态启用；外层去左右 `padding-inline: 0`，左右窗格各自内缩 `12px` 与 `safe-area-inset-*`，**严禁让按钮/文本跨铰链渲染** |
| **桌面宽屏** | `>= 1024px` | 顶部栏（首页/运势/命盘/占卜/工具 + 全局档案切换 + 设置） | `1fr / 300–344px`（提示词模式）、`1.04fr / minmax(470px, 1.02fr)`（AI 模式）、`380–440px / 1fr`（合参） | 左右独立 `overflow-y: auto` 滚动；外边距 `6px 24px 0` |

> **容器查询**：结果页左盘面窗格声明 `container-type: inline-size`（`src/styles/result-workbench.css`），内部交互控制条（`@container (max-width: 480px)`）与塔罗牌阵（`@container (width >= 560px)`）按窗格实际宽度而非窗口宽度自适应。  
> **指针适配**：粗指针/无悬停设备（`(hover: none), (pointer: coarse)`）隐藏滚动条；细指针桌面悬停显示 `4–6px` 低对比滚动条。

---

## 7. 核心组件与术数盘面排版约束

- **工作台通用控件**（`src/styles/app-controls.css`）：
  - 按钮 `.workspace-ui-button`：标准高 `36px`（小号 `32px`），圆角 `9px`，按压 `scale(0.975)`，禁用 `opacity: 0.45`，文案强制 `whitespace-nowrap`。
  - 表单控件 `.workspace-ui-control`：标准高 `36px`（紧凑 `32px`），聚焦描边 `--border-contrast` + `3px` `--accent-surface` 光环；错误边框 `--danger-text`。
  - 分段切换与页签：`.workspace-ui-segmented` / `.workspace-ui-tabs` 置入 `--state-idle-surface` 槽位，激活项切换 `--state-selected-surface-strong` 与 `--accent-deep` 加粗文字（移动端横向可滑且隐藏滚动条）。
  - 自定义选择器：桌面浮出 `ws-glass-chrome` 下拉菜单；移动端转为底部 Sheet（顶部拖拽条 `36×4px`、最大高 `min(74dvh, 560px)`、列表项最小高 `48px`）。
- **盘面卡片体系**（`src/app/components/boards/shared/boards-common.css`）：
  - 外框 `.board-card`：桌面内边距 `16–20px`、`rounded-2xl`、单像素 `--border-soft`、微内高光与卡片阴影。
  - 元信息栅格 `.wb-meta-grid`：支持 1/2/3/4 列，弹窗内固定 2 列（窄屏或奇数末项跨整行 `grid-column: 1 / -1`）。
  - 徽标 `.wb-badge`：`default`（中性）、`accent`（主题强调）、`good`（`--success-text` 12% 透底）、`warn`（`--danger-text` 12% 透底）。
  - 术语点按触发 `.board-term-trigger`：虚线底纹（`underline decoration-dotted`），点击弹窗解释术数名词，绝不强插大段脚注破坏盘面密度。
  - 解读报告块（`.report-summary` / `.report-section`）：桌面独立圆角白卡；`<680px` 窄屏退化为无边框通栏底线分割（节省水平像素）。
  - 折叠节 `details.report-details.is-collapsible`：摘要行右置胶囊「展开 / 收起」。
- **交互约束**：
  - 高密度盘面（八字四柱大运流年、紫微十二宫网格、奇门九宫、六壬天地盘）必须包裹 `min-w-0`，防止横向撑爆 Grid；表格宽列在窄屏内局域滚动，不得导致页面级水平溢出。
  - 品牌印章 `renderBrandSeal`：导航 `34px`（移动 `28px`），首页 Hero `76–88px`（加载皮肤 Logo 后 `96–112px`），无皮肤时自动回退单字印章（如「命」）。

---

## 8. 无障碍与设计禁区（Do / Don't）

### ✅ 应当遵循（Do）
- 保持浅/深双模及 5 套内置色盘 + 11 套远程皮肤全部走语义变量，新增视觉组件同步核对 `blossom` 与深色 `jade`/`violet` 对比度。
- 为所有交互元素保留 `:focus-visible` `2px solid var(--accent)`（`offset: 2px`）聚焦环。
- 同时用文字/符号与颜色表达五行、吉凶与共振态，兼容色觉障碍与单色五行模式。
- 在 `680–1023px` 双段折叠屏设计中验证左盘右栏各自在铰链一侧，预留 `column-gap` 与安全区。
- 为牌卡/占卜图位使用 `2:3` 竖版比例并保留加载占位与回退默认牌面。

### ❌ 严禁出现（Don't）
- 严禁在 `index.html` 添加 `maximum-scale=1.0` 或 `user-scalable=no` 锁死缩放。
- 严禁硬编码 `#000` / `#fff` 背景或写死单色系 Tailwind 类（如 `bg-slate-950`、`text-gray-800`）绕开皮肤变量。
- 严禁让高密度盘面外层缺失 `min-w-0` 或直接把表格写死固定像素宽度撑破手机/折叠屏单窗格。
- 严禁把旧版 V1（`src/styles.css` 9,839L）的浮夸紫粉渐变或厚重阴影回流至 V2 规范。
- 严禁把 `mingyu`（V2）混用 `orange-ui-web` 令牌或将 `sydf` 皮肤资源直接提交至公开主仓。
- 严禁在 Stitch 画布、截图或公开评审稿中出现真实用户的姓名、出生日期、城市经纬度、档案备注或 API Key。
