import { formatZodiacDegree } from '../../../../systems/astronomy/circle-math';
import { GRAHA_NAMES, type GrahaKey } from '../../../../systems/vedic/constants';
import { comparisonText } from '../../../../systems/shared/comparison-text';
import type { MethodData } from '../shared/method-types';
import { BadgeList, DetailList } from '../shared/BoardLayout';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { BoardBadge, BoardMetaGrid } from '../shared/BoardShell';
import { asArray, asNumber, asRecord, asString, records, type UnknownRecord } from '../shared/types';
import { AstroPanel, AstroTable } from './AstroLayout';

export type VedicChartData = MethodData<'vedic'>;

const VARA_SIGN_MAP = (list: unknown): string =>
  asArray(list)
    .map((key) => GRAHA_NAMES[key as GrahaKey]?.zh ?? asString(key))
    .filter(Boolean)
    .join('、') || '无';

const SUPPORTED_VARGA_LABELS: Record<string, string> = {
  d1: 'D1 本命', d2: 'D2 财帛', d3: 'D3 兄弟', d4: 'D4 田宅', d7: 'D7 子女',
  d9: 'D9 婚姻', d10: 'D10 事业', d12: 'D12 父母', d16: 'D16 车辆', d20: 'D20 灵修',
  d24: 'D24 学术', d27: 'D27 力量', d30: 'D30 灾厄', d40: 'D40 母系', d45: 'D45 父系', d60: 'D60 宿业',
};

function remainingLabel(value: unknown) {
  const fraction = asNumber(value);
  if (fraction === undefined || fraction <= 0 || fraction > 1) return '';
  const percent = Math.round(fraction * 100);
  const text = percent === 0 ? '不足1%' : percent === 100 && fraction < 1 ? '超过99%' : `${percent}%`;
  return `（剩 ${text}）`;
}

export function PanchangaCard({ data }: { data: unknown }) {
  const panchanga = asRecord(data);
  if (!panchanga) return null;
  const vara = asRecord(panchanga.vara);
  const tithi = asRecord(panchanga.tithi);
  const nakshatra = asRecord(panchanga.nakshatra);
  const nityaYoga = asRecord(panchanga.nityaYoga);
  const karana = asRecord(panchanga.karana);
  if (!vara && !tithi && !nakshatra) return null;

  return (
    <AstroPanel heading="生辰五历要素（Panchanga）" headClassName="vedic-card-head">
      <BoardMetaGrid items={[
        ['值日曜主（Vara）', vara ? `${asString(vara.weekdayZh) ?? ''} · ${asString(vara.zh) ?? ''}（主星 ${asString(vara.lordZh) ?? ''}）` : undefined],
        ['月龄相位（Tithi）', tithi ? `${asString(tithi.pakshaZh) ?? ''}第${asNumber(tithi.pakshaDay) ?? '?'}日 · ${asString(tithi.zh) ?? ''}${remainingLabel(tithi.remainingFraction)}` : undefined],
        ['月宿（Nakshatra）', nakshatra ? `${asString(nakshatra.suyaoZh) ?? asString(nakshatra.zhCN) ?? ''} ${asNumber(nakshatra.pada) ?? '?'}足（主星 ${asString(nakshatra.lordZh) ?? ''}）` : undefined],
        ['恒星瑜伽（Yoga）', nityaYoga ? `${asString(nityaYoga.zh) ?? ''}（${asString(nityaYoga.nature) ?? ''}）` : undefined],
        ['半月分（Karana）', karana ? `${asString(karana.zh) ?? ''}（${asString(karana.kindZh) ?? ''}）` : undefined],
      ]} />
    </AstroPanel>
  );
}

export function ShadbalaCard({ shadbala, grahaYuddha }: { shadbala: unknown; grahaYuddha: unknown }) {
  const sb = asRecord(shadbala);
  const ranking = records(sb?.ranking);
  const wars = records(grahaYuddha);
  const bhavaBala = asRecord(sb?.bhavaBala);
  if (!ranking.length && !wars.length) return null;

  const strongest = asString(sb?.strongest);
  const weakest = asString(sb?.weakest);
  const badgeText = strongest && weakest
    ? `最强 ${GRAHA_NAMES[strongest as GrahaKey]?.zh ?? strongest} · 最弱 ${GRAHA_NAMES[weakest as GrahaKey]?.zh ?? weakest}`
    : undefined;

  return (
    <AstroPanel
      heading="七曜六力强弱（Shadbala）"
      headClassName="vedic-card-head"
      badge={badgeText ? <span className="board-chip">{badgeText}</span> : undefined}
    >
      {wars.length > 0 && (
        <div className="wb-chip-wrap">
          {wars.map((war, i) => (
            <BoardBadge key={i} tone="warn">
              行星战（Graha Yuddha）：{asString(war.winnerZh) ?? ''}胜 {asString(war.loserZh) ?? ''}（距 {comparisonText(asNumber(war.separationDeg) ?? 0, 2, 0)}°）
            </BoardBadge>
          ))}
        </div>
      )}
      {ranking.length > 0 && (
        <AstroTable
          rows={ranking}
          rowKey={(r) => asString(r.key) ?? String(asNumber(r.rank) ?? 0)}
          columns={[
            ['排名', (r) => `#${asNumber(r.rank) ?? '?'}`],
            ['星曜', (r) => GRAHA_NAMES[asString(r.key) as GrahaKey]?.zh ?? asString(r.key) ?? ''],
            ['总力（Virupas）', (r) => {
              const minimum = asNumber(r.minimumVirupas) ?? 0;
              return `${comparisonText(asNumber(r.totalVirupas) ?? 0, 1, minimum)}（${comparisonText(asNumber(r.totalRupas) ?? 0, 2, minimum / 60)} Rupa）`;
            }],
            ['达标', (r) => (
              <BoardBadge tone={r.meetsMinimum ? 'good' : 'warn'}>
                {r.meetsMinimum ? '达标' : `低于 ${(asNumber(r.minimumVirupas) ?? 0).toFixed(0)}`}
              </BoardBadge>
            )],
          ]}
        />
      )}
      {bhavaBala && (
        <div className="vedic-time-note text-xs/relaxed text-muted-foreground">
          宫位力量（Bhava Bala）：最强第 {asNumber(bhavaBala.strongestHouse) ?? '?'} 宫，最弱第 {asNumber(bhavaBala.weakestHouse) ?? '?'} 宫
        </div>
      )}
    </AstroPanel>
  );
}

export function VedicDeepDetailTriggers({ chart }: { chart: VedicChartData }) {
  const jaimini = asRecord((chart as unknown as Record<string, unknown>).jaimini);
  const kp = asRecord((chart as unknown as Record<string, unknown>).kp);
  const vargottama = asRecord((chart as unknown as Record<string, unknown>).vargottama);
  const pushkara = asRecord((chart as unknown as Record<string, unknown>).pushkaraNavamsha);
  const yogakarakas = asRecord((chart as unknown as Record<string, unknown>).yogakarakas);
  const functional = asRecord((chart as unknown as Record<string, unknown>).lagnaFunctionalRoles);
  const vargas = asRecord((chart as unknown as Record<string, unknown>).vargas);

  const charakarakas7 = records(jaimini?.charakarakas7);
  const charakarakas8 = records(jaimini?.charakarakas8);
  const arudhaLagna = asRecord(jaimini?.arudhaLagna);
  const upapadaLagna = asRecord(jaimini?.upapadaLagna);
  const karakamsha = asRecord(jaimini?.karakamsha);

  const kpGrahas = asRecord(kp?.grahas);
  const kpLagna = asRecord(kp?.lagna);
  const kpRows: Array<UnknownRecord & { key: string; name: string }> = [
    ...(kpLagna ? [{ key: 'lagna', name: '上升点', ...kpLagna }] : []),
    ...(kpGrahas
      ? Object.entries(kpGrahas).map(([key, val]) => ({
        key,
        name: GRAHA_NAMES[key as GrahaKey]?.zh ?? key,
        ...(asRecord(val) ?? {}),
      }))
      : []),
    ...records(kp?.cusps).map((cusp) => ({ ...cusp, key: `cusp-${cusp.house}`, name: `第 ${cusp.house} 宫头` })),
  ];

  const vargottamaList = records(vargottama?.matches);
  const pushkaraList = records(pushkara?.matches);
  const vargaKeys = vargas ? Object.keys(vargas).filter((k) => k in SUPPORTED_VARGA_LABELS) : [];

  return (
    <>
      {(jaimini || yogakarakas || functional) && (
        <BoardModalTrigger
          label="Jaimini · 尊贵与功能角色"
          title="Jaimini 变格神、阿鲁达宫（AL/UL）与上升功能星"
          renderContent={() => (
            <>
              <BoardMetaGrid items={[
                ['灵魂主格（Karakamsha）', karakamsha ? `D9 ${asString(karakamsha.signZh) ?? ''}（D1第${asNumber(karakamsha.houseFromD1Lagna) ?? '?'}宫）` : undefined],
                ['阿鲁达命宫（AL）', arudhaLagna ? `${asString(arudhaLagna.signZh) ?? ''} · 第${asNumber(arudhaLagna.houseD1) ?? '?'}宫` : undefined],
                ['配偶阿鲁达（UL）', upapadaLagna ? `${asString(upapadaLagna.signZh) ?? ''} · 第${asNumber(upapadaLagna.houseD1) ?? '?'}宫` : undefined],
                ['第一大吉星（Yogakaraka）', yogakarakas ? `${asArray(yogakarakas.planetsZh).join('、') || '无'} · ${asString(yogakarakas.explanation) ?? ''}` : undefined],
                ['功能吉星', functional ? VARA_SIGN_MAP(functional.functionalBenefics) : undefined],
                ['功能凶星', functional ? VARA_SIGN_MAP(functional.functionalMalefics) : undefined],
                ['滞碍宫 / 死劫宫主', functional ? `Badhaka 第${asNumber(functional.badhakaHouse) ?? '?'}宫主(${VARA_SIGN_MAP([functional.badhakaLord])}) · Maraka(${VARA_SIGN_MAP(functional.marakaLords)})` : undefined],
                ['同宫重曜（Vargottama）', vargottamaList.length ? vargottamaList.map((m) => `${asString(m.zhName) ?? ''}(${asString(m.signZh) ?? ''})`).join('、') : '无'],
                ['滋养九分度（Pushkara）', pushkaraList.length ? pushkaraList.map((m) => `${asString(m.zhName) ?? ''}(D9 ${asString(m.d9SignZh) ?? ''})`).join('、') : '无'],
              ]} />
              {charakarakas7.length > 0 && (
                <DetailList
                  items={[
                    ...charakarakas7.map((c) => ({
                      title: `${asString(c.roleZh) ?? asString(c.role) ?? ''} · ${asString(c.zhName) ?? ''}`,
                      description: `D1 ${asString(c.signZh) ?? ''} ${formatZodiacDegree(asNumber(c.signDeg) ?? 0, 2)}°（第${asNumber(c.houseD1) ?? '?'}宫） · D9 ${asString(c.d9SignZh) ?? ''}（第${asNumber(c.d9House) ?? '?'}宫）`,
                    })),
                    ...(charakarakas8.length
                      ? [{
                        title: '八星法对照（含罗睺，增 PiK）',
                        description: charakarakas8.map((c) => `${asString(c.role) ?? ''}:${asString(c.zhName) ?? ''}`).join('、'),
                      }]
                      : []),
                  ]}
                />
              )}
            </>
          )}
        />
      )}
      {kpRows.length > 0 && (
        <BoardModalTrigger
          label="KP 星主/次主星"
          title="Krishnamurti Paddhati（KP）星宿主星与细分主"
          badge={`${kpRows.length} 项`}
          renderContent={() => (
            <AstroTable
              rows={kpRows}
              rowKey={(r) => String(r.key)}
              columns={[
                ['星体 / 宫头', (r) => asString(r.name) ?? ''],
                ['星座与宿位', (r) => `${asString(r.signZh) ?? ''} ${formatZodiacDegree(asNumber(r.signDeg) ?? 0, 2)}° · ${asString(r.nakshatraZh) ?? ''}`],
                ['星座主 / 星宿主', (r) => `${asString(r.signLordZh) ?? ''} / ${asString(r.starLordZh) ?? ''}`],
                ['次主星（Sub-lord）', (r) => <BadgeList tags={[{ text: asString(r.subLordZh) ?? '', className: 'wb-badge-accent' }]} />],
                ['细分主（Sub-sub-lord）', (r) => asString(r.subSubLordZh) ?? '—'],
              ]}
            />
          )}
        />
      )}
      {vargaKeys.length > 3 && (
        <BoardModalTrigger
          label={`十六分盘全览（${vargaKeys.length}盘）`}
          title="印占十六分盘（D1–D60）宫位分布"
          renderContent={() => (
            <DetailList
              items={vargaKeys.map((divKey) => {
                const vChart = asRecord(vargas?.[divKey]);
                const vLagna = asRecord(vChart?.lagna);
                const vGrahas = asRecord(vChart?.grahas);
                const grahaSummary = vGrahas
                  ? Object.entries(vGrahas)
                    .map(([gKey, gVal]) => {
                      const row = asRecord(gVal);
                      return `${GRAHA_NAMES[gKey as GrahaKey]?.zh ?? gKey}:${asString(row?.signZh) ?? ''}(${asNumber(row?.house) ?? '?'}宫)`;
                    })
                    .join('、')
                  : '';
                return {
                  title: `${SUPPORTED_VARGA_LABELS[divKey] ?? divKey.toUpperCase()}（上升 ${asString(vLagna?.signZh) ?? ''}）`,
                  description: grahaSummary,
                };
              })}
            />
          )}
        />
      )}
    </>
  );
}
