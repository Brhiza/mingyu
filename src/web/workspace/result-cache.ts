import { canonicalRecordJson } from '../browser-storage';
import type { PersonalCase } from './case-codec';

/** 使用实际送入引擎的参数，忽略对象字段顺序。 */
export function resultInputKey(method: string, payload: Record<string, unknown>, promptGuidance?: unknown): string {
  return canonicalRecordJson([method, payload, promptGuidance]);
}

export function fnv1aHash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function personalCaseFingerprintFields(person: PersonalCase) {
  return [
    person.name, person.gender, person.calendar, person.isLeapMonth,
    person.year, person.month, person.day, person.birthTimeKind,
    person.timeIndex, person.birthHour, person.birthMinute, person.birthSecond,
    person.useTrueSolarTime, person.birthPlace, person.longitude, person.latitude,
    person.timeZoneId, person.timezone, Boolean(person.applyChinaDst), person.reverseSource, person.timeReverseBirthRange,
  ] as const;
}

export function buildPersonalCaseSignature(person: PersonalCase): string {
  return `${person.id}:${fnv1aHash(JSON.stringify(personalCaseFingerprintFields(person)))}`;
}

export class ResultCache<T> extends Map<string, T> {
  constructor(private readonly capacity = 24) {
    super();
  }

  clone(): ResultCache<T> {
    const next = new ResultCache<T>(this.capacity);
    for (const [key, entry] of this) next.set(key, entry);
    return next;
  }

  override get(key: string): T | undefined {
    const value = super.get(key);
    if (value !== undefined) {
      this.delete(key);
      super.set(key, value);
    }
    return value;
  }

  override set(key: string, value: T): this {
    this.delete(key);
    super.set(key, value);
    if (this.size > this.capacity) this.delete(this.keys().next().value!);
    return this;
  }
}
