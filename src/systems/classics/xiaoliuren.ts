import type { ClassicExcerpt, ReferenceClassicEntry } from './types';

interface XiaoliurenPalaceEntry {
  name: string;
  wuxing: string;
  auspice: string;
  book: string;
  chapter: string;
  poem: string;
  modernAdvice: string;
  variantNote?: string;
}

export const XIAOLIUREN_YUXIAJI_URL =
  'https://zh.wikisource.org/zh-hans/%E7%8E%89%E5%8C%A3%E8%AE%B0';
export const XIAOLIUREN_YUXIAJI_EDITION =
  `维基文库转录本，未据特定刻本校勘（${XIAOLIUREN_YUXIAJI_URL}）`;

/**
 * 维基文库《玉匣记·杂占篇·李淳风六壬时课》起法资料提要（仅适用于通行“大安起正月、月上起日、日上起时”时间起课）。
 */
export const XIAOLIUREN_REFERENCE_CLASSICS: readonly ReferenceClassicEntry[] = [
  {
    id: 'xiaoliuren-yuxiaji-recursion',
    book: '玉匣记',
    chapter: '杂占篇·李淳风六壬时课',
    summary:
      '篇中载通行六宫顺数起法：每从大安上起正月，月上起日，日上起时，以时落之宫推占。',
    application:
      '仅适用于采用通行掌诀（common）且按农历月、日、时起课的小六壬盘；隔宫起日口径（duoneng）与三数起课不归属本条。',
    sourceUrl: XIAOLIUREN_YUXIAJI_URL,
    edition: XIAOLIUREN_YUXIAJI_EDITION,
    textType: 'summary',
    provenance: {
      status: 'editorial',
      sourceUrl: XIAOLIUREN_YUXIAJI_URL,
      edition: XIAOLIUREN_YUXIAJI_EDITION,
      note: '按维基文库公开转录本整理之起法提要，仅作传统简易占法文化参考。',
    },
    school: '通行掌诀时间起课',
  },
];

/**
 * 维基文库《玉匣记·杂占篇·李淳风六壬时课》逐字核对六宫歌诀。
 * 说明：该底本为维基文库公开转录本，未据特定古刻本校勘，仅供传统简易占法文化参考；
 * 任何来源未经公开原件核验的民间抄本均不作为典籍证据输出。
 */
const CANONICAL_XIAOLIUREN_CLASSICS: Record<string, XiaoliurenPalaceEntry> = {
  大安: {
    name: '大安',
    wuxing: '木',
    auspice: '大吉',
    book: '玉匣记',
    chapter: '杂占篇·李淳风六壬时课',
    poem: '大安事事昌，求谋在神方，失物去不远，宅舍保安康，行人身未动，病者主无妨，将军回田野，仔细与推详。',
    modernAdvice: '传统歌诀以安定、守成为象意主题，仅供文化参考；联系所问事项核对已有安排及现实推进条件，不作现实必然结果承诺。',
    variantNote: '传世通俗抄本第二句常见异文作“求财在坤方”，本条按维基文库转录本直录。',
  },
  留连: {
    name: '留连',
    wuxing: '水',
    auspice: '平',
    book: '玉匣记',
    chapter: '杂占篇·李淳风六壬时课',
    poem: '留连事难成，求谋日示明，官事只宜缓，去者未回程，失物南方见，急讨方称心，更须防口舌，人口且平平。',
    modernAdvice: '传统歌诀以延迟、等待及沟通为象意主题，仅供文化参考；联系实际进度核对尚未明确的信息与约定。',
    variantNote: '传世通俗抄本第二句常见异文作“求谋日未明”，本条按维基文库转录本直录。注：《玉匣记》载留连属水，而本引擎通行三宫生克实算口径依民间土星说取留连属土。',
  },
  速喜: {
    name: '速喜',
    wuxing: '火',
    auspice: '吉',
    book: '玉匣记',
    chapter: '杂占篇·李淳风六壬时课',
    poem: '速喜喜来临，求财向南行，失物申未午，逢人路上寻，官事有福德，病者无祸侵，田定六畜吉，行人有信音。',
    modernAdvice: '传统歌诀以消息、进展与往来为象意主题，仅供文化参考；联系实际收到的通知、回复或安排理解。',
    variantNote: '传世通俗抄本第七句常见异文作“田宅六畜吉”或“田家六畜吉”，本条按维基文库转录本直录。',
  },
  赤口: {
    name: '赤口',
    wuxing: '金',
    auspice: '凶',
    book: '玉匣记',
    chapter: '杂占篇·李淳风六壬时课',
    poem: '赤日主口舌，官非切要防，失物急去寻，行人有惊慌，鸡犬多作怪，病者出西方，更须访咒诅，恐怕染瘟癀。',
    modernAdvice: '传统歌诀以口舌、争议为象意主题，仅供文化参考；联系已有分歧核对沟通内容与事实，健康问题须遵循专业医疗建议。',
    variantNote: '维基文库转录本作“赤日主口舌”“更须访咒诅”，传世抄本常见异文作“赤口主口舌”“更须防咒诅”。',
  },
  小吉: {
    name: '小吉',
    wuxing: '木',
    auspice: '小吉',
    book: '玉匣记',
    chapter: '杂占篇·李淳风六壬时课',
    poem: '小吉最吉昌，路上好商量，阴人来报喜，失物在坤方，行人立便至，交关甚是强，凡事皆和合，病者祷上苍。',
    modernAdvice: '传统歌诀以商量、往来与和合为象意主题，仅供文化参考；联系已有合作基础和双方意愿理解。',
    variantNote: '注：《玉匣记》载小吉属木，而本引擎通行三宫生克实算口径依民间六合水说取小吉属水。',
  },
  空亡: {
    name: '空亡',
    wuxing: '土',
    auspice: '凶',
    book: '玉匣记',
    chapter: '杂占篇·李淳风六壬时课',
    poem: '空亡事不长，阴人小乖张，求财无利益，行人有灾殃，失物寻不见，官事有刑场，病人逢暗鬼，禳解保安康。',
    modernAdvice: '传统歌诀以落空、难觅为象意主题，仅供文化参考；联系所问事项核对实际进展、信息可靠程度与完成条件。',
    variantNote: '传世通俗抄本第六句常见异文作“官事有刑伤”，本条按维基文库转录本直录。',
  },
};

export function selectXiaoliurenClassics(palaceName: string): ClassicExcerpt[] {
  if (typeof palaceName !== 'string') return [];
  const key = palaceName.trim();
  if (!Object.hasOwn(CANONICAL_XIAOLIUREN_CLASSICS, key)) return [];
  const entry = CANONICAL_XIAOLIUREN_CLASSICS[key];
  return [
    {
      book: entry.book,
      chapter: entry.chapter,
      title: entry.name,
      quote: entry.poem,
      explanation: entry.modernAdvice,
      condition: `时宫落${entry.name}（五行${entry.wuxing} · ${entry.auspice}）`,
      counterCondition: '本组歌诀仅适用于通行掌诀时间起课（common），不适用于隔宫起日（duoneng）与三数起课；吉宫若逢日时支克制或三宫连环相克亦须防折损。',
      textType: 'verbatim',
      provenance: {
        status: 'verified',
        sourceUrl: XIAOLIUREN_YUXIAJI_URL,
        edition: XIAOLIUREN_YUXIAJI_EDITION,
      },
      edition: XIAOLIUREN_YUXIAJI_EDITION,
      ...(entry.variantNote ? { variantNote: entry.variantNote } : {}),
    },
  ];
}
