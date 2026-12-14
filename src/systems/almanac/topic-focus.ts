import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses } from '../question-context';
import {
  classifyAlmanacHoliday,
  collectParticipantDayConflicts,
  preferredAlmanacHours,
  formatClashSafetyHint,
  type AlmanacData,
} from './adjudication';

interface TopicSpec {
  label: string;
  pattern: RegExp;
  wantWorkClock: boolean;
  isMedical?: boolean;
  ruleTip: string;
}

const ALMANAC_TOPICS: readonly TopicSpec[] = [
  {
    label: '就医疗养',
    pattern: /(?:就医|看病|手术|住院|治疗|复诊|疗养|体检|拔牙|问诊|求医|康复|产检|分娩|医美)/u,
    wantWorkClock: true,
    isMedical: true,
    ruleTip: '宜除/成/天医吉神，传统择日参考·非医疗建议，急症以医嘱为先',
  },
  {
    label: '嫁娶领证',
    pattern: /(?:结婚|嫁娶|领证|订婚|订盟|婚嫁|扯证|婚礼|摆酒|纳采|迎亲)/u,
    wantWorkClock: true,
    ruleTip: '宜成/定/开日及天月德合，避破日与红沙',
  },
  {
    label: '搬家入宅',
    pattern: /(?:搬家|入宅|移徙|乔迁|安床|进火|入伙)/u,
    wantWorkClock: false,
    ruleTip: '宜成/开/定/满及驿马，避归忌/往亡/月破及煞方',
  },
  {
    label: '动土装修',
    pattern: /(?:动土|装修|修造|破土|砌墙|改造|安门|上梁|拆墙)/u,
    wantWorkClock: false,
    ruleTip: '宜成/满/定/执，严避月破/岁破及太岁岁破方',
  },
  {
    label: '开业签约',
    pattern: /(?:开业|开市|开张|启用|启幕|揭牌|入驻|进驻|签约|签合同|合同|立券|交易|谈合作|营业|开店|开工)/u,
    wantWorkClock: true,
    ruleTip: '宜开/成/满/金匮，避闭/破及休假非办公时段',
  },
  {
    label: '出行远行',
    pattern: /(?:出行|远行|出差|旅游|自驾|出国|赴任|启程|出游|出门)/u,
    wantWorkClock: false,
    ruleTip: '宜开/成/驿马青龙，避往亡/归忌/日破及煞方',
  },
  {
    label: '求学考试',
    pattern: /(?:求学|考试|入学|拜师|升学|考研|考公|面试|备考|文昌|答辩|报名)/u,
    wantWorkClock: true,
    ruleTip: '宜成/开/定及明堂天德，避受死日破旬空',
  },
  {
    label: '官非维权',
    pattern: /(?:官非|维权|诉讼|打官司|仲裁|起诉|报案|公证|立案|调解)/u,
    wantWorkClock: true,
    ruleTip: '宜平/定/成/执且取工作日，避朱雀白虎黑道',
  },
  {
    label: '祭祀安葬',
    pattern: /(?:祭祀|安葬|扫墓|祭祖|丧葬|迁坟|立碑|修坟|下葬|超度|祈福|酬神|安灵)/u,
    wantWorkClock: false,
    ruleTip: '宜除/平/定/成（安葬参鸣吠避重丧，祭祀重诚敬）',
  },
];

const PLACEHOLDER_RE = /^(?:住宅资料|问题|原问题|追问|完整依据|只看这天)$/u;
const GENERIC_ONLY_RE = /^(?:(?:这几天|最近|近期|今日|今天|整体|综合|黄历)(?:情况|运势|吉凶|宜忌|怎么样|如何|好不好)?|帮我看看(?:黄历)?|看看这几天)$/u;

function resolveAlmanacTopic(question: string): TopicSpec | null {
  const clean = question
    .trim()
    .replace(/\n*【(?:求测背景|求测人|现状与已知前提|期望目标与现实限制|补充背景|当前情况|当前状态|已知事实|期望结果|现实限制)】[\s\S]*$/u, '')
    .trim();
  if (!clean || PLACEHOLDER_RE.test(clean)) return null;
  const semantic = stripNegatedClauses(clean);
  if (!semantic.trim() || GENERIC_ONLY_RE.test(semantic) || isGenericOverviewOnly(semantic)) return null;
  const hits = ALMANAC_TOPICS.filter((spec) => spec.pattern.test(semantic));
  const parsed = parseQuestionContext(question);
  const hasHealthSecondary = parsed.inferredTopic === 'guaishen' || Boolean(parsed.allTopics?.includes('guaishen'));
  if (hits.length === 1) {
    const only = hits[0]!;
    return hasHealthSecondary && !only.isMedical ? { ...only, isMedical: true } : only;
  }
  if (hits.length > 1) {
    return {
      label: hits.slice(0, 2).map((h) => h.label).join('·'),
      pattern: hits[0]!.pattern,
      wantWorkClock: hits.some((h) => h.wantWorkClock),
      isMedical: hits.some((h) => h.isMedical) || hasHealthSecondary,
      ruleTip: hits[0]!.ruleTip,
    };
  }
  if (parsed.inferredTopic === 'caifu') {
    return {
      label: '求财交易',
      pattern: /财/u,
      wantWorkClock: true,
      ...(hasHealthSecondary ? { isMedical: true } : {}),
      ruleTip: '宜开/成/满/收日及财神方，避破耗非办公时段',
    };
  }
  if (parsed.inferredTopic === 'guaishen') {
    return {
      label: '就医疗养',
      pattern: /健康/u,
      wantWorkClock: true,
      isMedical: true,
      ruleTip: '宜除/成/天医吉神，传统择日参考·非医疗建议，急症以医嘱为先',
    };
  }
  return null;
}

function isHolidayDay(day: AlmanacData['days'][number]): boolean {
  return day.mainlandHoliday ? day.mainlandHoliday.status === '放假' : classifyAlmanacHoliday(day) !== null;
}

function compactClashText(clash: string): string {
  const hint = formatClashSafetyHint(clash);
  return hint.replace(/\([^)]*避主事\)/gu, '').replace(/\(坐([^向]+)向[^)]+忌\)/gu, '($1宅忌)');
}

function formatDayPick(
  entry: AlmanacData['recommendations']['ranked'][number],
  day: AlmanacData['days'][number] | undefined,
  wantWorkClock: boolean,
  shortDate = false,
): string {
  const dateLabel = shortDate ? entry.date.slice(5) : entry.date;
  const dao = entry.huangdao ? '黄道' : '黑道';
  const gods = entry.keyAuspiciousGods.length
    ? entry.keyAuspiciousGods.slice(0, 2).join('/')
    : (day?.gods.filter((g) => g.luck === '吉').slice(0, 2).map((g) => g.name).join('/') || '');
  const cleanHours = preferredAlmanacHours(entry.bestHours, wantWorkClock);
  const hoursStr = cleanHours.slice(0, 2).map((h) => h.name).join('/') || '无合规吉时';
  return `${dateLabel}(${entry.dayOfficer}${dao}${gods ? `·${gods}` : ''}·${hoursStr})`;
}

/** 生成黄历择日占事专轴（<=420字符）；空问句、纯通用问句或内部占位返回空串。 */
export function buildAlmanacTopicFocus(view: AlmanacData, question: string): string {
  const topic = resolveAlmanacTopic(question);
  if (!topic) return '';

  const rec = view.recommendations;
  const pool = [...rec.preferredDays, ...rec.secondaryDays];
  const usingCautionOnly = pool.length === 0;
  const dayByDate = new Map(view.days.map((d) => [d.date, d] as const));
  const picks = (usingCautionOnly ? rec.cautionDays : pool)
    .filter(entry => !dayByDate.get(entry.date)?.participation?.excludedIds.length).slice(0, 3);
  if (!picks.length) return '';
  const tierLabel = rec.preferredDays.length ? '首选/次选' : usingCautionOnly ? '全段慎用备选' : '次选前3';

  const topDay = dayByDate.get(picks[0]!.date);
  const clashNote = topDay ? compactClashText(topDay.clash) : '';
  const annual = topDay?.traditionalFacts.annualDirections.filter((g) => g.name === '太岁' || g.name === '岁破') ?? [];
  const annualNote = annual.length ? annual.map((g) => `${g.name}${g.direction}`).join('/') : '';

  const participantConflicts = picks.flatMap((p) => {
    const d = dayByDate.get(p.date);
    const hits = collectParticipantDayConflicts(d, view.participants);
    return hits.length ? [`${p.date.slice(5)}:${hits[0]}`] : [];
  });
  const participantNote = view.participants.length === 0
    ? '未设参与人(须核生肖避冲)'
    : participantConflicts.length
      ? `参与人留意(${participantConflicts.slice(0, 2).join('；')})`
      : '参与人无直冲';

  const hasHoliday = picks.some((p) => {
    const d = dayByDate.get(p.date);
    return Boolean(d && isHolidayDay(d));
  });
  const hasAdjustedWork = picks.some(p => dayByDate.get(p.date)?.mainlandHoliday?.status === '调休上班');
  const hasWeekend = picks.some((p) => {
    const d = dayByDate.get(p.date);
    return Boolean(d && (d.weekday === '星期六' || d.weekday === '星期日'));
  });
  const clockNote = hasHoliday
    ? '含节期参考日，办事先核营业/窗口'
    : topic.wantWorkClock && hasAdjustedWork
      ? '含中国大陆调休上班日，办事先核当地窗口'
      : topic.wantWorkClock && hasWeekend
        ? '含周末，办证/签约/就医优先工作日'
        : topic.wantWorkClock
          ? '优先工作日白天吉时'
          : '避日煞方动用';

  const medNote = topic.isMedical ? '；【传统择日参考·非医疗建议】' : '';
  const buildText = (shortDate: boolean, maxPicks: number) => {
    const picksText = picks
      .slice(0, maxPicks)
      .map((p) => formatDayPick(p, dayByDate.get(p.date), topic.wantWorkClock, shortDate))
      .join('；');
    const checks = [participantNote, clashNote, annualNote, clockNote].filter(Boolean).join('；');
    return `【择日占事专轴·${topic.label}】\n${tierLabel}：${picksText}。\n核对实操：${topic.ruleTip}；${checks}${medNote}。`;
  };

  let out = buildText(false, 3);
  if (out.length > 420) out = buildText(true, 3);
  if (out.length > 420) out = buildText(true, 2);
  if (out.length <= 420) return out;
  const suffix = medNote ? `${medNote}。` : '。';
  const bodyCap = Math.max(0, 420 - suffix.length);
  return `${out.slice(0, bodyCap).replace(/[；;、，,\s。]+$/u, '')}${suffix}`;
}
