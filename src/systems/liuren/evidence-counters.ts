import { matchRules } from '../shared/declarative';
import descriptorData from './data/evidence-descriptors.json';
import type { LiurenChart } from './chart';
import type { LiurenData } from './types';
import { isChong, isXing } from '../calendar';
import { isLiuhai } from '../ganzhi-foundation';
import { LIUREN_RI_DE, LU_SHEN } from '../shared/shensha-tables';
import { COUNTER_FACT_LIMITATION } from './evidence-types';
import type { LiurenLessonEvidence, LiurenTransmissionEvidence, LiurenCounterEvidenceFact } from './evidence-types';
import { getLiurenRidingRelation } from './evidence-tradition';

function buildRelationCounters(
  scope: LiurenCounterEvidenceFact['scope'],
  items: readonly (LiurenLessonEvidence | LiurenTransmissionEvidence)[],
): LiurenCounterEvidenceFact[] {
  const counters: LiurenCounterEvidenceFact[] = [];
  for (const item of items) {
    for (const fact of item.relationFacts) {
      if (fact.status !== '限制') continue;
      counters.push({
        key: `liuren:counter:${fact.key}`,
        ownerKey: item.key,
        scope,
        basis: fact.basis,
        detail: fact.value,
        status: '已触发',
        promptText: fact.promptText,
        sources: [...fact.sources],
        limitation: COUNTER_FACT_LIMITATION,
      });
    }
  }
  return counters;
}

const patternCounterRules = descriptorData.patternCounters.map(({ pattern, detail, promptText }) => ({
  when: (data: LiurenData) => data.transmissionPattern === pattern,
  produce: (): LiurenCounterEvidenceFact => ({
    key: `liuren:counter:pattern:${pattern}`, ownerKey: 'liuren:transmission-rule',
    scope: '三传', basis: '相邻传关系', detail, status: '已触发', promptText,
    sources: [...descriptorData.sources.analyzeLiurenEvidence2], limitation: COUNTER_FACT_LIMITATION,
  }),
}));

/** 汇总四课、三传与神煞的盘内限制与反证条目。 */
export function buildLiurenCounterEvidenceFacts(
  data: LiurenChart,
  lessons: LiurenLessonEvidence[],
  transmissions: LiurenTransmissionEvidence[],
  xunKong: string[],
): LiurenCounterEvidenceFact[] {
  const rawCounters = [
    ...buildRelationCounters('四课', lessons),
    ...buildRelationCounters('三传', transmissions),
  ];
  const dayStem = data.ganzhi.day.charAt(0);
  const monthBranch = data.ganzhi.month.slice(-1);
  for (const lesson of data.fourLessons) {
    if (monthBranch && isChong(lesson.upper, monthBranch)) {
      rawCounters.push({
        key: `liuren:counter:lesson-yue-po:${lesson.name}:${lesson.upper}`,
        ownerKey: `liuren:lesson:${lesson.name}`,
        scope: '四课',
        basis: '月令旺衰',
        detail: `${lesson.name}${lesson.upper}（乘${lesson.god}）与月建${monthBranch}六冲（月破）`,
        status: '已触发',
        promptText: `${lesson.name}${lesson.upper}（乘${lesson.god}）与月建${monthBranch}六冲（月破），主临事破损或沟通阻折`,
        sources: [...descriptorData.sources.analyzeLiurenEvidence],
        limitation: COUNTER_FACT_LIMITATION,
      });
    }
  }
  const luBranch = LU_SHEN[dayStem];
  if (luBranch && xunKong.includes(luBranch)) {
    rawCounters.push({
      key: `liuren:counter:ri-lu-void:${luBranch}`,
      ownerKey: 'liuren:calculation',
      scope: '四课',
      basis: '旬空',
      detail: `日禄「${luBranch}」落日柱旬空`,
      status: '已触发',
      promptText: `日禄「${luBranch}」落日柱旬空（禄空主财官兑现打折或暂悬）`,
      sources: [...descriptorData.sources.analyzeLiurenEvidence],
      limitation: COUNTER_FACT_LIMITATION,
    });
  }
  const riDe = LIUREN_RI_DE[dayStem];
  if (riDe && xunKong.includes(riDe)) {
    rawCounters.push({
      key: `liuren:counter:ri-de-void:${riDe}`,
      ownerKey: 'liuren:calculation',
      scope: '四课',
      basis: '旬空',
      detail: `日德「${riDe}」落日柱旬空`,
      status: '已触发',
      promptText: `日德「${riDe}」落日柱旬空（德空主贵助虚悬或护持减力）`,
      sources: [...descriptorData.sources.analyzeLiurenEvidence],
      limitation: COUNTER_FACT_LIMITATION,
    });
  }
  const allBranchesForXing = new Set([
    ...data.fourLessons.flatMap((l) => [l.upper, l.lower]),
    ...data.threeTransmissions.map((t) => t.branch),
  ]);
  const isValidXingPair = (a: string, b: string) => {
    if (!a || !b || !isXing(a, b)) return false;
    if (['寅', '巳', '申'].includes(a) && ['寅', '巳', '申'].includes(b)) {
      return ['寅', '巳', '申'].every((x) => allBranchesForXing.has(x));
    }
    if (['丑', '戌', '未'].includes(a) && ['丑', '戌', '未'].includes(b)) {
      return ['丑', '戌', '未'].every((x) => allBranchesForXing.has(x));
    }
    return true;
  };
  const zhuQuePal = data.heavenlyPlate.find((p) => p.god === '朱雀');
  if (zhuQuePal && monthBranch && isChong(zhuQuePal.branch, monthBranch)) {
    rawCounters.push({
      key: `liuren:counter:zhuque-yuepo:${zhuQuePal.branch}`,
      ownerKey: 'liuren:calculation',
      scope: '四课',
      basis: '月令旺衰',
      detail: `朱雀乘「${zhuQuePal.branch}」逢月建${monthBranch}六冲（月破）`,
      status: '已触发',
      promptText: `朱雀乘「${zhuQuePal.branch}」逢月破（文书/消息/口舌阻折防生变）`,
      sources: [...descriptorData.sources.analyzeLiurenEvidence],
      limitation: COUNTER_FACT_LIMITATION,
    });
  }
  const guiRenPal = data.heavenlyPlate.find((p) => p.god === '贵人');
  if (guiRenPal) {
    const grReasons = [
      xunKong.includes(guiRenPal.branch) ? '旬空' : '',
      xunKong.includes(guiRenPal.under) ? `坐地盘${guiRenPal.under}陷空` : '',
      isValidXingPair(guiRenPal.branch, guiRenPal.under) ? '临支相刑' : '',
      monthBranch && isChong(guiRenPal.branch, monthBranch) ? '月破' : '',
    ].filter(Boolean);
    if (grReasons.length) {
      rawCounters.push({
        key: `liuren:counter:guiren-impaired:${guiRenPal.branch}`,
        ownerKey: 'liuren:calculation',
        scope: '四课',
        basis: '旬空',
        detail: `天乙贵人「${guiRenPal.branch}临${guiRenPal.under}」见${grReasons.join('、')}`,
        status: '已触发',
        promptText: `天乙贵人(${guiRenPal.branch}临${guiRenPal.under})见${grReasons.join('、')}（贵助受掣减力）`,
        sources: [...descriptorData.sources.analyzeLiurenEvidence],
        limitation: COUNTER_FACT_LIMITATION,
      });
    }
  }
  for (let i = 0; i < data.threeTransmissions.length; i++) {
    for (let j = i + 1; j < data.threeTransmissions.length; j++) {
      const a = data.threeTransmissions[i]!;
      const b = data.threeTransmissions[j]!;
      if (a.branch === b.branch) continue;
      if (isChong(a.branch, b.branch)) {
        rawCounters.push({
          key: `liuren:counter:trans-chong:${a.branch}${b.branch}`,
          ownerKey: 'liuren:transmission-rule',
          scope: '三传',
          basis: '相邻传关系',
          detail: `${a.stage}${a.branch}与${b.stage}${b.branch}六冲`,
          status: '已触发',
          promptText: `${a.stage}${a.branch}与${b.stage}${b.branch}六冲（前后冲散反复，通关难纯）`,
          sources: [...descriptorData.sources.analyzeLiurenEvidence],
          limitation: COUNTER_FACT_LIMITATION,
        });
      }
      if (isLiuhai(a.branch, b.branch)) {
        rawCounters.push({
          key: `liuren:counter:trans-hai:${a.branch}${b.branch}`,
          ownerKey: 'liuren:transmission-rule',
          scope: '三传',
          basis: '相邻传关系',
          detail: `${a.stage}${a.branch}与${b.stage}${b.branch}相害`,
          status: '已触发',
          promptText: `${a.stage}${a.branch}与${b.stage}${b.branch}相害（暗损破耗，生中带害难全通）`,
          sources: [...descriptorData.sources.analyzeLiurenEvidence],
          limitation: COUNTER_FACT_LIMITATION,
        });
      }
      if (isValidXingPair(a.branch, b.branch)) {
        rawCounters.push({
          key: `liuren:counter:trans-xing:${a.branch}${b.branch}`,
          ownerKey: 'liuren:transmission-rule',
          scope: '三传',
          basis: '相邻传关系',
          detail: `${a.stage}${a.branch}与${b.stage}${b.branch}相刑`,
          status: '已触发',
          promptText: `${a.stage}${a.branch}与${b.stage}${b.branch}相刑（流程易生纠葛摩擦或规则掣肘）`,
          sources: [...descriptorData.sources.analyzeLiurenEvidence],
          limitation: COUNTER_FACT_LIMITATION,
        });
      }
    }
  }
  for (const item of data.threeTransmissions) {
    if (monthBranch && isChong(item.branch, monthBranch)) {
      rawCounters.push({
        key: `liuren:counter:yue-po:${item.stage}:${item.branch}`,
        ownerKey: `liuren:transmission:${item.stage}:${item.branch}`,
        scope: '三传',
        basis: '月令旺衰',
        detail: `${item.stage}${item.branch}与月建${monthBranch}六冲（月破）`,
        status: '已触发',
        promptText: `${item.stage}${item.branch}（乘${item.god}）与月建${monthBranch}六冲（月破），主过程阻折或收尾破绽`,
        sources: [...descriptorData.sources.analyzeLiurenEvidence],
        limitation: COUNTER_FACT_LIMITATION,
      });
    }
    if (item.stage !== '初传' && item.stage !== '末传') continue;
    const riding = getLiurenRidingRelation(dayStem, item.branch);
    if (riding.relation === '乘神克日') {
      const isYuanShouInit = Boolean(data.transmissionRule?.includes('元首') && item.stage === '初传');
      if (isYuanShouInit) continue;
      rawCounters.push({
        key: `liuren:counter:riding-ke-day:${item.stage}:${item.branch}`,
        ownerKey: `liuren:transmission:${item.stage}:${item.branch}`,
        scope: '三传',
        basis: '日支关系',
        detail: `${item.stage}${item.branch}（${riding.element}）克日干${dayStem}（${riding.dayElement}）`,
        status: '已触发',
        promptText: `${item.stage}${item.branch}乘${item.god}克日干${dayStem}（官鬼克身之象，须核对旺衰与是否空亡减力）`,
        sources: [...descriptorData.sources.analyzeLiurenEvidence],
        limitation: COUNTER_FACT_LIMITATION,
      });
    }
  }
  rawCounters.push(...matchRules(data, patternCounterRules));
  const seenCounterPrompts = new Set<string>();
  const counterEvidenceFacts: LiurenCounterEvidenceFact[] = [];
  for (const fact of rawCounters) {
    const normKey = fact.promptText.replace(/\s+/g, '');
    if (seenCounterPrompts.has(normKey)) continue;
    seenCounterPrompts.add(normKey);
    counterEvidenceFacts.push(fact);
  }
  return counterEvidenceFacts;
}
