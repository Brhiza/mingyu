import rules from './field-rules.json';
import { GRAHA_NAMES, type GrahaKey } from '../vedic/constants';
import { isVedicYogaAffliction } from '../vedic/yoga-evidence';
import { resolveNatalMinor } from '../shared/natal-age';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import type { ParsedQuestionContext } from '../question-context';
import { arrayField, digestFields, extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestVedic(rec: DigestRecord, ctx?: ParsedQuestionContext): string[] {
  const yogas = (rec.yogas as { verifiedList?: Array<{ zhName?: string; present?: boolean; counterevidence?: Array<{ text?: string; code?: string }> }> } | undefined)?.verifiedList ?? [];
  const active = yogas
    .filter((y) => y.present)
    .map((y) => {
      const aff = y.counterevidence?.some(isVedicYogaAffliction);
      return y.zhName ? `${y.zhName}${aff ? '(受克)' : ''}` : '';
    })
    .filter(Boolean)
    .slice(0, 3)
    .join('、');
  const dasha = (rec.dashas as { active?: { vimshottari?: { maha?: string; antar?: string } } | null } | undefined)?.active?.vimshottari;
  const lines = extractDigest({ lagna: rec.lagna, yogas: active || '无重点大格', dasha: dasha ? `；当前大运 ${dasha.maha}/${dasha.antar}` : '' }, rules.vedic);
  const panchanga = rec.panchanga as {
    vara?: { zh?: string };
    tithi?: { pakshaZh?: string; pakshaDay?: number; sanskrit?: string };
    nityaYoga?: { zh?: string; nature?: string };
    karana?: { zh?: string };
  } | undefined;
  const bhava = (rec.shadbala as { bhavaBala?: { strongestHouse?: number; weakestHouse?: number; houses?: Array<{ house?: number; totalVirupas?: number }> } } | undefined)?.bhavaBala;
  const yogakarakas = (rec.yogakarakas as { planetsZh?: string[] } | undefined)?.planetsZh ?? [];
  const funcRoles = rec.lagnaFunctionalRoles as {
    functionalBenefics?: string[]; functionalMalefics?: string[];
    beneficsZh?: string[]; maleficsZh?: string[];
  } | undefined;
  const toGrahaZh = (list: unknown) =>
    arrayField<string>(list).map((k) => GRAHA_NAMES[k as GrahaKey]?.zh ?? k);
  const funcBenefics = funcRoles?.beneficsZh?.length ? funcRoles.beneficsZh : toGrahaZh(funcRoles?.functionalBenefics);
  const funcMalefics = funcRoles?.maleficsZh?.length ? funcRoles.maleficsZh : toGrahaZh(funcRoles?.functionalMalefics);
  const synastry = rec.synastry as { totalScore?: number; maxScore?: number; grade?: string; manglikSummary?: string } | undefined;
  const input = rec.input as { birth?: { year?: number; month?: number; day?: number }; birth2?: { year?: number; month?: number; day?: number }; referenceTime?: string } | undefined;
  const b1 = typeof input?.birth?.year === 'number' ? { ...input.birth, year: input.birth.year } : undefined;
  const b2 = typeof input?.birth2?.year === 'number' ? { ...input.birth2, year: input.birth2.year } : undefined;
  const gochara = rec.gochara as { referenceTime?: string } | undefined;
  const isMinor = resolveNatalMinor([b1, b2], gochara?.referenceTime ?? input?.referenceTime, ctx?.rawQuestion);

  const panParts = [
    panchanga?.vara?.zh,
    panchanga?.tithi?.pakshaZh && panchanga.tithi.pakshaDay ? `${panchanga.tithi.pakshaZh}第${panchanga.tithi.pakshaDay}日` : '',
    panchanga?.nityaYoga?.zh ? `曜${panchanga.nityaYoga.zh}${panchanga.nityaYoga.nature ? `(${panchanga.nityaYoga.nature})` : ''}` : '',
    panchanga?.karana?.zh ? `半月${panchanga.karana.zh}` : '',
  ].filter(Boolean);
  const strongV = bhava?.houses?.find((h) => h.house === bhava.strongestHouse)?.totalVirupas;
  const weakV = bhava?.houses?.find((h) => h.house === bhava.weakestHouse)?.totalVirupas;
  const bhavaText = bhava?.strongestHouse && bhava.weakestHouse
    ? `最强第${bhava.strongestHouse}宫${typeof strongV === 'number' ? `(${Math.round(strongV)}v)` : ''}/最弱第${bhava.weakestHouse}宫${typeof weakV === 'number' ? `(${Math.round(weakV)}v)` : ''}`
    : '';
  const roleParts = [
    yogakarakas.length ? `全吉主星 ${yogakarakas.join('、')}` : '',
    funcBenefics.length ? `功能吉星 ${funcBenefics.join('、')}` : '',
    funcMalefics.length ? `功能凶星 ${funcMalefics.join('、')}` : '',
  ].filter(Boolean);
  const extra = digestFields([
    ['五要历与宫力', (panParts.length || bhavaText) && `${[panParts.join(' · '), bhavaText].filter(Boolean).join('；')}。`],
    ['功能吉凶', roleParts.length > 0 && `${roleParts.join('；')}。`],
    [isMinor ? '双盘对照' : '合婚要点', synastry?.totalScore !== undefined && `${isMinor ? '双人盘度对照' : '八部合婚'} ${synastry.totalScore}/${synastry.maxScore ?? 36} 分（${synastry.grade ?? ''}）${synastry.manglikSummary ? `；${synastry.manglikSummary.replace(/[。.]+\s*$/u, '')}` : ''}。`],
  ]);
  const out = [...lines, ...extra];
  return isMinor ? out.map(sanitizeMinorRomanceWording) : out;
}
