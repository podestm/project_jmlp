import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTimekeeperSync, TimekeeperAPI } from '../config/timekeeperApi.js';
import { apiError, resetTimekeeperDb, setOnline, startListEntry } from '../test/helpers.js';
import { timekeeperDb } from './db.js';
import {
  addLocalEntry,
  getTempEntryMap,
  rememberMapping,
  remapTempEntry,
} from './offlineEntries.js';
import { cacheGetResponse } from './startListCache.js';
import { processSyncQueue } from './sync.js';
import { enqueueMutation, resolveConflict } from './syncQueue.js';

const RACE = 5;
const LIST = `/api/timekeeper/races/${RACE}/start-list`;
const CREATE = `${LIST}/entry`;
const TEMP_ID = -1700000000000123;
const entryUrl = (id) => `/api/timekeeper/start-list/${id}`;

const serverRows = () => [
  startListEntry({ id: 1, race_id: RACE }),
  startListEntry({ id: 2, race_id: RACE, start_number: 2 }),
];

const listedIds = async () => (await TimekeeperAPI.get(LIST)).map((row) => row.id);
const queueStatuses = async () =>
  (await timekeeperDb.syncQueue.orderBy('id').toArray()).map((row) => row.status);

const addOfflineRacer = async () => {
  await TimekeeperAPI.post(CREATE, { client_temp_id: TEMP_ID, racer_surname: 'Offline' });
  await addLocalEntry(RACE, startListEntry({ id: TEMP_ID, race_id: RACE, start_number: 3 }));
};

/** Přehraje frontu; `answer(item)` vrátí odpověď serveru nebo vyhodí chybu. */
const replay = async (answer = () => ({})) => {
  const sent = [];
  await processSyncQueue(async (item) => {
    sent.push(`${item.method} ${item.endpoint}`);
    return answer(item);
  });
  return sent;
};

const skipBackoff = () =>
  timekeeperDb.syncQueue.where('status').equals('failed').modify({ next_retry_at: null });

const createdAs = (id) => ({ id, entry: startListEntry({ id, race_id: RACE }) });

beforeEach(async () => {
  await resetTimekeeperDb();
  setOnline(false);
  await cacheGetResponse(LIST, {}, serverRows());
});

afterEach(() => {
  setOnline(true);
  vi.unstubAllGlobals();
});

describe('removing a racer offline', () => {
  it('hides the racer at once, also after a reload without signal', async () => {
    await TimekeeperAPI.delete(entryUrl(1));

    expect(await listedIds()).toEqual([2]);
    expect(await timekeeperDb.startList.get(1)).toBeUndefined();
  });

  it('keeps the racer hidden when a fresh server response still contains them', async () => {
    await TimekeeperAPI.delete(entryUrl(1));
    setOnline(true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => serverRows() })),
    );

    expect(await listedIds()).toEqual([2]);
  });

  it('waits behind an earlier time of the same racer', async () => {
    await TimekeeperAPI.put(`${entryUrl(1)}/time`, { time1: 30 });
    await TimekeeperAPI.delete(entryUrl(1));
    setOnline(true);

    const sent = await replay(() => {
      throw apiError(503);
    });

    expect(sent).toEqual([`PUT ${entryUrl(1)}/time`]);
    expect(await queueStatuses()).toEqual(['failed', 'pending']);
  });

  it('counts as done when the racer is already gone from the server', async () => {
    await TimekeeperAPI.delete(entryUrl(1));
    setOnline(true);

    await replay(() => {
      throw apiError(404, 'Záznam na startovní listině nenalezen');
    });

    expect(await queueStatuses()).toEqual(['done']);
    expect(await timekeeperDb.conflicts.count()).toBe(0);
  });

  it('does not trust a 404 that did not come from the start list', async () => {
    await TimekeeperAPI.delete(entryUrl(1));
    setOnline(true);

    await replay(() => {
      throw apiError(404, 'Not Found');
    });

    expect(await queueStatuses()).toEqual(['conflict']);
  });

  it('keeps a parked batch that also holds times of other racers', async () => {
    const batch = await timekeeperDb.syncQueue.add({
      status: 'dead',
      created_at: '2026-01-01T10:00:00.000Z',
      method: 'POST',
      endpoint: `/api/timekeeper/races/${RACE}/times`,
      payload: { entries: [{ entry_id: 1 }, { entry_id: 2, time1: 31 }] },
    });
    await TimekeeperAPI.delete(entryUrl(1));
    setOnline(true);

    await replay();

    expect((await timekeeperDb.syncQueue.get(batch)).status).toBe('dead');
  });
});

describe('removing a racer who was added offline', () => {
  it('never overtakes the failed addition, so the racer does not come back', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    expect(await listedIds()).toEqual([1, 2]);
    setOnline(true);

    const firstPass = await replay(() => {
      throw apiError(503);
    });
    await skipBackoff();
    const secondPass = await replay((item) => (item.method === 'POST' ? createdAs(77) : {}));

    expect(firstPass).toEqual([`POST ${CREATE}`]);
    expect(secondPass).toEqual([`POST ${CREATE}`, `DELETE ${entryUrl(77)}`]);
    expect(await queueStatuses()).toEqual(['done', 'done']);
    expect(await timekeeperDb.startList.get(77)).toBeUndefined();
  });

  it('waits while the addition is still being sent', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    const [create] = await timekeeperDb.syncQueue.orderBy('id').toArray();
    await timekeeperDb.syncQueue.update(create.id, {
      status: 'processing',
      updated_at: new Date().toISOString(),
    });
    setOnline(true);

    expect(await replay()).toEqual([]);
  });

  it('drops both writes without a conflict when the server rejects the addition', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    setOnline(true);

    const sent = await replay(() => {
      throw apiError(400, 'Číslo 12 už má jiný závodník');
    });

    expect(sent).toEqual([`POST ${CREATE}`]);
    expect(await queueStatuses()).toEqual(['dropped', 'dropped']);
    expect(await timekeeperDb.conflicts.where('resolved').equals(0).count()).toBe(0);
  });

  it('keeps the conflict when the addition got a 404, the racer may be on the server', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    setOnline(true);

    await replay(() => {
      throw apiError(404, 'Not Found');
    });

    expect(await queueStatuses()).toEqual(['conflict', 'pending']);
  });

  it('keeps the local time when the addition is sent again after a crash', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });

    await remapTempEntry(TEMP_ID, createdAs(77).entry);
    await remapTempEntry(TEMP_ID, createdAs(77).entry);

    expect((await timekeeperDb.startList.get(77)).time1).toBe(30);
  });

  it('can be removed after the server had already rejected the addition', async () => {
    await addOfflineRacer();
    setOnline(true);
    await replay(() => {
      throw apiError(400, 'Číslo 12 už má jiný závodník');
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await TimekeeperAPI.delete(entryUrl(TEMP_ID));

    await vi.waitFor(async () => expect(await queueStatuses()).toEqual(['dropped', 'dropped']));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await timekeeperDb.startList.get(TEMP_ID)).toBeUndefined();
  });

  it('keeps retrying an addition that ran out of attempts, then removes the racer', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    const [create] = await timekeeperDb.syncQueue.orderBy('id').toArray();
    await timekeeperDb.syncQueue.update(create.id, { status: 'dead', retry_count: 8 });
    setOnline(true);

    expect(await replay()).toEqual([]);
    await skipBackoff();
    const sent = await replay((item) => (item.method === 'POST' ? createdAs(77) : {}));

    expect(sent).toEqual([`POST ${CREATE}`, `DELETE ${entryUrl(77)}`]);
  });

  it('does not delete a row that was on the start list before the addition', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    setOnline(true);

    const sent = await replay(() => ({ ...createdAs(2), merged_existing: true }));

    expect(sent).toEqual([`POST ${CREATE}`]);
    expect(await queueStatuses()).toEqual(['done', 'dropped', 'dropped']);
  });
});

describe('adding a removed racer again', () => {
  const SECOND_TEMP_ID = TEMP_ID - 1;
  const addAgain = () => TimekeeperAPI.post(CREATE, { client_temp_id: SECOND_TEMP_ID });

  it('waits for the removal, even when the removal fails at first', async () => {
    await TimekeeperAPI.delete(entryUrl(1));
    await addAgain();
    await TimekeeperAPI.put(`${entryUrl(SECOND_TEMP_ID)}/time`, { time1: 30 });
    setOnline(true);

    const firstPass = await replay(() => {
      throw apiError(503);
    });
    await skipBackoff();
    const secondPass = await replay((item) => (item.endpoint === CREATE ? createdAs(78) : {}));

    expect(firstPass).toEqual([`DELETE ${entryUrl(1)}`]);
    expect(secondPass).toEqual([
      `DELETE ${entryUrl(1)}`,
      `POST ${CREATE}`,
      `PUT ${entryUrl(78)}/time`,
    ]);
  });

  it('goes behind a queued removal even when the signal is already back', async () => {
    await TimekeeperAPI.delete(entryUrl(1));
    setOnline(true);
    const sent = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, { method }) => {
        sent.push(method);
        return { ok: true, status: 200, json: async () => createdAs(78) };
      }),
    );

    const result = await addAgain();

    expect(result.queued).toBe(true);
    await vi.waitFor(() => expect(sent).toEqual(['DELETE', 'POST']));
  });

  // Přidání X na server dorazilo, ale odpověď se ztratila (502): při dalším
  // pokusu server vrátí původní odpověď, bez příznaku `merged_existing`.
  it('keeps the re-added racer when the first addition had landed behind a 502', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    await addAgain();
    await addLocalEntry(RACE, startListEntry({ id: SECOND_TEMP_ID, race_id: RACE }));
    await TimekeeperAPI.put(`${entryUrl(SECOND_TEMP_ID)}/time`, { time1: 30 });
    setOnline(true);

    const isFirst = (item) => item.payload?.client_temp_id === TEMP_ID;
    const firstPass = await replay((item) => {
      if (isFirst(item)) throw apiError(502);
      return item.endpoint === CREATE ? { ...createdAs(90), merged_existing: true } : {};
    });
    await skipBackoff();
    const secondPass = await replay(() => createdAs(90));

    expect(firstPass).toContain(`PUT ${entryUrl(90)}/time`);
    expect(secondPass).toEqual([`POST ${CREATE}`]);
    expect((await timekeeperDb.startList.get(90)).time1).toBe(30);
  });

  it('keeps a racer who was timed after the server returned them in the list', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    setOnline(true);
    await replay(() => {
      throw apiError(502);
    });
    await cacheGetResponse(LIST, {}, [startListEntry({ id: 90, race_id: RACE, time1: 30 })]);
    await skipBackoff();

    expect(await replay(() => createdAs(90))).toEqual([`POST ${CREATE}`]);
  });

  it('goes to the queue while the removed addition is still being sent', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    const [create] = await timekeeperDb.syncQueue.orderBy('id').toArray();
    await timekeeperDb.syncQueue.update(create.id, {
      status: 'processing',
      updated_at: new Date().toISOString(),
    });
    setOnline(true);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await addAgain();

    expect(result.queued).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an addition the server keeps failing on does not block adding other racers', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    await addAgain();
    setOnline(true);

    const sent = await replay((item) => {
      if (item.payload?.client_temp_id === TEMP_ID) throw apiError(500);
      return createdAs(78);
    });

    expect(sent).toEqual([`POST ${CREATE}`, `POST ${CREATE}`]);
  });

  // Server podle klíče idempotence vrací při opakování původní odpověď.
  const replayedAs = (id) => ({ ...createdAs(id), idempotency_replayed: true });
  const racer = { racer_name: 'Jan', racer_surname: 'Test', racer_year: 2015, racer_sex: 1 };
  const addRacer = async (tempId) => {
    await TimekeeperAPI.post(CREATE, { ...racer, client_temp_id: tempId });
    await addLocalEntry(RACE, startListEntry({ id: tempId, race_id: RACE }));
  };

  it('keeps the re-added racer when both additions landed behind a 504', async () => {
    await addRacer(TEMP_ID);
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    await addRacer(SECOND_TEMP_ID);
    await TimekeeperAPI.put(`${entryUrl(SECOND_TEMP_ID)}/time`, { time1: 30 });
    setOnline(true);

    await replay(() => {
      throw apiError(504);
    });
    await skipBackoff();
    const sent = await replay((item) => (item.endpoint === CREATE ? replayedAs(90) : {}));

    expect(sent).toEqual([`POST ${CREATE}`, `POST ${CREATE}`, `PUT ${entryUrl(90)}/time`]);
    expect((await timekeeperDb.startList.get(90)).time1).toBe(30);
  });

  it('still removes a racer whose reply was lost when nobody added them again', async () => {
    await addRacer(TEMP_ID);
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    await TimekeeperAPI.post(CREATE, {
      ...racer,
      racer_surname: 'Jiný',
      client_temp_id: SECOND_TEMP_ID,
    });
    setOnline(true);
    await replay(() => {
      throw apiError(504);
    });
    await skipBackoff();

    const sent = await replay((item) =>
      item.payload?.client_temp_id === TEMP_ID ? replayedAs(90) : createdAs(91),
    );

    expect(sent).toContain(`DELETE ${entryUrl(90)}`);
  });

  it('a correction by removing and adding again creates a new row', async () => {
    await addRacer(TEMP_ID);
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    await addRacer(SECOND_TEMP_ID);
    setOnline(true);

    const sent = await replay((item) =>
      createdAs(item.payload?.client_temp_id === TEMP_ID ? 90 : 91),
    );

    expect(sent).toEqual([`POST ${CREATE}`, `DELETE ${entryUrl(90)}`, `POST ${CREATE}`]);
  });

  it('goes to the queue while the removed addition waits for a retry', async () => {
    await addRacer(TEMP_ID);
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    setOnline(true);
    await replay(() => {
      throw apiError(500);
    });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => createdAs(78),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await addAgain();

    expect(result.queued).toBe(true);
    // Trvale odmítané přidání nové nezastaví, jen ho pošle přes frontu.
    await vi.waitFor(async () => expect((await queueStatuses()).at(-1)).toBe('done'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a corrected re-addition replaces the first row even when its reply was lost', async () => {
    await addRacer(TEMP_ID);
    setOnline(true);
    await replay(() => {
      throw apiError(504);
    });
    await skipBackoff();
    setOnline(false);
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    await addRacer(SECOND_TEMP_ID);
    setOnline(true);

    const sent = await replay((item) =>
      item.payload?.client_temp_id === TEMP_ID ? replayedAs(90) : createdAs(91),
    );

    expect(sent).toEqual([`POST ${CREATE}`, `DELETE ${entryUrl(90)}`, `POST ${CREATE}`]);
  });

  it('marks an addition that was sent directly but got no reply', async () => {
    setOnline(true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 504, statusText: '', json: async () => ({}) })),
    );

    await addAgain();

    expect((await timekeeperDb.syncQueue.toCollection().first()).sent_at).toBeTruthy();
  });

  it('leaves the choice to the operator when both duplicate rows were timed', async () => {
    await addRacer(TEMP_ID);
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });
    await timekeeperDb.startList.put(startListEntry({ id: 90, race_id: RACE, time1: 31 }));
    setOnline(true);

    await replay((item) => {
      if (item.endpoint === CREATE) return replayedAs(90);
      // Jako backend: cizí revize a jiná hodnota je konflikt, bez revize by přepsal.
      if (item.payload.base_revision) throw apiError(409, { code: 'stale_revision', entry_id: 90 });
      return {};
    });

    expect(await queueStatuses()).toEqual(['done', 'conflict']);
    expect((await timekeeperDb.conflicts.toCollection().first()).payload.time1).toBe(30);
    expect((await timekeeperDb.startList.get(90)).time1).toBe(31);
  });

  it('keeps the queued time of the server row when the addition merges into it', async () => {
    await addRacer(TEMP_ID);
    await timekeeperDb.startList.put(startListEntry({ id: 90, race_id: RACE }));
    await TimekeeperAPI.put(`${entryUrl(90)}/time`, { time1: 31 });
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });
    setOnline(true);

    await replay((item) => {
      if (item.endpoint === CREATE) return { ...createdAs(90), merged_existing: true };
      if (item.payload.base_revision) throw apiError(409, { code: 'stale_revision', entry_id: 90 });
      return { revision: 'r2' };
    });

    expect(await queueStatuses()).toEqual(['done', 'done', 'conflict']);
    expect((await timekeeperDb.startList.get(90)).time1).toBe(31);
    // Nové kolo na témže řádku čekající rozhodnutí nezruší.
    setOnline(false);
    await TimekeeperAPI.put(`${entryUrl(90)}/time`, { time1: 31, time2: 45 });
    setOnline(true);
    await replay(() => ({ revision: 'r3' }));
    expect(await queueStatuses()).toEqual(['done', 'done', 'conflict', 'done']);
  });

  it('parks the temporary time even when a newer one of the server row is a conflict', async () => {
    await addRacer(TEMP_ID);
    await timekeeperDb.startList.put(startListEntry({ id: 90, race_id: RACE, time1: 33 }));
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });
    await TimekeeperAPI.put(`${entryUrl(90)}/time`, { time1: 31 });
    const parked = await timekeeperDb.syncQueue.orderBy('id').last();
    await timekeeperDb.syncQueue.update(parked.id, { status: 'conflict' });

    await remapTempEntry(TEMP_ID, createdAs(90).entry);

    const time = await timekeeperDb.syncQueue.get(parked.id - 1);
    expect(time.payload.base_revision).toBeTruthy();
  });

  it('does not overwrite a time another device saved before the addition was resent', async () => {
    await addRacer(TEMP_ID);
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });
    const sentTimes = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, { method, body }) => {
        if (method === 'PUT') sentTimes.push(JSON.parse(body));
        const current = startListEntry({ id: 90, race_id: RACE, time1: 31 });
        return {
          ok: true,
          status: 200,
          json: async () => (method === 'GET' ? current : replayedAs(90)),
        };
      }),
    );
    setOnline(true);

    const stop = startTimekeeperSync();
    await vi.waitFor(() => expect(sentTimes).toHaveLength(1));
    stop();

    expect(sentTimes[0]).toMatchObject({ time1: 30, base_revision: expect.any(String) });
  });

  it('forcing the newest parked time settles the racer, also on the device', async () => {
    await addRacer(TEMP_ID);
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30, time2: null });
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30, time2: 45 });
    await timekeeperDb.startList.put(startListEntry({ id: 90, race_id: RACE, time1: 31 }));
    setOnline(true);
    const answer = (item) => {
      if (item.endpoint === CREATE) return { ...createdAs(90), merged_existing: true };
      if (!item.payload.force_apply) throw apiError(409, { entry_id: 90 });
      return { revision: 'r2' };
    };
    await replay(answer);
    await replay(answer);
    expect(await queueStatuses()).toEqual(['done', 'conflict', 'conflict']);

    const newest = await timekeeperDb.conflicts.orderBy('id').last();
    await resolveConflict(newest.id, 'force');
    await replay(answer);

    expect(await queueStatuses()).toEqual(['done', 'superseded', 'done']);
    expect(await timekeeperDb.startList.get(90)).toMatchObject({ time1: 30, time2: 45 });
  });

  it('a cleared server row stays empty while the temporary time waits', async () => {
    await addRacer(TEMP_ID);
    await timekeeperDb.startList.put(startListEntry({ id: 90, race_id: RACE, time1: 33 }));
    await TimekeeperAPI.put(`${entryUrl(90)}/time`, { time1: null });
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });

    await remapTempEntry(TEMP_ID, startListEntry({ id: 90, race_id: RACE, time1: 33 }));

    expect((await timekeeperDb.startList.get(90)).time1).toBeNull();
  });

  it('restores a time typed over a parked one against the server value', async () => {
    const draftsKey = `timing_drafts_${RACE}`;
    await addRacer(TEMP_ID);
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });
    await timekeeperDb.settings.put({
      key: draftsKey,
      value: { [TEMP_ID]: { time1: '32', base: { time1: 30 } } },
    });

    await remapTempEntry(TEMP_ID, startListEntry({ id: 90, race_id: RACE, time1: 31 }));

    const drafts = (await timekeeperDb.settings.get(draftsKey)).value;
    expect(drafts[90]).toMatchObject({ time1: '32', base: { time1: 31 } });
  });

  it('keeps the order when a newer time of the server row is still queued', async () => {
    await addRacer(TEMP_ID);
    await timekeeperDb.startList.put(startListEntry({ id: 90, race_id: RACE }));
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });
    await TimekeeperAPI.put(`${entryUrl(90)}/time`, { time1: 31, base_revision: 'old' });
    setOnline(true);

    const revisions = [];
    await replay((item) => {
      if (item.endpoint === CREATE) return replayedAs(90);
      revisions.push([item.payload.time1, item.payload.base_revision]);
      return {};
    });

    expect(revisions).toEqual([
      [30, undefined],
      [31, 'old'],
    ]);
  });

  it('a removal made after the remap survives a replayed merged addition', async () => {
    await addRacer(TEMP_ID);
    await remapTempEntry(TEMP_ID, createdAs(90).entry);
    await TimekeeperAPI.delete(entryUrl(90));
    setOnline(true);

    const sent = await replay(() => ({ ...replayedAs(90), merged_existing: true }));

    expect(sent).toEqual([`POST ${CREATE}`, `DELETE ${entryUrl(90)}`]);
  });

  it('remembers both server ids saved at the same time', async () => {
    await Promise.all([rememberMapping(TEMP_ID, 90), rememberMapping(SECOND_TEMP_ID, 91)]);

    expect(await getTempEntryMap()).toEqual({ [TEMP_ID]: 90, [SECOND_TEMP_ID]: 91 });
  });

  it('keeps the time when the server row shown as a duplicate is removed', async () => {
    await addRacer(TEMP_ID);
    await cacheGetResponse(LIST, {}, [startListEntry({ id: 90, race_id: RACE })]);
    await TimekeeperAPI.put(`${entryUrl(TEMP_ID)}/time`, { time1: 30 });
    await TimekeeperAPI.delete(entryUrl(90));
    setOnline(true);

    const sent = await replay((item) => (item.endpoint === CREATE ? replayedAs(90) : {}));

    expect(sent).toEqual([`POST ${CREATE}`, `PUT ${entryUrl(90)}/time`]);
    expect((await timekeeperDb.startList.get(90)).time1).toBe(30);
  });

  it('keeps a time already known for the server row when the reply is an old one', async () => {
    await addRacer(TEMP_ID);
    await timekeeperDb.startList.put(startListEntry({ id: 90, race_id: RACE, time1: 30 }));
    setOnline(true);

    await replay(() => replayedAs(90));

    expect((await timekeeperDb.startList.get(90)).time1).toBe(30);
  });

  it('a parked removal cannot delete a racer who was added again', async () => {
    await TimekeeperAPI.delete(entryUrl(1));
    await timekeeperDb.syncQueue.toCollection().modify({ status: 'dead' });
    await addRacer(TEMP_ID);
    setOnline(true);

    await replay(() => ({ ...createdAs(1), merged_existing: true }));

    expect(await queueStatuses()).toEqual(['dropped', 'done']);
  });

  it('a write queued under an old temporary id goes to the server id', async () => {
    await remapTempEntry(TEMP_ID, createdAs(77).entry);

    const item = await enqueueMutation('PUT', `${entryUrl(TEMP_ID)}/time`, { time1: 30 });

    expect(item.endpoint).toBe(`${entryUrl(77)}/time`);
  });

  it('removing one of two duplicate additions keeps the racer and the time', async () => {
    await addOfflineRacer();
    await addAgain();
    await TimekeeperAPI.put(`${entryUrl(SECOND_TEMP_ID)}/time`, { time1: 30 });
    await TimekeeperAPI.delete(entryUrl(TEMP_ID));
    setOnline(true);

    const sent = await replay((item) => {
      if (item.endpoint !== CREATE) return {};
      const isSecond = item.payload.client_temp_id === SECOND_TEMP_ID;
      return { ...createdAs(77), merged_existing: isSecond };
    });

    expect(sent).toEqual([`POST ${CREATE}`, `POST ${CREATE}`, `PUT ${entryUrl(77)}/time`]);
  });
});

describe('two tabs replaying the same queue', () => {
  it('holds a newer time while another tab is still sending the older one', async () => {
    await TimekeeperAPI.put(`${entryUrl(2)}/time`, { time1: 10 });
    await TimekeeperAPI.put(`${entryUrl(1)}/time`, { time1: 30 });
    await TimekeeperAPI.put(`${entryUrl(1)}/time`, { time1: 31 });
    const older = (await timekeeperDb.syncQueue.orderBy('id').toArray())[1];
    setOnline(true);

    const sent = await replay(async () => {
      await timekeeperDb.syncQueue.update(older.id, {
        status: 'processing',
        updated_at: new Date().toISOString(),
      });
      return {};
    });

    expect(sent).toEqual([`PUT ${entryUrl(2)}/time`]);
  });
});

describe('saving all times while an offline addition is unresolved', () => {
  const TIMES = `/api/timekeeper/races/${RACE}/times`;
  const rejectAddition = (item) => {
    if (item.method === 'POST' && item.endpoint === CREATE) throw apiError(400, 'Číslo obsazené');
    return {};
  };
  const mixedEntries = [
    { entry_id: TEMP_ID, time1: 30 },
    { entry_id: 2, time1: 31 },
  ];

  it('sends times of the other racers without waiting for the addition', async () => {
    await addOfflineRacer();
    await TimekeeperAPI.post(TIMES, { entries: mixedEntries });
    setOnline(true);

    const sentEntries = [];
    await replay((item) => {
      if (item.payload?.entries) sentEntries.push(...item.payload.entries);
      return rejectAddition(item);
    });

    expect(sentEntries).toEqual([{ entry_id: 2, time1: 31 }]);
    expect((await timekeeperDb.startList.get(TEMP_ID)).time1).toBe(30);
  });

  it('says that the time of the offline racer is still waiting', async () => {
    await addOfflineRacer();
    setOnline(true);
    await replay(rejectAddition);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ message: 'Uloženo 1 časů', revisions: { 2: 'r2' } }),
      })),
    );

    const result = await TimekeeperAPI.post(TIMES, { entries: mixedEntries });

    expect(result.revisions).toEqual({ 2: 'r2' });
    expect(result.message).toBe('Uloženo 1 časů, 1 čeká na odeslání přidaného závodníka');
  });

  // Dávka uložená ve frontě starší verzí aplikace ještě rozdělená není.
  it.each(['retry', 'drop'])(
    'a newer time never ends up overwritten by a held batch after %s',
    async (action) => {
      await addOfflineRacer();
      await timekeeperDb.syncQueue.add({
        op_id: 'old-batch',
        status: 'pending',
        retry_count: 0,
        created_at: new Date().toISOString(),
        method: 'POST',
        endpoint: TIMES,
        payload: { entries: mixedEntries },
      });
      setOnline(true);
      await replay(rejectAddition);
      setOnline(false);
      await TimekeeperAPI.put(`${entryUrl(2)}/time`, { time1: 32 });
      setOnline(true);
      await replay(rejectAddition);
      const [conflict] = await timekeeperDb.conflicts.toArray();

      await resolveConflict(conflict.id, action);
      const timesOfOther = [];
      await replay((item) => {
        const entry = item.payload?.entries?.find(({ entry_id: id }) => id === 2);
        if (entry) timesOfOther.push(entry.time1);
        if (item.endpoint === `${entryUrl(2)}/time`) timesOfOther.push(item.payload.time1);
        return item.endpoint === CREATE ? createdAs(77) : {};
      });

      expect(timesOfOther).toEqual([31, 32]);
    },
  );
});
