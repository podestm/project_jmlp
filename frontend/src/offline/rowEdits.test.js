import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimekeeperAPI } from '../config/timekeeperApi.js';
import { resetTimekeeperDb, setOnline, startListEntry } from '../test/helpers.js';
import { addLocalEntry } from './offlineEntries.js';
import { cacheGetResponse } from './startListCache.js';
import { processSyncQueue } from './sync.js';

const RACE = 5;
const LIST = `/api/timekeeper/races/${RACE}/start-list`;
const TEMP_ID = -1700000000000123;
const entryUrl = (id) => `/api/timekeeper/start-list/${id}`;
const serverRows = () => [startListEntry({ id: 1, race_id: RACE, set_color: 'rose' })];
const edit = { start_number: 7, racer_surname: 'Opravený', race_number_display: 'B12' };
const edited = {
  start_number: 7,
  racer_surname: 'Opravený',
  race_number_display: 'B12',
  race_number_actual: 12,
  set_color: 'blue',
};
const answerWith = (data) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, status: 200, json: async () => data })),
  );

beforeEach(async () => {
  await resetTimekeeperDb();
  setOnline(false);
  await cacheGetResponse(LIST, {}, serverRows());
  await cacheGetResponse('/api/timekeeper/race-number-options', {}, [
    { id: 4, display_number: 'B12', actual_number: 12, set_color: 'blue', set_number: 2 },
  ]);
});

afterEach(() => {
  setOnline(true);
  vi.unstubAllGlobals();
});

describe('editing a start list row offline', () => {
  it('survives a reload without signal, including the bib', async () => {
    const result = await TimekeeperAPI.put(entryUrl(1), edit);

    expect((await TimekeeperAPI.get(LIST))[0]).toMatchObject(edited);
    expect(result.localEntry).toMatchObject(edited);
  });

  it('stays visible in a server response that does not know it yet', async () => {
    await TimekeeperAPI.put(entryUrl(1), edit);
    setOnline(true);
    answerWith(serverRows());

    expect((await TimekeeperAPI.get(LIST))[0]).toMatchObject(edited);
  });

  it('does not hide a time saved meanwhile on another device', async () => {
    await TimekeeperAPI.put(entryUrl(1), edit);
    setOnline(true);
    answerWith([{ ...serverRows()[0], time1: 30 }]);

    expect((await TimekeeperAPI.get(LIST))[0]).toMatchObject({ ...edited, time1: 30 });
  });

  it('clears the bib when the number is removed', async () => {
    await TimekeeperAPI.put(entryUrl(1), { race_number_display: null });

    expect((await TimekeeperAPI.get(LIST))[0]).toMatchObject({
      race_number_display: null,
      race_number_actual: null,
    });
  });

  it('stays on an offline addition after the server accepts it', async () => {
    await TimekeeperAPI.post(`${LIST}/entry`, { client_temp_id: TEMP_ID });
    await addLocalEntry(RACE, startListEntry({ id: TEMP_ID, race_id: RACE }));
    await TimekeeperAPI.put(entryUrl(TEMP_ID), edit);
    setOnline(true);

    await processSyncQueue(async (item) => {
      if (item.method === 'POST')
        return { id: 77, entry: startListEntry({ id: 77, race_id: RACE }) };
      throw Object.assign(new Error('API Error: 503'), { status: 503 });
    });
    setOnline(false);

    const row = (await TimekeeperAPI.get(LIST)).find((item) => item.id === 77);
    expect(row).toMatchObject(edited);
  });
});
