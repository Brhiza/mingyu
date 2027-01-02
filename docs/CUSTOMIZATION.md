# 命语 V2 品牌与皮肤自定义指南

[命语（Mingyu V2）](https://github.com/Brhiza/mingyu)的工作台由 `src/app/` 中的 React 组件实现，Vite 将网页和 Worker 静态资源构建到 `dist/`。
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
| `VITE_APP_ORIGIN` | 空（按请求来源解析） | 站点公开访问域名（用于 API 文档、OpenAPI 与分享链接） |
| `VITE_ASSET_ORIGIN` | 空（不启用远程皮肤） | 远程皮肤资源站根地址；需为不含路径与查询参数的 `https://` 纯源地址（例如 `https://assets.example.com`） |
| `VITE_DEFAULT_THEME` | `blossom` | 新用户首次打开时的默认主题 ID（内置 5 套东方配色：`blossom` 朱砂 / `jade` 松青 / `indigo` 青黛 / `amber` 琥珀 / `violet` 紫檀）；配合 `VITE_ASSET_ORIGIN` 也可直接指定远程皮肤 ID |
| `VITE_MERIT_BOX_URL` | 空（不显示按钮） | 功德箱 / 赞助页面链接；留空则不在界面显示功德箱入口 |
| `VITE_BUILTIN_AI_ENABLED` | `false` | 设为 `true` 时前端默认提示可使用站点内置免填 Key AI 代理（需配合服务端变量） |
| `VITE_CUSTOM_EDITION` | `false`（配置 `VITE_ASSET_ORIGIN` 后自动开启） | 设为 `true` 时启用扩展定制标识（注：「时月神谕」为原创内置神谕体系，默认包含在工作台中） |

---

## 二、Cloudflare Workers 运行时变量与内置 AI

在 `wrangler.jsonc` 的 `vars` 或 Cloudflare Secret 中配置：

| 变量名 | 说明 |
| :--- | :--- |
| `ENABLED_METHODS` | 逗号分隔的开放术数方法列表（例如 `bazi,ziwei,liuyao`）；留空表示开放方法注册表中的全部方法 |
| `ACCESS_TOKEN` | 建议使用 `wrangler secret put ACCESS_TOKEN` 写入；设置后 `/api/*` 与 `/mcp` 须携带 `Authorization: Bearer <令牌>`。内置 AI 可用专用令牌覆盖 |
| `MINGYU_MCP_MODE` | 同时适用于 Workers `/mcp` 与本地 stdio MCP 的默认工具注册模式：`full`（全量工具）或 `router`（精简 4 工具路由模式） |
| `CORS_ORIGIN` | 支持单个来源、`*` 或逗号分隔的多来源白名单，例如 `https://app.example.com,https://admin.example.com`。配置白名单后，响应仅回显匹配的请求来源。未配置时 HTTP API 的 CORS 响应允许 `*`，带 `Origin` 的实际 MCP 请求仅允许同源 |
| `AI_BUILTIN_ENABLED` | 服务端设为 `true` 后开启 `/api/ai/status` 与 `/api/ai/chat` 流式代理 |
| `AI_API_KEY` | 站内内置 AI 调用的上游模型 API Key（请用 Secret 存储，勿写进公开配置） |
| `AI_BASE_URL` | 上游 OpenAI 兼容接口地址，默认要求 HTTPS。环回地址允许 HTTP |
| `AI_ALLOW_INSECURE_HTTP` | 设为 `true` 可使用非环回 HTTP 上游 |
| `AI_API_TYPE` | 上游 Chat Completions 流式协议，设为 `openai` 或 `chat`，也可省略 |
| `AI_MODEL` | 上游模型 ID |
| `AI_FALLBACK_MODEL` | 主模型限流、5xx 或超时时自动切换的兜底模型 ID，支持逗号分隔列表（自动去重） |
| `AI_STREAM_MODE` | 传输模式：默认 `stream`（全流式）；`fallback-stream`（主模型非流式完整校验、最后兜底模型流式）；`non-stream`（全部非流式） |
| `AI_MAX_TOKENS` | 单次生成最大输出 Token 上限（正整数，默认 `4096`，硬上限 `32768`） |
| `AI_TEMPERATURE` | 覆盖默认生成温度（0–2）；未设置时对 `gemma` / `flash-lite` 系列默认启用 `0.35`，填 `off` 恢复上游默认 |
| `AI_SYSTEM_PROMPT` | 可选追加的系统提示词前缀 |
| `AI_TRUSTED_ORIGINS` | 内置 AI 的来源白名单（逗号分隔）。已配置令牌时，同时校验令牌与请求来源。只配置白名单时，匹配来源可免令牌使用 |
| `AI_ACCESS_TOKEN` | 内置 AI 专用访问令牌，优先于 `ACCESS_TOKEN`。可在网页 AI 设置中保存站点访问令牌 |
| `AI_REQUIRE_TOKEN` | 设为 `true` 后必须配置并验证 `AI_ACCESS_TOKEN` 或 `ACCESS_TOKEN` |

同源网页使用内置 AI 时，可将站点来源（例如 `https://mingyu.example.com`）写入 `AI_TRUSTED_ORIGINS`。若要限制为持有令牌的用户，将 `AI_REQUIRE_TOKEN` 设为 `true`，并通过 Cloudflare Secret 设置 `AI_ACCESS_TOKEN` 或 `ACCESS_TOKEN`。未配置来源白名单时，内置 AI 需要有效令牌。

公开部署时，在站点的 Cloudflare WAF 中为 `POST /api/ai/chat` 添加速率限制规则。可按来源 IP 计数，按站点流量和上游额度设定阈值与周期，超限时选择 Block。 [Cloudflare 速率限制规则示例](https://developers.cloudflare.com/waf/rate-limiting-rules/use-cases/)

```text
(http.request.uri.path eq "/api/ai/chat" and http.request.method eq "POST")
```

> 提示：核心排盘计算、档案管理与多术数合参主要在浏览器本地执行；远程 Workers 仅承载静态资源、轻量 API 与 `/mcp` 端点，正常个人与中小流量完全符合 Cloudflare Workers 免费额度。

---

## 三、自定义远程皮肤（`VITE_ASSET_ORIGIN`）

如果希望在不增大主源码仓体积的前提下，为站点提供多套视觉皮肤、Logo/横幅或配套牌面，只需将静态图片托管到 **Cloudflare Pages** 或 **Cloudflare R2**（开启 CORS），再把 `VITE_ASSET_ORIGIN` 指向该资源站域名。

可参考公开的静态皮肤资源仓示例：[`Brhiza/sydf`](https://github.com/Brhiza/sydf)。

### 1. 资源站目录结构约定

```text
assets-root/
├── _headers
├── theme-assets-manifest.json
└── divination-themes/
    └── <skinId>/                      # 仅允许小写字母、数字与连字符（^[a-z0-9-]+$）
        ├── logo.webp                  # 站点 Logo
        ├── banner.webp                # 主题横幅
        └── cards/
            ├── tarot/
            │   ├── back.webp          # 共用牌背
            │   └── 000.webp .. 077.webp
            ├── lenormand/
            │   └── 01.webp .. 36.webp
            ├── runes/                   # 可选：古弗萨克 24 枚卢恩符文牌面
            │   ├── back.webp            # 可选：卢恩专用牌背（不提供时复用 tarot/back.webp）
            │   └── 01.webp .. 24.webp   # 也兼容 001.webp .. 024.webp 或 fehu.webp 等符文 ID
            ├── ziwei-cards/             # 可选：紫微牌 45 张配套插画
            │   ├── back.webp            # 可选：紫微牌专用牌背（不提供时复用 tarot/back.webp）
            │   ├── 01.webp .. 28.webp   # 14 主星、8 吉辅与 6 煞曜
            │   ├── sihua/               # 四化牌象：{lu,quan,ke,ji}.webp
            │   └── combinations/        # 星曜组合：<组合 ID>.webp
            └── oracle/                  # 可选：神谕卡套牌封面
                └── 01.webp .. 60.webp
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
      "fingerprint": "ab1c7a8f0f4ea8414e76",
      "bytes": 45801,
      "files": [
        { "path": "/divination-themes/yue/logo.webp", "bytes": 12345, "hash": "a11920865237ed74535032faa83c094b77a269d7e9eb9e0bf4c41e2761b88c99" },
        { "path": "/divination-themes/yue/banner.webp", "bytes": 23456, "hash": "0beae27ecf9381992486709c4f4bb30768e0ff68bc78e4975e681bb391ea16e2" },
        { "path": "/divination-themes/yue/cards/tarot/back.webp", "bytes": 10000, "hash": "98ee266bcb939f6c4918af779dc1a6cedab0027617b922f9ba31aa83698153a8" }
      ]
    }
  }
}
```

- `skins`：动态注册到「设置 → 外观配色」的远程皮肤定义，支持浅色（`light`）与深色（`dark`）CSS 变量覆盖（仅限 `--*` 变量名）。
- **皮肤 ID 与展示名解耦**：`id` 决定资源目录与本地缓存键，`label` 决定前台显示名称；改名只需更新清单中的 `label`（例如 `sydf` 仓的 `shi` 时、`yue` 月、`dong` 东、`fang` 方、`shanhaijing` 山海经、`lan-yu` 大肥鱼），无需修改目录路径，不影响已有用户缓存。
- `packages`：`theme:<skinId>` 为皮肤资源包。

示例中的哈希用于说明格式。发布前，从资源站根目录运行以下命令，按列出的路径读取实际文件，更新字节数、SHA-256 和资源包指纹。资源包指纹取按路径排序的文件清单的 SHA-256 前 20 位。

```bash
node --input-type=module <<'NODE'
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const manifestPath = 'theme-assets-manifest.json';
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

for (const pack of Object.values(manifest.packages)) {
  pack.files = pack.files.map(({ path }) => {
    const data = readFileSync('.' + path);
    return { path, bytes: data.length, hash: sha256(data) };
  }).sort((a, b) => a.path.localeCompare(b.path, 'en'));
  pack.bytes = pack.files.reduce((total, file) => total + file.bytes, 0);
  pack.fingerprint = sha256(JSON.stringify(pack.files)).slice(0, 20);
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
NODE
```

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
```
