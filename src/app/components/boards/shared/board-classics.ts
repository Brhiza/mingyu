import type { ClassicExcerpt } from '../../../../systems/classics/types';
import { liuyaoChangeLabels } from '../../../../systems/liuyao/change-labels';
import { TABOO_ACTIVE_COUNTER_KEY, type LiuyaoLineFact } from '../../../../systems/liuyao/evidence-types';
import { asArray, asNumber, asRecord, asString, recordLabels, records, strings } from './types';

const cycleLevels = [['yuan', '元'], ['hui', '会'], ['yun', '运'], ['shi', '世']] as const;
const wuyunMovementKeys = new Map([['土', '甲己化土'], ['金', '乙庚化金'], ['水', '丙辛化水'], ['木', '丁壬化木'], ['火', '戊癸化火']]);
const flyingStarFields = [['mountain', 'mountainStar'], ['water', 'facingStar'], ['period', 'timeStar']] as const;
const nameList = (value: unknown) => strings(asArray(value).map((entry) => asString(asRecord(entry)?.name) ?? entry));

export interface ClassicsMatchData {
  title: string;
  excerpts: readonly ClassicExcerpt[];
  zhouyiLines: readonly string[];
}

function match(title: string, excerpts: readonly ClassicExcerpt[], zhouyiLines: readonly string[] = []): ClassicsMatchData {
  return { title, excerpts, zhouyiLines };
}

async function loadHexagramClassics(
  method: 'liuyao' | 'meihua',
  originalName: string,
  changedName: string,
  moving: readonly number[],
) {
  const [{ ensureYilinLoaded }, { ensureZhouyiLoaded, findHexagram }, { describeChange, selectChangePassages, zhouyiLineName }] = await Promise.all([
    import('../../../../systems/classics/yilin'),
    import('../../../../systems/zhouyi-text'),
    import('../../../../systems/zhouyi-changes'),
  ]);
  const [{ hexagrams }, yilinEntries] = await Promise.all([ensureZhouyiLoaded(), ensureYilinLoaded()]);
  const zhouyiLines: string[] = [];
  const original = originalName ? findHexagram(originalName, hexagrams) : undefined;
  if (!original) return { yilinEntries, zhouyiLines };

  zhouyiLines.push(`本卦《${original.name}》卦辞：${original.guaCi}；${original.daXiang}`);
  for (const position of moving) {
    const line = original.yaos.find((yao) => yao.position === position);
    if (!line) continue;
    const name = zhouyiLineName(original, position);
    const label = method === 'liuyao' ? `${name}爻辞` : `动爻 ${name}`;
    zhouyiLines.push(`${label}：${line.yaoCi}；${line.xiaoXiang}`);
  }
  const changed = changedName ? findHexagram(changedName, hexagrams) : undefined;
  if (changed && changed.id !== original.id) {
    const image = method === 'liuyao' ? `；${changed.daXiang}` : '';
    zhouyiLines.push(`变卦《${changed.name}》卦辞：${changed.guaCi}${image}`);
  }
  if (changed) zhouyiLines.push(describeChange(selectChangePassages(original, changed, moving)));
  return { yilinEntries, zhouyiLines };
}

async function resolveHexagramMatch(method: 'liuyao' | 'meihua', rec: NonNullable<ReturnType<typeof asRecord>>) {
  const originalName = asString(rec.originalName) ?? '';
  const changedName = asString(rec.changedName) ?? originalName;
  if (method === 'liuyao') {
    const changing = records(rec.changingYaos)
      .filter((y) => y.isChanging)
      .map((y) => asNumber(y.position))
      .filter((n): n is number => typeof n === 'number');
    const yaosDetail = records(rec.yaosDetail);
    const changeTypes = yaosDetail
      .filter((y) => Boolean(y.isChanging))
      .flatMap((y) => liuyaoChangeLabels({
        changeDirection: asString(y.changeDirection), changeRelations: strings(y.changeRelations),
        isHuaMu: y.isHuaMu === true, isHuaJue: y.isHuaJue === true,
      }));
    const ev = asRecord(rec.evidenceAnalysis);
    const hiddenCount = asArray(ev?.hiddenSpiritFacts).length;
    const selected = asRecord(ev?.selectedCandidate);
    const taboo = records(ev?.counterEvidenceFacts).find(item => item.key === TABOO_ACTIVE_COUNTER_KEY);
    const relations = asRecord(rec.hexagramRelations);
    const structures = [relations?.original, relations?.changed];
    const lineFacts: Pick<LiuyaoLineFact, 'position' | 'voidAssessment' | 'monthBreakAssessment'>[] = [];
    for (const line of records(ev?.lineFacts)) {
      const position = asNumber(line.position);
      if (position === undefined) continue;
      const vacancy = asRecord(line.voidAssessment);
      const broken = asRecord(line.monthBreakAssessment);
      lineFacts.push({
        position,
        ...(vacancy && (vacancy.status === '真空' || vacancy.status === '假空') && typeof vacancy.condition === 'string'
          ? { voidAssessment: { status: vacancy.status, reasons: strings(vacancy.reasons), condition: vacancy.condition } } : {}),
        ...(broken && typeof broken.hasRescue === 'boolean' && typeof broken.condition === 'string'
          ? { monthBreakAssessment: { hasRescue: broken.hasRescue, reasons: strings(broken.reasons), condition: broken.condition } } : {}),
      });
    }
    const topic = asString(ev?.topic);
    const [{ selectLiuyaoClassics }, { yilinEntries, zhouyiLines }] = await Promise.all([
      import('../../../../systems/classics/liuyao'),
      loadHexagramClassics('liuyao', originalName, changedName, changing),
    ]);
    const excerpts = selectLiuyaoClassics({
      movingCount: changing.length,
      hasFuShen: hiddenCount > 0,
      category: topic === 'guaishen' ? 'health' : topic,
      selectedRelative: asString(selected?.relative),
      lineFacts,
      hasTabooClash: Boolean(selected && taboo),
      tabooMitigation: asString(taboo?.detail),
      changeTypes,
      isSixClash: structures.includes('六冲卦'),
      isSixHarmony: structures.includes('六合卦'),
      fanFuYin: strings(asRecord(rec.fanfuRelations)?.labels).join('、'),
      originalHexagram: originalName || undefined,
      changedHexagram: changedName || undefined,
      yilinEntries,
    });
    return match('《周易》经文与古籍断诀', excerpts, zhouyiLines);
  }
  const movingPos = asNumber(asRecord(rec.movingYao)?.position);
  const tiName = asString(asRecord(rec.tiGua)?.name) ?? '';
  const yongName = asString(asRecord(rec.yongGua)?.name) ?? '';
  const relation = asString(asRecord(rec.analysis)?.tiYongRaw) ?? '';
  const [{ selectMeihuaClassics }, { yilinEntries, zhouyiLines }] = await Promise.all([
    import('../../../../systems/classics/meihua'),
    loadHexagramClassics('meihua', originalName, changedName, movingPos === undefined ? [] : [movingPos]),
  ]);
  const excerpts = selectMeihuaClassics({
    trigrams: [tiName, yongName].filter(Boolean),
    relation,
    originalHexagram: originalName || undefined,
    changedHexagram: changedName || undefined,
    yilinEntries,
  });
  return match('《周易》卦爻辞与梅花古诀', excerpts, zhouyiLines);
}

export async function resolveBoardClassicsData(
  method: string,
  data: unknown,
): Promise<ClassicsMatchData | null> {
  const rec = asRecord(data);
  if (!rec) return null;

  try {
    switch (method) {
      case 'bazi':
      case 'bazi-ziwei': {
        const chartsRec = asRecord(rec.charts);
        const chart =
          asRecord(asRecord(chartsRec?.bazi)?.chart) ??
          asRecord(asRecord(rec.bazi)?.chart) ??
          asRecord(rec.chart) ??
          rec;
        const pillars = asRecord(chart.pillars);
        const dayStem = asString(asRecord(pillars?.day)?.gan) ?? '';
        const monthBranch = asString(asRecord(pillars?.month)?.zhi);
        const patternOverview = asRecord(chart.patternOverview);
        const patternName = asString(patternOverview?.pattern);
        if (!dayStem && !patternName) return null;
        const { selectBaziClassics } = await import('../../../../systems/classics/bazi');
        const excerpts = selectBaziClassics(dayStem, patternName, monthBranch);
        return match('经典古籍参断（八字）', excerpts);
      }
      case 'ziwei': {
        const natal = asRecord(rec.natal) ?? asRecord(asRecord(rec.chart)?.natal) ?? rec;
        const palaces = records(natal.palaces);
        if (palaces.length === 0) return null;
        const normalizeStars = (raw: unknown) =>
          asArray(raw)
            .map((s) => {
              const sRec = asRecord(s);
              const name = asString(sRec?.name) ?? asString(s);
              if (!name) return null;
              const mutagen = asString(sRec?.mutagen);
              return mutagen ? { name, mutagen } : { name };
            })
            .filter((x): x is { name: string; mutagen?: string } => Boolean(x));
        const normalizedPalaces = palaces.map((p) => ({
          name: asString(p.name) ?? '',
          isBodyPalace: p.isBodyPalace === true,
          majorStars: normalizeStars(p.majorStars),
          minorStars: normalizeStars(p.minorStars),
          adjectiveStars: normalizeStars(p.adjectiveStars),
        }));
        const { selectZiweiClassicsForPalaces } = await import('../../../../systems/ziwei');
        const excerpts = selectZiweiClassicsForPalaces(normalizedPalaces, { isUnknownTime: 'unknown' in rec });
        return match('经典古籍参断（紫微斗数）', excerpts);
      }
      case 'liuyao':
      case 'meihua':
        return await resolveHexagramMatch(method, rec);
      case 'qimen':
      case 'qimen-lifetime': {
        const chart = asRecord(rec.baseChart) ?? rec;
        const gongs = records(chart.jiuGongGe);
        if (gongs.length === 0) return null;
        const zhiFu = asString(chart.zhiFu) ?? '';
        const zhiShi = asString(chart.zhiShi) ?? '';
        const ganzhi = asRecord(chart.ganzhi);
        const dayStem = asString(ganzhi?.day)?.[0];
        const hourStem = asString(ganzhi?.hour)?.[0];
        const focalGongs = gongs.filter((g) => {
          const gongNum = asNumber(g.gong) ?? asNumber(g.palaceNumber);
          if (gongNum === 5) return false;
          const star = asString(asRecord(g.jiuXing)?.star) ?? '';
          const door = asString(asRecord(g.renPan)?.door) ?? '';
          const tian = asString(asRecord(g.tianPan)?.stem) ?? '';
          const comp = asString(asRecord(g.tianPan)?.companionStem) ?? '';
          return (
            (zhiFu && star.includes(zhiFu.replace(/星$/, '')))
            || (zhiShi && door.includes(zhiShi.replace(/门$/, '')))
            || (dayStem && (tian === dayStem || comp === dayStem))
            || (hourStem && (tian === hourStem || comp === hourStem))
          );
        });
        const targetGongs = focalGongs.length > 0 ? focalGongs : gongs.slice(0, 3);
        const deities = targetGongs.map((g) => asString(asRecord(g.shenPan)?.god)).filter((x): x is string => Boolean(x));
        const stemPairs = targetGongs.flatMap(({ tianPan, diPan }) => {
          const earth = asString(asRecord(diPan)?.stem);
          const heaven = asRecord(tianPan);
          return earth ? strings([heaven?.stem, heaven?.companionStem]).map((stem) => stem + earth) : [];
        });
        const patterns = nameList(chart.patterns);
        const sihai = asRecord(chart.sihai);
        const { selectQimenClassics } = await import('../../../../systems/classics/qimen');
        const excerpts = selectQimenClassics({
          zhiFu,
          zhiShi,
          deities,
          stemPairs,
          hitPatterns: patterns,
          hasMenPo: asArray(sihai?.menPo).length > 0,
          hasRuMu: asArray(sihai?.ruMu).length > 0,
          hasJiXing: asArray(sihai?.jiXing).length > 0,
        });
        return match('奇门经典古籍参考', excerpts);
      }
      case 'liuren': {
        const transmissions = records(rec.threeTransmissions);
        const fourLessons = records(rec.fourLessons);
        const generals = [...recordLabels(transmissions, 'god', 'general'), ...recordLabels(fourLessons, 'god')];
        const lessonPatterns = strings([...asArray(rec.guaTi), ...asArray(rec.patternTags), rec.transmissionPattern]);
        const guaTiFacts = records(rec.guaTiFacts)
          .map((gt) => ({
            name: asString(gt.name) ?? '',
            sourceTitle: asString(gt.sourceTitle) ?? '',
            sourceQuote: asString(gt.sourceQuote) ?? '',
            sourceQuoteType: asString(gt.sourceQuoteType) as 'verbatim' | 'paraphrase' | 'pending' | undefined,
            sourceNote: asString(gt.sourceNote),
            matchedConditions: strings(gt.matchedConditions),
          }))
          .filter((gt) => Boolean(gt.name && gt.sourceTitle && gt.sourceQuote));
        const { selectLiurenClassics } = await import('../../../../systems/classics/liuren');
        const excerpts = selectLiurenClassics({
          transmissionRule: asString(rec.transmissionRule),
          generals,
          lessonPatterns,
          guaTiFacts,
        });
        return match('《大六壬指南》典籍参考', excerpts);
      }
      case 'jinkoujue': {
        const movements = nameList(rec.movements);
        const { selectJinkoujueClassics } = await import('../../../../systems/classics/jinkoujue');
        const excerpts = selectJinkoujueClassics({ movements });
        return match('金口诀经典古诀参考', excerpts);
      }
      case 'xiaoliuren': {
        const pName = asString(asRecord(rec.primary)?.name) ?? '';
        const { selectXiaoliurenClassics } = await import('../../../../systems/classics/xiaoliuren');
        return match('小六壬掌诀古义', selectXiaoliurenClassics(pName, rec));
      }
      case 'taiyi': {
        const chart = asRecord(rec.chart) ?? rec;
        const { selectTaiyiClassics } = await import('../../../../systems/classics/taiyi');
        const tags = ['太乙'];
        if (asString(chart.wenChangPosition) ?? asNumber(chart.wenChangPalace) !== undefined) tags.push('文昌');
        if (asString(chart.shiJiPosition) ?? asNumber(chart.shiJiPalace) !== undefined) tags.push('始击');
        if (asNumber(chart.lordGeneral) !== undefined) tags.push('主大将');
        if (asNumber(chart.guestGeneral) !== undefined) tags.push('客大将');
        return match('太乙神数古籍参考', selectTaiyiClassics(tags));
      }
      case 'huangji':
      case 'huangji-jingshi': {
        const chart = asRecord(rec.chart) ?? rec;
        const cycle = asRecord(chart.position) ?? asRecord(chart.cycle) ?? asRecord(rec.cycle) ?? rec;
        const levels = cycleLevels.flatMap(([key, label]) =>
          ['', 'Index', 'Hexagram'].some((suffix) => cycle[key + suffix] !== undefined) ? [label] : []);
        if (levels.length === 0) return null;
        const { selectHuangjiClassics } = await import('../../../../systems/classics/huangji');
        return match('《皇极经世》元会运世古义', selectHuangjiClassics(levels));
      }
      case 'wuyun-liuqi': {
        const chart = asRecord(rec.chart) ?? rec;
        const { selectWuyunClassics } = await import('../../../../systems/classics/wuyun');
        const movement = asRecord(chart.annualMovement);
        const movementName = asString(movement?.name);
        const element = asString(movement?.element) ?? movementName?.replace(/运$/, '') ?? '';
        const factors = [wuyunMovementKeys.get(element) ?? movementName, ...([['sitian', '司天'], ['zaiquan', '在泉']] as const).flatMap(([key, suffix]) => {
          const name = asString(asRecord(chart[key])?.name);
          return name ? [name.endsWith(suffix) ? name : `${name}${suffix}`] : [];
        })].filter((factor): factor is string => Boolean(factor));
        return match('五运六气经典参考', selectWuyunClassics(factors));
      }
      case 'bazhai': {
        const starList = records(asRecord(asArray(rec.mingPalaces)[0])?.starPalaces);
        const stars = [...recordLabels(starList, 'label'), ...recordLabels(starList, 'star')];
        const { selectBazhaiClassics } = await import('../../../../systems/classics/fengshui');
        return match('八宅明镜古籍参考', selectBazhaiClassics(stars));
      }
      case 'xuankong': {
        const firstChart = asRecord(asArray(rec.charts)[0]) ?? asRecord(rec.chart) ?? rec;
        const grid = records(firstChart.palaces).flatMap((palace) => flyingStarFields
          .map(([field, legacy]) => asNumber(palace[field]) ?? asNumber(palace[legacy]))
          .filter((value) => value !== undefined));
        const { selectXuankongClassics } = await import('../../../../systems/classics/fengshui');
        return match('玄空飞星古籍参考', selectXuankongClassics([...new Set(grid)].slice(0, 5)));
      }
      case 'qizheng': {
        const { selectQizhengClassics } = await import('../../../../systems/classics/qizheng');
        const mingZhu = asString(rec.mingZhu);
        const duZhu = asString(asRecord(rec.mingDu)?.duZhu);
        const chartStars = records(rec.stars)
          .filter((s) => asString(s.palace) === '命宫' || /庙|旺/.test(asString(s.dignity) ?? ''))
          .map((s) => asString(s.name))
          .filter((x): x is string => Boolean(x));
        const orderedStars = [mingZhu, duZhu, ...chartStars].filter((x): x is string => Boolean(x));
        if (orderedStars.length === 0) return null;
        return match('《果老星宗》古籍参考', selectQizhengClassics(orderedStars));
      }
      case 'almanac': {
        const officers = recordLabels(rec.days, 'dayOfficer', 'jianchu');
        const { selectAlmanacClassics } = await import('../../../../systems/classics/almanac');
        return match('《协纪辨方书》建除古义', selectAlmanacClassics([...new Set(officers)].slice(0, 4)));
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
}
