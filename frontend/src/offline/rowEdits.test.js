import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimekeeperAPI } from '../config/timekeeperApi.js';
import { resetTimekeeperDb, setOnline, startListEntry } from '../test/helpers.js';
import { timekeeperDb } from './db.js';
import { ROW_EDIT_SETTLED_EVENT, updateStartListEntry } from './localEdits.js';
import { addLocalEntry } from './offlineEntries.js';
import { cacheGetResponse } from './startListCache.js';
import { processSyncQueue } from './sync.js';
import { resolveConflict } from './syncQueue.js';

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

  describe('when the server refuses it', () => {
    const refuse = () => {
      throw Object.assign(new Error('API Error: 400'), { status: 400, detail: 'Číslo obsazené' });
    };
    const offlineRow = async () => {
      setOnline(false);
      return (await TimekeeperAPI.get(LIST))[0];
    };

    it('shows the server values again and keeps a time entered meanwhile', async () => {
      await TimekeeperAPI.put(entryUrl(1), edit);
      await TimekeeperAPI.put(`${entryUrl(1)}/time`, { time1: 30 });
      setOnline(true);
      const settled = vi.fn();
      window.addEventListener(ROW_EDIT_SETTLED_EVENT, settled);

      await processSyncQueue(refuse);
      window.removeEventListener(ROW_EDIT_SETTLED_EVENT, settled);

      expect(await offlineRow()).toMatchObject({
        start_number: 1,
        racer_surname: 'Novák',
        set_color: 'rose',
        time1: 30,
      });
      expect(settled.mock.calls[0][0].detail).toMatchObject({
        entryId: 1,
        changes: { racer_surname: 'Novák' },
      });
    });

    it('returns to the server values even after a second refused edit', async () => {
      await TimekeeperAPI.put(entryUrl(1), { racer_surname: 'První' });
      await TimekeeperAPI.put(entryUrl(1), { racer_surname: 'Druhý' });
      setOnline(true);

      await processSyncQueue(refuse);
      expect((await offlineRow()).racer_surname).toBe('Druhý');
      setOnline(true);
      await processSyncQueue(refuse);

      expect((await offlineRow()).racer_surname).toBe('Novák');
    });

    it('also works when the list was loaded while the edit was waiting', async () => {
      await TimekeeperAPI.put(entryUrl(1), edit);
      setOnline(true);
      answerWith([{ ...serverRows()[0], racer_surname: 'Ze serveru' }]);
      await TimekeeperAPI.get(LIST);

      await processSyncQueue(refuse);

      expect((await offlineRow()).racer_surname).toBe('Ze serveru');
    });

    it.each(['conflict', 'dead'])(
      'a %s edit waits for a decision even after a later time is accepted',
      async (status) => {
        await TimekeeperAPI.put(entryUrl(1), edit);
        await timekeeperDb.syncQueue.toCollection().modify({ status });
        await TimekeeperAPI.put(`${entryUrl(1)}/time`, { time1: 30 });
        setOnline(true);

        await processSyncQueue(async () => ({ revision: 'r2' }));

        const items = await timekeeperDb.syncQueue.orderBy('id').toArray();
        expect(items.map((item) => item.status)).toEqual([status, 'done']);
      },
    );

    it('returns the bib as well', async () => {
      const bib = { race_number_display: 'A3', race_number_id: 8, race_number_actual: 3 };
      setOnline(true);
      await cacheGetResponse(LIST, {}, [{ ...serverRows()[0], ...bib }]);
      setOnline(false);
      await TimekeeperAPI.put(entryUrl(1), edit);
      setOnline(true);

      await processSyncQueue(refuse);

      expect(await offlineRow()).toMatchObject(bib);
    });

    it('returns to a newer online edit, not to what was known before it', async () => {
      await timekeeperDb.startList.update(1, { confirmed_row: { racer_surname: 'Zastaralý' } });
      setOnline(true);
      answerWith({ entry: { ...serverRows()[0], racer_surname: 'Online' } });
      await TimekeeperAPI.put(entryUrl(1), { racer_surname: 'Online' });
      setOnline(false);
      await TimekeeperAPI.put(entryUrl(1), edit);
      setOnline(true);

      await processSyncQueue(refuse);

      expect((await offlineRow()).racer_surname).toBe('Online');
    });

    it('shows the edit again once the operator sends it again', async () => {
      await TimekeeperAPI.put(entryUrl(1), edit);
      setOnline(true);
      await processSyncQueue(refuse);
      const [conflict] = await timekeeperDb.conflicts.toArray();

      await resolveConflict(conflict.id, 'retry');

      expect((await offlineRow()).racer_surname).toBe('Opravený');
    });

    it('stays on the server values after the edit is dropped', async () => {
      await TimekeeperAPI.put(entryUrl(1), edit);
      setOnline(true);
      await processSyncQueue(refuse);
      const [conflict] = await timekeeperDb.conflicts.toArray();

      await resolveConflict(conflict.id, 'drop');

      expect((await offlineRow()).racer_surname).toBe('Novák');
    });
  });

  it('takes over the category the server computed', async () => {
    await TimekeeperAPI.put(entryUrl(1), { racer_year: 2012 });
    setOnline(true);

    await processSyncQueue(async () => ({
      entry: { ...serverRows()[0], racer_year: 2012, category_id: 9, category_name: 'Žáci' },
    }));
    setOnline(false);

    expect((await TimekeeperAPI.get(LIST))[0]).toMatchObject({
      racer_year: 2012,
      category_id: 9,
      category_name: 'Žáci',
    });
  });

  it('keeps a time saved while the row is being rewritten', async () => {
    await Promise.all([
      updateStartListEntry(1, (row) => ({ ...row, racer_surname: 'Opravený' })),
      updateStartListEntry(1, (row) => ({ ...row, time1: 30 })),
    ]);

    expect(await timekeeperDb.startList.get(1)).toMatchObject({
      racer_surname: 'Opravený',
      time1: 30,
    });
  });
});
