import { siderealDisplayLongitude } from '../vedic/nakshatra';
import { evaluateSchoolRules } from './shared';
import type { SuyaoData } from '../suyao';

export function evaluateSuyaoSchoolAlgorithms(
  data: Pick<SuyaoData, 'person1' | 'person2' | 'synastry' | 'targetDay' | 'timing'> & Partial<Pick<SuyaoData, 'mansions28'>>,
  schools: readonly ('lunar' | 'sidereal' | 'synastry' | 'yanqin')[] | undefined,
  siderealDay?: { summary: string } | null,
) {
  if (!schools?.length) return [];
  const p1 = data.person1;
  const hasNoonEstimate = !p1.clockProvided || data.person2?.clockProvided === false;
  const tags = p1.specialDayTags.length ? p1.specialDayTags.join('、') : '常规日';
  const timingSummary = data.timing
    ? `流年${data.timing.year.mansion.fullName}(${data.timing.year.relation.relation})／流月${data.timing.month.mansion.fullName}(${data.timing.month.relation.relation})／流日${data.timing.day.mansion.fullName}(${data.timing.day.relation.relation})${data.timing.day.isRyohan ? '·处凌犯期内' : ''}`
    : '未指定流日参考';
  return evaluateSchoolRules('suyao', schools, 'lunar', {
    lunar: () => ({
      lunarSummary: `农历查表宿：${p1.lunarMansion.fullName}（${p1.lunarMansion.category7} · 象${p1.lunarMansion.imageMetaphor}）`,
      dutySummary: `出生值日二十八宿「${p1.dutyMansion.name28}」（归并27宿：${p1.dutyMansion.mergedName27}）`,
      specialTagsSummary: `七曜合宿日象：${tags}`,
      timingSummary,
    }),
    sidereal: () => ({
      siderealSummary: `Lahiri 恒星真宿：${p1.siderealMansion.fullName}（${p1.siderealMansion.nakshatraSanskrit} Pada ${p1.siderealMansion.pada}，黄经 ${siderealDisplayLongitude(p1.siderealMansion.moonSiderealLon)}°）${p1.clockProvided ? '' : '，出生时刻未知，正午估算'}`,
      consistencySummary: `${p1.clockProvided ? '' : '正午示例下'}${p1.mismatchReason ? `双口径差异：${p1.mismatchReason}` : '双口径重合：农历查表宿与天文月亮真宿同宿'}`,
      timingSummary: siderealDay?.summary ?? '本次未提供独立真宿流日，不能以农历查表流日代替',
    }),
    yanqin: () => {
      const mansions = data.mansions28;
      if (!mansions) return { findings: ['原盘未留演禽资料，不用二十七宿替代'] };
      const duty = (item: typeof mansions.targetDuty) => `${item.fullName}（${item.animal}·${item.animalElement}）`;
      return { findings: [
        `出生值日：甲${duty(mansions.person1.duty)}${mansions.person2 ? '，乙' + duty(mansions.person2.duty) : ''}`,
        `参考日值日：${duty(mansions.targetDuty)}`,
        ...(mansions.pair ? [mansions.pair.summary] : []),
      ] };
    },
    synastry: () => ({
      synastrySummary: data.synastry
        ? `三九双口径对照${hasNoonEstimate ? '（缺时方按正午示例，须核日内候选）' : ''}：${data.synastry.relationTypeMatch ? '关系定性一致' : '农历查表与恒星真宿结论分化，须分轨参断'}`
        : '单人本命模式（未提供乙方，暂不触发双人三九对照）',
      lunarDir: data.synastry ? `农历查表：${data.synastry.lunarRelation.directionSummary}` : '无双人农历关系',
      siderealDir: data.synastry ? `恒星${hasNoonEstimate ? '正午示例' : '真宿'}：${data.synastry.siderealRelation.directionSummary}` : '无双人恒星关系',
    }),
  });
}
