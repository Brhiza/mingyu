import constantsData from './constants-tables.json';
export const WESTERN_SIGNS = constantsData.WESTERN_SIGNS as readonly string[];

export const WESTERN_SIGNS_ZH = constantsData.WESTERN_SIGNS_ZH as readonly string[];

export const CLASSICAL_PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const;
export type ClassicalPlanet = (typeof CLASSICAL_PLANETS)[number];

export const WESTERN_PLANETS = [...CLASSICAL_PLANETS, 'uranus', 'neptune', 'pluto'] as const;
export const WESTERN_PLANET_NAMES_ZH: Record<string, string> = constantsData.WESTERN_PLANET_NAMES_ZH;

export const TRADITIONAL_RULER_BY_SIGN = constantsData.TRADITIONAL_RULER_BY_SIGN as readonly ClassicalPlanet[];

export const CLASSICAL_EXALTATION_BY_SIGN = constantsData.CLASSICAL_EXALTATION_BY_SIGN as readonly (ClassicalPlanet | null)[];

export const WEEKDAY_PLANET_RULERS = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn'] as const;
export const CHALDEAN_PLANET_ORDER = ['saturn', 'jupiter', 'mars', 'sun', 'venus', 'mercury', 'moon'] as const;

export const astroDignityLabels = constantsData.astroDignityLabels;
