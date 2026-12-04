import * as React from 'react';
import '../../../styles/divination-studio.css';
import type { DivinationFormMethod } from '../../../web/workspace/chart-tabs';
import type { AlmanacParticipantDraft } from './divination-shared';
import type { DivinationFormOptions } from './useDivinationFormFields';
import { DivinationStudioFallback } from './DivinationMethodRenderer';

export interface AlmanacPreset {
  topic: 'move' | 'renovation'; participants?: AlmanacParticipantDraft[]; nonce: number;
}

export interface DivinationFormPanelProps {
  method: DivinationFormMethod; initialPayload?: Record<string, unknown>;
  almanacPreset?: AlmanacPreset | null; tarotMajorOnly?: boolean;
  onChange?: (payload: Record<string, unknown>) => void;
  onSubmit?: (payload: Record<string, unknown>) => void;
  onOpenConnect?: () => void;
  showSubmitButton?: boolean;
}

function formFrom<Key extends string, Props extends DivinationFormOptions>(
  key: Key, load: () => Promise<Record<NoInfer<Key>, React.ComponentType<Props>>>,
) {
  return React.lazy(async () => ({ default: (await load())[key] }));
}

const hexagram = () => import('./HexagramDivinationForm');
const folk = () => import('./FolkDivinationForms');
const sanshi = () => import('./SanShiDivinationForms');
const calendar = () => import('./CalendarDivinationForms');
const cards = () => import('./CardDivinationForms');
const sanshan = () => import('./SanshanDivinationForms');
const almanac = () => import('./AlmanacDivinationForm');
const other = () => import('./OtherDivinationForms');

const forms = {
  'liuyao': formFrom('HexagramDivinationForm', hexagram),
  'meihua': formFrom('MeihuaDivinationForm', folk),
  'xiaoliuren': formFrom('XiaoliurenDivinationForm', folk),
  'jinkoujue': formFrom('JinkoujueDivinationForm', folk),
  'qimen': formFrom('QimenDivinationForm', sanshi),
  'liuren': formFrom('LiurenDivinationForm', sanshi),
  'taiyi': formFrom('TaiyiDivinationForm', sanshi),
  'huangji-jingshi': formFrom('HuangjiDivinationForm', calendar),
  'horary': formFrom('HoraryDivinationForm', calendar),
  'wuyun-liuqi': formFrom('WuyunDivinationForm', calendar),
  'tarot': formFrom('TarotDivinationForm', cards),
  'lenormand': formFrom('LenormandDivinationForm', cards),
  'runes': formFrom('RunesDivinationForm', cards),
  'ziwei-cards': formFrom('ZiweiCardsDivinationForm', cards),
  'yapai': formFrom('YapaiDivinationForm', cards),
  'zhuge': formFrom('ZhugeDivinationForm', folk),
  'ssgw': formFrom('SsgwDivinationForm', sanshan),
  'sanshan-shengbei': formFrom('ShengbeiDivinationForm', sanshan),
  'almanac': formFrom('AlmanacDivinationForm', almanac),
  'random-divination': formFrom('RandomDivinationForm', other),
};

const HouseForm = React.lazy(async () => ({ default: (await other()).ResidentialDivinationForm }));

export function DivinationFormPanel({ method, ...options }: DivinationFormPanelProps) {
  const question = typeof options.initialPayload?.question === 'string' ? options.initialPayload.question : undefined;
  const house = method === 'residential' || method === 'bazhai' || method === 'xuankong';
  const Form = house ? null : forms[method];
  return <React.Suspense fallback={<DivinationStudioFallback question={question} />}>
    {Form ? <Form key={method} {...options} /> : house && <HouseForm key={method} method={method} {...options} />}
  </React.Suspense>;
}

export default DivinationFormPanel;
