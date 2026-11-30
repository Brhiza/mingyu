# 命语 V2 品牌与皮肤自定义指南

命语（Mingyu V2）采用**“纯源码开源主仓 + 环境变量驱动定制”**架构：
- **默认部署**：直接基于本仓库一键部署到 **Cloudflare Workers（免费额度即可运行）**，无需 Docker 或自建服务器，产出即为标准版「命语」。
- **品牌与皮肤定制**：无需修改源码或维护单独分支，只需在构建与运行时传入环境变量，即可拥有自己的站点名称、域名、配色主题、远程皮肤、定制牌面、内置 AI 代理与功德箱入口。

---

## 一、构建期品牌环境变量（`VITE_*`）

在 Cloudflare Workers 构建命令或本地打包前设置以下环境变量：

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `VITE_APP_NAME` | `命语` | 应用简称（导航栏、标题、默认档案前缀等） |
| `VITE_APP_FULL_NAME` | 同 `VITE_APP_NAME` | 应用完整名称（浏览器标题与安装信息） |
| `VITE_APP_SLOGAN` | `观四时之命，译数术之语`（站名为命语时） | 首页或关于页展示的品牌副标题 |
| `VITE_APP_SEAL_CHAR` | `VITE_APP_NAME` 首字（默认 `命`） | 东方印章徽标显示的单字 |
| `VITE_APP_ORIGIN` | `https://sydf.cc` | 站点公开访问域名（用于 API 文档、OpenAPI 与分享链接） |
| `VITE_ASSET_ORIGIN` | 空（不启用远程皮肤） | 远程皮肤与扩展牌组资源站根地址，例如 `https://assets.example.com` |
| `VITE_DEFAULT_THEME` | `blossom` | 新用户首次打开时的默认主题 ID（内置 5 套东方配色：`blossom` 朱砂 / `jade` 松青 / `indigo` 青黛 / `amber` 琥珀 / `violet` 紫檀）；配合 `VITE_ASSET_ORIGIN` 也可直接指定远程皮肤 ID |
| `VITE_MERIT_BOX_URL` | 空（不显示按钮） | 功德箱 / 赞助页面链接；留空则不在界面显示功德箱入口 |
| `VITE_BUILTIN_AI_ENABLED` | `false` | 设为 `true` 时前端默认提示可使用站点内置免填 Key AI 代理（需配合服务端变量） |
| `VITE_CUSTOM_EDITION` | `false`（配置 `VITE_ASSET_ORIGIN` 后自动开启） | 设为 `true` 时启用扩展定制玩法入口与皮肤优先牌组选项（兼容旧别名 `VITE_SYDF_EDITION`） |

---

## 二、Cloudflare Workers 运行时变量与内置 AI

在 `wrangler.jsonc` 的 `vars` 或 Cloudflare Secret 中配置：

| 变量名 | 说明 |
| :--- | :--- |
| `ENABLED_METHODS` | 逗号分隔的开放术数方法列表（例如 `bazi,ziwei,liuyao`）；留空表示开放方法注册表中的全部方法 |
| `ACCESS_TOKEN` | 建议使用 `wrangler secret put ACCESS_TOKEN` 写入；设置后 `/api/*` 与 `/mcp` 须携带 `Authorization: Bearer <令牌>` |
| `MINGYU_MCP_MODE` | `/mcp` 默认工具注册模式：`full`（全量工具）或 `router`（精简 4 工具路由模式） |
| `CORS_ORIGIN` | 浏览器跨域允许的来源（默认 `*`） |
| `AI_BUILTIN_ENABLED` | 服务端设为 `true` 后开启 `/api/ai/status` 与 `/api/ai/chat` 流式代理 |
| `AI_API_KEY` | 站内内置 AI 调用的上游模型 API Key（请用 Secret 存储，勿写进公开配置） |
| `AI_BASE_URL` | 上游 OpenAI 兼容接口地址（如 `https://api.openai.com/v1`） |
| `AI_API_TYPE` | 上游 Chat Completions 流式协议，设为 `openai` 或 `chat`，也可省略 |
| `AI_MODEL` | 上游模型 ID |
| `AI_TRUSTED_ORIGINS` | 允许调用内置 AI 代理的 Origin 列表（逗号分隔）。配置后，无 Origin 的请求须通过 `ACCESS_TOKEN` 鉴权 |

> 提示：核心排盘计算、档案管理与多术数合参主要在浏览器本地执行；远程 Workers 仅承载静态资源、轻量 API 与 `/mcp` 端点，正常个人与中小流量完全符合 Cloudflare Workers 免费额度。

---

## 三、自定义远程皮肤与扩展牌组（`VITE_ASSET_ORIGIN`）

如果希望在不增大主源码仓体积的前提下，为站点提供多套东方视觉皮肤、Logo/横幅或定制牌面，只需将静态图片托管到 **Cloudflare Pages** 或 **Cloudflare R2**（开启 CORS），再把 `VITE_ASSET_ORIGIN` 指向该资源站域名。

可参考公开的静态皮肤与扩展牌组资源仓示例：[`Brhiza/sydf`](https://github.com/Brhiza/sydf)。

### 1. 资源站目录结构约定

```text
assets-root/
├── _headers
├── theme-assets-manifest.json
├── divination-themes/
│   └── <skinId>/                      # 仅允许小写字母、数字与连字符（^[a-z0-9-]+$）
│       ├── logo.webp                  # 站点 Logo
│       ├── banner.webp                # 主题横幅
│       └── cards/
│           ├── tarot/
│           │   ├── back.webp          # 共用牌背
│           │   └── 000.webp .. 077.webp
│           ├── lenormand/
│           │   └── 01.webp .. 36.webp
│           └── oracle/                # 可选：神谕卡套牌封面
│               └── 01.webp .. 60.webp
└── card-decks/                        # 可选：独立额外塔罗/雷诺曼牌组
    └── tarot/<deckId>/000.webp .. 077.webp
```

### 2. `theme-assets-manifest.json` 清单格式

站点启动与主题切换时会拉取 `${VITE_ASSET_ORIGIN}/theme-assets-manifest.json`（`version: 1`），按文件哈希进行本地持久缓存与增量更新：

```json
{
  "version": 1,
  "skins": [
    {
      "id": "yue",
      "label": "月",
      "swatches": ["#8368ab", "#a98252", "#f3f2f5"],
      "tokens": {
        "light": {
          "--accent": "#8368ab",
          "--accent-strong": "#674d8c"
        },
        "dark": {
          "--accent": "#b59cd8",
          "--accent-strong": "#cbb7ea"
        }
      }
    }
  ],
  "packageLabels": {
    "theme:yue": "月 · 皮肤"
  },
  "packages": {
    "theme:yue": {
      "fingerprint": "20位文件集合哈希",
      "bytes": 123456,
      "files": [
        { "path": "/divination-themes/yue/logo.webp", "bytes": 12345, "hash": "20位文件哈希" },
        { "path": "/divination-themes/yue/banner.webp", "bytes": 23456, "hash": "20位文件哈希" },
        { "path": "/divination-themes/yue/cards/tarot/back.webp", "bytes": 10000, "hash": "20位文件哈希" }
      ]
    }
  }
}
```

- `skins`：动态注册到「设置 → 外观配色」的远程皮肤定义，支持浅色（`light`）与深色（`dark`）CSS 变量覆盖（仅限 `--*` 变量名）。
- **皮肤 ID 与展示名解耦**：`id` 决定资源目录与本地缓存键，`label` 决定前台显示名称；改名只需更新清单中的 `label`（例如 `sydf` 仓的 `shi` 时、`yue` 月、`mo` 东、`xian` 方、`shanhaijing` 山海经、`lan-yu` 大肥鱼），无需修改目录路径，不影响已有用户缓存。
- `packages`：`theme:<skinId>` 为皮肤资源包，`deck:<deckId>` / `deck:lenormand-<deckId>` 为可选扩展牌组。

### 3. Cloudflare Pages `_headers` 示例

为确保浏览器正常跨域拉取并长效缓存图片（同时保证清单实时更新）：

```text
/*
  Access-Control-Allow-Origin: *
  Access-Control-Allow-Methods: GET, HEAD, OPTIONS

/theme-assets-manifest.json
  Cache-Control: no-cache

/divination-themes/*
  Cache-Control: public, max-age=31536000, immutable

/card-decks/*
  Cache-Control: public, max-age=31536000, immutable
```
