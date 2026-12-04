import { z } from 'zod';
import { inputSchemas, methodPromptSchema, type Method } from '../schemas/index';
import { normalizeOutputLanguage } from './output-language';
import { NON_CLASSICS_METHODS } from '../method-registry';
import {
  dualBirthFields, isPlainRecord, mergeDualPersonBirth, normalizationError, normalizeBirthAt, normalizeDatePerson, parseLooseBirth, type BirthShape,
} from './birth-input';

export interface NormalizeToolInputOptions {
  defaultLongitude?: number;
  defaultLatitude?: number;
  defaultTimezone?: number;
  outputLanguage?: string;
}

const genderAliases = {
  male: ['male', 'm', 'man', 'boy', '男', '男性', '乾', '乾造'],
  female: ['female', 'f', 'woman', 'girl', '女', '女性', '坤', '坤造'],
};
const relationshipAliases = {
  general: ['general', '通用', '综合', '通用综合', '不限', '默认'],
  marriage: ['marriage', 'love', 'couple', 'partner', '婚恋', '合婚', '感情', '恋爱', '夫妻', '伴侣', '恋爱合婚'],
  career: ['career', 'business', 'partnership', '合伙', '商业', '创业', '合作', '共事', '事业合伙'],
  workplace: ['workplace', 'work', 'colleague', 'boss', 'manager', '同事', '上下级', '领导', '下属', '上司', '老板', '职场', '上下级/同事'],
  friendship: ['friendship', 'friend', '朋友', '友情', '闺蜜', '知己', '交友', '友人知己'],
  parents: ['parents', 'parent', '父母', '长辈', '父母长辈'],
  children: ['children', 'child', '亲子', '子女', '孩子', '亲子育儿'],
  siblings: ['siblings', 'sibling', '兄弟姐妹', '手足', '同胞', '同胞手足'],
  mentor: ['mentor', 'teacher', 'student', '师生', '导师', '老师', '学生', '师徒', '导学', '师生导学'],
  inlaws: ['inlaws', 'in-laws', '姻亲', '婆媳', '公婆', '岳父母', '岳父', '岳母', '亲家', '姻亲长辈'],
};
function normalizeAlias(value: unknown, aliases: Record<string, string[]>): unknown {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  return Object.entries(aliases).find(([, names]) => names.includes(key))?.[0] ?? value;
}

export function normalizeGenderValue(value: unknown): 'male' | 'female' | unknown {
  return normalizeAlias(value, genderAliases);
}

export function normalizeRelationshipValue(value: unknown): string | unknown {
  return normalizeAlias(value, relationshipAliases);
}

function normalizeIsoTime(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  // "2026-06-15 12:00:00" -> "2026-06-15T12:00:00+08:00"
  const localMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (localMatch) {
    return `${localMatch[1]}T${localMatch[2]}:${localMatch[3] ?? '00'}+08:00`;
  }
  return trimmed;
}

export function normalizeToolOutputLanguage(input: Record<string, unknown>, flag?: string): void {
  const fields = ['outputLanguage', 'lang', 'language'] as const;
  let selected: unknown = flag;
  for (const field of fields) {
    const value = input[field];
    if (value === undefined) continue;
    if (selected !== undefined && (typeof value !== 'string' || !value.trim() ||
        typeof selected !== 'string' || !selected.trim() ||
        normalizeOutputLanguage(value) !== normalizeOutputLanguage(selected))) {
      normalizationError('语言参数冲突：outputLanguage、lang、language 和命令行语言选项必须一致。', field);
    }
    selected = value;
  }
  if (input.outputLanguage === undefined && typeof selected === 'string' && selected.trim()) {
    input.outputLanguage = selected.trim();
  }
  delete input.lang;
  delete input.language;
}

const clockShape = { kind: 'clock' } as const;
const astroSynastryShape = { kind: 'astro', allowLocationName: true, clockMode: 'exact' } as const;
const qizhengShape = { ...astroSynastryShape, allowLocationName: false } as const;
const dualAstroShape = { ...astroSynastryShape, clockMode: 'allow-unknown' } as const;
const birthShapes: Partial<Record<Method, BirthShape>> = {
  bazi: clockShape, ziwei: clockShape, 'bazi-ziwei': clockShape, minglu: clockShape,
  fortune: clockShape, 'chinese-name': clockShape, 'chinese-naming': clockShape,
  'qimen-lifetime': { kind: 'qimen' },
  astrolabe: astroSynastryShape, 'astrolabe-range': astroSynastryShape,
  qizheng: qizhengShape, 'qizheng-range': qizhengShape,
  vedic: dualAstroShape, 'human-design': dualAstroShape,
};

function normalizePair(
  method: Method, next: Record<string, unknown>, options: NormalizeToolInputOptions,
): void {
  for (const key of ['person1', 'person2']) {
    const person = next[key];
    const birthAt = (value: unknown, shape: BirthShape, path = key) =>
      normalizeBirthAt(path, () => parseLooseBirth(value, options, shape));
    const mergeAt = (value: Record<string, unknown>, clockBirth = false) =>
      normalizeBirthAt(key, () => mergeDualPersonBirth(value, clockBirth));
    switch (method) {
      case 'suyao':
      case 'maya': {
        if (!(key in next)) break;
        const normalized = normalizeBirthAt(key, () => normalizeDatePerson(person, options, method));
        if (method === 'maya' && isPlainRecord(normalized)) delete normalized.second;
        next[key] = normalized;
        break;
      }
      case 'bazi-synastry':
      case 'astrolabe-synastry': {
        const bazi = method === 'bazi-synastry';
        const record = isPlainRecord(person) ? person : undefined;
        if (bazi ? !record && typeof person !== 'string' : person === undefined) break;
        const normalized = birthAt(record ? mergeAt(record, bazi) : person, bazi ? clockShape : astroSynastryShape);
        const nestedAstro = record && !bazi && (isPlainRecord(record.birth) || typeof record.birth === 'string');
        if (!isPlainRecord(normalized)) {
          if (!bazi && !nestedAstro) next[key] = normalized;
          break;
        }
        if (bazi || nestedAstro) {
          if (bazi) delete normalized.birth;
          if (record?.name !== undefined) normalized.name = record.name;
          if (record?.gender !== undefined) normalized.gender = normalizeGenderValue(record.gender);
          if (bazi && record?.candidateIndex !== undefined) normalized.candidateIndex = record.candidateIndex;
        } else if ('gender' in normalized) {
          normalized.gender = normalizeGenderValue(normalized.gender);
        }
        next[key] = normalized;
        break;
      }
      case 'ziwei-synastry': {
        if (!isPlainRecord(person)) break;
        const copy = { ...person };
        if ('gender' in copy) copy.gender = normalizeGenderValue(copy.gender);
        if ('birth' in copy) {
          copy.birth = birthAt(mergeAt(copy, true), clockShape, `${key}.birth`);
          for (const field of dualBirthFields) delete copy[field];
        } else if ('year' in copy && 'month' in copy && 'day' in copy) {
          const { name, gender, candidateIndex, rules, ...birth } = copy;
          next[key] = {
            ...(name !== undefined ? { name } : {}),
            ...(gender !== undefined ? { gender: normalizeGenderValue(gender) } : {}),
            ...(candidateIndex !== undefined ? { candidateIndex } : {}),
            ...(rules !== undefined ? { rules } : {}),
            birth: birthAt(mergeAt(birth), clockShape, `${key}.birth`),
          };
          break;
        }
        next[key] = copy;
      }
    }
  }
}

export function normalizeAgentToolInput(
  method: Method, rawInput: unknown, options: NormalizeToolInputOptions = {},
): Record<string, unknown> {
  if (!isPlainRecord(rawInput)) return options.outputLanguage === undefined ? {} : { outputLanguage: options.outputLanguage };
  const next = { ...rawInput };
  if (!Object.hasOwn(next, 'question')) next.question = '请结合盘面核心结构与当前重点给出清晰分析与建议。';
  normalizeToolOutputLanguage(next, options.outputLanguage);
  if ('gender' in next) next.gender = normalizeGenderValue(next.gender);
  if ('relationship' in next) next.relationship = normalizeRelationshipValue(next.relationship);
  if ('referenceTime' in next) next.referenceTime = normalizeIsoTime(next.referenceTime);
  if (typeof next.includeClassics === 'boolean') {
    const flag = next.includeClassics;
    delete next.includeClassics;
    const schema = methodPromptSchema(method)?.unwrap();
    if (!NON_CLASSICS_METHODS.has(method) && schema instanceof z.ZodObject && 'includeClassics' in schema.shape
      && (next.prompt === undefined || isPlainRecord(next.prompt))) {
      const prompt = isPlainRecord(next.prompt) ? { ...next.prompt } : {};
      if (prompt.includeClassics === undefined) prompt.includeClassics = flag;
      next.prompt = prompt;
    }
  }

  const birthShape = birthShapes[method];
  if (birthShape) {
    for (const key of birthShape === dualAstroShape ? ['birth', 'birth2'] : ['birth']) {
      if (key in next) next[key] = normalizeBirthAt(key, () => parseLooseBirth(next[key], options, birthShape));
    }
    if (birthShape === qizhengShape && next.gender && !next.flow) delete next.gender;
  }
  normalizePair(method, next, options);
  if ((method === 'bazhai' || method === 'residential') && isPlainRecord(next.person) && 'gender' in next.person) {
    next.person = { ...next.person, gender: normalizeGenderValue(next.person.gender) };
  }
  const shape = inputSchemas[method].shape;
  for (const field of ['at', 'divinationTime']) {
    if (field in shape && field in next) next[field] = normalizeIsoTime(next[field]);
  }
  return next;
}
