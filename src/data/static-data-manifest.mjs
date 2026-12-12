const sources = /** @type {const} */ ([
  ['yilin', 'src/data/yilin.json'],
  ['zhuge-signs', 'src/systems/zhuge-signs.json'],
  ['zhuge-strokes', 'src/systems/zhuge-strokes.json'],
  ['zhuge-coins', 'src/systems/kongming-data.json'],
  ['ssgw-data', 'src/systems/ssgw-data.json'],
  ['bazi-climate-rules', 'src/systems/bazi/climate-rules.json'],
  ['bazi-climate-details', 'src/systems/bazi/climate-details.json'],
  ['zhouyi-texts', 'src/data/zhouyi/texts.json'],
  ['zhouyi-wings', 'src/data/zhouyi/wings.json'],
]);

export const staticDataDirectory = 'static-data';
export const staticDataVersionFile = 'src/data/static-data-version.json';

export const staticDataSpecs = sources.map(([name, relativePath]) => ({
  name, relativePath, fileName: `${name}.json`,
}));

/** @param {typeof staticDataSpecs[number]['name']} name @param {string} version */
export function staticDatasetPath(name, version) {
  return `${staticDataDirectory}/${version}/${name}.json`;
}
