import { aspectOrbText, dingDuText, qizhengMotionText } from '../../../../systems/qizheng/degree-text';
import { solarContactText } from '../../../../systems/qizheng/solar-state';
import { lunarNodeLabel } from '../../../../systems/shared/sky-rule-labels';
import { useState } from 'react';
import { qizhengStarName } from '../../../../systems/qizheng/tradition';
import { useShenshaSortMode } from '../../../hooks/useWorkspacePreferences';
import { BoardDetailBar, BoardModalTrigger } from '../shared/BoardPrimitives';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardSection, BoardShell } from '../shared/BoardShell';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { BadgeList } from '../shared/BoardLayout';
import { sortShenshaItems } from '../shared/shensha-sort';
import { asNumber, asRecord, asString, formatPersonalBoardTitle, records, strings, type BoardComponentProps } from '../shared/types';
import { AstroTable, CHOICE } from './AstroLayout';
import { readTypedAstroBoardData } from './board-utils';
import { QizhengFortune } from './QizhengFortune';
import { getRoles, QizhengWheel, starPosition, starRole, starSignIndex, type QizhengSelection } from './QizhengWheel';

export function QizhengBoard({ method, data, result, personName, showDensityToggle = true }: BoardComponentProps & {
  showDensityToggle?: boolean;
}) {
  const [density] = useBoardDensity();
  const shenshaSortMode = useShenshaSortMode();
  const simple = density === 'simple';
  const [selection, setSelection] = useState<QizhengSelection>(null);
  const chart = readTypedAstroBoardData<'qizheng'>({ method, data, result });
  const stars = Array.isArray(chart?.stars) ? chart.stars : [];
  const palaces = Array.isArray(chart?.twelvePalaces) ? chart.twelvePalaces : [];
  if (!chart || (!stars.length && !palaces.length)) return null;

  const enNan = chart.enNan;
  const roles = getRoles(enNan);
  const [mingBranch, shenBranch] = [chart.mingGong, chart.shenGong].map((index) =>
    index === undefined ? undefined : asString(palaces.find((p) => p.signIndex === index)?.signBranch));
  const mingZhu = asString(chart.mingZhu);
  const mingDu = chart.mingDu;
  const xiu = asString(mingDu?.xiu);
  const mingDegree = asNumber(mingDu?.xiuDegree)?.toFixed(2);
  const moonPhase = chart.moonPhase;
  const moonName = asString(moonPhase?.eightPhaseName);
  const illumination = chart.illumination;
  const crossings = (Array.isArray(illumination?.sunriseSunset?.crossings) ? illumination.sunriseSunset.crossings : []).map((row) =>
    `${row.direction === '上行' ? '日出' : '日没'} ${asString(row.localDateTime)?.slice(11, 16) ?? ''}`,
  ).join(' · ');
  const shensha = chart.shensha;
  const rawShenshaStars = [...(Array.isArray(shensha?.stars) ? shensha.stars : []), ...(Array.isArray(shensha?.extendedStars) ? shensha.extendedStars : [])];
  const shenshaStars = sortShenshaItems(rawShenshaStars, {
    getLabel: (r) => `${asString(r.name) ?? ''}：${asString(r.value) ?? ''}`,
    getName: (r) => asString(r.name) ?? '',
    mode: shenshaSortMode,
  });
  const flowingPeriod = asRecord(asRecord(chart.flowing)?.period);
  const periodEvents = records(flowingPeriod?.events);
  const aspects = Array.isArray(chart.aspects) ? chart.aspects : [];
  const patterns = (Array.isArray(chart.patterns) ? chart.patterns : []).filter((item) => asString(item?.name));
  const transforms = (Array.isArray(chart.tenStemTransforms?.transforms) ? chart.tenStemTransforms.transforms : []).filter((item) => asString(item?.role) && asString(item?.star));
  const mingShenStars = sortShenshaItems(
    rawShenshaStars.filter((item) => {
      const value = asString(item.value);
      return asString(item.name) && value && ((mingBranch && value.includes(mingBranch)) || (shenBranch && value.includes(shenBranch)));
    }),
    {
      getLabel: (r) => `${asString(r.name) ?? ''}${asString(r.value) ?? ''}`,
      getName: (r) => asString(r.name) ?? '',
      mode: shenshaSortMode,
    },
  );
  const activeStar = selection && 'star' in selection ? selection.star : undefined;
  const activePalace = selection && 'palace' in selection ? selection.palace : undefined;
  const dingDu = chart.dingDuFlanking && (chart.dingDuFlanking.dingDuHits.map(dingDuText).join('；') || '命度及度主3°内无星');
  const basis: Array<[string, string | undefined]> = [
    ...roles.map(({ label, names }): [string, string] => [`${label}星`, [...names].join('、') || '无']),
    ['立命口径', mingDu ? `${asString(mingDu.method) ?? '命度'}：${asString(mingDu.signBranch) ?? ''}宫 ${xiu ?? ''}宿${mingDegree ?? ''}°` : undefined],
    ['顶度核验', simple ? dingDu : undefined],
    ['罗计取法', lunarNodeLabel(chart.input?.options?.nodeModel)],
    ['天文昼夜', illumination ? `${illumination.daylight === true ? '昼生' : '夜生'}${crossings ? ` · ${crossings}` : ''}` : undefined],
    ['月相节律', moonPhase ? [
      moonName,
      asNumber(moonPhase.illuminationFraction) !== undefined ? `照度 ${Math.round(Number(moonPhase.illuminationFraction) * 100)}%` : '',
      asNumber(moonPhase.trueMoonAgeDays) !== undefined ? `朔后真实月龄 ${asNumber(moonPhase.trueMoonAgeDays)?.toFixed(2)}日` : '',
      asNumber(moonPhase.approximateMoonAgeDays) !== undefined ? `相位角近似月龄 ${asNumber(moonPhase.approximateMoonAgeDays)?.toFixed(2)}日` : '',
    ].filter(Boolean).join(' · ') : undefined],
  ];

  return <BoardShell ariaLabel="七政四余星盘" className="qizheng-board-shell">
    <BoardHeader title={formatPersonalBoardTitle('七政四余星盘', personName, '七政四余')} subtitle={asString(enNan?.sectSummary)}
      action={showDensityToggle ? <BoardDensityToggle /> : undefined} badges={[
      { text: asString(enNan?.sect) ?? '' },
      { text: mingZhu ? `命主 ${mingZhu}` : '', tone: 'accent' },
      { text: mingBranch ? `命宫 ${mingBranch}` : '', tone: 'good' },
      { text: shenBranch ? `身宫 ${shenBranch}` : '' },
      { text: xiu ? `命度 ${xiu}宿${asNumber(mingDu?.xiuDegree)?.toFixed(1) ?? ''}°` : '', tone: 'accent' },
      { text: moonName ?? '' },
    ]} />
    <div className="qizheng-main-grid grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
      <QizhengWheel chart={chart} stars={stars} palaces={palaces} roles={roles} selection={selection} onSelect={setSelection} />
      <AstroTable className="qizheng-table" aria-label="星曜落宫与宿度"
        rows={stars.map((star, index) => ({ star, selected: activeStar === index, role: starRole(star, roles) }))}
        rowClassName={({ star, selected }) => selected || starSignIndex(star) === activePalace ? 'bg-ring-soft' : undefined}
        columns={[
          ['星曜', ({ star, selected }, index) => <button type="button" aria-pressed={selected} className={CHOICE}
            onClick={() => setSelection(selected ? null : { star: index })}>
            {asString(star.name) ?? '—'}{star.retrograde === true ? ' ℞' : ''}
          </button>],
          ['宫位', ({ star }) => <>{asString(star.signBranch)} · {asString(star.palace)}</>],
          ['宿度', ({ star }) => starPosition(star)], ['庙旺', ({ star }) => <>
            {asString(star.dignity) ?? '平'}
            {qizhengMotionText(star) && <small className="block">{qizhengMotionText(star)}</small>}
            {solarContactText(star) && <small className="block">{solarContactText(star)}</small>}
          </>],
          ['恩难', ({ role }) => role ? `${role.label}星` : '—'],
        ]} />
    </div>
    {!simple && dingDu && <p className="m-0 text-sm text-content-secondary">顶度核验　{dingDu}</p>}
    <QizhengFortune chart={chart} twelvePalaces={palaces} simple={simple} />
    {!simple && ([
      ['古典格局', patterns.map((r) => ({ text: asString(r.name),
        className: r.category === 'malefic' ? 'wb-badge-warn' : 'wb-badge-good', title: strings(r.evidence).join('；') }))],
      ['十干化曜', transforms.map((r) => ({
        text: `${asString(r.role)}${asString(r.star)} · ${asString(r.signBranch) ?? ''}`,
        className: `wb-badge-${r.harmsMing ? 'warn' : r.protectsMing ? 'good' : 'neutral'}`,
        title: [asString(r.palace), asString(r.palaceStrength), `命主 ${asString(r.relToMingZhu) ?? '—'}`, `度主 ${asString(r.relToDuZhu) ?? '—'}`].filter(Boolean).join(' · '),
      }))],
      ['命身宫神煞', mingShenStars.map((r) => ({ text: `${asString(r.name)}${asString(r.value)}` }))],
    ] as const).map(([label, tags]) => !!tags.length &&
      <BadgeList key={label} role="group" aria-label={label} tags={tags} />)}
    <BoardDetailBar>
      {shenshaStars.length + aspects.length > 0 && (
        <BoardModalTrigger label="神煞与天星相位" title="七政神煞与天星相位明细" badge={`${shenshaStars.length + aspects.length}项`}
          renderContent={() => (
            <>
              {!!shenshaStars.length && <BoardSection title={`星盘神煞（共 ${shenshaStars.length} 项）`}>
                <BadgeList
                  tags={shenshaStars.map((r) => ({ text: `${asString(r.name)}：${asString(r.value)}` }))} />
              </BoardSection>}
              {!!aspects.length && <BoardSection title={`天星相位（共 ${aspects.length} 条）`}>
                <BadgeList tags={aspects.map((item) => {
                  const orb = asNumber(item.orb);
                  const details = [orb === undefined ? '' : `${aspectOrbText(orb, asNumber(item.allowedOrb), 1)}°`, asString(item.closeness)].filter(Boolean).join(' · ');
                  return { className: item.closeness === '紧密' ? 'wb-badge-accent' : undefined,
                    text: `${asString(item.star1)} ${asString(item.type)} ${asString(item.star2)}${details ? `（${details}）` : ''}` };
                })} />
              </BoardSection>}
            </>
          )} />
      )}
      {flowingPeriod && (
        <BoardModalTrigger label="流曜周期事件" title="流曜周期关键天象事件" badge={`${periodEvents.length}条`}
          facts={[[ '扫描范围', asString(flowingPeriod.limitation) ], ...periodEvents.map((e) => [
            asString(e.kind) ?? '事件',
            asString(e.text) ?? `${asString(e.movingStar) ?? ''} ${asString(e.aspectType) ?? ''}`,
          ] as [string, string])]} />
      )}
      <BoardModalTrigger label="昼夜月相与宿度依据" title="七政四余天文昼夜、月相与恩用仇难依据"
        facts={basis} />
      <BoardClassicsTrigger method={method} data={chart} />
    </BoardDetailBar>
  </BoardShell>;
}
