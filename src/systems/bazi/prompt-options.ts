import { selectedSchools } from '../shared/school-selection';
import tables from './data/prompt-options-tables.json';
/** 主题是解读任务，不预设具体盘面结论。 */
export const baziTopicIds = [
  'general', 'recent', 'career', 'job-change', 'startup-partnership', 'investment-partnership',
  'wealth', 'marriage', 'relationship', 'relationship-push', 'relationship-decision',
  'reconciliation-decision', 'children', 'family', 'home-move', 'settle-relocate', 'social',
  'emotion', 'health', 'parents', 'study', 'study-advance', 'exam-landing', 'growth', 'talent',
] as const;
type Topic = typeof baziTopicIds[number];
export const baziTopics: Record<Topic, { label: string; focus: string; task: string }> = tables.baziTopics;
export const baziSchoolIds = ['ziping', 'mangpai', 'xinpai', 'tiaohou', 'geju'] as const;
type School = typeof baziSchoolIds[number];
export const baziSchools: Record<School, { label: string; task: string }> = tables.baziSchools;

export function baziPromptTask(options: { topic?: Topic; schools?: School[] } | undefined) {
  const topicId = options?.topic;
  const topicLine = topicId
    ? `【主题：${baziTopics[topicId].label}】\n核对重点：${baziTopics[topicId].focus}。${baziTopics[topicId].task}`
    : '';
  const schools = selectedSchools(options?.schools).map((id) => `${baziSchools[id].label}：${baziSchools[id].task}`);
  return [
    topicLine,
    schools.length ? `【解读口径】\n${schools.join('\n')}\n不同口径各自说明依据和差异。` : '',
  ].filter(Boolean).join('\n\n');
}
