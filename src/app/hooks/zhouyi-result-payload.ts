import { schoolIdentifiers } from '../../prompt/schools/preferences';

const zhouyiText = (max: number) => (value: unknown) => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : undefined;
};

const zhouyiInteger = (min: number, max: number) => (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined;

const zhouyiMovingLines = (value: unknown) => {
  if (!Array.isArray(value) || value.length > 6 || new Set(value).size !== value.length) return undefined;
  const valid = zhouyiInteger(1, 6);
  return [...value].every((n) => valid(n) !== undefined) ? [...value] : undefined;
};
type ZhouyiQueryField = (value: unknown) => string | number | number[] | undefined;
const zhouyiQueryFields = {
  hexagram: { id: zhouyiInteger(1, 64), name: zhouyiText(12), line: zhouyiInteger(1, 6), movingLines: zhouyiMovingLines },
  search: { text: zhouyiText(50), offset: zhouyiInteger(0, 64), limit: zhouyiInteger(1, 20) },
  wings: {
    wing: zhouyiText(20), chapter: zhouyiText(20), trigram: zhouyiText(8), text: zhouyiText(50),
    offset: zhouyiInteger(0, 100), limit: zhouyiInteger(1, 50),
  },
};
const zhouyiOutputLanguage = zhouyiText(64);
const zhouyiCurrentTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
// Match the names, symbols, natures and traditional aliases accepted by zhouyiInput.
const zhouyiTrigramAliases = new Set([
  '乾', '☰', '天', '兑', '☱', '泽', '离', '☲', '火', '震', '☳', '雷',
  '巽', '☴', '风', '坎', '☵', '水', '艮', '☶', '山', '坤', '☷', '地',
  '離', '兌', '風', '澤',
]);

function isZhouyiRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Keep result opening synchronous without loading the calculation schemas on the homepage.
export function normalizeZhouyiResultPayload(payload: Record<string, unknown>) {
  if (!isZhouyiRecord(payload)) return undefined;
  const { query: rawQuery, question, currentTime, outputLanguage, prompt, ...extra } = payload;
  if (Object.keys(extra).length || !isZhouyiRecord(rawQuery)) return undefined;
  if (prompt !== undefined) {
    if (!isZhouyiRecord(prompt) || Object.keys(prompt).some(key => key !== 'schools')) return undefined;
    const ids = prompt.schools;
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > schoolIdentifiers.zhouyi.length ||
      new Set(ids).size !== ids.length || ![...ids].every(id => typeof id === 'string' && schoolIdentifiers.zhouyi.includes(id)))) return undefined;
  }
  if (question !== undefined && (typeof question !== 'string' || question.length > 2000)) return undefined;
  if (currentTime !== undefined) {
    if (typeof currentTime !== 'string' || !zhouyiCurrentTime.test(currentTime)) return undefined;
    const date = new Date(`${currentTime.slice(0, 10)}T00:00:00Z`);
    if (date.getUTCDate() !== Number(currentTime.slice(8, 10))) return undefined;
  }
  const language = zhouyiOutputLanguage(outputLanguage);
  if (outputLanguage !== undefined && language === undefined) return undefined;

  const { kind, ...fields } = rawQuery;
  if (kind !== 'hexagram' && kind !== 'search' && kind !== 'wings') return undefined;
  const normalizers: Readonly<Record<string, ZhouyiQueryField>> = zhouyiQueryFields[kind];
  const query: Record<string, unknown> = { kind };
  for (const [key, value] of Object.entries(fields)) {
    if (!Object.hasOwn(normalizers, key)) return undefined;
    const normalized = normalizers[key](value);
    if (value !== undefined && normalized === undefined) return undefined;
    query[key] = normalized;
  }
  if (kind === 'hexagram' && (query.id === undefined) === (query.name === undefined)) return undefined;
  if (query.line !== undefined && query.movingLines !== undefined) return undefined;
  if (kind === 'search' && query.text === undefined) return undefined;
  if (kind === 'wings' && typeof query.trigram === 'string' &&
      !zhouyiTrigramAliases.has(query.trigram.replace(/卦$/u, ''))) return undefined;

  return {
    query,
    ...(prompt !== undefined ? { prompt } : {}),
    ...('question' in payload ? { question } : {}),
    ...('currentTime' in payload ? { currentTime } : {}),
    ...('outputLanguage' in payload ? { outputLanguage: language } : {}),
  };
}

