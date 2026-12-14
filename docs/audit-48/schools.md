# 多流派解读与原盘追问

## 选择入口

- 网页「设置 → 历法与流派 → 解读流派与断法」按术数保存常用选项。部分页面可直接打开「流派设置」或「占卜设置」。每组按勾选次序取证，取消全部恢复该组的默认解读。
- 占卜结果页的「解读流派」打开「原盘换解读」。只改变本次会话，不会重新抽牌或摇卦，也不改全局偏好。周易在工具箱查询，在同一面板选择流派后可用「深度解读」。即时起盘先选子盘，结果页仅展示该子盘适用的选项。
- 同盘选多法时，提示词要求逐法说明盘面依据和反证，再解释共同点与分歧。某些方法的评分供内部规则对照，不作现实概率，禁止跨派投票或合分。精简档保留选中方法的取证步骤和关键事实，压缩幅度随盘面而变。仅盘面预设关闭解读要求。Agent 将相应要求单独交给模型。

要切换立春或正月换年、转盘或飞盘、宫制等计算规则，请改术数自己的输入字段并重新排盘。改变 `prompt` 里的选项只影响从这张盘中提取哪些事实、采用何种方法解释及先后次序。部分方法是项目提供的断法、比较视角或文献读法，不能按选项数推定历史流派数量。

## 支持表

48 项中，44 项可在初排选择，共 45 组、143 个方法内选项。单盘、合盘、范围等入口复用同一选项时分别计数。随机占法另可在抽取完成后切换。各方法的计算规则、证据和限制见[排盘复核索引](README.md)。

| 分组 | 入口数 | 可初选 | 组数 | 选项数 | 逐项证据 |
| --- | ---: | ---: | ---: | ---: | --- |
| 命理、历法、风水、姓名 | 16 | 13 | 14 | 55 | [A 组](schools-A.md) |
| 占法、经文、周期、命录 | 16 | 15 | 15 | 40 | [B 组](schools-B.md) |
| 牌卡、数字、星历与其他体系 | 16 | 16 | 16 | 48 | [C 组](schools-C.md) |

- `bazi-ziwei` 使用 `prompt.baziSchools` 和 `prompt.ziweiSchools` 两个字段，各组独立有序。其余可初选的方法用 `prompt.schools`。
- `instant` 列出五种子盘的八个选项并集。用目录中的 `schoolSystems` 对照 `type`。八字紫微合参可同时选四个，其余类型各有两个。跨子盘传参会被拒绝。
- `random-divination` 初排不传 `prompt`。从完整结果的 `data.selectedMethod` 读取已抽术数，查其目录，按该术数的 `prompt.schools` 追问。11 个候选共复用 33 个选项，不重复计数。
- `calendar`、`character-query`、`bazi-reverse` 走历法、字表或反推条件。`huangji-jingshi` 的 `reference` 资料表查询不接受流派。其他模式若缺关键依据，按已列边界解释，不从片段补出整盘。

## 查目录和调用

接口以当前版本启用的术数为准。每个 `schoolGuides` 组给出参数名 `field`、组名 `title`，以及选项的 `id`、`label`、`focus`。旧的 `schools` 字段保留原格式。使用标识提交，同一组不能重复，也不能传入其他术数的标识。

| 接入方式 | 获取目录 |
| --- | --- |
| HTTP | `GET /api/prompts?method=zhouyi`，查看 `methods.zhouyi.schoolGuides`。省略筛选可查所有已启用方法。 |
| CLI | `node dist-cli/mingyu.mjs prompts zhouyi` |
| MCP 全量工具 | `prompt_catalog` 传 `{"method":"zhouyi"}` |
| MCP 路由模式、站内 Agent | `get_method_schema` 传 `{"method":"zhouyi"}`，查看 `promptCatalog.schoolGuides` 和 `inputSchema`。 |

在源码根目录构建并查第 14 卦，先按京氏八宫、经传义理解读，再用原盘单独看卦象爻位。命令会在当前目录写入 `gua.json`，请用尚未占用的文件名。

```sh
pnpm build:cli
node dist-cli/mingyu.mjs prompts zhouyi
node dist-cli/mingyu.mjs calculate zhouyi --input '{"query":{"kind":"hexagram","id":14},"prompt":{"schools":["jingfang","yili"]}}' --output gua.json
node dist-cli/mingyu.mjs reprompt zhouyi --result-file gua.json --question '从卦象如何理解？' --prompt '{"schools":["xiangshu"]}'
```

若直接下载独立文件，请在下载目录用 `node mingyu.mjs` 替换命令前缀。Skill 压缩包解压后进入含 `SKILL.md` 的 `mingyu/` 目录，用 `node scripts/mingyu.mjs`。这两种方式都可以跳过构建。检查已安装版的 `prompts` 输出，旧版可能不包含新增选项。

HTTP 初排把下列 JSON 发往 `POST /api/calculate`。

```json
{"method":"zhouyi","input":{"query":{"kind":"hexagram","id":14},"prompt":{"schools":["jingfang","yili"]}},"responseMode":"compact"}
```

追问把上一步返回值中的 `repromptToken` 填入下列 JSON，发往 `POST /api/prompt`。追问的 `prompt` 与令牌同级。

```json
{"repromptToken":"替换为上一步的令牌","question":"从卦象如何理解？","prompt":{"schools":["xiangshu"]}}
```

不传 `prompt` 时沿用原来的选择。显式提交 `prompt` 时应一并提供需要保留的题域、细节等字段。传 `{"prompt":{}}` 恢复默认，或在所传配置中用 `"schools":[]` 清空该组。完整快照和令牌都须通过原盘核验，校验不通过的旧盘应按原输入另排，不能用新数据拼接旧快照。

## 开发核对

[公共目录](../../src/prompt/schools/index.ts)统一提供 UI、接口和解读次序。字段以[输入校验](../../src/schemas/index.ts)为准。[逐项实证](../../tests/systems/school-selection-evidence.test.ts)核对逆序多选与单选，[跨端交付](../../tests/api/school-delivery-parity.test.ts)核对 HTTP、CLI、MCP、工作线程与站内 Agent，[工作流测试](../../tests/prompt/school-workflow.test.ts)包括随机十一候选、同题改选及恢复默认。

```sh
MINGYU_FULL_DELIVERY=1 node --import tsx --test tests/prompt/school-workflow.test.ts tests/systems/school-selection-evidence.test.ts tests/api/school-delivery-parity.test.ts
node --import tsx --input-type=module -e 'import {schoolMethods,schoolGroups} from "./src/prompt/schools/index.ts"; const groups=schoolMethods.flatMap(schoolGroups); console.log(schoolMethods.length,groups.length,groups.flatMap(g=>g.options).length)'
```
