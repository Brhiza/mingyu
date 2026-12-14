# 48 项排盘与提示词复核索引

[本轮深入复核](depth.md)列出逐项证据、交叉用例和仍有条件的结论。

[多流派解读](schools.md)列出网页入口、各端目录、初排与同盘换法实例，按 A、B、C 三组说明排盘规则和取证范围。

按[方法注册表](../../src/method-meta.ts)的 `methodIds` 排序。每个入口在 A、B、C 的主表中只登记一次。交叉复核用另一组算例检查相同入口，单独列出。每行的测试链接给出一处可复现的依据，详细取法、修订及适用范围见分组报告。

| 范围 | 主表 | 交叉复核 | 对照用例 |
| --- | --- | --- | --- |
| 历法、出生盘、姓名、住宅、运势 | [A 组](A.md#分项结果) | [天文台年历、干支、安宫与五格](C.md#a-组交叉复核) | [独立日历与命盘](../../tests/systems/independent-calendar-chart-audit.test.ts) |
| 占法、经文、周期、命录 | [B 组](B.md#分项结论) | [原典算例、跨盘与替换反例](A.md#b-组交叉复核) | [占法与合参](../../tests/systems/divination-cross-audit.test.ts) |
| 占星、数字、牌具、玛雅历 | [C 组](C.md#16-项分项核查) | [天文锚点、几何与牌阵](B.md#c-组交叉复核) | [独立几何与查表](../../tests/systems/independent-oracle-geometry.test.ts) |

## 如何判断证据

- **计算依据**。原典例题、天文台分钟记录和手算公式只约束所列字段与精度。两条入口若共享排盘底座，相同输出只能说明实现一致。[既有星历及历表偏差](../ALGORITHM-AUDIT.md)留作背景，未计作本轮测值。
- **提示词一致性**。从[结构化盘面](../../tests/fixtures/plate-facts.ts)提取事实，检查[初排、追问和紧凑复盘](../../tests/systems/core-prompt-parity.test.ts)，以及 [HTTP、MCP、CLI 和网页后台](../../tests/api/plate-delivery-parity.test.ts)。固定原盘、问句、时点和档位才可逐字比较。不同档位允许省略细节，随机方法复盘沿用原抽取。测试覆盖本地计算与消息，不涵盖外部模型最终回答。
- **适用范围**。命盘流派、历元、取用、相位容许度和评分权重依[项目约定](../CORE-ALGORITHMS.md)。节期、候选名、合盘分值和运势指数各自有简化条件。测试不能据此证明所有选项或真实预测准确率。

## 逐项索引

| 入口 | 分组 | 核心结论和边界 | 测试 |
| --- | --- | --- | --- |
| 即时起盘 `instant` | [A](A.md) | 晚子起盘日可异于观测日。保留紫微安星及换日规则。 | [用例](../../tests/systems/natal-and-calendar-audit.test.ts) |
| 随机起卦 `random-divination` | [B](B.md) | 拒绝同刻手录子盘替换默认起法。快照不能证明原抽取随机性。 | [用例](../../tests/systems/divination-cross-audit.test.ts) |
| 历法与天文 `calendar` | [A](A.md) | 索引 0 指上一年冬至。远期朔日和交节有历表差异。 | [用例](../../tests/systems/calendar-reference.test.ts) |
| 周易经文 `zhouyi` | [B](B.md) | 乾三变按前后十卦分取主辞，依选定变占法。 | [用例](../../tests/systems/divination-cross-audit.test.ts) |
| 数字能量 `number-energy` | [C](C.md) | 夹数不重复配对，末位 0、5 只调末组。权重依项目设定。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 汉字查询 `character-query` | [A](A.md) | 遇缺字不拼接笔画或五行，筛选摘要不含字典全文。 | [用例](../../tests/systems/natal-and-calendar-audit.test.ts) |
| 姓名分析 `chinese-name` | [A](A.md) | 核五格与实际出生偏移。笔画采用内置姓名字表。 | [用例](../../tests/systems/independent-calendar-chart-audit.test.ts) |
| 中文起名 `chinese-naming` | [A](A.md) | 固定单字辈分时只保留该字。排序受字库和权重限制。 | [用例](../../tests/systems/natal-and-calendar-audit.test.ts) |
| 四柱反推 `bazi-reverse` | [A](A.md) | 反推区间左含右开。夏令时回拨前后同读数均需核对。 | [用例](../../tests/systems/natal-and-calendar-audit.test.ts) |
| 塔罗 `tarot` | [C](C.md) | 牌位与朝向按选用牌组、逆位模式核对。元素强弱依规则。 | [用例](../../tests/systems/cards.test.ts) |
| 雷诺曼 `lenormand` | [C](C.md) | 大桌征象与问题联动，复问只换宫链。抉择保留两支。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 小六壬 `xiaoliuren` | [B](B.md) | 月日时列累计步数。通行与隔宫起日分开，三数另取。 | [用例](../../tests/systems/divination-prompt-alignment.test.ts) |
| 三山国王灵签 `ssgw` | [B](B.md) | 签诗按本签号核对，异签引文与本签故事分开。 | [用例](../../tests/systems/divination-prompt-alignment.test.ts) |
| 三山圣筶 `sanshan-shengbei` | [B](B.md) | 四位三值覆盖 81 局，笑杯未复掷或待续时保留未决状态。 | [用例](../../tests/systems/divination-prompt-alignment.test.ts) |
| 诸葛神数 `zhuge` | [B](B.md) | 三数取余时整除归第 384 签。签解不额外推断吉凶。 | [用例](../../tests/systems/divination-cross-audit.test.ts) |
| 卢恩符文 `runes` | [C](C.md) | 历史正位与现代正逆分开，9 枚对称符文不作逆位。 | [用例](../../tests/systems/independent-oracle-geometry.test.ts) |
| 紫微牌 `ziwei-cards` | [C](C.md) | 四化按北京公历日零点换干，追问保留原日。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 牙牌神数 `yapai` | [C](C.md) | 核红黑点与牌型优先级。三轮各自洗牌。 | [用例](../../tests/systems/independent-oracle-geometry.test.ts) |
| 卜卦占星 `horary` | [C](C.md) | 行星日从日出起，午夜仍可能属上一个行星日。极区可能无解。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 五运六气 `wuyun-liuqi` | [B](B.md) | 五运按日期，六气按交节瞬时。重角羽与直替分列。 | [用例](../../tests/systems/divination-cross-audit.test.ts) |
| 皇极经世 `huangji-jingshi` | [B](B.md) | 通行公元纪年无零年。自定义纪元不推通行值年卦。 | [用例](../../tests/systems/huangji.test.ts) |
| 金口诀 `jinkoujue` | [B](B.md) | 明示起贵、昼夜及地分，天文昼夜与固定时支分别起课。 | [用例](../../tests/systems/divination-prompt-alignment.test.ts) |
| 大六壬 `liuren` | [B](B.md) | 月将按中气，三传按选定涉害法。区分占时与实际昼夜。 | [用例](../../tests/systems/liuren.test.ts) |
| 梅花易数 `meihua` | [B](B.md) | 按阴阳位重建体用互变。范围中单一分支仍有时间不确定性。 | [用例](../../tests/systems/core-algorithm-parity.test.ts) |
| 六爻 `liuyao` | [B](B.md) | 真太阳时避免重复加区差，区分模拟、手录及换日。 | [用例](../../tests/systems/divination-prompt-alignment.test.ts) |
| 太乙神数 `taiyi` | [B](B.md) | 万历戊子例验证内部年局和主客算。公开年份限制仍适用。 | [用例](../../tests/systems/divination-cross-audit.test.ts) |
| 奇门遁甲 `qimen` | [B](B.md) | 范围两端分别取时区偏移，回拨时保留各自计时依据。 | [用例](../../tests/systems/divination-prompt-alignment.test.ts) |
| 奇门终身局 `qimen-lifetime` | [B](B.md) | 精简档不再于 87 岁截断。交运时刻依所选阶段模型。 | [用例](../../tests/systems/divination-prompt-alignment.test.ts) |
| 八字排盘 `bazi` | [A](A.md) | 晚子按选定日界取干。交节退亥时同时重核日柱。 | [用例](../../tests/systems/natal-and-calendar-audit.test.ts) |
| 八字双人合盘 `bazi-synastry` | [A](A.md) | 退时重算日干和时柱。未扣夏令时的对照仅为备选。 | [用例](../../tests/systems/natal-and-calendar-audit.test.ts) |
| 八宅 `bazhai` | [A](A.md) | 坐山、向首和磁偏角分开换算。磁偏角需来自输入。 | [用例](../../tests/systems/independent-calendar-chart-audit.test.ts) |
| 玄空飞星 `xuankong` | [A](A.md) | 补立春前流年、日二黑与替卦边界。流时另列，不参加方位仲裁。 | [用例](../../tests/systems/flow-and-holiday-audit.test.ts) |
| 阳宅风水 `residential` | [A](A.md) | 月表年星按立春分界。只问流年不混入月日风险。现场形峦待核。 | [用例](../../tests/systems/flow-and-holiday-audit.test.ts) |
| 黄历择日 `almanac` | [A](A.md) | 末日晚子核次日限制。调休仅列中国大陆已收录日期，不推断实际营业。 | [用例](../../tests/systems/flow-and-holiday-audit.test.ts) |
| 七政四余 `qizheng` | [C](C.md) | 实际出生瞬时推真太阳时与昼夜。星历精度另核。 | [用例](../../tests/systems/qizheng.test.ts) |
| 七政四余出生范围 `qizheng-range` | [C](C.md) | 时区按端点读取，变化行和分支月龄保留。字段相同不代表度数相同。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 紫微斗数 `ziwei` | [A](A.md) | 以校正日期与时支安命身。相邻时辰只陈列已重算宫位。 | [用例](../../tests/systems/independent-calendar-chart-audit.test.ts) |
| 紫微合盘 `ziwei-synastry` | [A](A.md) | 与单盘共用备选安星。基数与缓冲计入合计，规则分限 20–98。 | [用例](../../tests/systems/ziwei-synastry.test.ts) |
| 八字紫微合参 `bazi-ziwei` | [A](A.md) | 已校正与待核夏令时分别标注。各派年界独立。 | [用例](../../tests/systems/natal-and-calendar-audit.test.ts) |
| 西洋星盘 `astrolabe` | [C](C.md) | 核宫制与相位格局。高纬降级保留在盘面。 | [用例](../../tests/systems/astrolabe.test.ts) |
| 西洋星盘合盘 `astrolabe-synastry` | [C](C.md) | 相位展示上限不影响评分。组合盘按短弧中点及等宫制。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 西洋星盘出生范围 `astrolabe-range` | [C](C.md) | 分支删改与重排显式表达。分页只覆盖该页逐秒采样。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 印度占星 `vedic` | [C](C.md) | 三视角逐项核分，区分同分、同项及评级跨档。 | [用例](../../tests/systems/precision-and-perspectives.test.ts) |
| 宿曜占星 `suyao` | [C](C.md) | 真宿流日读取参考日当地正午偏移，农历查表另算。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 人类图 `human-design` | [C](C.md) | 设计太阳与本命太阳差 88°，换门临界另做敏感性核对。 | [用例](../../tests/systems/independent-oracle-geometry.test.ts) |
| 玛雅历 `maya` | [C](C.md) | 未知闰日时刻保留午前与正午后组合。古典长历独立计日。 | [用例](../../tests/systems/astro-oracle-audit.test.ts) |
| 命录 `minglu` | [B](B.md) | 按启用子盘合参。核对经度、均时差、夏令时和跨日。 | [用例](../../tests/systems/divination-cross-audit.test.ts) |
| 流运运势 `fortune` | [A](A.md) | 按采样时刻核是否已出生，未确认时只列通用分。正午与交节时刻分开。 | [用例](../../tests/systems/natal-and-calendar-audit.test.ts) |

## 本地复现

在项目根目录安装依赖后，可先运行三组回归和独立复核。

```sh
node --import tsx --test tests/systems/natal-and-calendar-audit.test.ts tests/systems/flow-and-holiday-audit.test.ts tests/systems/independent-calendar-chart-audit.test.ts
node --import tsx --test tests/systems/divination-prompt-alignment.test.ts tests/systems/divination-cross-audit.test.ts
node --import tsx --test tests/systems/astro-oracle-audit.test.ts tests/systems/independent-oracle-geometry.test.ts
```

多端一致性和完整工程检查分别使用以下命令。

```sh
MINGYU_FULL_DELIVERY=1 node --import tsx --test tests/systems/core-prompt-parity.test.ts tests/api/plate-delivery-parity.test.ts
npm run typecheck && npm test && npm run build && npm run check:worker-profile && npm run check:mcp-profile
```
