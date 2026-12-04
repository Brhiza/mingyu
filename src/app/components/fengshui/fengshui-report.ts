import { mountainAt, mountainTrigram } from '../../../systems/compass';
import { BAZHAI_LUCKY_SET, isGoodStarTime, type AnnualFengShuiSha } from '../../../systems/xuankong/rules';
import { FLOOR_MARKER_META, PLAN_DIRECTION_OPTIONS, getSimpleDirectionLabel } from './fengshui-store';
import type { FloorMarkerKind, FloorPlanMarker, HouseProfile } from './fengshui-store';
import { floorPlanCompassDiameter, floorPlanCompassRotation } from './floor-plan-layout';
import { bearingToEightDirection } from './house-direction';
import type { PalaceViewModel, WorkbenchSnapshot } from './fengshui-engine';

const DIR_TO_EARTH: Record<string, number> = { 北: 1, 西南: 2, 东: 3, 东南: 4, 中: 5, 西北: 6, 西: 7, 东北: 8, 南: 9 };
const roomLabel = (kind: FloorMarkerKind) => FLOOR_MARKER_META.find((item) => item.kind === kind)?.label;

type Diagnosis = { status: '宜' | '平' | '慎'; summary: string };
export type FloorMarkerDiagnosis = Diagnosis & {
  marker: FloorPlanMarker; kindLabel: string; direction: string; mountain: string; trigram: string; bearing: number | null;
};

const centerWetRoom: Diagnosis = { status: '慎', summary: '落在太极中宫，厨卫压中易浊气心腹，建议移位或加强排风整洁。' };
const centralDiagnosis: Partial<Record<FloorMarkerKind, Diagnosis>> = {
  bath: centerWetRoom, kitchen: centerWetRoom,
  living: { status: '宜', summary: '客厅中堂居中聚气，宜保持开阔明亮、动线顺畅。' },
};

function diagnoseMarkerInPalace(kind: FloorMarkerKind, palace: PalaceViewModel, isCenter: boolean): Diagnosis {
  if (isCenter) return centralDiagnosis[kind] ??
    { status: '平', summary: '位于中宫核心，宜保持通透整洁，忌重物遮挡。' };

  const { bazhai, xuankong, direction, palaceName } = palace;
  const { mingLabel = '', houseLabel = '' } = bazhai ?? {};
  const mingGood = BAZHAI_LUCKY_SET.has(mingLabel), houseGood = BAZHAI_LUCKY_SET.has(houseLabel);
  const hasSha = xuankong?.hasFiveSha || xuankong?.hasTwoSha || xuankong?.doubleStarKind === 'bad';
  const goodStars = Boolean(xuankong && (isGoodStarTime(xuankong.mountainTimeliness) || isGoodStarTime(xuankong.waterTimeliness)));
  const wenchang = xuankong?.doubleStarNote?.includes('文昌');
  const report = (status: Diagnosis['status'], summary: string): Diagnosis => ({ status, summary });

  switch (kind) {
    case 'door':
      if (hasSha) {
        const star = xuankong?.hasFiveSha ? '五黄' : xuankong?.hasTwoSha ? '二黑' : '凶星';
        return report('慎', `大门纳气落${direction}（${houseLabel}），逢玄空${star}，门垫宜用白/灰色或置金属铜器化泄。`);
      }
      if (houseGood || goodStars) {
        const luck = `${houseGood ? `宅卦${houseLabel}吉方` : ''}${goodStars ? '当令旺气纳气' : ''}`;
        return report('宜', `大门落${direction}${palaceName}，${luck}，宜保持玄关明亮通风。`);
      }
      return report('平', `大门落${direction}（宅${bazhai?.houseLabel ?? '—'}），宜设玄关屏风缓冲直冲。`);
    case 'masterBed':
      if (hasSha) return report('慎', `主卧落${direction}逢五黄/二黑或凶星组合，若难以换房，宜少用红黄色饰品并加金属元素静泄。`);
      if (mingGood) return report('宜', `落宅主命卦${mingLabel}吉方，利安神休养与人际感情，床头靠实墙更佳。`);
      return report('慎', `落命卦${bazhai?.mingLabel ?? '—'}凶方，建议调整床头朝向宅主延年/天医吉方，或改作客卧/储物。`);
    case 'kitchen':
      if (houseGood && mingGood) return report('平', `灶位在${direction}吉方，传统八宅讲究“坐凶向吉”，可让灶台操作面朝向生气或天医方。`);
      if (xuankong?.doubleStarKind === 'bad' && [xuankong.mountainStar, xuankong.waterStar].some((star) => star === 7 || star === 9)) {
        return report('慎', '灶位逢火金煞气宫位，注意厨房油烟散热与电器用火安全。');
      }
      return report('宜', `灶位在${direction}（${houseLabel}），符合压凶借火之势，灶口朝吉方更稳妥。`);
    case 'study':
      if (wenchang || mingGood || goodStars) return report('宜', `落${direction}${wenchang ? '文昌位' : mingLabel}，适合伏案办公与学业专注。`);
      return hasSha ? report('慎', '受流转煞气干扰，建议书桌避开正冲并保持桌面整洁。')
        : report('平', '常规可用，可将座椅调整至背靠实墙、面向命卦吉方。');
    case 'bath':
      if (!mingGood || !houseGood) return report('宜', `卫生间落${direction}（${mingLabel}/${houseLabel}），合“凶方宜压”原则，重在干燥除味。`);
      return report('慎', `卫生间压在${direction}吉位，务必做好干湿分离、常开排风并随手关门。`);
    case 'living':
      if (hasSha) return report('慎', `客厅落${direction}逢煞星叠临，宜减少强声光电刺激与大修动，多用素雅金属配饰。`);
      return report(houseGood || goodStars ? '宜' : '平',
        `客厅在${direction}${palaceName}，${houseGood ? `顺宅${houseLabel}` : '宜维持动线流畅与采光'}。`);
  }
}

export function evaluateFloorPlanMarkers(profile: HouseProfile, snapshot: WorkbenchSnapshot): FloorMarkerDiagnosis[] {
  const fp = profile.floorPlan;
  const rotation = floorPlanCompassRotation(fp);
  const width = fp.imageWidth > 0 ? fp.imageWidth : 1000;
  const height = fp.imageHeight > 0 ? fp.imageHeight : 1000;
  const centerRadius = Math.max(12, (floorPlanCompassDiameter(width, height, fp.compassSize) / 2) * 0.16);
  const palaces = new Map(snapshot.palaces.map((palace) => [palace.earth, palace]));
  return fp.markers.map((marker) => {
    const base = { marker, kindLabel: roomLabel(marker.kind) ?? marker.label };
    if (fp.topDirection === 'unknown') return {
      ...base, direction: '待定', mountain: '—', trigram: '—', bearing: null, status: '平',
      summary: '请先在右侧选择「图纸上方朝向」以精确识别落宫方位。',
    };
    const dx = ((marker.x - fp.compassCenterX) / 100) * width;
    const dy = ((marker.y - fp.compassCenterY) / 100) * height;
    if (Math.hypot(dx, dy) <= centerRadius) return {
      ...base, direction: '中宫', mountain: '中', trigram: '中', bearing: null,
      ...diagnoseMarkerInPalace(marker.kind, palaces.get(5)!, true),
    };
    const angle = Math.atan2(dx, -dy) * 180 / Math.PI;
    const bearing = (((angle - rotation) % 360) + 360) % 360;
    const mountain = mountainAt(bearing).mountain!;
    const direction = bearingToEightDirection(bearing);
    const palace = palaces.get(DIR_TO_EARTH[direction] ?? 5) ?? snapshot.palaces[4]!;
    return {
      ...base, direction, mountain, trigram: mountainTrigram(mountain)!,
      bearing: Math.round(bearing * 10) / 10, ...diagnoseMarkerInPalace(marker.kind, palace, false),
    };
  });
}

export function buildComprehensiveFengShuiPrompt(
  profile: HouseProfile,
  snapshot: WorkbenchSnapshot,
  annualSha: AnnualFengShuiSha,
  markerReports: FloorMarkerDiagnosis[],
): string {
  const fp = profile.floorPlan;
  const topDirLabel =
    PLAN_DIRECTION_OPTIONS.find((d) => d.value === fp.topDirection)?.label ?? '未定';

  const residentLines = snapshot.residentAnalyses.map((r) => {
    const { name, birthYear, gender } = r.member;
    const lucky = r.luckyDirections.map(({ direction, label }) => `${direction}${label}`).join('、');
    return `- ${name}（${birthYear}年${gender === 'female' ? '女' : '男'}${r.isPrimary ? '·主宅主' : ''}）：命卦 ${r.mingGua}（${r.mingGroup}），与本宅${r.matchWithHouse}；四吉方 ${lucky}；${r.layeredAdvice}`;
  });
  const markerLines = markerReports.map(({ marker, kindLabel, direction, mountain, trigram, bearing, status, summary }) => {
    const label = marker.label === kindLabel ? kindLabel : `${kindLabel}（${marker.label}）`;
    const sector = mountain === '中' ? '' : `（${mountain}山·${trigram}宫·${bearing ?? 0}°）`;
    return `- ${label}：落${direction}${sector} → ［${status}］${summary}`;
  });
  const roomLines = evaluateRoomPlacements(profile.roomPlacements, snapshot).map(({ kindLabel, direction, status, summary }) =>
    `- ${kindLabel}（${direction}）：［${status}］${summary}`);
  const annualDirections = [[5, '流年五黄'], [2, '流年二黑'], [4, '四绿文昌'], [9, '九紫喜庆']] as const;
  const annualLine = annualDirections.map(([star, label]) =>
    `${label}：${annualSha.annualPalaces.find((palace) => palace.star === star)?.direction ?? '—'}`).join('｜');

  return [
    '你是一名严谨务实的住宅空间与传统阳宅风水顾问。请结合以下多维盘面资料（及可能附带的带标注户型图），给出清晰可执行的家居诊断与调整建议。',
    '',
    '【房源概况与坐向校准】',
    `- 住宅方案：${profile.name}${profile.location ? ` · ${profile.location}` : ''}${profile.floor ? ` · ${profile.floor}` : ''}（建于 ${profile.constructionYear} 年${profile.moveInYear ? `，${profile.moveInYear} 年入住/翻新` : ''}）`,
    `- 坐向盘局：坐${snapshot.sitMountain}向${snapshot.facingMountain}（${snapshot.houseGua}宅·${snapshot.houseGroup}），${snapshot.yuan}${snapshot.yun}运（${snapshot.periodRange}），${snapshot.effectiveMode}，格局「${snapshot.formation}」`,
    `- 城门与水神：正神${snapshot.zhengLing.zheng}｜零神${snapshot.zhengLing.ling}｜城门 ${snapshot.castleGateSummary}`,
    ...(fp.imageWidth > 0 ? [`- 户型图罗盘校准：上方朝向「${topDirLabel}」，微调 ${fp.fineAngle}°，太极点(${fp.compassCenterX.toFixed(1)}%, ${fp.compassCenterY.toFixed(1)}%)`] : []),
    '',
    '【全家居住人命宅对照】',
    ...residentLines,
    ...(roomLines.length > 0 ? ['', '【房间实际方位诊断】', ...roomLines] : []),
    '',
    `【${annualSha.year}（${annualSha.ganZhi}）年流年神煞】`,
    `- 太岁方：${annualSha.taiSui.direction}（${annualSha.taiSui.branch}）｜岁破方：${annualSha.suiPo.direction}（${annualSha.suiPo.branch}）｜三煞方：${annualSha.sanSha.direction}（${annualSha.sanSha.mountains}）`,
    `- ${annualLine}`,
    ...(markerLines.length > 0 ? ['', '【户型图实景功能标点诊断】', ...markerLines] : []),
    '',
    '【底层合参计算明细】',
    snapshot.rawResidentialResult.prompt?.text ?? '',
    '',
    '【回答要求】',
    '1. 用大白话先总结房子整体气场、人宅匹配与当前流年重点。',
    '2. 逐一核对大门、主卧、灶台、书房、卫生间的实际落位或家人分房建议。',
    '3. 按「立即优先调整 / 低成本微调 / 无需改动」给出具体行动方案。',
  ].join('\n');
}

export type RoomPlacementDiagnosis = Diagnosis & { kind: FloorMarkerKind; kindLabel: string; direction: string };

export function evaluateRoomPlacements(
  roomPlacements: HouseProfile['roomPlacements'],
  snapshot: WorkbenchSnapshot,
): RoomPlacementDiagnosis[] {
  const results: RoomPlacementDiagnosis[] = [];
  for (const meta of FLOOR_MARKER_META) {
    const dir = roomPlacements?.[meta.kind];
    if (!dir) continue;
    const isCenter = dir === '中';
    const palace = snapshot.palaces.find((p) => isCenter ? p.earth === 5 : p.direction === dir);
    if (!palace) continue;
    const diag = diagnoseMarkerInPalace(meta.kind, palace, isCenter);
    results.push({ kind: meta.kind, kindLabel: meta.label, direction: isCenter ? '房子中心' : dir, ...diag });
  }
  return results;
}

const BAZHAI_LABELS = [
  ['生气', '大吉 · 旺财事业', '大吉·旺财'], ['延年', '上吉 · 感情和睦', '上吉·和睦'],
  ['天医', '次吉 · 健康贵人', '次吉·康健'], ['伏位', '小吉 · 安稳静思', '小吉·安稳'],
  ['绝命', '大凶 · 宜作卫浴储物', '宜静·避卧'], ['五鬼', '次凶 · 忌卧室宜静置', '宜静·少动'],
  ['六煞', '次凶 · 宜设卫浴排水', '宜作卫浴'], ['祸害', '小凶 · 宜作通道杂物', '宜作通道'],
] as const;
export const BAZHAI_PLAIN_LABEL: Record<string, string> = Object.fromEntries(BAZHAI_LABELS.map(([key, plain]) => [key, plain]));
const shortTags = new Map<string, string>(BAZHAI_LABELS.map(([key, , short]) => [key, short]));

export interface PlainPalaceCard {
  earth: number; direction: string; shortTag: string; tone: 'good' | 'warn' | 'neutral';
  avoidDigging: boolean; plainTip: string;
}

export type PlainLayoutSummary = ReturnType<typeof buildPlainLayoutSummary>;

export function buildPlainLayoutSummary(
  snapshot: WorkbenchSnapshot,
  annualSha: AnnualFengShuiSha,
) {
  const directionLabel = getSimpleDirectionLabel(snapshot.sitMountain);
  const primary = snapshot.residentAnalyses[0];
  const isMatch = primary ? primary.matchWithHouse === '同组' : true;

  const headline = primary
    ? isMatch
      ? `人宅合拍 · 这套${directionLabel}的房子很适合${primary.member.name}居住`
      : `人宅错位可调 · 大门客厅顺房子吉位，${primary.member.name}的卧室床头按个人吉位摆即可`
    : `${directionLabel}住宅方位分布已生成`;

  const avoidDigSet = new Set(annualSha.annualPalaces.filter((p) => p.avoidDigging).map((p) => p.earth));

  const bedroomDirs = primary?.bestSleepDir ?? '东南、正东';
  const studyDirs = primary?.bestStudyDir ?? '正东、正北';
  const doorDirs = primary?.bestDoorDir ?? '正南、正东';

  const houseBadDirs = snapshot.palaces
    .filter((p) => p.earth !== 5 && p.bazhai?.houseLuck === '凶')
    .slice(0, 3)
    .map((p) => p.direction);
  const annualFive = annualSha.annualPalaces.find((p) => p.star === 5)?.direction;
  const avoidDirs = houseBadDirs.length ? houseBadDirs.join('、') : '参考避坑方';

  const palacePlainCards: PlainPalaceCard[] = snapshot.palaces.map((p) => {
    const avoidDigging = avoidDigSet.has(p.earth);
    if (p.earth === 5) {
      return {
        earth: 5,
        direction: '房子中心',
        shortTag: '保持通透整洁',
        tone: 'neutral',
        avoidDigging,
        plainTip: '房子正中心宜留空亮堂，别堆杂物或设卫生间。',
      };
    }

    const mingLabel = p.bazhai?.mingLabel ?? '';
    const mingGood = p.bazhai?.mingLuck === '吉';
    const houseGood = p.bazhai?.houseLuck === '吉';
    const hasFiveOrTwo = Boolean(p.xuankong?.hasFiveSha || p.xuankong?.hasTwoSha);

    let shortTag = shortTags.get(mingLabel) ?? '平顺常规';
    let tone: 'good' | 'warn' | 'neutral' = mingGood ? 'good' : 'warn';
    if (hasFiveOrTwo && mingGood) {
      shortTag = '吉位·忌大动';
      tone = 'neutral';
    } else if (avoidDigging && !mingGood) {
      shortTag = `${annualSha.year}忌动土`;
      tone = 'warn';
    }

    const tip = mingGood
      ? houseGood
        ? `人宅都旺（${BAZHAI_PLAIN_LABEL[mingLabel] ?? '吉利'}），优先做主卧、客厅、书房或入户区。`
        : '对宅主个人很有利，最适合放床头或书桌，不建议当全家人出入的主大门。'
      : houseGood
        ? '适合做入户门厅或公共客厅，但宅主本人尽量别把卧室选在这里。'
        : `属于${BAZHAI_PLAIN_LABEL[mingLabel] ?? '次要方位'}，做卫生间、储物间或过道最合适。`;
    let plainTip = `${p.direction}方${tip}`;
    if (hasFiveOrTwo || avoidDigging) plainTip += ` ${annualSha.year}年此处不宜敲墙动土，保持整洁少大改动。`;

    return {
      earth: p.earth, direction: p.direction, shortTag, tone, avoidDigging, plainTip,
    };
  });

  return {
    directionLabel,
    isMatch,
    headline,
    bedroomDirs,
    bedroomTip: `主卧尽量选在${bedroomDirs.split(' / ')[0]}方，睡床床头也朝这个方向更好。`,
    studyDirs,
    studyTip: `书桌、电脑桌或招财绿植优先放在${studyDirs.split(' / ')[0]}方。`,
    doorDirs,
    doorTip: isMatch
      ? `大门、阳台或客厅采光位落在${doorDirs.split(' / ')[0]}方最聚气。`
      : `入户大门、客厅按房子自身吉位（${doorDirs.replace('外局顺宅(', '').replace(')', '')}）纳气更稳。`,
    avoidDirs,
    avoidTip: `卫生间、储物间适合放在${avoidDirs}${annualFive ? `；${annualSha.year}年「${annualFive}」忌装修动土` : ''}。`,
    palacePlainCards,
  };
}
