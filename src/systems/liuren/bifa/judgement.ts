import { getBranchWuxing as el, getSixRelative, isKe, isLiuchong, isLiuhai, isLiuhe, isSanxing, isSheng } from '../../ganzhi-foundation';
import { LIUREN_RI_DE } from '../../shared/shensha-tables';
import { stage, step, type BifaContext } from './context';

export function judgementRules(c: BifaContext) {
  const { home, stem, s, a, b, z, tr, unit, bureau, add, under, over, god, general,
    lu, horse, skyHorse, ding, relative, where, vacancy, hollow, energy } = c;
  const seq = tr.join('');
  if (bureau) {
    // “中间一字”取三合的旺支，不是任意传序中的中传。
    const center = tr.find(p => '子卯午酉'.includes(p))!;
    for (const [where, p] of [['干上', a], ['支上', b]]) {
      const pos = `${seq}合${bureau}局，${where}${p}`;
      if (isLiuhe(center, p)) add(83, `${pos}六合旺支${center}`, ...tr, p);
      else if (god(p) === '六合') add(83, `${pos}乘六合将，非支合，力轻`, ...tr, p);
      const fault = isLiuchong(center, p) ? '冲' : isLiuhai(center, p) ? '害' : isSanxing(center, p) ? '刑' : '';
      if (fault) add(84, `${pos}与旺支${center}相${fault}${p === center ? '（自刑）' : ''}`, ...tr, p);
    }
  }
  if (a === home) {
    const movers = [['旬丁', ding], ['日驿马', horse], ['月天马', skyHorse]]
      .filter(([, p]) => p && where(p)).map(([name, p]) => name + p + '见' + where(p));
    if (movers.length) add(89, `伏吟，${movers.join('、')}，静中有动`, ...[ding, horse, skyHorse].filter(p => p && where(p)));
  }
  if (a === step(home, 6) && tr.every(hollow)) add(90, `返吟三传${tr.map(p => p + vacancy(p)).join('、')}，有动意未必动`);
  const tiger = general('白虎');
  if (isKe(el(tiger), s) && where(tiger)) {
    const shade = over(tiger);
    const aid = isKe(el(shade), el(tiger)) ? `，虎阴${shade}制鬼（${vacancy(shade)}）` : '';
    add(91, `明鬼${tiger}乘白虎见${where(tiger)}${tiger === horse ? '兼驿马' : ''}，坐${under(tiger)}${aid}`, tiger);
  }
  if (a === energy && (isSheng(el(a), s) || stage(s, a) === '长生') && god(a) === '青龙') {
    add(92, `青龙乘${a}临干，${isSheng(el(a), s) ? "生" + stem : stem + "日长生"}兼${c.month}月生气${hollow(a) ? '，空不取实效' : ''}`, a);
  }
  const affected = [...new Set([...tr, a, b])].filter(hollow);
  if (affected.length) {
    const parts = affected.map(p => `${p}${relative(p)}${vacancy(p)}`);
    add(94, `${parts.join('、')}，分天盘旬空、地盘坐空；生财与鬼脱所喜相反，问官另辨`);
  }
  // 卷十第94条“见救不救”。若传内未见明鬼，不能把普通子孙爻说成救神。
  const threats = [...new Set(tr.filter(p => isKe(el(p), s)))];
  if (threats.length) {
    for (const p of new Set([a, b])) {
      if (!isKe(el(p), el(threats[0]))) continue;
      const ground = under(p);
      const impediment = isKe(el(ground), el(p)) ? '坐克' : isSheng(el(ground), el(p)) ? '贪生' : '';
      if (impediment || hollow(p)) {
        const cause = [impediment && '临' + ground + impediment, hollow(p) && vacancy(p)].filter(Boolean).join('兼');
        add(94, `见救不救，${p === a ? '干' : '支'}上${p}可制传鬼${threats.join('、')}，却${cause}，不径作实救`);
      }
    }
  }
  if (unit) {
    const weakened = ['木', '火', '土', '金', '水'].find(e => isKe(unit, e))!;
    const type = getSixRelative(s, weakened);
    // 原注前三类明举日辰年命或四处，官鬼、同类两段仅取两上，不泛推年命。
    const fourPlaces = isKe(s, unit) || isSheng(unit, s) || isSheng(s, unit);
    const channels = new Map<string, string[]>();
    for (const [label, p] of c.places) {
      if (label !== '干上' && label !== '支上' && !(fourPlaces && /^(本命|行年)/u.test(label))) continue;
      if (!isSheng(unit, el(p)) || !isSheng(el(p), weakened)) continue;
      channels.set(p, [...(channels.get(p) ?? []), label]);
    }
    const transfer = channels.size ? '；' + [...channels].map(([p, labels]) =>
      `${labels.join('/')}${p}${relative(p)}泄局转生${type}${hollow(p) ? '（' + vacancy(p) + '，不作实救）' : ''}`).join('、') : '';
    add(95, `${seq}成${unit}属${getSixRelative(s, unit)}，所制为${type}${transfer}，分题取类`, ...tr);
  }
  if (stem === '癸' && isLiuchong(a, z) && [a, z].every(p => '辰戌'.includes(p))
    && [a, z].map(god).sort().join('') === ['螣蛇', '白虎'].sort().join('')) {
    add(100, `干上${a}${god(a)}受末${z}${god(z)}冲，限既发之忧，事前事后不明勿反断`, a, z);
  }
}

/** 校法、旬空分类及分占戒例都不能计为一个命中格。 */
export function bifaPrinciples(c: BifaContext) {
  const empty = c.voids.map(p => p + c.relative(p) + (p === c.lu ? '兼禄' : '') + (p === LIUREN_RI_DE[c.stem] ? '兼德' : ''));
  const alternative = c.day === '甲辰' && c.a === '戌' && c.tr.join('') !== '子申辰'
    ? '，赋注另取子申辰，属异说，不改本盘'
    : c.day === '甲戌' && c.a === '辰' ? '，赋注另取子发用，此盘依所选涉害法不换传' : '';
  return [
    `第93条校法：本课${c.data.transmissionRule}取${c.tr.join('')}${alternative}`,
    `第96条逐类核空：${empty.join('、')}`,
    '第97–99条限题取类，类神未入课传仍看盘位，勿旁断他事或预设身份。第100条须先辨事已发或未发',
    !c.born ? '未得单一本人的出生资料，第56条及年命解救不核' : !c.annual ? '行年性别未定，只核本命，不合并男女两支' : '',
  ].filter(Boolean);
}
