<p align="center">
  <img src="public/pwa-192x192.png" alt="命语 Logo" width="84" height="84" />
</p>

<h1 align="center">命语 V2 · Mingyu V2</h1>

<p align="center">
  <strong>观四时之命，译数术之语</strong>
</p>

<p align="center">
  开源、纯本地可运行、全链路可核验的 <strong>48 项术数排盘引擎</strong>与 <strong>AI 提示词工作台</strong>。<br>
  八字 · 紫微 · 西洋星盘 · 印占 · 宿曜 · 人类图 · 玛雅 · 奇门 · 六壬 · 卢恩 · 卜卦 · 择日风水
</p>

<p align="center">
  <a href="https://github.com/Brhiza/mingyu/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/Brhiza/mingyu?style=flat-square&color=0F766E&label=Release" /></a>
  <a href="https://github.com/Brhiza/mingyu/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Brhiza/mingyu/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="https://modelcontextprotocol.io/specification/2025-06-18/basic/transports"><img alt="MCP" src="https://img.shields.io/badge/MCP-Streamable_HTTP_%26_stdio-0891B2?style=flat-square" /></a>
  <a href="./LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square" /></a>
  <a href="https://sydf.cc"><img alt="Online" src="https://img.shields.io/badge/在线工作台-sydf.cc-6D5ACF?style=flat-square" /></a>
  <a href="https://linux.do"><img alt="LINUX DO" src="https://img.shields.io/badge/LINUX-DO-FFB003.svg?style=flat-square" /></a>
</p>

<p align="center">
  <strong>简体中文</strong> ·
  <a href="docs/README.zh-TW.md">繁體中文</a> ·
  <a href="docs/README.en.md">English</a> ·
  <a href="docs/README.ja.md">日本語</a> ·
  <a href="docs/README.ko.md">한국어</a> ·
  <a href="docs/README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://sydf.cc"><strong>🌐 在线使用 (sydf.cc)</strong></a> ·
  <a href="https://sydf.cc/api-docs">🔌 API 文档</a> ·
  <a href="https://sydf.cc/api-docs.md">🤖 AI 专用文档 (.md)</a> ·
  <a href="https://sydf.cc/llms.txt">📄 llms.txt</a> ·
  <a href="skills/mingyu/SKILL.md">⚡ Agent Skill</a> ·
  <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/Brhiza/mingyu"><strong>☁️ 一键部署 Cloudflare</strong></a>
</p>

> [!TIP]
> **不要让大模型“心算”命盘。** 命语 V2 用独立天文历法引擎与古籍规则证据层先算准盘面，再输出开箱即用的高质量 AI 提示词；普通用户打开网页纯本地即可使用，开发者可通过 Skill、远程 MCP、REST API 或离线单文件 CLI 直接接入。

<table>
  <tr>
    <td align="center" width="33.3%"><img src="docs/images/preview-bazi.png" alt="八字四柱排盘与提示词工作台" /><br><sub>八字四柱排盘与提示词预览</sub></td>
    <td align="center" width="33.3%"><img src="docs/images/preview-ziwei.png" alt="紫微十二宫方盘与四化流曜" /><br><sub>紫微十二宫方盘与四化流曜</sub></td>
    <td align="center" width="33.3%"><img src="docs/images/preview-tarot.png" alt="塔罗抽牌工作台与一键解盘" /><br><sub>塔罗抽牌与 AI 解盘工作台</sub></td>
  </tr>
</table>

---

## ⚡ 快速上手

- **网页使用（推荐 · 零配置免费）**：打开 **[sydf.cc](https://sydf.cc)**，浏览器纯本地排盘，生辰与历史记录不上传服务器。排完一键“**复制提示词**”（支持快捷跳转豆包、DeepSeek、ChatGPT、Gemini 等 8 大主流 AI），或在「**设置 → AI 模型**」填好接口与模型名开启站内流式对话。
- **AI 助手接入（Skill / 远程 MCP / 离线包）**：
  - 安装 Agent Skill（Claude Code / Codex / Cursor）：`npx skills add Brhiza/mingyu`
  - 远程 MCP 精简路由（推荐，仅 4 个核心工具，省约 97% 上下文）：`https://sydf.cc/mcp?mode=router`（全量模式：`https://sydf.cc/mcp`）
  ```json
  {
    "mcpServers": {
      "mingyu": {
        "type": "http",
        "url": "https://sydf.cc/mcp?mode=router"
      }
    }
  }
  ```
  - 在 [GitHub Releases](https://github.com/Brhiza/mingyu/releases) 下载独立 CLI `mingyu.mjs` 或离线 Skill 包 `mingyu-skill.zip`。也可使用 [Skill 包镜像](https://sydf.cc/downloads/mingyu-skill.zip)。运行离线 CLI 仅需 Node.js `>=22.0.0`。
- **一键私有化部署（Cloudflare Workers 免费额度可用）**：点击下方按钮关联 GitHub 即可拥有独立网页、HTTP API 与远程 MCP 端点。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Brhiza/mingyu)

<details>
<summary>展开查看 Workers 运行时环境变量与品牌定制（<code>VITE_*</code>）说明</summary>

- **运行时变量（[wrangler.jsonc](wrangler.jsonc) / Secret）**：`ENABLED_METHODS`（逗号分隔开放方法）、`ACCESS_TOKEN`（`/api` 与 `/mcp` Bearer 保护）、`MINGYU_MCP_MODE`（`router` / `full`）、`CORS_ORIGIN`、以及可选站内内置 AI 代理变量（`AI_BUILTIN_ENABLED`、`AI_API_KEY`、`AI_BASE_URL`、`AI_MODEL` 等）。
- **品牌定制变量**：`VITE_APP_NAME`、`VITE_APP_ORIGIN`、`VITE_ASSET_ORIGIN`、`VITE_DEFAULT_THEME`、`VITE_CUSTOM_EDITION` 等，完整说明见[品牌与皮肤自定义指南](docs/CUSTOMIZATION.md)。

</details>

- **在 Floo 上部署网页工作台**：[Floo](https://getfloo.com) 是供 Agent 构建与运行生产 Web 应用的平台（托管、Postgres、登录、定时任务与文件存储，均可通过 MCP 管理）。先构建静态站点，再让已连接 Floo MCP 的 Agent 部署构建产物：

  ```bash
  pnpm install --frozen-lockfile
  pnpm build:web   # 静态站点输出到 dist/
  ```

  将 Agent 连接到 Floo 的远程 MCP 服务 `https://api.getfloo.com/mcp`（OAuth，或使用 `Authorization: Bearer` 与你的 Floo API 密钥，环境变量 `FLOO_KEY`），然后让它把 `dist/` 作为静态 Web 应用部署到 Floo，并将未知路径回退到 `index.html`（单页应用路由）。网页工作台在浏览器本地排盘，因此静态托管即可完整使用；注意 HTTP API（`/api`）与远程 MCP（`/mcp`）端点目前由 Cloudflare Workers 入口（`src/worker.ts` / `wrangler.jsonc`）提供，不包含在静态部署中，需要这两个端点时请使用上方的一键部署。Floo 接入说明见 [Floo MCP 文档](https://getfloo.com/docs/guides/mcp)。

---

## ✨ 核心亮点

| 维度 | 说明 |
| :--- | :--- |
| **确定性天文排盘** | 基于 `astronomy-engine`、`caelus` 与 `tyme4ts`，内置离线中国省市区县经纬度，精确换算 24 节气、真太阳时、历史夏令时与晚子时，同输入永远同盘。 |
| **规则证据与原典** | 内置 362 条《穷通宝鉴》调候、71+50 项神煞、55 条紫微格局与飞星四化、完整《周易》64 卦、4096 条《焦氏易林》及 32 分片康熙字库，每条依据可核验。 |
| **考时边界与追问** | 未知时辰与时间范围原生展开全部候选分支并引导交叉考时；`repromptToken` 保证连续追问沿用原盘，随机占卜绝不重摇。 |
| **多体系合参工作台** | 支持 8 体系同屏合参、7 体系双人合盘、塔罗 / 雷诺曼 / 60 甲子神谕卡滑牌抽选与三山圣筶掷筶；本地 **IndexedDB** 自动留档（上限 5,000 条）并支持 JSON 备份恢复。 |
| **端侧神经路由与意图理解** | 内置纯 TypeScript 浏览器端多任务 INT8 量化模型（约 2.2 MiB gzip，按需懒加载、单次推理 `<1ms`），离线一次识别 48 项术数推荐、主题领域、解读框架、单双人关系、语义时间意图（与排盘流运窗口解耦）与情绪语气；未见测试集 48 术数路由 95%–96%、时间意图 69%–85%。 |
| **纯本地隐私开源** | MIT 协议全栈开源；网页端纯本地算、远程 API / MCP 完全无状态，生辰资料不入库。 |

---

## 🔮 48 项术数目录

[查看算法核验记录](docs/ALGORITHM-AUDIT.md)，了解星历与月相的外部对照、流派取法、已知偏差和离线复核命令。[48 项逐项核对表](docs/CORE-ALGORITHMS.md)列出排盘与提示词的对应字段、临界时刻和合盘评分样例。[本轮逐项复核索引](docs/audit-48/README.md)汇总修订、独立算例、复现命令与剩余边界。

| 分类 | 支持能力与接口标识 |
| :--- | :--- |
| **命理合参 (8 项)** | 八字排盘 (`bazi`)、八字双人合盘 (`bazi-synastry`)、八字紫微合参 (`bazi-ziwei`)、四柱反推 (`bazi-reverse`)、个人命录 (`minglu`)、周期运势 (`fortune`)、即时起盘 (`instant`)、玛雅历 (`maya`) |
| **紫微星象 (10 项)** | 紫微斗数 (`ziwei`)、紫微合盘 (`ziwei-synastry`)、七政四余 (`qizheng`)、七政四余出生范围 (`qizheng-range`)、西洋星盘 (`astrolabe`)、西洋星盘出生范围 (`astrolabe-range`)、西洋星盘合盘 (`astrolabe-synastry`)、印度占星 (`vedic`)、宿曜占星 (`suyao`)、人类图 (`human-design`) |
| **奇门六壬 (6 项)** | 奇门遁甲 (`qimen`)、奇门终身局 (`qimen-lifetime`)、大六壬 (`liuren`)、金口诀 (`jinkoujue`)、小六壬 (`xiaoliuren`)、太乙神数 (`taiyi`) |
| **占卜灵签 (13 项)** | 六爻 (`liuyao`)、梅花易数 (`meihua`)、塔罗 (`tarot`)、雷诺曼 (`lenormand`)、紫微牌 (`ziwei-cards`)、牙牌神数 (`yapai`)、随机起卦 (`random-divination`)、三山国王灵签 (`ssgw`)、三山圣筶 (`sanshan-shengbei`)、诸葛神数 (`zhuge`)、卢恩符文 (`runes`)、古典卜卦 (`horary`)、数字能量 (`number-energy`) |
| **风水择日 (5 项)** | 八宅 (`bazhai`)、玄空飞星 (`xuankong`)、阳宅风水 (`residential`)、黄历择日 (`almanac`)、历法与天文 (`calendar`) |
| **姓名典籍 (6 项)** | 姓名分析 (`chinese-name`)、中文起名 (`chinese-naming`)、周易经文 (`zhouyi`)、汉字查询 (`character-query`)、五运六气 (`wuyun-liuqi`)、皇极经世 (`huangji-jingshi`) |

> 工作台另内置 **60 甲子神谕卡**与 Web Worker 后台秒级出生范围扫描（`qizheng-range` / `astrolabe-range`）。

### 一张盘，用不同流派解读

在「设置 → 历法与流派 → 解读流派与断法」按术数勾选，或打开当前页的「流派设置」「占卜设置」。勾选次序决定各法的取证顺序。占卜结果页可点「解读流派」在原盘上换法，随机占法要等抽取完成后再选。若要改变起局、历法或校时规则，请修改对应排盘参数重新起盘。

44 项支持初排选择，随机占法另按抽中的子盘选择。用 `GET /api/prompts?method=zhouyi` 查可用标识和取证步骤。举例来说，周易查询里加上 `"prompt":{"schools":["jingfang","yili"]}`，提示词会先列京氏八宫和本卦纳甲，再按经传义理对读。详见[多流派目录、复盘命令与限制](docs/audit-48/schools.md)。

---

## 🛠️ 开发者接入与本地开发

- **HTTP REST API**：网页文档 `/api-docs` · 纯文本 `/api-docs.md` · 摘要 `/llms.txt` · OpenAPI 3.1 `/openapi.json`（完整调用见 [Node.js 示例](examples/http-client.mjs) / [Python 示例](examples/http_client.py)）
  - `GET /api/health`、`GET /api/methods`、`GET /api/schema` / `GET /api/prompts`
  - `POST /api/calculate`：返回结构化 `data` 与 `prompt.text`（支持 `"responseMode": "compact"` 与 `"outputLanguage": "zh-TW" | "en" | "ja" | "ko" | "vi"`）
  - `POST /api/prompt`：传入 `repromptToken` 与新 `question` 进行原盘无损追问
  - `GET /api/ai/status` / `POST /api/ai/chat`：服务端可选内置流式 AI（仅开启 `AI_BUILTIN_ENABLED=true` 时启用）
- **本地开发与验证**（要求 **Node.js `>=22.15.0`**、**pnpm `11.25.0`**；请用 pnpm 安装以应用内置 Caelus 时标补丁）：
  ```bash
  pnpm install --frozen-lockfile
  pnpm dev        # 启动本地开发服务与工作台
  pnpm check:all  # 在临时目录执行类型检查、全量测试、打包校验与无头浏览器 E2E，结束后清理临时产物
  ```

<details>
<summary>展开查看 2.1.0 → 2.2.0 升级与字段变更说明</summary>

**从 2.1.0 升级到 2.2.0** 时请保留原始资料和旧版 CLI。本版更新了静态数据，2.1.0 的 `d2` 追问令牌无法跨版使用。要在新版继续追问，请用原始资料重新排盘并保存新令牌。完整旧盘仍须通过校验，命录还需原题、参考时刻和原流派设置。自建客户端请调整以下字段：

- 六爻的 `prompt.liuyaoTemplate` 和大六壬的 `prompt.liurenTemplate` 改用 `prompt.topicId`。原值 `general` 不变，`ganqing`、`shiye`、`caifu` 依次改为 `relationship`、`career`、`wealth`，六爻的 `guaishen` 改为 `health`。
- 紫微规则中的 `fixLeap` 改用 `leapMonthMode`。旧值 `false` 对应 `same`，`true` 对应 `split-15`。已指定 `leapMonthMode` 时保留该选项，删除 `fixLeap`。
- 即时盘的 `ziweiAlgorithm` 移至 `ziweiRules.algorithm`，沿用原值。

</details>

<details>
<summary>展开查看星历时间观测表（ΔT）维护与离线索引重建命令</summary>

内置星历以 UTC 近似 UT1。西占的 ΔT 自 1899 年起采用 [USNO 历史半年表](https://maia.usno.navy.mil/ser7/historic_deltat.data)，1973-01-02 起转用 [IERS 日表](https://maia.usno.navy.mil/products/bulletin-a)。本版实测资料截至 2026-12-10，随后使用 IERS 预报至 2027-12-17，再接 [USNO 长期预报](https://maia.usno.navy.mil/products/deltaT) 至 2033-10-01。此后西占沿用 Caelus 的长期增量，历法工具另列估算。未来闰秒以 [Bulletin C](https://hpiers.obspm.fr/iers/bul/bulc/bulletinc.dat) 为准。参见[星历数据来源](src/systems/astrology/data/README.md)与[历法核对记录](docs/ALGORITHM-AUDIT.md)。

维护时先核对公告及 `scripts/import-time-observations.mjs` 的 UTC 截止日，再运行 `node scripts/import-time-observations.mjs --write`。数据更新后重建受影响的索引，核对预测锚点并运行完整校验：

```bash
srcdir=src/systems/astrolabe
node --import tsx scripts/offline-generators/generate-western-stations.mjs --output "$srcdir/station-index-tables.json"
node --import tsx scripts/offline-generators/generate-western-phases.mjs --output "$srcdir/phase-index-tables.json"
node --import tsx scripts/offline-generators/generate-western-eclipses.mjs --output "$srcdir/eclipse-index-tables.json"
node --import tsx scripts/offline-generators/generate-western-angle-brackets.mjs --output "$srcdir/angle-brackets.json"
node --import tsx scripts/offline-generators/generate-hd-outer-table.mjs
```

</details>

<details>
<summary>展开查看离线单文件 CLI（Node.js &gt;=22.0.0）、stdio MCP 与分步校验命令</summary>

```bash
# 构建独立 CLI / 裁剪预设 / 离线 Skill ZIP / stdio MCP
pnpm build:cli
pnpm build:cli-variant -- --preset bazi-ziwei
pnpm build:skill
pnpm build:mcp && node dist-mcp/server.mjs

# 在源码根目录完成 pnpm build:cli 后运行
node dist-cli/mingyu.mjs methods
node dist-cli/mingyu.mjs calculate bazi --input '{"question":"事业如何？","birth":{"year":1990,"month":5,"day":15,"clock":{"kind":"exact","hour":14,"minute":30,"second":0},"timezone":8},"gender":"male"}' --output result.json --compact
node dist-cli/mingyu.mjs reprompt --result-file result.json --question '流年需注意什么？'

# 分步校验（类型检查 / 单测 / 构建隔离 / 浏览器 E2E）
pnpm typecheck && pnpm test
# 日常 test 对跨端交付抽样。完整验收需 Python 3.9+ 和本地回环端口，漏跑、跳过或待办均失败。
pnpm test:full  # 也可运行 MINGYU_FULL_DELIVERY=1 pnpm test
pnpm build && pnpm check:worker-profile && pnpm check:mcp-profile && pnpm check:delivery-profile && pnpm check:clean-build
MINGYU_BROWSER_TEST_URL=http://127.0.0.1:4173/ pnpm check:browser-form
MINGYU_BROWSER_TEST_URL=http://127.0.0.1:4173/ pnpm check:browser-ai

# 端侧多任务路由模型（数据构建 / 训练 / INT8 量化导出 / 评测）
python3 ml/build_dataset.py
ml/.venv/bin/python ml/train.py && ml/.venv/bin/python ml/export_int8.py
npx tsx ml/eval_v5_suite.ts
```

使用下载版可跳过构建。直接下载单文件时在文件所在目录执行 `node mingyu.mjs methods`。解压 Skill 包后先进入含 `SKILL.md` 的 `mingyu/` 目录，再执行 `node scripts/mingyu.mjs methods`。其他 CLI 命令同样替换脚本路径，计算与追问请使用同一工作目录。

</details>

---

## ❓ 常见问题与文档索引

- **怎么用最省事？** 打开 [sydf.cc](https://sydf.cc) 排盘并点击“**复制提示词**”贴给常用 AI，或在「**设置 → AI 模型**」填入接口地址即可站内对话。
- **不知准确出生时辰怎么办？** 选择「未知时辰」或大致时间范围，系统会展开全部候选分支并引导结合 2–3 件过往经历核对，绝不盲猜。
- **收费与隐私？** 完全免费开源（MIT），网页端数据与历史记录仅存浏览器本地和 **IndexedDB**，支持 JSON 导出与恢复；远程 API / MCP 无状态不留存生辰。
- **三山国王灵签与三山圣筶**：祖庙位于广东省揭西县河婆街道，本仓整理保留了 92 签灵签原文典故与 81 巡境圣筶及活眼复掷规则。
- **相关文档**：[品牌与皮肤自定义指南](docs/CUSTOMIZATION.md) · [Agent Skill 入口](skills/mingyu/SKILL.md) · [术数路由](skills/mingyu/references/routing.md) · [考时校准](skills/mingyu/references/time-calibration.md) · [解读规范](skills/mingyu/references/interpretation.md) · [高频场景卡](skills/mingyu/references/scenario-natal.md) · [排障手册](skills/mingyu/references/FAQ.md) · [llms.txt](public/llms.txt)

---

## 📿 功德箱与交流群

命语与时月东方均为个人业余维护的免费开源项目。

**为什么叫“功德箱”？**  
本项目收到的全部赞助款项目前均定期**全额捐赠给社会正规慈善与公益事业**（用于爱心助学、困境老人救助与乡村公益等）。感谢每一位支持者的善意！

<p align="center">
  <a href="https://lk.sydf.cc/"><strong>👉 前往功德箱（赞助与爱心支持）</strong></a> · QQ 技术交流群：<code>1080947018</code>
</p>

---

## ⚖️ 免责声明与开源协议

本工具排盘结果与 AI 提示词仅供传统文化研究与休闲参考，不构成医疗、心理、法律、投资等专业建议。

代码基于 [MIT](LICENSE) 协议开源（Copyright (c) 2026 Brhiza）；内置第三方数据遵循其原协议：《周易》经文（[src/data/zhouyi](src/data/zhouyi/README.md)）源自维基文库按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供，Caelus 天文小行星数据（[src/systems/astronomy](src/systems/astronomy/README.md)、[src/systems/astrology/data](src/systems/astrology/data/README.md)）按 MIT License 使用。
