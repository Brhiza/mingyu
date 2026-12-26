import { z } from 'zod';
import { BEI_KINDS, MAX_RECASTS, hasExtraRecast } from '../systems/shared/shengbei';
import { LENORMAND_SPREAD_IDS } from '../systems/lenormand-spreads-meta';
import { TAROT_SPREAD_IDS } from '../systems/tarot-spreads-meta';
import { ZIWEI_CARD_COMBINATION_COUNT } from '../systems/ziwei-card-combinations';
import { YAPAI_ROUND_SIZE, YAPAI_SPREAD_COUNTS } from '../systems/yapai-settings';
import { activeDeckMode, castingPrompt, castLongitude, deckSelection, selectedDeckMode, solarLongitudeMessage, sunTimeStandard, threeSpread } from './divination-shared';
import { integer, isoTime, requiredQuestionBase, uniqueArray, uniqueSchools, validTrueSolarLongitude } from './shared';

export const tarotInput = z.object({
  ...requiredQuestionBase,
  tarot: z.object({
    spread: z.enum(TAROT_SPREAD_IDS).optional(),
    deckScope: z.enum(['all', 'major']).optional().describe('牌组范围：默认 all（78张全牌）；major 为仅使用 22 张大阿卡纳。'),
    reversalMode: z.enum(['realistic', 'balanced', 'upright-only']).optional().describe('洗牌正逆位模式：默认 realistic（约 30% 逆位，贴近现实洗牌手感）；balanced（经典对半 50%）；upright-only（仅正位，0% 逆位）。'),
    manualCards: z.array(z.object({ id: integer(1, 78), reversed: z.boolean() }).strict()).max(78)
      .refine((items) => new Set(items.map((item) => item.id)).size === items.length, '同一牌阵不能重复录入同一张牌。')
      .optional().describe('按牌位顺序提供已选择的牌号 1–78 和正逆位；也可由交互界面逐张选择后提交。'),
    selectionMode: selectedDeckMode,
  }).strict().refine(deckSelection('manualCards'), '指定选牌方式时必须提供牌面')
    .meta({ if: { required: ['selectionMode'] }, then: { required: ['manualCards'] } }).optional(),
  prompt: castingPrompt('tarot').optional(),
}).strict().describe('塔罗占问：选择牌阵，可随机抽牌或按牌位提供已选牌号与正逆位。');

export const lenormandInput = z.object({
  ...requiredQuestionBase,
  lenormand: z.object({
    spread: z.enum(LENORMAND_SPREAD_IDS).optional(),
    grandTableauLayout: z.enum(['9x4', '8x4+4']).optional().describe('大桌布局：默认 9x4（九列四排）；8x4+4 为八列四排加四张宿命牌。'),
    manualCardIds: uniqueArray(z.array(integer(1, 36)).max(36), '同一牌阵不能重复提供同一张牌。').optional().describe('按牌位顺序提供已选择的牌号 1–36，不可重复；也可由交互界面逐张选择后提交。'),
    selectionMode: selectedDeckMode,
  }).strict()
    .refine(deckSelection('manualCardIds'), '指定选牌方式时必须提供牌面')
    .refine((value) => !value.grandTableauLayout || value.spread === 'grandTableau', '仅大桌牌阵可指定布局模式')
    .optional(),
  prompt: castingPrompt('lenormand').optional(),
}).strict().describe('雷诺曼占问：选择牌阵，可随机抽牌或按牌位提供已选牌号。');

export const ssgwInput = z.object({
  ...requiredQuestionBase, divinationTime: isoTime.optional(),
  ssgw: z.object({
    method: z.enum(['random', 'manual']).optional(),
    number: integer(1, 92).optional(),
  }).strict().refine((value) => value.method === 'manual' ? value.number !== undefined : value.number === undefined, '指定签号须选择手工求签；随机求签不接受签号').optional(),
  prompt: castingPrompt('ssgw').optional(),
}).strict().describe('三山国王灵签：随机求签或输入 1 至 92 的指定签号，返回签文和解读提示词。');

const beiKindSchema = z.enum(BEI_KINDS);

export const sanshanShengbeiInput = z.object({
  ...requiredQuestionBase,
  divinationTime: isoTime.optional(),
  sanshanShengbei: z.object({
    method: z.enum(['random', 'manual', 'interactive']).optional().describe('起局方式：random 为按物理概率随机掷筶（默认）；manual / interactive 为手工或交互掷得四筶。'),
    casts: z.tuple([beiKindSchema, beiKindSchema, beiKindSchema, beiKindSchema]).optional().describe('依次为巾山位、明山位、独山位、巡境位四筶结果（sacred/laugh/yin）。'),
    recasts: z.array(z.object({
      slot: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
      throws: z.array(beiKindSchema).min(1).max(MAX_RECASTS),
    }).strict()).max(4).optional().describe('笑杯活眼槽位的复掷结果列表，每槽最多 3 掷；除最后一掷外须为 laugh。'),
    timeStandard: sunTimeStandard.describe('默认北京时间；true-solar 以经度校正日时干支，节气仍按实际瞬时。'),
    longitude: castLongitude,
  }).strict().superRefine((value, ctx) => {
    const mode = value.method ?? 'random';
    if (mode === 'random') {
      if (value.casts !== undefined || value.recasts !== undefined) {
        ctx.addIssue({ code: 'custom', message: '随机起局不接受手工四筶或复掷参数' });
      }
    } else {
      if (!value.casts) {
        ctx.addIssue({ code: 'custom', message: '手工或交互起局必须提供完整四筶结果 casts' });
      } else if (value.recasts) {
        const seen = new Set<number>();
        for (const item of value.recasts) {
          if (seen.has(item.slot)) {
            ctx.addIssue({ code: 'custom', message: '复掷记录的槽位不能重复' });
            break;
          }
          seen.add(item.slot);
          if (value.casts[item.slot] !== 'laugh') {
            ctx.addIssue({ code: 'custom', message: '只有本局为笑杯的槽位才允许提交复掷结果' });
            break;
          }
          if (hasExtraRecast(item.throws)) {
            ctx.addIssue({ code: 'custom', message: '活眼复掷一旦落地圣杯或阴杯即止，中间不得再有后续复掷' });
            break;
          }
        }
      }
    }
  }).refine(validTrueSolarLongitude, solarLongitudeMessage).optional(),
  prompt: castingPrompt('sanshan-shengbei').optional(),
}).strict().describe('三山圣筶：以巾山、明山、独山、巡境四筶构成 81 巡境局，结合笑杯活眼复掷、营盘策略与界石候气交付结构化推演。');

export const zhugeInput = z.object({
  ...requiredQuestionBase,
  zhuge: z.object({
    method: z.enum(['text', 'numbers', 'coins']).optional().describe('起卦方式：text（汉字三字取数，默认）、numbers（三组数字取签）、coins（五枚铜钱起卦，对应三十二课）。'),
    text: z.string().trim().refine((value) => [...value].length === 3, '汉字取签需输入恰好三个汉字').optional().describe('method=text 时提供的三个汉字，须收录在当前康熙笔画资料中。'),
    numbers: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative(), z.number().int().nonnegative()]).optional().describe('method=numbers 时提供的三个非负整数（各自取个位合算第 1–384 签）。'),
    pattern: z.string().trim().regex(/^[●○阳阴正反公字10]{5}$/u, '五枚铜钱需按顺序输入五个阴阳结果').optional().describe('method=coins 时五枚铜钱结果，可用 ●○、阳阴、正反、公字或 10；省略则随机投掷。'),
  }).strict().superRefine((value, ctx) => {
    const mode = value.method ?? (value.pattern !== undefined ? 'coins' : value.numbers !== undefined ? 'numbers' : 'text');
    if (mode === 'text' && !value.text) {
      ctx.addIssue({ code: 'custom', message: '诸葛神数汉字取签需提供恰好三个汉字 text' });
    }
    if (mode === 'text' && (value.numbers !== undefined || value.pattern !== undefined)) {
      ctx.addIssue({ code: 'custom', message: '汉字取签不接受 numbers 或 pattern 参数' });
    }
    if (mode === 'numbers' && !value.numbers) {
      ctx.addIssue({ code: 'custom', message: '诸葛神数数字取签需提供三个数字 numbers' });
    }
    if (mode === 'numbers' && (value.text !== undefined || value.pattern !== undefined)) {
      ctx.addIssue({ code: 'custom', message: '数字取签不接受 text 或 pattern 参数' });
    }
    if (mode === 'coins' && (value.text !== undefined || value.numbers !== undefined)) {
      ctx.addIssue({ code: 'custom', message: '五枚铜钱起卦不接受 text 或 numbers 参数' });
    }
  }),
  prompt: castingPrompt('zhuge').optional(),
}).strict().describe('诸葛神数：统一支持汉字三字、三数字取签（第 1–384 签）与五枚铜钱起卦（三十二课），切换 zhuge.method 即可。');

export const runesInput = z.object({
  ...requiredQuestionBase,
  runes: z.object({
    spread: z.enum(['single', 'three', 'five', 'nine']).optional().describe('牌阵：single（单符指引）/ three（三符阵，默认）/ five（五符十字）/ nine（九符全局网）。'),
    threeMode: z.enum(['time', 'situation']).optional().describe('三符阵视角：time（过去-现在-未来，默认）或 situation（现状-阻碍/课题-建议）。'),
    allowReversed: z.boolean().optional().describe('是否启用正逆位：默认 true（9 枚几何对称符文始终强制为正向，禁止逆位）。'),
    orientationMode: z.enum(['modern-reversal', 'historical-upright']).optional().describe('正逆位流派口径：modern-reversal 为现代正逆位占法（默认，仅9枚对称符强制正位），historical-upright 为历史古占纯正位口径（全24符禁用逆位）。'),
    manualRunes: z.array(z.object({
      id: z.string().trim().min(1).max(30),
      reversed: z.boolean().optional(),
    }).strict()).min(1).max(9).optional().describe('按牌位顺序提供的已抽取或手工录入的卢恩符文 ID（1~9枚）与可选正逆位；不可逆符文禁止设为 reversed: true。'),
    selectionMode: z.enum(['random', 'interactive', 'manual']).optional().describe('选符方式：随机一键抽取、界面逐张抽取或手工录入。随机模式可提供已抽符文以沿用本次结果。'),
  }).strict()
    .refine(threeSpread, 'threeMode 仅适用于三符阵。')
    .refine(deckSelection('manualRunes', true), '逐张抽取或手工录入时必须提供符文')
    .refine((value) => !(value.orientationMode === 'historical-upright' && value.allowReversed === true), '历史无逆位口径不可同时启用 allowReversed')
    .optional(),
  prompt: z.object({
    schools: uniqueSchools(['elder-futhark', 'aettir']).optional(),
  }).strict().optional(),
}).strict().describe('古弗萨克卢恩符文（Elder Futhark 24符）：支持单符/三符/五符/九符牌阵与手工录入，严格执行 9 枚对称符文不可逆约束与防篡改追问。');

export const ziweiCardsInput = z.object({
  ...requiredQuestionBase,
  divinationTime: isoTime.optional().describe('占卜参考时刻（须带 UTC 偏移）；用于换算占时日干并映射四化。'),
  ziweiCards: z.object({
    spread: z.enum(['single', 'three', 'five', 'relationship', 'decision']).optional().describe('牌阵：single（单星直断）/ three（三张牌阵，默认）/ five（五星五维）/ relationship（双人合参五张）/ decision（抉择两难五张）。'),
    threeMode: z.enum(['time', 'situation']).optional().describe('三张牌视角：time（起因-现状-趋势，默认）或 situation（处境-阻力-建议）。'),
    deckScope: z.enum(['full', 'major']).optional().describe('牌组范围：默认 full（28张：14主星+14辅煞）；major 为仅用14主星。'),
    enableSihua: z.boolean().optional().describe('是否依占时日干或指定天干映射《紫微斗数》四化（禄权科忌），默认 true。'),
    siHuaStem: z.enum(['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸']).optional().describe('可选手动指定引动四化的天干；省略时按占时日干计算。'),
    manualCardIds: uniqueArray(z.array(z.string().trim().min(1).max(24)).min(1).max(5), '同一牌阵的紫微牌 ID 不可重复。').optional().describe('按牌位顺序提供的紫微牌 ID，不可重复且须属于当前牌组。'),
    selectionMode: activeDeckMode,
  }).strict()
    .refine(threeSpread, 'threeMode 仅适用于三张牌阵。')
    .refine((value) => value.enableSihua !== false || value.siHuaStem === undefined, '关闭四化时不可指定四化天干。')
    .refine(deckSelection('manualCardIds', true), '逐张选牌或手工录入时必须提供牌面')
    .optional(),
  prompt: z.object({
    schools: uniqueSchools(['xingqing', 'sihua-geju']).optional(),
  }).strict().optional(),
}).strict().describe(`紫微牌（28张：14主星+14辅煞）：支持单/三/五/关系/抉择牌阵、占时日干四化联动、${ZIWEI_CARD_COMBINATION_COUNT} 类经典组合与牌阵五行生克。`);

export const yapaiInput = z.object({
  ...requiredQuestionBase,
  yapai: z.object({
    spread: z.enum(['classic-three', 'single-set', 'pair', 'classical-full']).optional().describe('牌阵：classic-three（九张三副简式，默认）/ single-set（单副3张）/ pair（双牌2张）/ classical-full（古法整排计开，32张连排三轮）。'),
    manualTileIds: z.array(integer(1, 32)).min(2).max(YAPAI_SPREAD_COUNTS['classical-full']).optional().describe('按顺序提供牙牌 ID（1–32）。整排按三轮依次录入，每轮恰好用齐32张。'),
    selectionMode: activeDeckMode,
  }).strict()
    .refine(deckSelection('manualTileIds', true), '逐张选牌或手工录入时必须提供牙牌')
    .refine(({ spread, manualTileIds }) => {
      if (!manualTileIds || spread === 'classical-full') return true;
      return new Set(manualTileIds).size === manualTileIds.length;
    }, { path: ['manualTileIds'], message: '同一牌阵不能重复使用牙牌。' })
    .refine(({ spread, manualTileIds }) => {
      if (!manualTileIds || spread !== 'classical-full') return true;
      if (manualTileIds.length !== YAPAI_SPREAD_COUNTS[spread]) return false;
      for (let offset = 0; offset < manualTileIds.length; offset += YAPAI_ROUND_SIZE) {
        if (new Set(manualTileIds.slice(offset, offset + YAPAI_ROUND_SIZE)).size !== YAPAI_ROUND_SIZE) return false;
      }
      return true;
    }, { path: ['manualTileIds'], message: '整排计开须提供三轮牌序，每轮的32张牙牌不可重复。' })
    .optional(),
  prompt: z.object({
    schools: uniqueSchools(['fushu', 'xiangyi']).optional(),
  }).strict().optional(),
}).strict().describe('牙牌神数（传统32张文武骨牌）：支持古法三轮整排计开、九张三副简式、单副直断与双牌合参，保存成副依据与 SHA-256 快照。');
