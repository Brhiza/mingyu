# 48 项流派证据与边界复核

[按术数定位](README.md)｜[切换流派与原盘追问](schools.md)｜[方法注册表](../../src/method-meta.ts)

## 各组核查

三张表每组 16 个入口，首列附接口标识。对照注册表核验 48 项各出现一次。

| 逐项报告 | 本轮重点 | 可复现实例 |
| --- | --- | --- |
| [A 组 · 出生盘、历法、姓名与住宅](depth-A.md) | 宾主库位、调候逐干、身宫借星、命宅多候选、多音字、民俗分级和出生时间 | [480 盘、天地人盘、城门与五档追问](../../tests/systems/depth-A.test.ts) · [正午前后及跨时区](../../tests/systems/fortune-birth-window.test.ts) |
| [B 组 · 占法、经文、周期与命录](depth-B.md) | 大六壬传法、年命归属、六爻动爻状态及同盘追问 | [毕法逐条表](liuren-bifa.md) · [课传对照](../../tests/systems/liuren-bifa.test.ts) · [独立复核](../../tests/systems/liuren-consumer-cross-audit.test.ts) |
| [C 组 · 占星、数字、历法与牌具](depth-C.md) | 七政伏日与过宫、真宿换宿、当地日长度、宫制与岁差、印占分主及牌位关系 | [时空边界、分盘、牌阵及旧命录](../../tests/systems/school-depth-c.test.ts) |

## 查阅要点

- **区分盘面和解读**　变更历法、宫制、起局等输入需重排。原盘换法只按所选流派读取已有资料和允许更新的题目，检查具体证据与反证。跨盘、跨人和时段候选分别标注。[跨方法测试](../../tests/systems/school-selection-evidence.test.ts)核实选择顺序与单选、多选证据。
- **判断覆盖范围**　《毕法赋》95 个编号有已实现的子式，第 93 条用于校法，第 96 条列核空清单，第 97 至 99 条限定分占原则。这 5 条不统计为命中。查盘面板不带题中年命。年命相关结论须结合当前问题明示的资料，原课四课三传保留。各编号仍有原注附例、题域和异本差异。
- **核对边界**　同一五行未必是原条所指定的干。命宫与身宫同借一颗星时，需区分其实际落宫和借用位置。跨出生、交运、换宿、夏令时或度数交界时，按有效瞬间或候选区间核查。信息不足时列明哪些判断不参与。
- **理解分值**　盘面分级、择日排序和占法中的评价分均依项目规则。即使不同口径给出相近分值，也须查看各自条件。实盘与枚举用例验证特定计算、资料和提示词的一致性，未验证预测效力或所有家传异说。

## 本地复核

从源码目录运行以下命令。分组报告列出其余针对性用例和依据。

```sh
node --import tsx --test tests/systems/depth-A.test.ts tests/systems/fortune-birth-window.test.ts
node --import tsx --test tests/systems/liuren-bifa.test.ts tests/systems/liuren-consumer-cross-audit.test.ts
MINGYU_FULL_DELIVERY=1 node --import tsx --test tests/systems/school-depth-c.test.ts tests/systems/qizheng-depth.test.ts tests/systems/school-selection-evidence.test.ts tests/api/school-delivery-parity.test.ts
npm run typecheck && npm test && npm run build && npm run check:worker-profile && npm run check:mcp-profile
```
