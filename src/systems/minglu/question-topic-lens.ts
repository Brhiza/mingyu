import { asStr } from '../hecan/read-chart';
import { QIZHENG_PALACE_RULERS } from '../qizheng/tradition';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { type MingluComputed } from './chart-cache';
import { sanitizeMinorMingluText, tenGodCount, wavespellText } from './topic-synthesis';
const QUESTION_TOPIC_LABELS: Partial<Record<QuestionTopic, string>> = {
  academic: '学业考运', house: '家宅置业', travel: '出行迁移', litigation: '法务契约',
  social: '人际社交', decision: '重要抉择', shiye: '事业发展', caifu: '财运积蓄',
  ganqing: '情感婚恋', guaishen: '身心健康', family: '家庭六亲',
};

function collectMingluTopicAnchors(
  computed: MingluComputed,
  topic: QuestionTopic,
  isMinor: boolean,
): { topicName: string; east: string[]; west: string[]; healthTag: string } | null {
  const baseLabel = topic === 'general' ? undefined : QUESTION_TOPIC_LABELS[topic];
  if (!baseLabel) return null;
  const topicName = isMinor && topic === 'ganqing' ? '同伴人际'
    : isMinor && (topic === 'shiye' || topic === 'caifu') ? (topic === 'shiye' ? '学业志向' : '日常用度')
    : baseLabel;

  const baziChart = computed.baziResult.data.chart ?? null;
  const ziweiData = computed.ziweiResult?.data;
  const ziweiExact = ziweiData && !('unknown' in ziweiData) ? ziweiData : null;
  const astroData = computed.astrolabeResult?.data ?? null;
  const qizhengData = computed.qizhengResult?.data ?? null;
  const qimenData = computed.qimenLifetimeResult?.data ?? null;
  const vedicData = computed.vedicResult?.data ?? null;
  const bazhaiData = computed.bazhaiResult?.data ?? null;
  const suyaoData = computed.suyaoResult?.data ?? null;
  const humanDesignData = computed.humanDesignResult?.data ?? null;
  const mayaData = computed.mayaResult?.data.natalKinCandidates ? null : computed.mayaResult?.data ?? null;

  const zw = (palaces: readonly string[]) => ziweiExact
    ? `紫微${palaces.map((n) => `${isMinor && n === '夫妻' ? '人际位' : n}(${ziweiExact.natal.palaces.find((p) => p.name === n)?.majorStars.map((s) => s.name).join('·') || '借'})`).join('/')}` : '';
  const qm = (id: string) => {
    const found = qimenData?.topicCandidates?.find((c) => c.topic === id);
    if (!found) return '';
    const gongs = qimenData?.baseChart?.jiuGongGe;
    const names = found.primaryPalaces.slice(0, 2).map((n) => gongs?.find((g) => g.gong === n)?.name ?? `${n}宫`).join('、');
    return `奇门${names || '待查'}`;
  };
  const astroHouse = (h: number) => {
    if (!astroData) return '无';
    const stars = (astroData.points ?? []).filter((p) => p.house === h).map((p) => p.name).join('、');
    return stars || '无';
  };
  const astroSign = (id: string) => asStr(astroData?.points?.find((p) => p.id === id)?.sign);
  const astroAngleSign = (id: string) => asStr(astroData?.angles?.find((a) => a.id === id)?.sign);
  const savAt = (h: number) => vedicData?.ashtakavarga?.savByHouse?.[h - 1];
  const vargaLagna = (k: 'd4' | 'd7' | 'd24') =>
    (vedicData?.vargas as Record<string, { lagna?: { signZh?: string } }> | undefined)?.[k]?.lagna?.signZh;

  const east: string[] = [];
  const west: string[] = [];
  switch (topic) {
    case 'academic': {
      if (baziChart) east.push(`八字印(${tenGodCount(baziChart, ['正印', '偏印'])})`);
      const zwS = zw(['官禄', '父母']); if (zwS) east.push(zwS);
      if (qizhengData) {
        const pal = qizhengData.twelvePalaces.find((p) => p.palace === '官禄');
        const ruler = pal ? QIZHENG_PALACE_RULERS[pal.signBranch] : '';
        east.push(pal ? `七政官禄（${pal.signBranch}宫）主${ruler}` : '七政官禄');
      }
      const qmS = qm('academic'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘9宫:${astroHouse(9)}/水${astroSign('mercury')}`);
      if (vedicData) west.push(`印占D24升${vargaLagna('d24') ?? vedicData.lagna.signZh}`);
      if (humanDesignData) west.push(`人类图${humanDesignData.definedCenters.includes('ajna') ? '逻辑定义' : '逻辑开放'}`);
      break;
    }
    case 'house': {
      if (baziChart) east.push(`八字日时${baziChart.pillars.day.zhi}/${baziChart.pillars.hour.zhi}`);
      const zwS = zw(['田宅', '父母']); if (zwS) east.push(zwS);
      if (bazhaiData?.mingPalaces.length) {
        const parts = ['生气', '延年'].map((lbl) => {
          const dirs = [...new Set(bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === lbl)?.direction).filter(Boolean))];
          return dirs.length ? `${lbl}方:${dirs.join('/')}` : '';
        }).filter(Boolean);
        if (parts.length) east.push(`八宅${bazhaiData.mingPalaces.map((m) => `${m.gua}卦`).join('/')}·${parts.join('、')}`);
      }
      const qmS = qm('family'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘4宫:${astroHouse(4)}/天底${astroAngleSign('ic')}`);
      if (vedicData) west.push(`印占D4升${vargaLagna('d4') ?? '?'}·4宫${savAt(4) ?? '?'}点`);
      break;
    }
    case 'travel': {
      if (baziChart) {
        const yima = baziChart.shensha.entries.filter((e) => e.name === '驿马').map((e) => e.position).join('');
        east.push(`八字${yima ? `驿马${yima}` : `年时${baziChart.pillars.year.zhi}/${baziChart.pillars.hour.zhi}`}`);
      }
      const zwS = zw(['迁移']); if (zwS) east.push(zwS);
      const qmS = qm('relocation'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘9宫:${astroHouse(9)}/木${astroSign('jupiter')}`);
      if (vedicData) west.push(`印占9/12宫SAV(${savAt(9) ?? '?'}/${savAt(12) ?? '?'})`);
      if (suyaoData?.person1) west.push(`宿曜${suyaoData.person1.lunarMansion.fullName}(${suyaoData.person1.lunarMansion.category7})`);
      break;
    }
    case 'litigation': {
      if (baziChart) east.push(`八字官杀(${tenGodCount(baziChart, ['正官', '七杀'])})`);
      const zwS = zw(['官禄', '迁移']); if (zwS) east.push(zwS);
      const qmS = qm('partnership'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘7/9宫土${astroSign('saturn')}`);
      if (vedicData) west.push(`印占6/7宫SAV(${savAt(6) ?? '?'}/${savAt(7) ?? '?'})`);
      break;
    }
    case 'social': {
      if (baziChart) east.push(`八字比劫(${tenGodCount(baziChart, ['比肩', '劫财'])})`);
      const zwS = zw(['交友', '兄弟']); if (zwS) east.push(zwS);
      const qmS = qm('partnership'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘11宫:${astroHouse(11)}/水${astroSign('mercury')}`);
      if (humanDesignData) west.push(`人类图${humanDesignData.profile.code}`);
      if (mayaData) west.push(`玛雅支持${mayaData.oracle.analog.fullName}`);
      break;
    }
    case 'decision': {
      if (baziChart) east.push(`八字用${baziChart.usefulGod.useful}`);
      const zwS = zw(['命宫', '福德']); if (zwS) east.push(zwS);
      if (qimenData?.baseChart) east.push(`奇门符${qimenData.baseChart.zhiFu}/使${qimenData.baseChart.zhiShi}`);
      if (astroData) west.push(`星盘升${astroAngleSign('asc')}/日${astroSign('sun')}`);
      if (humanDesignData) west.push(`人类图${humanDesignData.authority.nameZh.replace(/（[^）]+）/gu, '')}`);
      if (mayaData) west.push(`玛雅${wavespellText(mayaData.wavespell.nameZh, mayaData.wavespell.day)}`);
      break;
    }
    case 'shiye': {
      if (baziChart) east.push(`八字${baziChart.patternOverview.pattern}·用${baziChart.usefulGod.useful}`);
      const zwS = zw(['官禄']); if (zwS) east.push(zwS);
      const qmS = qm(isMinor ? 'academic' : 'career'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘10宫:${astroHouse(10)}`);
      if (vedicData) west.push(`印占D10升${vedicData.lagna.d10SignZh.replace(/座/u, '')}`);
      break;
    }
    case 'caifu': {
      if (baziChart) east.push(`八字财(${tenGodCount(baziChart, ['正财', '偏财'])})喜${baziChart.usefulGod.favorableWuxing.join('')}`);
      const zwS = zw(['财帛']); if (zwS) east.push(zwS);
      const qmS = qm('wealth'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘2宫:${astroHouse(2)}`);
      if (vedicData) west.push(`印占D4升${vargaLagna('d4') ?? '?'}·2/11宫${savAt(2) ?? '?'}/${savAt(11) ?? '?'}`);
      break;
    }
    case 'ganqing': {
      if (baziChart) east.push(`八字${isMinor ? '人际位' : '日支'}${baziChart.pillars.day.zhi}`);
      const zwS = zw(['夫妻', '福德']); if (zwS) east.push(zwS);
      const qmS = qm(isMinor ? 'partnership' : 'marriage'); if (qmS) east.push(qmS);
      if (astroData) west.push(isMinor ? `星盘11宫:${astroHouse(11)}` : `星盘金${astroSign('venus')}·7宫:${astroHouse(7)}`);
      if (vedicData) west.push(isMinor ? `印占11宫SAV(${savAt(11) ?? '?'})` : `印占D9升${vedicData.lagna.d9SignZh.replace(/座/u, '')}`);
      break;
    }
    case 'guaishen': {
      if (baziChart) east.push(`八字月${baziChart.pillars.month.zhi}·${baziChart.strength.status}`);
      const zwS = zw(['疾厄', '福德']); if (zwS) east.push(zwS);
      const qmS = qm('health'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘6/12宫:${astroHouse(6)}/${astroHouse(12)}`);
      if (vedicData) west.push(`印占6/8宫SAV(${savAt(6) ?? '?'}/${savAt(8) ?? '?'})`);
      break;
    }
    case 'family': {
      if (baziChart) east.push(`八字年${baziChart.pillars.year.ganZhi}/日${baziChart.pillars.day.ganZhi}`);
      const zwS = zw(['父母', '田宅']); if (zwS) east.push(zwS);
      const qmS = qm('family'); if (qmS) east.push(qmS);
      if (astroData) west.push(`星盘4宫:${astroHouse(4)}`);
      if (vedicData) west.push(`印占D4/D7(${vargaLagna('d4') ?? '?'}/${vargaLagna('d7') ?? '?'})`);
      break;
    }
  }
  const healthTag = topic === 'guaishen' ? '·非医疗诊断' : '';
  return { topicName, east, west, healthTag };
}

export function buildMingluQuestionTopicLens(
  computed: MingluComputed,
  question: string,
  isMinor: boolean,
  detailMode: 'compact' | 'full',
  preParsedTopic?: QuestionTopic,
  preParsedTopics?: readonly QuestionTopic[],
): string {
  const parsed = preParsedTopic !== undefined && preParsedTopics !== undefined ? undefined : parseQuestionContext(question);
  const inferredTopic = preParsedTopic ?? parsed!.inferredTopic;
  const primary = collectMingluTopicAnchors(computed, inferredTopic, isMinor);
  if (!primary) return '';
  const all = [...primary.east, ...primary.west];
  if (!all.length) return '';

  const sanitize = (txt: string) => sanitizeMinorMingluText(txt, isMinor) ?? txt;
  const candidates = preParsedTopics ?? parsed?.allTopics ?? [];
  let secondary: { topicName: string; all: string[]; healthTag: string } | undefined;
  for (const cand of candidates) {
    if (cand === 'general' || cand === inferredTopic) continue;
    if (isMinor && ((inferredTopic === 'shiye' && cand === 'academic') || (inferredTopic === 'academic' && cand === 'shiye'))) {
      continue;
    }
    const sec = collectMingluTopicAnchors(computed, cand, isMinor);
    if (!sec || sec.topicName === primary.topicName) continue;
    const secAll = [...sec.east, ...sec.west];
    if (!secAll.length) continue;
    secondary = { topicName: sec.topicName, all: secAll, healthTag: sec.healthTag };
    break;
  }

  if (detailMode === 'compact') {
    const baseText = secondary
      ? `- 专轴(${primary.topicName}${primary.healthTag})：${all.slice(0, 3).join('；')}｜兼看(${secondary.topicName}${secondary.healthTag})：${secondary.all.slice(0, 2).join('；')}`
      : `- 专轴(${primary.topicName}${primary.healthTag})：${all.slice(0, 4).join('；')}`;
    return sanitize(baseText);
  }

  const lines = [
    primary.east.length ? sanitize(`- 问事专轴·${primary.topicName}(东方${primary.healthTag})：${primary.east.join('；')}`) : '',
    primary.west.length ? sanitize(`- 问事专轴·${primary.topicName}(西方/印占${primary.healthTag})：${primary.west.join('；')}`) : '',
  ].filter(Boolean);
  if (secondary && lines.length) {
    lines[lines.length - 1] += sanitize(`｜兼看(${secondary.topicName}${secondary.healthTag})：${secondary.all.slice(0, 3).join('；')}`);
  }
  return lines.join('\n');
}
