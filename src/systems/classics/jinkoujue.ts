import data from './data/jinkoujue.json';
import { createClassicMatcher } from './selectors';
import { dedupeExcerpts, type ClassicExcerpt } from './types';

const classic = createClassicMatcher('jinkoujue');
const movementsByName = Object.entries(data);

export function selectJinkoujueClassics({ movements }: { movements?: string[] } = {}): ClassicExcerpt[] {
  return dedupeExcerpts((movements ?? []).flatMap((name) => !name ? [] : movementsByName
    .filter(([key]) => name.includes(key))
    .map(([, entry]) => classic('movement', { entry, book: entry.book.replace(/[《》]/gu, '') }))));
}
