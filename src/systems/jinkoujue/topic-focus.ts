import { isKe, isSheng } from '../calendar';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { analyzeFourGreatVoid } from './evidence';
import { analyzeJinkoujueRelations } from './relations';
import type { JinkoujueData, JinkoujueMovement } from './types';
import { getJinkouPosition } from './utils';

type FocusTopic = Exclude<QuestionTopic, 'general'>;
type MoveName = JinkoujueMovement['name'];

const BRANCH_DIR: Record<string, string> = {
  子: '正北', 丑: '东北偏北', 寅: '东北偏东', 卯: '正东',
  辰: '东南偏东', 巳: '东南偏南', 午: '正南', 未: '西南偏南',
  申: '西南偏西', 酉: '正西', 戌: '西北偏西', 亥: '西北偏北',
};

const WUXING_ORGAN: Record<string, { organ: string; nurture: string }> = {
  木: { organ: '肝胆筋脉', nurture: '疏泄条达、规律起居' },
  火: { organ: '心血目络', nurture: '静心清润、避免急躁熬夜' },
  土: { organ: '脾胃消化', nurture: '温煦运化、节制生冷积滞' },
  金: { organ: '肺系呼吸皮毛', nurture: '润燥肃降、调匀呼吸' },
  水: { organ: '肾泌水液耳窍', nurture: '滋潜温养、避免过劳耗神' },
};

const SHENG_MOTHER: Record<string, string> = { 木: '水', 火: '木', 土: '火', 金: '土', 水: '金' };

const GOD_CUE: Record<string, string> = {
  贵人: '贵人主高贵扶助与官府公门',
  螣蛇: '螣蛇主虚惊缠绕与反复忧疑',
  朱雀: '朱雀主文书讯息与口舌词讼',
  六合: '六合主和合交易与媒约契据',
  勾陈: '勾陈主田土牵连与滞涩争执',
  青龙: '青龙主财喜禄位与正大动向',
  天空: '天空主虚诈空费与言多失实',
  白虎: '白虎主刚猛急变与刑伤阻煞',
  太常: '太常主衣禄食禄与田宅契约',
  玄武: '玄武主暗昧盗失与私隐流动',
  太阴: '太阴主阴私暗助与细密隐蔽',
  天后: '天后主恩泽庇佑与内室阴护',
};

const TOPIC_TITLES: Record<FocusTopic, string> = {
  shiye: '事业', caifu: '求财', ganqing: '感情', guaishen: '健康',
  lost: '失物', litigation: '官非', academic: '学业', house: '家宅',
  travel: '出行', family: '家庭', social: '人际', decision: '抉择',
};

/** 根据所问事项与金口诀四位、发用旺衰空亡、五动三动及四大空亡生成 2-3 行占事专轴；通用或空问题返回空串。 */
export function buildJinkoujueTopicFocusBlock(data: JinkoujueData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed) return '';
  const ctx = parseQuestionContext(trimmed);
  if (ctx.inferredTopic === 'general') return '';
  const topic = ctx.inferredTopic as FocusTopic;

  const { renYuan, guiShen, jiangShen, diFen } = data.positions;
  const fourGreatVoid = analyzeFourGreatVoid(data);
  const rel = analyzeJinkoujueRelations(data, fourGreatVoid);
  const usePos = getJinkouPosition(data.positions, data.yinYangUse.usePosition) ?? jiangShen;
  const god = guiShen.god ?? '';
  const moveNames = new Set<MoveName>(data.movements.map((m) => m.name));
  const hasMove = (...names: MoveName[]) => names.some((n) => moveNames.has(n));
  const moveList = data.movements.map((m) => m.name).join('、') || '无五动三动';

  const useVoidNote = rel.useIsVoid || rel.useIsFourGreatVoid
    ? `用爻${usePos.name}(${usePos.element})涉${rel.useIsVoid ? '日旬空' : ''}${rel.useIsVoid && rel.useIsFourGreatVoid ? '兼' : ''}${rel.useIsFourGreatVoid ? `四大空亡${fourGreatVoid.voidElement}` : ''}（气虚待填）`
    : `用爻${usePos.name}(${usePos.element}·${usePos.seasonState})不落空亡（${rel.useStrong ? '得令实可用' : '失令偏弱'}）`;
  const fgvHits = fourGreatVoid.positions.filter((p) => p.isVoid).map((p) => p.name);
  const fgvSummary = fourGreatVoid.voidElement
    ? fgvHits.length
      ? `四大空亡（${fourGreatVoid.voidElement}空）入${fgvHits.join('、')}`
      : `四大空亡（${fourGreatVoid.voidElement}空）未入四位`
    : '本旬无四大空亡';

  const hostGuestCue = rel.hostGuestRelation === '下克上'
    ? '主克客（地分制人元，我方占主导）'
    : rel.hostGuestRelation === '上克下'
      ? '客克主（人元压地分，客方/外势压迫）'
      : rel.hostGuestRelation === '上生下'
        ? '客生主（外势生扶我方）'
        : rel.hostGuestRelation === '下生上'
          ? '主生客（我方付出生客）'
          : '主客比和（势均相呼应）';

  const diFenDir = `${diFen.branch}(${BRANCH_DIR[diFen.branch] ?? ''})`;
  const jiangDir = `${jiangShen.branch}(${BRANCH_DIR[jiangShen.branch] ?? ''})`;
  const guiDir = `${guiShen.branch}(${BRANCH_DIR[guiShen.branch] ?? ''})`;

  let line2 = '';
  let line3 = '';

  switch (topic) {
    case 'shiye': {
      const moveNote = hasMove('官动', '父母动')
        ? `见${moveNames.has('官动') ? '官动' : ''}${moveNames.has('官动') && moveNames.has('父母动') ? '、' : ''}${moveNames.has('父母动') ? '父母动' : ''}（利于履职升迁、文书印绶成事）`
        : hasMove('鬼动', '贼动')
          ? `见${moveNames.has('鬼动') ? '鬼动' : ''}${moveNames.has('鬼动') && moveNames.has('贼动') ? '、' : ''}${moveNames.has('贼动') ? '贼动' : ''}（主竞争掣肘或暗耗）`
          : `动象为${moveList}`;
      line2 = `官禄外位：贵神${god}${guiShen.branch}(${guiShen.element}·${guiShen.seasonState}${guiShen.isVoid ? '·旬空' : ''})，${GOD_CUE[god] ?? ''}；${moveNote}。`;
      line3 = `${hostGuestCue}；${useVoidNote}；${fgvSummary}，${guiShen.isVoid ? '防官禄承诺虚悬待实' : '宜顺贵神与用爻节奏推进'}。`;
      break;
    }
    case 'caifu': {
      const wealthMoves = [
        moveNames.has('财动') ? '财动（内克外主进财）' : '',
        moveNames.has('妻动') ? '妻动（干方克将神得财）' : '',
        moveNames.has('贼动') ? '贼动（外克内防耗损）' : '',
        moveNames.has('兄弟动') ? '兄弟动（防竞争分财）' : '',
      ].filter(Boolean).join('、') || `动象：${moveList}`;
      const godMoney = god === '青龙' || god === '太常'
        ? `${god}临贵神助财禄食禄`
        : god === '玄武' || god === '天空'
          ? `${god}临贵神防账目暗耗或虚诺`
          : GOD_CUE[god] ?? '';
      line2 = `求财象数：${wealthMoves}；将神${jiangShen.stem ?? ''}${jiangShen.branch}(${jiangShen.element}·${jiangShen.seasonState}${jiangShen.isVoid ? '·旬空' : ''})；${godMoney}。`;
      line3 = `${useVoidNote}；${fgvSummary}${fourGreatVoid.voidElement && fgvHits.includes('将神') ? '（财位逢空防折损或回款迟）' : ''}；财方参地分${diFenDir}、将神${jiangDir}。`;
      break;
    }
    case 'ganqing': {
      const loveMoves = [
        moveNames.has('妻动') ? '妻动（牵动情缘婚配）' : '',
        moveNames.has('财动') ? '财动（主动付出求合）' : '',
        moveNames.has('子孙动') ? '子孙动（愉悦解忧）' : '',
        moveNames.has('鬼动') || moveNames.has('贼动') ? '鬼/贼动（防摩擦疑虑）' : '',
      ].filter(Boolean).join('、') || `动象：${moveList}`;
      line2 = `情缘四位：内将神${jiangShen.branch}(${jiangShen.element}${jiangShen.isVoid ? '·空' : ''})对人元${renYuan.stem}(${renYuan.element})，贵神${god}${guiDir}（${GOD_CUE[god] ?? ''}）；${loveMoves}。`;
      line3 = `${useVoidNote}；${jiangShen.isVoid || guiShen.isVoid ? '神将见空防承诺落空或心里留隙' : '神将不空主互动有实质落点'}；${hostGuestCue}。`;
      break;
    }
    case 'guaishen': {
      const keRenList = [guiShen, jiangShen, diFen].filter((p) => isKe(p.element, renYuan.element));
      const keUseList = [renYuan, guiShen, jiangShen, diFen].filter((p) => p.name !== usePos.name && isKe(p.element, usePos.element));
      const targetPos = keRenList.length ? keRenList[0]! : keUseList[0];
      const focusElem = targetPos?.element ?? usePos.element;
      const motherElem = SHENG_MOTHER[renYuan.element] ?? renYuan.element;
      const evilMoves = [
        moveNames.has('鬼动') ? '鬼动（外克干方耗神）' : '',
        moveNames.has('贼动') ? '贼动（外克内耗）' : '',
      ].filter(Boolean).join('、') || `动象为${moveList}`;
      line2 = `传统金口诀五行易象参考（非医疗诊断）：人元${renYuan.stem}(${renYuan.element})，${evilMoves}；${god === '白虎' || god === '螣蛇' ? `${god}临位提示防急躁惊扰` : GOD_CUE[god] ?? ''}，${targetPos ? `克制方见${targetPos.name}(${targetPos.element})` : '四位无直接克干'}。`;
      line3 = `脏腑倾向参${focusElem}（${WUXING_ORGAN[focusElem]?.organ ?? ''}），生扶调理象宜取${motherElem}气（${WUXING_ORGAN[motherElem]?.nurture ?? ''}）；${useVoidNote}。`;
      break;
    }
    case 'lost': {
      const lostCues = [
        moveNames.has('贼动') ? '贼动' : '',
        moveNames.has('鬼动') ? '鬼动' : '',
        god === '玄武' ? '玄武' : '',
      ].filter(Boolean);
      const lossCue = lostCues.length
        ? `课见${lostCues.join('、')}（主暗移、遮蔽或失察走失）`
        : `未见贼动鬼动玄武强劫（动象：${moveList}）`;
      line2 = `失物线索：${lossCue}；${useVoidNote}；${fgvSummary}（空亡主一时隐蔽或已换处）。`;
      line3 = `寻觅方位：首选地分${diFenDir}，次查将神${jiangDir}、贵神${guiDir}；物性参用爻${usePos.element}（${usePos.name}位）。`;
      break;
    }
    case 'litigation': {
      const suitCue = [
        moveNames.has('官动') ? '官动（公门法度介入）' : '',
        moveNames.has('贼动') || moveNames.has('鬼动') ? '贼/鬼动（相手压迫或讼端暗耗）' : '',
        god === '朱雀' || god === '勾陈' || god === '白虎' ? `贵神${god}（${GOD_CUE[god] ?? ''}）` : '',
      ].filter(Boolean).join('；') || `动象：${moveList}；${GOD_CUE[god] ?? ''}`;
      line2 = `主客讼局：${hostGuestCue}；${suitCue}。`;
      line3 = `${useVoidNote}；${fgvSummary}；内将神${jiangShen.element}与外贵神${guiShen.element}${isKe(jiangShen.element, guiShen.element) ? '内克外（己方理据主动）' : isKe(guiShen.element, jiangShen.element) ? '外克内（防外部掣肘拖延）' : '相生比和（宜谈和收束）'}。`;
      break;
    }
    case 'academic': {
      const studyCue = hasMove('父母动', '官动')
        ? `见${moveNames.has('父母动') ? '父母动（文书印绶助学）' : ''}${moveNames.has('官动') ? '官动（名次考录显象）' : ''}`
        : `动象：${moveList}；${god === '朱雀' || god === '青龙' || god === '贵人' ? `${god}利文书发挥` : GOD_CUE[god] ?? ''}`;
      line2 = `考学文书轴：${studyCue}；贵神${god}${guiShen.branch}(${guiShen.seasonState}${guiShen.isVoid ? '·旬空' : ''})；脉络呈${rel.chainPattern}。`;
      line3 = `${useVoidNote}；${fgvSummary}，${rel.useIsVoid || guiShen.isVoid ? '防临场疏漏或文书位虚空，宜扎实复盘' : '文气落实，利稳步应试'}。`;
      break;
    }
    case 'house':
      line2 = `田宅基址：地分${diFenDir}(${diFen.element}·${diFen.seasonState}${diFen.isVoid ? '·旬空' : ''})为宅基，内将神${jiangShen.branch}(${jiangShen.element})为家室，贵神${god}(${guiShen.element})为外邻；${GOD_CUE[god] ?? ''}。`;
      line3 = `生克制衡：${isSheng(jiangShen.element, diFen.element) || jiangShen.element === diFen.element ? '将神生助地分、宅气相安' : isKe(jiangShen.element, diFen.element) ? '将克地分防家务修缮耗费' : '察四位生克调理'}；${useVoidNote}。`;
      break;
    case 'travel':
      line2 = `行程动静：地分${diFenDir}对将神${jiangDir}，动象${moveList}；贵神${god}${guiDir}（${GOD_CUE[god] ?? ''}）。`;
      line3 = `${useVoidNote}；${hostGuestCue}；${god === '玄武' || god === '螣蛇' || god === '白虎' ? '外途防失物误点或突发改期' : '按地分方向规划行程、留足余量'}。`;
      break;
    case 'family':
      line2 = `四位亲属轴：人元${renYuan.stem}(祖长/外)、贵神${god}${guiShen.branch}(父长/官)、将神${jiangShen.branch}(己身/伴侣)、地分${diFen.branch}(子孙/宅)；动象${moveList}。`;
      line3 = `${hostGuestCue}；${useVoidNote}；${god === '六合' || god === '太常' || god === '天后' ? '神象和厚宜柔声共情' : '避开刚硬对撞、多顾家室各自立场'}。`;
      break;
    case 'social':
      line2 = `人际内外轴：内将神${jiangShen.element}对外贵神${guiShen.element}(${god})，${isKe(jiangShen.element, guiShen.element) ? '财动内克外，我方议价占主动' : isKe(guiShen.element, jiangShen.element) ? '贼动外克内，防对方牵制或损耗' : '内外相生比和，利于协作互信'}；动象${moveList}。`;
      line3 = `${hostGuestCue}；${useVoidNote}；${fgvSummary}，合作落点重在核实条款兑现。`;
      break;
    case 'decision':
      line2 = `进退机枢：以${usePos.name}发用（${useVoidNote}），${hostGuestCue}；动象为${moveList}。`;
      line3 = `${fgvSummary}；${!rel.useIsVoid && !rel.useIsFourGreatVoid && rel.useStrong && !hasMove('鬼动', '贼动') ? '用爻实旺无贼鬼破局，可果断推进' : '用爻见空或休囚/遇贼鬼压制，宜暂缓蓄势、待出空填实再定'}。`;
      break;
  }

  return [`【金口诀占事专轴·${TOPIC_TITLES[topic]}】`, line2, line3].join('\n');
}
