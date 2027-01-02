import rules from './field-rules.json';
import { extractDigest } from './fields';
import type { DigestRecord } from './types';

export const digestXiaoliuren = (rec: DigestRecord): string[] => extractDigest(rec, rules.xiaoliuren);
