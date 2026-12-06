import topics from './liuren/template-topics.json';
import type { LiurenTemplateData, LiurenTemplateType } from './liuren-template-types';

function formatGodLocations(data: LiurenTemplateData, god: string) {
  const plate = data.heavenlyPlate.filter((item) => item.god === god).map((item) => `天盘${item.branch}下临地盘${item.under}`);
  const lessons = data.fourLessons.filter((item) => item.god === god).map((item) =>
    `${item.name}${item.upper}临${item.lower}${item.relation ? `（${item.relation}）` : ''}`);
  const transmissions = data.threeTransmissions.filter((item) => item.god === god).map((item) => {
    const conditions = [
      item.seasonState && `月令${item.seasonState}`,
      typeof item.isVoid === 'boolean' && (item.isVoid ? '旬空' : '不逢旬空'),
      item.dayRelation,
    ].filter(Boolean);
    return `${item.stage}${item.branch}${conditions.length ? `（${conditions.join('、')}）` : ''}`;
  });
  const locations = (items: string[]) => items.length ? items.join('、') : '未见';
  return `${god}：天地盘${locations(plate)}；四课命中${locations(lessons)}；三传命中${locations(transmissions)}`;
}

export function buildLiurenTemplateText(template: LiurenTemplateType, data: LiurenTemplateData) {
  const { label, main, check, gods } = Object.hasOwn(topics, template) ? topics[template] : topics.general;
  const locations = gods.map((god) => formatGodLocations(data, god)).join('；');
  return `${label}；${main}；${check}；事项类神盘面定位：${locations}；初传保持发用结构，事项类神按上述盘面定位与三传条件合看`;
}
