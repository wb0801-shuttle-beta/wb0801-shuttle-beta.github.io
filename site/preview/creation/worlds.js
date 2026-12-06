import { createCareerId, createEntityId, ENTITY_COLLECTIONS, GENERATION, SCHEMA_VERSION } from '../../src/core/identity.js';
import { createCareerRandomness } from '../../src/core/random.js';

export const token = value => value.toString(16).padStart(32, '0');
export const previewSeeds = Object.freeze({ futureSeed: token(610), presentationSeed: token(611) });
export const previewWorlds = new Map([
  ['qa-m22-qinglan', { name: '青岚训练世界（合成）', week: 1, historySeed: token(612) }],
  ['qa-m22-xingyu', { name: '星屿训练世界（合成）', week: 54, historySeed: token(613) }],
]);
const careerId = createCareerId(token(620));
export const previewAssociations = [
  ['MYS', '马来西亚'], ['CHN', '中国'], ['SGP', '新加坡'], ['VCT', '圣文森特和格林纳丁斯'],
].map(([code, name], index) => ({ id: createEntityId(careerId, 'association', index + 1), code, name }));

export function previewWorld(worldSnapshotId) {
  const { historySeed, week } = previewWorlds.get(worldSnapshotId);
  const entities = Object.fromEntries([...Object.values(ENTITY_COLLECTIONS), 'pairs', 'accounts'].map(key => [key, []]));
  const nextSerial = Object.fromEntries(Object.keys(ENTITY_COLLECTIONS).map(kind => [kind, 1]));
  entities.associations = structuredClone(previewAssociations);
  nextSerial.association += entities.associations.length;
  return { worldSnapshotId, historySeed, baseline: {
    generation: GENERATION, schemaVersion: SCHEMA_VERSION, careerId, revision: token(621), parentRevision: null,
    rulesetId: 'qa-m22-rules', parametersId: 'qa-m22-world', clock: { absoluteWeek: week, lastEventOrder: 0 },
    rng: createCareerRandomness({ worldSnapshotId, futureSeed: token(622) }, token(623)), entities, nextSerial,
  } };
}
