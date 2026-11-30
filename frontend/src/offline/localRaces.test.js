import { beforeEach, describe, expect, it } from 'vitest';
import { resetTimekeeperDb, startListEntry } from '../test/helpers.js';
import { timekeeperDb } from './db.js';
import { getLocalRaceIds } from './localRaces.js';
import { cacheGetResponse } from './startListCache.js';
import { enqueueMutation } from './syncQueue.js';
import { saveTimingDrafts } from './timingDrafts.js';

beforeEach(resetTimekeeperDb);

describe('getLocalRaceIds', () => {
  it('returns nothing on a notebook without race data', async () => {
    await cacheGetResponse('/api/timekeeper/races', null, [{ id: 7 }]);

    expect(await getLocalRaceIds()).toEqual(new Set());
  });

  it.each([
    ['a start list row', () => timekeeperDb.startList.put(startListEntry({ id: -1, race_id: 7 }))],
    ['a timing draft', () => saveTimingDrafts(7, { 1: { time1: '40.00' } })],
    [
      'a screen cached after selection',
      () => cacheGetResponse('/api/timekeeper/races/7/detail', null, {}),
    ],
    [
      'a queued mutation',
      () => enqueueMutation('POST', '/api/timekeeper/races/7/start-list/entry', {}),
    ],
    [
      'a timing device event',
      () => timekeeperDb.bridgeInbox.add({ race_id: 7, status: 'pending', op_key: 'a' }),
    ],
  ])('keeps a race with %s', async (_, store) => {
    await store();

    expect(await getLocalRaceIds()).toEqual(new Set(['7']));
  });
});
