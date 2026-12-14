import { useBoardDensity } from '../shared/board-density';
import { BoardDensityToggle } from '../shared/board-density';
import { BoardBadge as Badge, BoardHeader, BoardMetaGrid, BoardMiniCardGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger, TermChipsBar } from '../shared/BoardPrimitives';
import { DetailList, DetailSections } from '../shared/BoardLayout';
import type { SingleMethodData } from './TraditionalBoardShell';
import { asArray, asNumber, asRecord, asString, joinText, strings } from '../shared/types';

type WuyunData = SingleMethodData<'wuyun-liuqi'>;

export function WuyunChart({ data }: { data: WuyunData }) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const chart = (data?.chart ?? data) as WuyunData['chart'];
  const annual = chart?.annualMovement;
  const sky = chart?.sitian;
  const earth = chart?.zaiquan;
  if (!annual && !sky && !earth) return null;
  const rawInput = asRecord((chart as unknown as Record<string, unknown>)?.input);
  const year = asNumber(data?.input?.year ?? rawInput?.year);
  const yearGanZhi = asString(data?.input?.yearGanZhi ?? rawInput?.yearGanZhi);
  const relation = chart?.annualRelation;
  const classification = chart?.annualClassification;
  const conformities = chart?.annualConformities;
  const names = strings(conformities?.names);
  const facts = (Array.isArray(conformities?.facts) ? conformities.facts : []).filter((item) => item?.matched === true);
  const path = chart?.pathomechanism;
  const source = asString(path?.classicalReference?.source);
  const depressionRevenge = asRecord((data as unknown as Record<string, unknown>)?.depressionRevenge);
  const shengFu = asRecord(depressionRevenge?.shengFu);
  const depression = asRecord(depressionRevenge?.depression);
  const depressionRule = asRecord(depression?.rule);
  const depTriggers = strings(depression?.depressionTriggers);
  const dateStatus = asString(chart?.calendarDateStatus);
  const divergentSteps = asArray(chart?.guestMovementDivergentSteps).filter((n): n is number => typeof n === 'number');
  const movementSteps = Array.isArray(chart?.movementSteps) ? chart.movementSteps : [];
  const qiSteps = Array.isArray(chart?.qiSteps) ? chart.qiSteps : [];
  const activeMovements = simple
    ? (movementSteps.filter((step) => Boolean(asString(step?.guestRole))).length
      ? movementSteps.filter((step) => Boolean(asString(step?.guestRole)))
      : movementSteps.slice(0, 2))
    : movementSteps;
  const activeQi = simple
    ? (qiSteps.filter((step) => Boolean(asString(step?.guestRole))).length
      ? qiSteps.filter((step) => Boolean(asString(step?.guestRole)))
      : qiSteps.slice(0, 2))
    : qiSteps;

  const shengFuSummary = asString(shengFu?.summary);
  const depTitle = depression ? `${asString(depression.targetElement) ?? ''}郁（${asString(depressionRule?.method) ?? ''}）` : '';

  return <>
    <BoardHeader title="五运六气岁运与主客步数盘" subtitle={joinText([year === undefined ? undefined : `${year}年`, yearGanZhi, dateStatus])}
      action={<BoardDensityToggle />}
      badges={[
        { text: annual ? `岁运：${joinText([annual.name, annual.strength], '')}（${asString(annual.toneName) ?? ''}）` : '', tone: 'accent' },
        { text: sky ? `司天：${asString(sky.name) ?? ''}` : '', tone: 'good' },
        { text: earth ? `在泉：${asString(earth.name) ?? ''}` : '' },
        ...names.map((text) => ({ text, tone: 'warn' as const })),
        ...(divergentSteps.length ? [{ text: `重角羽异步：第${divergentSteps.join('/')}运`, tone: 'neutral' as const }] : []),
      ]} />
    <BoardMetaGrid items={[
      ['岁运（大运）', joinText([annual?.name, annual?.strength, annual?.toneName, annual?.basis])],
      ['司天 / 在泉', `${asString(sky?.name) ?? '—'}司天 · ${asString(earth?.name) ?? '—'}在泉`],
      ...(!simple ? [
        ['气运相临关系', joinText([relation?.kind, relation?.basis])] as const,
        ['正对化与南北政', joinText([classification?.sitianTransformation, classification?.governance])] as const,
      ] : []),
      ['运气同化格局', names.join('、') || '普通岁纪（无同化格）'],
      ...(shengFuSummary ? [['胜复动态', shengFuSummary] as [string, string]] : []),
      ...(depressionRule ? [[
        '五郁治则参考',
        `${depTitle} · ${asString(depressionRule.treatmentPrinciple) ?? ''}${depTriggers.length ? `（触发：${depTriggers.join('、')}）` : ''}`,
      ] as [string, string]] : []),
    ]} />
    {!simple && <TermChipsBar items={['五运六气司天在泉', '五行生克', '旺相休囚死']} category="通论" />}
    {!!activeMovements.length && <BoardSection title={`五运五步主客运（共 ${movementSteps.length} 步）`}>
      <BoardMiniCardGrid items={activeMovements} describe={(step) => {
        const host = step?.hostMovement;
        const guest = step?.guestMovement;
        const kind = asString(step?.hostGuestRelation?.kind);
        const role = asString(step?.guestRole);
        const dates = step?.gregorianStart && step?.gregorianEnd ? joinText([step.gregorianStart, step.gregorianEnd], ' ~ ') : asString(step?.periodRule);
        const name = (item?: typeof host) => joinText([item?.toneName, item?.element], '');
        return {
          title: `${asString(step?.label) ?? '运步'}${role ? `（${role}）` : ''}`,
          tone: role ? 'good' : undefined,
          badge: kind && <Badge tone={kind.includes('克') ? 'warn' : 'good'}>{kind}</Badge>,
          range: `主运：${name(host) || '—'} ｜ 客运：${name(guest) || '—'}`,
          note: dates,
        };
      }} />
    </BoardSection>}
    {!!activeQi.length && <BoardSection title={`六气六步主客气（共 ${qiSteps.length} 步）`}>
      <BoardMiniCardGrid items={activeQi} describe={(step) => {
        const host = step?.hostQi;
        const guest = step?.guestQi;
        const kind = asString(step?.hostGuestRelation?.kind);
        const fireOrder = asString((step?.hostGuestRelation as { fireOrder?: unknown } | undefined)?.fireOrder);
        const role = asString(step?.guestRole);
        const boundary = step?.boundaryTime;
        const dates = boundary
          ? `北京时间 ${boundary.startBeijing} 起，至 ${boundary.endBeijingExclusive} 前`
          : undefined;
        return {
          title: `${asString(step?.label) ?? '气步'}${role ? `（${role}）` : ''}`,
          tone: role ? 'good' : undefined,
          badge: kind && <Badge tone={kind.includes('克') ? 'warn' : 'good'}>{fireOrder ? `${kind}·${fireOrder}` : kind}</Badge>,
          range: `主气：${asString(host?.name) || '—'} ｜ 客气：${asString(guest?.name) || '—'}`,
          note: joinText([strings(step?.solarTerms).join(' · '), dates]),
        };
      }} />
    </BoardSection>}
    {!!(facts.length || path || depressionRule || shengFu) && <BoardModalTrigger label="同化依据、胜复五郁与病机文献" title="五运六气同化依据、胜复五郁与病机治则文献参考"
      badge={facts.length ? `${facts.length}项` : undefined} renderContent={() => <>
        <DetailList items={facts.map((item) => ({ title: joinText(['运气同化', item.name]), tone: 'good', description: asString(item.rule), quote: asString(item.basis) }))} />
        {(shengFuSummary || depressionRule) && (
          <DetailSections groups={[
            ['胜复五郁参断', [
              ...(shengFuSummary ? [{ title: `胜气 / 复气（${asString(shengFu?.victoryElement) ?? ''} → ${asString(shengFu?.revengeElement) ?? ''}）`, description: shengFuSummary }] : []),
              ...(depressionRule ? [{
                title: `${depTitle} · ${asString(depressionRule.treatmentPrinciple) ?? ''}`,
                description: [asString(depressionRule.classicalSymptoms), asString(depressionRule.clinicalGuidance)].filter(Boolean).join('；'),
              }] : []),
            ]],
          ]} />
        )}
        {path && <BoardMetaGrid items={[
          ['病机与治则文献参考', joinText([path.movementRegime, path.pingQiType, path.affectedZangFu, path.summary])],
          ['候象', asString(path.climaticPathology)], ['治则', asString(path.treatmentGuideline)], ['典据', source],
        ]} />}
      </>} />}
  </>;
}
