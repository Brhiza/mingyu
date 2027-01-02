import { formatOrb } from '../astronomy/circle-math';
import type { RenderableHoraryData } from '../horary/prompt';
import { horaryPerfectionState } from '../horary/perfection-state';
import { horaryRoles } from '../horary/significator-roles';
import { ASPECT_NAME_ZH, horaryHouseLabel } from '../horary/radicality-dignity';
import { WESTERN_PLANET_NAMES_ZH } from '../astrology/constants';
import definitions from './definitions.json';
import { selectedSchools } from '../shared/school-selection';
import { evaluateSchoolRules, clampScore, formatCappedList, signals } from './shared';

export function evaluateHorarySchoolAlgorithms(
  data: Pick<
    RenderableHoraryData,
    'sect' | 'houseSystem' | 'strictures' | 'voidOfCourse' | 'significatorAspects' | 'lightTransfers' | 'mutualReceptions' | 'planets'
  > & Partial<Pick<RenderableHoraryData, 'querentLord' | 'quesitedLord' | 'moonFlow' | 'receptions'>>,
  schools: readonly ('lilly' | 'modern-horary')[] | undefined,
) {
  if (!schools?.length) return [];
  const sectLabel = data.sect === 'day' ? '日生盘' : '夜生盘';
  const houseSystemLabel = data.houseSystem ? horaryHouseLabel(data.houseSystem) : '四轴退化，宫制与宫主不可用';
  const { gap } = horaryRoles(data.querentLord, data.quesitedLord);
  if (!data.houseSystem || gap) {
    return selectedSchools(schools).map(school => {
      const { label, ruleFocus } = definitions.horary[school];
      return { school, label, ruleFocus, findings: [
        `${sectLabel} · ${houseSystemLabel}`, !data.houseSystem ? '未能定位宫头，不用其他宫制补推主客星、成事或评分'
          : `${gap}。只列已知星位和月亮动向，不断成败、应期或评分。`,
      ] };
    });
  }
  const warnCount = data.strictures.filter((s) => s.severity === 'warning').length;
  const cautionCount = data.strictures.length - warnCount;
  const stricturesText = formatCappedList(data.strictures.map((s) => s.messageZh.split('：')[0]), 3);
  const { directPerfect, blocked, unresolved, relays, completed, relevantMutuals: coreMutuals, lillyRejection }
    = horaryPerfectionState(data);
  const perfects = Boolean(directPerfect && !lillyRejection);
  const hasRelay = relays.length > 0;
  const major = coreMutuals.filter(m => m.type === 'major_mutual').length;
  const mixed = coreMutuals.filter(m => m.type === 'mixed_mutual').length;
  const hasMutual = coreMutuals.length > 0;
  const moonSign = data.planets.moon.sign;
  const vocException = data.voidOfCourse.isVoid && ['taurus', 'cancer', 'sagittarius', 'pisces'].includes(moonSign);
  const combustPlanets = Object.values(data.planets).filter((p) => p.solarCondition === 'combust').map((p) => p.nameZh);
  const cazimiPlanets = Object.values(data.planets).filter((p) => p.solarCondition === 'cazimi').map((p) => p.nameZh);
  const previous = data.moonFlow?.lastAspect;
  const previousMoon = previous
    ? `月亮${previous.phase === 'exact' ? '当前正相' : '上一出相'}：${ASPECT_NAME_ZH[previous.aspect] ?? previous.aspect}${WESTERN_PLANET_NAMES_ZH[previous.other]}`
    : '未列月亮上一出相';
  const nextMoon = data.moonFlow?.nextAspectBeforeSignExit;
  const extraMoon = nextMoon
    ? `月亮出座前下相：${ASPECT_NAME_ZH[nextMoon.aspect] ?? nextMoon.aspect}${WESTERN_PLANET_NAMES_ZH[nextMoon.other]}(容许${formatOrb(nextMoon.orbDeg)}°)`
    : '';

  const obstruction = blocked?.asp?.perfection?.status === 'sign_exit_before_perfection'
    ? '成相前先换座，本座内未成' : '入相途中见阻挠或相对速度反转';
  const geometry = directPerfect
    ? directPerfect.asp?.phase === 'exact' ? '起盘时已精确成相' : '核心征象星入相可达正相'
    : hasRelay ? `经第三星${relays.map(t => t.kind === 'translation' ? '光线传递' : '光线收集').join('/')}间接牵线`
    : blocked ? obstruction : unresolved ? '入相未检出成相或阻断时刻，成事待核' : '未见主要征象星直接入相成事';
  const perfectionSummary = geometry + (lillyRejection ? '，双方失势且无正向接纳，难以承接' : '');
  const history = completed ? `已完成传光${completed}条，仅作前情` : '';
  const favSignals = signals(perfects && '征象星可成相', hasRelay && '有光线传递/收集路径',
    major && `庙旺互容(${major}组)`, mixed && `混合互容(${mixed}组)`, cazimiPlanets.length && `日核加力(${cazimiPlanets.join('、')})`,
    vocException && '月亮空亡落金牛/巨蟹/射手/双鱼例外减免区');
  const riskSignals = signals(warnCount && `审盘高警${warnCount}项`,
    data.voidOfCourse.isVoid && (vocException ? '月亮空亡(属例外星座仍缓)' : '月亮空亡(后劲停滞)'),
    Boolean(blocked) && obstruction, lillyRejection && '双方失势且无正向接纳', combustPlanets.length && `日灼受掩(${combustPlanets.join('、')})`);
  const score = clampScore(54 + (perfects ? 20 : 0) + (hasRelay ? 12 : 0) + (hasMutual ? 10 : 0)
    - warnCount * 8 - (data.voidOfCourse.isVoid && !vocException && !perfects ? 14 : 0) - (blocked ? 12 : 0));
  const stance = perfects || hasRelay
    ? (warnCount || data.voidOfCourse.isVoid ? '成局在望·审慎推进' : '征象成事有力')
    : blocked || lillyRejection || data.voidOfCourse.isVoid ? '推进受阻·暂欠外缘' : '线索中性·仍须接纳补足';

  return evaluateSchoolRules('horary', schools, 'lilly', {
    lilly: () => ({
      sectLabel, houseSystemLabel,
      strictureSummary: data.strictures.length ? `审盘警示 ${data.strictures.length} 项（高警 ${warnCount} / 提示 ${cautionCount}：${stricturesText}）` : '盘面清澈，未触审盘警示',
      vocSummary: data.voidOfCourse.isVoid ? `月亮空亡${vocException ? '（落 Lilly 例外减免星座，仍可有限成事）' : '（常规无后续入相，行动力偏弱）'}` : '月亮未空亡，行度尚有后续交涉',
      perfectionSummary, extra: signals(extraMoon, history),
      favSignals: favSignals.length ? favSignals : ['未见显性成事吉兆'],
      riskSignals: riskSignals.length ? riskSignals : ['未见显性审盘阻滞'],
      score, stance, keyConclusion: `${perfectionSummary}；${data.voidOfCourse.isVoid ? '伴月亮空亡' : '月亮行度活跃'}，项目参考分 ${score}/100，非古籍原有评分。`,
    }),
    'modern-horary': () => ({
      sectLabel, houseSystemLabel,
      descriptiveStrictures: data.strictures.length ? `Frawley 描述口径：盘面提示对应「${stricturesText}」之客观进度背景，不作禁断论` : '事态起始清晰，未见盘面前期/尾声警示',
      sameSignCombustNote: combustPlanets.length ? `同座日灼检查：${combustPlanets.join('、')}受日光遮蔽（若涉情感且互容，可兼作倾心依附象意）`
        : cazimiPlanets.length ? `日核宠护：${cazimiPlanets.join('、')}居日心(≤0°17′)` : '七星未见日灼压制',
      perfectionSummary: geometry, extra: signals(history, previousMoon, extraMoon || '未见月亮出座前下一入相',
        `核心征象星互容${coreMutuals.length}组，态位倾向与实际成相分看`),
      favSignals: signals(Boolean(directPerfect) && '成相', hasRelay && '光线传收', hasMutual && '互容'),
      riskSignals: signals(Boolean(blocked) && obstruction, data.voidOfCourse.isVoid && '月亮空亡'),
      stance: directPerfect || hasRelay ? '有推进路径，核实落实条件' : blocked ? '推进受阻' : '成事路径待核',
      keyConclusion: '以出入相核进展。审盘警示仅述背景，不套用古典警示扣分。',
    }),
  });
}
