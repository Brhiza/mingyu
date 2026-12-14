import copy from './qizheng-interpretation.json';

/** 黄经 0° 起戌宫，依黄道递增排列。与按命宫起排的人事十二宫分开。 */
export const QIZHENG_SIGN_BRANCHES = Object.freeze([...copy.signOrder]);
