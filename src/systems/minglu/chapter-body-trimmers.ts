import type { ChapterId, MingluComputed } from './chart-cache';
import { promptSectionId, type PromptSectionId } from '../../prompt/prompt-section-ids';
import { sanitizeMinorRomanceWording } from '../minor-guard';

function dropIndentedSubtree(lines: string[], dropPredicate: (line: string) => boolean): string[] {
  const out: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const isTopLevel = /^- /u.test(line);
    if (isTopLevel) {
      skipping = dropPredicate(line);
      if (!skipping) out.push(line);
      continue;
    }
    if (skipping && /^\s+[·\-\[]/u.test(line)) continue;
    skipping = false;
    out.push(line);
  }
  return out;
}

function stripNestedFullwidthParens(text: string): string {
  if (!text.includes('（')) return text;
  let prev = text;
  let next = prev.replace(/（[^（）]*）/gu, '');
  while (next !== prev) {
    prev = next;
    next = prev.replace(/（[^（）]*）/gu, '');
  }
  return next;
}

function collapseDuplicatePatternTokens(line: string): string {
  if (!line.includes('、')) return line.trim();
  const tokens = line.split('、').map((token) => token.trim()).filter(Boolean);
  if (tokens.length <= 1) return tokens[0] ?? '';
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([token, count]) => (count > 1 ? `${token}×${count}` : token))
    .join('、');
}

export function compactTrimRootHeader(id: ChapterId, body: string, hasSplitNotice: boolean, full: boolean): string {
  if (id === 'bazi') {
    // 折叠重复出生资料时仍保留分日、旬空、起运等实际采用的规则。
    const ruleSummary = body.match(/排盘口径：[^。\n]+/u)?.[0];
    let stripped = body
      .replace(/(?:^|\n)(?:性别：[^；\n]*；|(?:乾造（男）|坤造（女）)；)?\s*(?:(?:出生当地钟表|出生)：)?\d{4}-\d{2}-\d{2}[^。\n]*。\s*/gu, '\n')
      .replace(/(?:^|\n)性别：[^；\n]*；\s*/gu, '\n')
      .replace(/^\n+/, '')
      .trim();
    if (hasSplitNotice) {
      stripped = stripped
        .replace(/\n*⚠️[^\n]*可直接按原盘直断[。.]?/gu, '')
        .replace(/；已核验：若按夏令时减\s*1\s*小时为[^。\n]*可直接按原盘直断[。.]?/gu, '；经度与夏令时叠算口径见文首提示，先依当前盘试断并核实。')
        .trim();
    } else if (!full) {
      stripped = stripped
        .replace(/出生时刻落于\s*1986–1991\s*年中国大陆历史夏令时区间（未启用校正）；已核验：若按夏令时减\s*1\s*小时为\s*([^，]+)，四柱完全不变（([^）]+)），仅交运微差数日，可直接按原盘直断/u, '1986–1991年夏令时区间(未校)：减1小时为$1四柱不变($2)，依原盘断')
        .replace(/出生时刻落于\s*1986–1991\s*年中国大陆历史夏令时区间（未启用校正）；已核验：/u, '1986–1991年夏令时区间(未校)：')
        .replace(/出生时刻落于\s*1986–1991\s*年中国大陆历史夏令时区间（未启用校正）/u, '1986–1991年夏令时区间(未校)')
        .replace(/仅交运微差数日，可直接按原盘直断/u, '微差数日可依原盘断');
    }
    if (ruleSummary && !stripped.includes(ruleSummary)) stripped = [ruleSummary, stripped].filter(Boolean).join('\n');
    return !full ? stripped : (stripped || body);
  }
  return body
    .replace(/(?:^|\n)(?:(?:性别|称谓|坐标|出生地)[：:\s][^；\n]*[；\s]*)*(?:出生|当地公历|阳历|农历|时区|排盘钟表|当地钟表|真太阳时)[：:\s][^\n。；]*[；。\n]\s*/gu, '\n')
    .replace(/；?基准\d{4}-\d{2}-\d{2}(?:（[^）]*）)?(?:·(?:公历生日|农历正月初一|立春|冬至)换岁)?[；。]?\s*/gu, '')
    .replace(/；?参考日\s*\d{4}-\d{2}-\d{2}/gu, '')
    .replace(/^(?:⚠️\s*出生时刻落于[^\n]*|性别|称谓|坐标|出生|当地公历|阳历|农历|出生地|时区|排盘钟表|当地钟表|真太阳时)[：:\s]?[^\n]*(?:\n|$)/gmu, '')
    .trim() || body;
}

export function compactTrimBlockBody(
  id: ChapterId, section: string | { id: PromptSectionId }, body: string,
  index: number, computed: MingluComputed, isMinor: boolean,
): string {
  const sectionId = typeof section === 'string' ? promptSectionId(section) : section.id;
  const trimmed = trimChapterBody(id, sectionId, body, index, computed, isMinor);
  return isMinor ? sanitizeMinorRomanceWording(trimmed) : trimmed;
}
function trimChapterBody(
  id: ChapterId, sectionId: PromptSectionId, body: string,
  index: number, computed: MingluComputed, isMinor: boolean,
): string {
  let out = body;

  if (id === 'ziwei') {
    out = out
      .replace(/(?:^|\n)四化：通行四化\(庚干阳武阴同\)[。.]?\n?/gu, '')
      .replace(/；?四化：通行四化\(([^)]+)\)/gu, '四化：$1')
      .replace(/；四圈［[^］]*］/gu, '')
      .replace(/；辅星无/gu, '')
      .replace(/；[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥](?:\s+[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]){3}。/gu, '。')
      .replace(/；杂曜([^；\n]*)/gu, (_, list: string) => {
        const keep = list.split('、').filter((s) => /^(?:截空|截路|空亡|旬空|天马|天刑)$/.test(s));
        return keep.length ? `；杂曜${keep.join('、')}` : '';
      })
      .replace(/^(?!.*(?:命宫|身宫|财帛|官禄|夫妻)（)([^\n]*?)；大限\d+–\d+岁/gmu, '$1')
      .replace(/；大限(?:9[5-9]|1\d\d)–\d+岁/gu, '');
    if (isMinor) {
      out = out.replace(/夫妻宫/gu, '人际互动位').replace(/夫妻（/gu, '人际互动（');
    }
    return out;
  }

  if (id === 'astrolabe' && index === 0) {
    return out.replace(/宫位制；/gu, '·');
  }

  if (id === 'astrolabe' && sectionId === 'astro-natal-aspects') {
    const pickTightestAspects = (items: readonly string[]) => {
      const orbOf = (s: string) => s.includes('偏差<') ? 0 : Number(s.match(/偏差(\d+(?:\.\d+)?)°/)?.[1] ?? '99');
      const isAuxPointAspect = (s: string) => /(?:凯龙|莉莉丝|北交|南交|福点|宿命|婚神|智神|谷神|灶神)/.test(s);
      const sorted = [...items].sort((a, b) => Number(isAuxPointAspect(a)) - Number(isAuxPointAspect(b)) || orbOf(a) - orbOf(b));
      const tightest = sorted.slice(0, 6).map((s) => s.replace(/^- /, '').replace(/（偏差(<?\d+(?:\.\d+)?)°[^）]*）/u, '（偏差$1°）'));
      return `${tightest.join('；')}（列紧前6条）`;
    };
    const rawLines = out.split('\n').map((line) => line.trim()).filter(Boolean);
    const bulletItems = rawLines.filter((line) => line.startsWith('- '));
    const tailLine = (rawLines.find((line) => line.startsWith('四轴紧密相位：')) ?? '').replace(/^四轴紧密相位：/u, '四轴：');
    if (bulletItems.length > 6) {
      return [pickTightestAspects(bulletItems), tailLine].filter(Boolean).join('\n');
    }
    const [aspLine = '', ...restLines] = rawLines;
    const cleanedLine = aspLine.replace(/（共\d+条，列核心\d+条）$/, '');
    const items = cleanedLine.split('；').filter(Boolean);
    if (items.length > 6) {
      const keptRest = restLines.filter((line) => !line.startsWith('（') && line.length <= 120).slice(0, 1);
      return [pickTightestAspects(items).replace(/（偏差(<?\d+\.\d+°)）/gu, '$1'), ...keptRest].join('\n');
    }
    return out;
  }

  if (id === 'astrolabe' && sectionId === 'astro-placements') {
    const items = out.split('；').slice(0, 8).map((item) => item
      .replace(/(\d+)\.\d+°/gu, '$1°')
      .replace(/，第(\d+)宫/gu, '·$1宫')
      .replace(/（逆行、日光下）/gu, '(逆)')
      .replace(/（逆行）/gu, '(逆)'));
    return items.join('；');
  }

  if (id === 'bazhai' && index === 0 && !computed.bazhaiResult?.data.housePalaces.length) {
    const mingList = computed.bazhaiResult?.data.mingPalaces ?? [];
    const compactDirs = mingList.map((m) => {
      const lucky = m.palaces.filter((p) => ['生气', '延年', '天医', '伏位'].includes(p.label)).map((p) => `${p.direction}${p.label}`).join('、');
      const bad = m.palaces.filter((p) => !['生气', '延年', '天医', '伏位'].includes(p.label)).map((p) => `${p.direction}${p.label}`).join('、');
      return `四吉方[${lucky}]；四凶方[${bad}]`;
    }).join('｜');
    if (compactDirs) {
      out = out.replace(/住宅方向：未提供，仅列个人命卦与八方对照。/u, `${compactDirs}。`);
    }
    return out;
  }

  if (id === 'qizheng') {
    if (index === 0) {
      out = out
        .replace(/若出生地实行中国大陆历史夏令时，出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未扣减1h）；若属夏令时钟表，按减1小时（标准东八区 /gu, '若属夏令时（当前未校），减1小时至东八区')
        .replace(/(减1小时至东八区\d{2}:\d{2})）重算：命宫/gu, '$1重算：命宫')
        .replace(/命宫不变，命度按备选时刻重算；另按原瞬时、经度/gu, '命宫不变；按原瞬时经度')
        .replace(/单独换真太阳时为/gu, '真太阳时')
        .replace(/原瞬时按当地日出日落判为(昼|夜)生，不随钟表换算改变/gu, '原瞬时按日出日落$1生')
        .replace(/^宫位取民用时间。\n?/u, '')
        .replace(/^三主定位：[^\n]+\n?/mu, '')
        .replace(/^焦点宫主飞宫：/mu, '飞宫：')
        .replace(/宫主([^飞]+)飞/gu, '$1→')
        .replace(/宿(\d+\.\d+)度/gu, '宿$1°')
        .replace(/，(平|旺\/喜|陷|庙\/乐)/gu, '[$1]');
    } else if (sectionId === 'qizheng-stars') {
      return out
        .split('\n')
        .filter(Boolean)
        .map((line) => line
          .replace(/（([^）]+)）/gu, '')
          .replace(/：/gu, ':')
          .replace(/宿(\d+\.\d+)°\/\d+\.\d+°·(.)宫\(([^)]+)\)(?:，([^，]+))?/gu, ':$1$2($3)$4')
          .replace(/，?余奴/gu, ''))
        .join('｜');
    } else if (sectionId === 'qizheng-patterns') {
      return out.split('\n').filter((line) => !/^主要：/u.test(line)).join('｜').replace(/^格局：/u, '');
    }
    if (isMinor) out = out.replace(/妻妾/gu, '人际互动位');
    return out;
  }

  if (id === 'qimen-lifetime') {
    if (index === 0) {
      return out.replace(/（转盘法·拆补法）/gu, '(转盘·拆补)').replace(/；四柱：[^\n]+/u, '');
    }
    if (sectionId === 'qimen-patterns') {
      return out
        .replace(/^全局格局标签：/u, '')
        .split('\n')
        .map((line) => collapseDuplicatePatternTokens(stripNestedFullwidthParens(line)))
        .filter(Boolean)
        .join('\n');
    }
    if (sectionId === 'qimen-palaces') {
      return out
        .split('\n')
        .filter((line) => !line.startsWith('焦点旺衰(') && !line.startsWith('中五：寄干'))
        .map((line) => line
          .replace(/宫\([^)]+\)：/gu, ':')
          .replace(/天([甲乙丙丁戊己庚辛壬癸])(?:、([甲乙丙丁戊己庚辛壬癸]))?\/地([甲乙丙丁戊己庚辛壬癸])·/gu, '$1$2/$3·')
          .replace(/干克应：/gu, '')
          .replace(/；([甲乙丙丁戊己庚辛壬癸]\+[甲乙丙丁戊己庚辛壬癸][^；]*)(?=；|$)/gu, '')
          .replace(/（(?:[甲乙丙丁]奇[^）]*（[^）]*）[^）]*|(?:干合|干格|华盖|地刑|罗网|三奇|青龙|织女|万事)[^）]*)）/gu, '')
          .replace(/\(寄己:[^)]+\)/gu, '')
          .replace(/（未支起）|（驿马[^）]*）/gu, '')
          .replace(/门·/gu, '·')
          .replace(/；+/gu, '；')
          .replace(/；$/u, ''))
        .join('\n');
    }
  }

  if (id === 'vedic') {
    if (index === 0) {
      return out.replace(/（印度官方历法标准）/gu, '');
    }
    if (sectionId === 'vedic-natal') {
      const planetLines: string[] = [];
      const otherLines: string[] = [];
      for (const raw of out.split('\n')) {
        if (raw.startsWith('- 月相历元：') || raw.startsWith('- 上升：') || raw.startsWith('- 十分盘') || raw.startsWith('- 九分盘第7宫')) continue;
        const line = raw
          .replace(/（Panchanga）/gu, '')
          .replace(/·(?:Krishna|Shukla)/gu, '')
          .replace(/\(平常落座·/gu, '(')
          .replace(/入庙本垣/gu, '入庙')
          .replace(/曜升入旺/gu, '曜升')
          .replace(/\(平常落座\)/gu, '')
          .replace(/（[^）]+）(?=\d足)/gu, '')
          .replace(/（[^）]*兼D9同宫会[^）]*）/gu, '')
          .replace(/([白羊金牛双子巨蟹狮子处女天秤天蝎射手摩羯水瓶双鱼]+)座/gu, '$1')
          .replace(/^- ([^：]+)：D1 (\d+宫[^｜]+)｜([^｜]+)｜D9 (\d+宫[^｜\n]+)/u, '$1:$2/$3/D9:$4')
          .replace(/｜+/gu, '｜')
          .trim();
        if (!line) continue;
        if (/^(?:太阳|月亮|火星|水星|木星|金星|土星|罗睺|计都):/u.test(line)) {
          planetLines.push(line.replace(/宫/gu, '').replace(/\d+\.\d+°/gu, '').replace(/\((?:太阳|月亮|火星|水星|木星|金星|土星|罗睺|计都)\)/gu, '').replace(/\/D9:/gu, '/9:'));
        } else {
          otherLines.push(line);
        }
      }
      const grouped: string[] = [];
      for (let i = 0; i < planetLines.length; i += 3) {
        grouped.push(planetLines.slice(i, i + 3).join('｜'));
      }
      return [...grouped, ...otherLines].join('\n');
    }
    if (sectionId === 'vedic-house-rulers') {
      return out
        .split('\n')
        .filter((line) => !line.startsWith('其余宫主：'))
        .map((line) => line.replace(/^焦点\([^)]+\)：/u, '飞宫:').replace(/第(\d+)宫\([^)]+\)主([^飞]+)飞第(\d+)宫/gu, '$1$2→$3').replace(/；/gu, '｜'))
        .join('\n')
        .trim();
    }
  }

  if (id === 'suyao') {
    if (index === 0) return '';
    if (sectionId === 'suyao-natal') {
      const kept = out
        .split('\n')
        .filter((line) => !line.trim().startsWith('- 双轨与三层裁决规则：') && !line.trim().startsWith('- 双口径差异：') && !line.trim().startsWith('- 命主：'))
        .map((line) => line
          .trim()
          .replace(/原因：《宿曜经》[^\n]+/u, '')
          .replace(/（现代同源实测对照，不跨系混算）/u, '')
          .replace(/（主口径·承接流年\/流月\/凌犯历表）/u, '')
          .replace(/｜长处：[^｜\n]+；盲区：[^）\n]+/u, '')
          .replace(/^- /, ''))
        .filter(Boolean);
      return kept.join('｜');
    }
    if (sectionId === 'suyao-timing') {
      const kept = out
        .split('\n')
        .filter((line) => !line.startsWith('- 跨系同名防呆：'))
        .map((line) => line
          .replace(/^- /, '')
          .replace(/（本命看流[年月]=[^）]+）/gu, '')
          .replace(/（注：凌犯逆转仅作用于流日三九，不逆转流月\/流年三九）/gu, '')
          .replace(/（七曜陵逼非天文日月星掩犯）/gu, '')
          .replace(/（公历 [^）]+）/gu, '')
          .replace(/本月按农历月计（参考日对应农历 (\d+月)），值([^，]+)，流月三九为([^。\n]+)。/u, '农历$1流月$2($3)')
          .replace(/农历 (\d+) 年值星宿，流年三九为([^。\n]+)。/u, '$1流年($2)')
          .replace(/(\d{4}年\d+月\d+日)历表日宿为([^，]+)，([^。\n]+)。/u, '日宿$2($3)')
          .replace(/本月历表凌犯期为(农历 \d+ 至 \d+ 日)。参考日([^\n]+)/u, (_, p1, p2) => `凌犯${p1}·${p2.replace(/。$/u, '')}`));
      return kept.join('｜');
    }
  }

  if (id === 'human-design') {
    const stripCenterParen = (s: string) => s
      .replace(/（(?:太阳神经丛|阿贾那|脾中心|心中心|G)）/gu, '')
      .replace(/自我与方向中心/gu, 'G')
      .replace(/中心/gu, '');
    if (index === 0) {
      return out.replace(/^设计时间 北京时间 /u, '设计').replace(/；交点：真交点。$/u, '(真交点)').replace(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2}):\d{2}/u, '$1');
    }
    if (sectionId === 'human-design-core') {
      const lines = dropIndentedSubtree(out.split('\n'), (line) =>
        /^- (?:类型|顺流标志 \/ 非我主题|定义|权威压制顺位|精密边界与排盘基准|附注（内部边界核校参数|体系声明)/u.test(line),
      );
      return lines
        .filter((line) => !/^\s+- (?:简单二分|二分短路风险)/.test(line))
        .map((line) => {
          if (line.startsWith('- 内在权威：')) return '';
          if (line.startsWith('- 变量四箭头')) return line.replace(/（[^）]*）/gu, '');
          if (line.startsWith('- 二分连通与桥接拓扑：')) return stripCenterParen(line.replace('二分连通与桥接拓扑：', '二分桥接：'));
          return stripCenterParen(line);
        })
        .filter(Boolean)
        .join('\n');
    }
    if (sectionId === 'human-design-centers') {
      const lines = dropIndentedSubtree(out.split('\n'), (line) =>
        /^- (?:黑红双色闸门|悬空与待接通配对|开放中心契约与制约|回路平衡|子回路)：/u.test(line),
      );
      const compactChannels: string[] = [];
      const kept: string[] = [];
      for (const raw of lines) {
        const line = stripCenterParen(raw.replace(/（未定义·含休眠闸门\d+）/gu, ''));
        if (line.startsWith('- 已定义通道')) continue;
        const chMatch = line.match(/^- (\d+-\d+ [^（\n]+)/u);
        if (chMatch) {
          compactChannels.push(chMatch[1]!.trim().replace(/通道$/u, ''));
          continue;
        }
        kept.push(line);
      }
      if (compactChannels.length) {
        kept.splice(Math.min(2, kept.length), 0, `- 通道（${compactChannels.length}）：${compactChannels.join('、')}`);
      }
      return kept.join('\n');
    }
  }

  if (id === 'maya') {
    if (index === 0) return '';
    if (sectionId === 'maya-seal') {
      return out
        .split('\n')
        .filter((line) => !/^\s*· (?:太阳图腾|银河音调)：/u.test(line) && !line.startsWith('- 特殊标记：常规') && !line.startsWith('- 主印记：'))
        .map((line) => line.replace(/^- /, ''))
        .join('｜');
    }
    if (sectionId === 'maya-oracle') {
      return out
        .split('\n')
        .filter((line) => !line.startsWith('- 共时祈祷词：'))
        .map((line) => line.replace(/^- (指引|支持|挑战|隐藏推动)：/u, '$1:'))
        .join('｜');
    }
  }

  if (isMinor && id === 'bazi') {
    out = out.replace(/夫妻宫/gu, '人际位');
  }
  return out;
}
