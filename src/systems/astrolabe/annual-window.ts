import { inferFortuneScope, type FortuneScope } from '../../router-model/fortune-scope';
import { resolveFortuneTimingMode, type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { timingQuestion } from '../../router-model/question-clean';
import type { AstrolabeIndependentData } from '../astrolabe';
import { profectionCivilClock } from '../astrology/profection';
import { getUtcDateParts, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { skyTargetWindows, skyTargetYears } from '../astronomy/target-windows';

/** 明选方法限制渲染期补充；省略列表时保留默认小限和详排释放。 */
export function allowsAstroSupplement(data: AstrolabeIndependentData, technique: 'profection' | 'zodiacal-releasing') {
  const techniques = data.input.flow?.techniques;
  if (techniques && !techniques.includes(technique)) return false;
  const result = technique === 'profection' ? data.flow?.profection : data.flow?.zodiacalReleasing;
  return !result || result.status === 'calculated';
}

/** 参考日取出生地民用日。缺少可追溯时刻时不让时间解析器代入运行日。 */
export function resolveAstroTimingWindow(
  data: AstrolabeIndependentData, question: string, referenceTime?: string, timingMode?: FortuneTimingMode,
) {
  const refTs = parseIsoTimestamp(referenceTime ?? data.flow?.reference.utcDateTime ?? '');
  if (!Number.isFinite(refTs)) return undefined;
  const birth = data.input.birth;
  const civil = profectionCivilClock(birth);
  const refWall = civil.toWall(refTs);
  const refDate = getUtcDateParts(new Date(refWall));
  const mode = resolveFortuneTimingMode(timingMode);
  const scope = inferFortuneScope(question, refDate.year, refDate, birth.year, mode);
  const natalTs = parseIsoTimestamp(data.basis.utcDateTime);
  const beforeBirth = refTs < natalTs;
  const timingText = mode === 'auto' ? timingQuestion(question) : '';
  const intervals = skyTargetWindows(scope, timingText, natalTs, civil);
  const canSupplement = !beforeBirth && (!intervals || intervals.length > 0);
  const requested = !canSupplement ? [] : intervals ? skyTargetYears(intervals, civil)
    : mode === 'years' ? scope.years : requestedAstroYears(scope, timingText);
  return { civil, refTs, refWall, refDate, refYear: refDate.year, scope, requested, beforeBirth, canSupplement, intervals };
}

/** 指定年份优先于相邻参考年。三年相对窗口不能由“2033年”的尾数触发。 */
function requestedAstroYears(scope: FortuneScope, timingText: string) {
  const { referenceYear } = scope;
  if (scope.granularity === 'natal') return [];
  if (/(?:未来|近|今后)\s*[3三]\s*年|(?<![\d〇零一二两三四五六七八九十百千])[3三]\s*年内/u.test(timingText)) {
    return [referenceYear, referenceYear + 1, referenceYear + 2];
  }
  return [];
}
