import { getBranchWuxing, getStemWuxing, isKe, isLiuchong as isChong, isLiuhai, isSheng } from '../ganzhi-foundation';
import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';

export { buildLiurenLifeYearSection, buildJinkoujueLifeYearSection } from './liuren-life-year';
export { digestJinkoujue } from './jinkoujue';
export { digestXiaoliuren } from './xiaoliuren';

type Transmission = { stage?: string; branch?: string; wuxing?: string; seasonState?: string; isVoid?: boolean };
type Evidence = { counterEvidenceFacts?: Array<{ promptText?: string }> };

function transmissionBalance(
  transmissions: Transmission[],
  dayStem: string,
  pattern: string,
  isCareerOffer = false,
  dayBranch = '',
  monthBranch = '',
): string | undefined {
  if (transmissions.length !== 3) return undefined;
  const [first, middle, last] = transmissions.map((t) => t.wuxing || (t.branch ? getBranchWuxing(t.branch) : ''));
  const stem = dayStem ? getStemWuxing(dayStem) : '';
  const strong = (t: Transmission) => ['旺', '相'].includes(t.seasonState ?? '')
    && !t.isVoid
    && !(t.branch && monthBranch && isChong(t.branch, monthBranch))
    && !(t.branch && dayBranch && isChong(t.branch, dayBranch));
  const firstStrong = strong(transmissions[0]), lastStrong = strong(transmissions[2]);
  const supports = (a: string, b: string) => a && b && (a === b || isSheng(a, b));
  const harms = (element: string) => element && stem && isKe(element, stem);
  const voids = transmissions.filter((t) => t.isVoid);
  const [t0, t1, t2] = transmissions;
  const transDamaged = Boolean(
    (t0?.branch && t2?.branch && isChong(t0.branch, t2.branch))
    || (t0?.branch && t1?.branch && isLiuhai(t0.branch, t1.branch))
    || (t1?.branch && t2?.branch && isLiuhai(t1.branch, t2.branch))
    || (t0?.branch && t2?.branch && isLiuhai(t0.branch, t2.branch))
    || ['囚', '死'].includes(t1?.seasonState ?? ''),
  );
  const middleMediates = Boolean(!transmissions[1]?.isVoid && first && middle && last && isSheng(last, middle) && isSheng(middle, first));
  const childStripsOfficer = Boolean(isCareerOffer && harms(first) && first && last && isKe(last, first) && (!middleMediates || transDamaged));
  const trend = voids.length ? `空亡待填（${voids.map((t) => t.stage).join('、')}落空）`
    : childStripsOfficer ? (middleMediates && transDamaged ? '子孙克官（递生受冲害空衰折损，防offer受阻）' : '子孙克官（问职防剥官/offer受阻）')
      : (isCareerOffer && middleMediates && harms(first) && first && last && isKe(last, first)) ? '末生中、中生初（递生通关化克为生）'
        : supports(first, middle) && supports(middle, last) && firstStrong && lastStrong && !harms(last) ? '顺生递进'
          : (!firstStrong || harms(first)) && lastStrong ? '先阻后通'
            : (!firstStrong || harms(first)) && !lastStrong ? '先阻后折'
              : firstStrong && (!lastStrong || harms(last)) ? '先顺后折'
                : pattern === '伏吟' || pattern === '反吟' ? `${pattern}滞缓/反复` : '递传互制';
  return `${transmissions.map((t) => (t.branch ?? '') + (t.isVoid ? '(空)' : '')).join('→')}呈「${trend}」。`;
}

export function digestLiuren(rec: DigestRecord, question = ''): string[] {
  const rule = textField(rec.transmissionRule) || '大六壬四课三传', pattern = textField(rec.transmissionPattern);
  const ganzhi = rec.ganzhi as { day?: string; month?: string } | undefined;
  const day = ganzhi?.day?.[0] ?? '';
  const dayBranch = ganzhi?.day?.slice(-1) ?? '';
  const monthBranch = ganzhi?.month?.slice(-1) ?? '';
  const warnings = (rec.evidenceAnalysis as Evidence | undefined)?.counterEvidenceFacts;
  const isCareerOffer = /(?:求职|面试|定岗|晋升|升职|考公|录用|offer)/iu.test(question);
  const firstWarn = warnings?.[0]?.promptText ?? '';
  const activeWarn = rule.includes('元首') && firstWarn.startsWith('第一课') && firstWarn.includes('上克下')
    ? (warnings?.[1]?.promptText ?? '')
    : firstWarn;
  const extraKeyWarns = (warnings ?? [])
    .filter((w) => w.promptText && /日禄|日德|朱雀|天乙贵人|父母/.test(w.promptText) && w.promptText !== activeWarn)
    .map((w) => w.promptText!.replace(/（[^）]*）/gu, ''))
    .slice(0, 3);
  const combinedWarn = [activeWarn, ...extraKeyWarns].filter(Boolean).join('；');
  return digestFields([
    ['课传主线', `${rule}${pattern && pattern !== '递传' ? `（传态${pattern}）` : ''}，干支及天将顺逆并看。`],
    ['三传制衡', transmissionBalance(arrayField<Transmission>(rec.threeTransmissions), day, pattern, isCareerOffer, dayBranch, monthBranch)],
    ['', combinedWarn ? `反证提醒：${combinedWarn}` : undefined],
  ]);
}
