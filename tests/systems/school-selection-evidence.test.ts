import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { methodIds, type Method } from '../../src/method-meta';
import { schoolGroups } from '../../src/prompt/schools';
import { instantSchoolApplies } from '../../src/systems/shared/instant-schools';

const currentTime = '2026-06-15T04:00:00Z';
// 独立列举固定算例的事实片段。每个片段须在相应单选的新增内容出现，不能通过选择标签或公共契约命中。
const names = { wuge: '天格', sancai: '尾数', yinxingyi: '，平，', mingli: '未提供出生资料' };
const qizheng = { guolao: '干十干化曜：天禄', qintang: '°，度主' };
const western = { modern: '个本命相位', traditional: '古典七政：太阳', hellenistic: '昼夜阵营：昼盘', timing: '未附指定瞬时推运快照' };
const bazi = { ziping: '月支巳司权庚', mangpai: '宾位[年月]：年柱庚午', xinpai: '紧贴作用链：月干辛', tiaohou: '节气立夏', geju: '月令取格：七杀格' };
const ziwei = { sanhe: '三方四正主星：命宫', feixing: '离心自化：财帛', sihua: '生年天干「庚」对应来因宫', zhongzhou: '命宫(戌)正星' };
const anchors: Partial<Record<Method, Record<string, string>>> = {
  instant: {
    ziping: '月柱甲午', tiaohou: '芒种，普通格', sanhe: '官禄在辰', feixing: '命宫庚干',
    'western-modern': '金星与火星五分相', 'western-classical': '太阳在双子第9宫', qintang: '太阳躔觜宿', guolao: '主星水，恩星金星',
  },
  zhouyi: { yili: '乾为天卦辞', xiangshu: '下乾上乾', jingfang: '乾宫属金' },
  'chinese-name': names, 'chinese-naming': names,
  'number-energy': { 'bagua-pairs': '末组34取34', 'numerology-80': '八十循环得17' },
  tarot: { rws: '单牌指引共 1 张', yuansu: '元素分布：风1张', narrative: '当前指引[愚者]', marseille: '愚者·无号', 'golden-dawn': '愚者 0·Aleph' },
  lenormand: { combination: '共生成 0 组', eventline: '事件链：骑士(#1)', significator: '未见人物或所问主题牌' },
  xiaoliuren: { shunshu: '小吉 → 小吉', gongjue: '主占「小吉」', daoliu: '起课时柱「壬午」' },
  ssgw: { qianshi: '首句「一轮明月千山秀」', diangu: '第1签「第一签' },
  'sanshan-shengbei': { bianju: '本局第72局', houqi: '芒种，营盘文营' },
  zhuge: { qushu: '818 mod 384 = 50', shiyi: '第50签「财马' },
  runes: { 'elder-futhark': 'ᚠFehu·正位', aettir: '弗雷(物质创造)2' },
  'ziwei-cards': { xingqing: '主星2、吉辅1', 'sihua-geju': '实成组合1组：紫府同会' },
  yapai: { fushu: '0/0/3/0/0/3次', xiangyi: '文2武1，红6黑21' },
  horary: { lilly: '审盘警示 2 项', 'modern-horary': '同座日灼检查：月亮' },
  'wuyun-liuqi': { yunqi: '乙巳年岁运：金运', sitian: '司天「厥阴风木」', kezhu: '初之气(主厥阴风木' },
  'huangji-jingshi': { yuanhui: '本元第7会', guaqi: '泽风大过 → 天风姤' },
  jinkoujue: { siwei: '人元壬、贵神寅', fayong: '主用贵神寅', wudong: '妻动、财动' },
  liuren: { keti: '发用取法：重审法', bifafu: '初传子至末传辰', leishen: '贵人乘丑临地盘亥' },
  meihua: { tiyong: '体卦艮（土', xiangshu: '演进链：本卦艮为山', yaoci: '动爻为艮为山第4爻' },
  liuyao: { huozhulin: '世爻第1爻(寅', bushizhengzong: '用神妻财、原神子孙', zengshanbuyi: '第1爻寅·休' },
  taiyi: { zhuke: '主算38', gongwei: '年计太乙第2宫', jisuan: '积数240周' },
  qimen: { gongwei: '值符天蓬落巽四宫', geju: '吉格青龙耀明', zhuke: '值符生值使' },
  'qimen-lifetime': { gongwei: '事业官禄主宫6、9', geju: '全局格局标签：门伏吟', zhuke: '离九宫[值符落宫' },
  bazi, 'bazi-synastry': bazi,
  bazhai: { bazhaimingjing: '命卦坎（东四）', yangzhaisanyao: '癸山丁向（坎宅）' },
  xuankong: { shenshi: '下元8运 子山午向', wuchang: '1 个候选盘面' },
  almanac: { xiejibianfang: '正统初筛优选 1 天', tongshu: '民俗忌神命中 1 天' },
  qizheng, 'qizheng-range': qizheng,
  ziwei, 'ziwei-synastry': ziwei,
  astrolabe: western, 'astrolabe-range': western,
  'astrolabe-synastry': { modern: '全量跨盘相位59条', traditional: '庙旺互容1组', hellenistic: '第二人日月互落：太阳第12宫', timing: '无年度同步' },
  vedic: { parashari: 'D1 成立格局 4 项', kp: '岁差口径：Lahiri', jaimini: '灵魂星(AK)：火星', timing: '罗睺大运 / 太阳中运' },
  suyao: { lunar: '农历查表宿：危宿', sidereal: '恒星真宿：斗宿', synastry: '三九双口径对照：农历查表', yanqin: '出生值日：甲翼火蛇' },
  'human-design': { rave: '4条通道定义6个中心', 'gene-keys': '生命工作（太阳）23.6', phs: '设计日地·消化 C5·T5' },
  maya: { dreamspell: '波符 Kin 14', oracle: '指引 173、支持 82', 'classic-calendar': 'JDN 2448027' },
  'bazi-ziwei': { ...bazi, ...ziwei },
  residential: { bazhaimingjing: '命生气在东南', shenshi: '8运子山午向', hecan: '北方命伏位宅伏位' },
  minglu: { duzhen: '依次核对八字（日主庚金', hecan: '并列八字（日主庚金' },
  fortune: { huangli: '丁酉日，开日', suiyun: '日主庚，大运丁丑', hecan: '奇门阴6局' },
};

const proofLines = (text: string) => text.split('\n')
  .filter(line => line && !line.startsWith('【') && !line.includes('解读次序：'))
  // 多选时共有证据另列，有些分句跨过 240 字换行。比较完整事实分句，忽略换行与句末标点。
  .flatMap(line => line.split('本盘核验：').at(-1)!.split('；'))
  .map(line => line.replace(/^\s*·\s*|。$/gu, ''));

for (const method of methodIds) {
  if (!schoolGroups(method).length) continue;
  test('逐法反序核证，多选保留每项单选的实盘事实 · ' + method, async () => {
    const sample = method === 'liuyao' ? { ...methodExamples.liuyao, question: '这笔货款能否收回？', prompt: { topicId: 'wealth' } } : methodExamples[method];
    const examples = method === 'instant' ? [sample, ...['bazi', 'ziwei', 'astrolabe', 'qizheng'].map(type => ({
      ...sample, type, observer: { latitude: 31.23, longitude: 121.47, timezone: 8 },
    }))] : [sample];
    const expected = anchors[method];
    assert.ok(expected, method + ' 缺少流派算例');
    const seen: string[] = [];
    for (const input of examples) {
      const result = await calculate(method, { ...input, currentTime });
      const original = new Set(proofLines(result.prompt.text));
      const ask = async (prompt: Record<string, string[]>) => {
        const next = await reprompt({ method, result, question: input.question, currentTime, prompt: { ...input.prompt, ...prompt } });
        return proofLines(next.prompt.text).filter(line => !original.has(line));
      };
      const groups = schoolGroups(method).map(({ field, options }) => ({
        field, ids: options.map(o => o.id).filter(id => method !== 'instant' || instantSchoolApplies(input.type, id)).reverse(),
      }));
      if (method === 'instant') {
        const wrong = Object.keys(expected).filter(id => !instantSchoolApplies(input.type, id));
        assert.ok(wrong.length);
        for (const id of wrong) {
          const schools = [groups[0].ids[0], id];
          await assert.rejects(calculate(method, { ...input, currentTime, prompt: { schools } }), /即时盘类型匹配/u);
          await assert.rejects(ask({ schools }), /即时盘类型匹配/u);
        }
      }
      const selection = Object.fromEntries(groups.map(group => [group.field, group.ids]));
      const combined = await ask(selection);
      for (const promptProfile of ['user', 'agent', 'ultra-compact', 'audit'] as const) {
        let guardrails = '';
        const next = await reprompt({ method, result, question: input.question, currentTime, prompt: { ...input.prompt, ...selection } },
          { promptProfile, onAgentGuardrails: value => { guardrails = value; } });
        const instructions = promptProfile === 'agent' ? guardrails : next.prompt.text;
        assert.match(instructions, /解读次序：/u);
        const body = proofLines(next.prompt.text);
        const missing = groups.flatMap(group => group.ids).filter(id => !body.some(line => line.includes(expected[id])));
        assert.deepEqual(missing, [], promptProfile + ' 仅保留选项、丢失流派实际证据');
      }
      let previous = -1;
      for (const { field, ids } of groups) for (const id of ids) {
        seen.push(id);
        const single = await ask({ [field]: [id] });
        const fact = expected[id];
        assert.ok(fact, method + '.' + id + ' 缺少实际断言');
        const lines = single.filter(line => line.includes(fact));
        assert.ok(lines.length, id + ' 单选缺证：' + fact);
        const index = combined.findIndex((line, i) => i > previous && lines.includes(line));
        assert.ok(index >= 0, id + ' 单选与多选事实不符或次序错误：' + lines[0].slice(0, 135));
        previous = index;
      }
    }
    assert.deepEqual([...new Set(seen)].sort(), Object.keys(expected).sort());
  });
}
