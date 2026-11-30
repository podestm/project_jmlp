import { timekeeperDb } from './db.js';

const RACE_ENDPOINT = /^\/api\/timekeeper\/races\/(\d+)\//;
const DRAFT_KEY = /^timing_drafts_(\d+)$/;

/**
 * Závody, ke kterým má tento notebook nějaká data: startovku, rozepsané časy,
 * zápisy ve frontě, impulzy časomíry nebo stažené obrazovky (i z importu zálohy).
 *
 * Takový závod musí zůstat ve výběru, i když ho admin odpublikuje. Jinak by se
 * k rozdělané práci nedalo dostat a časy by mohly skončit u jiného závodu.
 *
 * @returns {Promise<Set<string>>} id závodů
 */
export const getLocalRaceIds = async () => {
  const [startListRaceIds, inboxRaceIds, queuedEndpoints, cacheKeys, settingKeys] =
    await Promise.all([
      timekeeperDb.startList.orderBy('race_id').uniqueKeys(),
      timekeeperDb.bridgeInbox.orderBy('race_id').uniqueKeys(),
      timekeeperDb.syncQueue.orderBy('endpoint').uniqueKeys(),
      timekeeperDb.cache.toCollection().primaryKeys(),
      timekeeperDb.settings.toCollection().primaryKeys(),
    ]);

  const matchIds = (keys, pattern) =>
    keys.map((key) => pattern.exec(String(key))?.[1]).filter(Boolean);

  return new Set(
    [
      ...startListRaceIds,
      ...inboxRaceIds,
      ...matchIds([...queuedEndpoints, ...cacheKeys], RACE_ENDPOINT),
      ...matchIds(settingKeys, DRAFT_KEY),
    ].map(String),
  );
};
