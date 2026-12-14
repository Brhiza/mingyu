# 凯龙及四小行星星历

本目录的 `chiron-series.json` 保存凯龙与地月质心序列。谷神星、智神星、婚神星、灶神星的 `*_cheb.js` 只在选用时加载。均取太阳系质心、Vondrák J2000 平黄道、TT 儒略日与 AU。不可作为 Caelus 默认的日心坐标直接导入。

[Horizons SPK](https://ssd-api.jpl.nasa.gov/doc/horizons.html) 提供小天体轨道，编号为 1、2、3、4 和 2060。本批解算日期为谷神与灶神 2021-04-13，智神、婚神和凯龙 2026-06-05。地月质心、太阳和独立视位置抽查使用 [JPL DE440s](https://ssd.jpl.nasa.gov/planets/eph_export.html)。每段直接用数值状态重新构造切比雪夫多项式，量化后同时固定端点位置与一阶导数。应用通过地月质心扣除同刻的月球份额，用接收时刻地球和发射时刻天体计算光程，保留有限距离引力偏折和质心速度光行差。日面后的位置只用于连续排盘。详见 [Skyfield 观测者说明](https://rhodesmill.org/skyfield/positions.html) 和 [光行差公式](https://raw.githubusercontent.com/liberfa/erfa/master/src/ab.c)。

只发布自行计算的系数与有限数值参照。原始 API 响应、SPK 内核及外部工具请向各自来源获取，分别遵循其使用条件。保留 Caelus 的 MIT [许可](LICENSE)。表格及抽查结果仅供排盘，不能用于航天导航。参考覆盖 1900 至 2100，轨道解和地球自转预报都可能更新。

## 复算

普通运行和测试不需要 Python 或联网。复算时请在项目根目录用独立 Python 环境。下列首次取数遵照 [JPL API 约定](https://ssd-api.jpl.nasa.gov/doc/index.php) 串行请求，保留数据目录供之后离线重用。

```sh
python3 -m pip install numpy==2.0.2 skyfield==1.55 spiceypy==6.0.0
D="$HOME/.cache/mingyu-horizons"
mkdir -p "$D"
test -f "$D/de440s.bsp" || curl -fLo "$D/de440s.bsp" https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de440s.bsp
python3 scripts/offline-generators/horizons_minor.py "$D" "$D/de440s.bsp" --fetch
python3 scripts/offline-generators/audit-minor.py "$D" "$D/de440s.bsp" "$D/samples.json"
node --import tsx scripts/offline-generators/audit-minor.mjs "$D/samples.json" --full
```

生成器默认只对照现有版本。解算日期变更或浮点环境引起量化差异时应先比对误差，再决定是否用以下命令更新。版本变更须同步人类图回归索引及抽查值。

```sh
python3 scripts/offline-generators/horizons_minor.py "$D" "$D/de440s.bsp" --write
node --import tsx scripts/offline-generators/generate-hd-outer-table.mjs
python3 scripts/offline-generators/audit-minor.py "$D" "$D/de440s.bsp" tests/fixtures/jpl-minor.json --fixture
node --import tsx --test tests/systems/horizons-minor.test.ts
```

`--full` 比对独立日期的 CSPICE 插值、Skyfield 地心视位置和双向逐日变向搜索，另按小时抽取掠日时刻。两端共享底层轨道来源，不能用来估计轨道观测误差。停驻以独立黄经差分细化。逐日网格无法证明穷尽同一天内多次极短折返，落秒也受两套章动、时标及插值模型影响。
