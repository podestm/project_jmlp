// Závodníci přidaní do startovky offline (dohláška na kopci bez signálu).
//
// Offline přidaný závodník dostane DOČASNÉ záporné id a hned se objeví ve
// startovce: jde mu zapsat čas, vyřadit ho i upravit - všechno jde do fronty
// s tím dočasným id. Zápis o přidání (POST .../start-list/entry) nese id
// v `client_temp_id` a ve frontě drží klíče entry:<tempId> i excluded:<tempId>
// (entryTargets.mutationKeys), takže se všechno navazující přehraje až po něm.
//
// Až server přidání přijme a vrátí skutečný řádek, remapTempEntry přepíše
// dočasné id na serverové: ve frontě (endpointy i dávky časů), v zaparkovaných
// konfliktech, ve snímku startovky, v nakešovaných odpovědích, v rozepsaných
// časech a v otevřených obrazovkách (ENTRY_REMAPPED_EVENT). Mapa dočasné ->
// serverové id zůstává uložená, aby i zápis, který obrazovka pošle se starým
// id o chvilku později, šel na správný řádek (resolveTempIds).
import { timekeeperDb } from './db.js';
import { withQueuedRowEdits } from './rowEdits.js';

export const TEMP_ENTRY_MAP_KEY = 'temp_entry_map';
export const ENTRY_REMAPPED_EVENT = 'timekeeper-entry-remapped';
export const LOCAL_ENTRY_ADDED_EVENT = 'timekeeper-local-entry-added';

const CREATE_ENDPOINT = /^\/api\/timekeeper\/races\/(\d+)\/start-list\/entry$/;
const ENTRY_IN_ENDPOINT = /\/start-list\/(-\d+)(?=\/|$)/;
const DRAFT_KEY_PREFIX = 'timing_drafts_';
// Zápisy, které už na server nepůjdou - ty se nepřepisují.
const FINISHED_STATUSES = new Set(['done', 'dropped', 'superseded']);
// Zápisy, které fronta ještě odešle sama.
const UNSENT_STATUSES = new Set(['pending', 'failed', 'processing']);
const isUnsent = (row) => UNSENT_STATUSES.has(row.status);

const TIME_FIELDS = ['time1', 'time2', 'dnf', 'dns', 'dsq'];

const nowIso = () => new Date().toISOString();

export const hasTimes = (row) =>
  Boolean(row) && TIME_FIELDS.some((field) => row[field] != null && row[field] !== false);

export const isTempEntryId = (id) => {
  const value = Number(id);
  return Number.isFinite(value) && value < 0;
};

/** Záporné, jedinečné a bezpečně celé (Date.now() * 1000 < 2^53). */
export const newTempEntryId = () => -(Date.now() * 1000 + Math.floor(Math.random() * 1000));

/** Dočasné id u zápisu "přidat závodníka do startovky", jinak null. */
export const createTempIdOf = (method, endpoint = '', payload = null) => {
  if ((method || '').toUpperCase() !== 'POST' || !CREATE_ENDPOINT.test(endpoint || '')) return null;
  return isTempEntryId(payload?.client_temp_id) ? Number(payload.client_temp_id) : null;
};

// --------------------------------------------------------------------------
// Mapa dočasné id -> serverové id
// --------------------------------------------------------------------------
export const getTempEntryMap = async () => {
  const row = await timekeeperDb.settings.get(TEMP_ENTRY_MAP_KEY);
  return row?.value && typeof row.value === 'object' ? row.value : {};
};

export const rememberMapping = async (tempId, serverId) => {
  // V transakci: přímé přidání a průchod frontou si mapu nesmí přepsat.
  await timekeeperDb.transaction('rw', timekeeperDb.settings, async () => {
    const map = await getTempEntryMap();
    map[String(tempId)] = serverId;
    await timekeeperDb.settings.put({ key: TEMP_ENTRY_MAP_KEY, value: map, updated_at: nowIso() });
  });
};

/**
 * Drží zařízení řádek serveru i z jiného důvodu než kvůli přidání `tempId`?
 * Buď na něj vede jiné přidání (závodník přidaný znovu), nebo už má čas či
 * příznak, který mu obsluha zapsala, když ho server mezitím vrátil ve startovce.
 */
export const isServerRowInUse = async (tempId, serverId) => {
  const map = await getTempEntryMap();
  const isAddedAgain = Object.entries(map).some(
    ([key, id]) => id === serverId && Number(key) !== Number(tempId),
  );
  if (isAddedAgain) return true;
  return hasTimes(await timekeeperDb.startList.get(serverId));
};

/**
 * Nahradí dočasná id podle mapy v endpointu i v dávce časů.
 * @returns {{endpoint: string, payload: any, changed: boolean}}
 */
export const resolveTempIds = (endpoint, payload, map) => {
  let changed = false;
  let nextEndpoint = endpoint || '';
  const match = nextEndpoint.match(ENTRY_IN_ENDPOINT);
  if (match && map[match[1]] != null) {
    nextEndpoint = nextEndpoint.replace(ENTRY_IN_ENDPOINT, `/start-list/${map[match[1]]}`);
    changed = true;
  }
  let nextPayload = payload;
  if (payload && Array.isArray(payload.entries)) {
    let entriesChanged = false;
    const entries = payload.entries.map((entry) => {
      const mapped = entry && entry.entry_id != null ? map[String(entry.entry_id)] : undefined;
      if (mapped == null) return entry;
      entriesChanged = true;
      return { ...entry, entry_id: mapped };
    });
    if (entriesChanged) {
      nextPayload = { ...payload, entries };
      changed = true;
    }
  }
  return { endpoint: nextEndpoint, payload: nextPayload, changed };
};

/** resolveTempIds s uloženou mapou - pro zápisy vznikající na obrazovkách. */
export const resolveTempIdsStored = async (endpoint, payload) => {
  const map = await getTempEntryMap();
  if (!Object.keys(map).length) return { endpoint, payload, changed: false };
  return resolveTempIds(endpoint, payload, map);
};

// --------------------------------------------------------------------------
// Snímek startovky a nakešované odpovědi
// --------------------------------------------------------------------------
const startListCachePrefix = (raceId) => `/api/timekeeper/races/${raceId}/start-list`;

const updateStartListCache = async (raceId, transform) => {
  if (raceId == null) return;
  await timekeeperDb.transaction('rw', timekeeperDb.cache, async () => {
    const rows = await timekeeperDb.cache
      .where('key')
      .startsWith(startListCachePrefix(raceId))
      .toArray();
    for (const row of rows) {
      if (!Array.isArray(row.data)) continue;
      const data = transform(row.data);
      if (data !== row.data) await timekeeperDb.cache.put({ ...row, data, updated_at: nowIso() });
    }
  });
};

/**
 * Přidá offline závodníka do snímku i do nakešované startovky, takže ho
 * uvidí všechny obrazovky (i po obnovení stránky bez signálu).
 * Když už je dočasné id přemapované (fronta stihla odeslat dřív), nic nepřidá.
 */
export const addLocalEntry = async (raceId, entry) => {
  const map = await getTempEntryMap();
  if (map[String(entry.id)] != null) return false;
  const row = { ...entry, race_id: Number(raceId), local_temp: true, updated_local_at: nowIso() };
  await timekeeperDb.startList.put(row);
  await updateStartListCache(raceId, (data) =>
    data.some((item) => Number(item?.id) === Number(entry.id)) ? data : [...data, row],
  );
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(LOCAL_ENTRY_ADDED_EVENT, { detail: { raceId: Number(raceId), entry: row } }),
    );
  }
  return true;
};

/** Dočasné řádky závodu (pro doplnění do čerstvé odpovědi serveru). */
export const getLocalTempEntries = async (raceId) =>
  timekeeperDb.startList
    .where('race_id')
    .equals(Number(raceId))
    .filter((row) => isTempEntryId(row.id))
    .toArray();

const remapDrafts = async ({ raceId, tempId, serverId, parkedOver }) => {
  const key = `${DRAFT_KEY_PREFIX}${Number(raceId) || 0}`;
  const row = await timekeeperDb.settings.get(key);
  const drafts = row?.value;
  if (!drafts || typeof drafts !== 'object' || !(String(tempId) in drafts)) return;
  // Rozepsaný čas se po načtení vrací, jen když sedí jeho základ. Uložený čas
  // dočasného řádku zůstal stát jako konflikt, platí tedy ten ze serveru.
  const draft = { ...drafts[String(tempId)] };
  if (parkedOver) draft.base = Object.fromEntries(TIME_FIELDS.map((f) => [f, parkedOver[f]]));
  const next = { ...drafts, [String(serverId)]: draft };
  delete next[String(tempId)];
  await timekeeperDb.settings.put({ ...row, value: next, updated_at: nowIso() });
};

const TIME_ENDPOINT = /^\/api\/timekeeper\/start-list\/(-?\d+)\/time$/;
// Revize, kterou žádný řádek nemá: server zápis s jinou hodnotou odmítne (409).
const NEVER_MATCHING_REVISION = '1970-01-01T00:00:00Z';

const carriesTimeOf = (row, entryId) =>
  Number((row.endpoint || '').match(TIME_ENDPOINT)?.[1]) === entryId ||
  (row.payload?.entries ?? []).some((entry) => Number(entry?.entry_id) === entryId);

/**
 * Časy, které obsluha vynutila z konfliktu dvou časů a server je právě přijal.
 * Zařízení do té chvíle ukazovalo čas ze serveru. Řádky, na které čeká ještě
 * novější čas, vynechá.
 * @param {object} item odeslaná položka fronty
 * @returns {Promise<Map<number, object>>} id řádku -> časy a příznaky
 */
export const getForcedTimes = async (item) => {
  const timesById = new Map();
  if (!isCompetingTime(item)) return timesById;
  const singleId = Number((item.endpoint || '').match(TIME_ENDPOINT)?.[1]);
  const entries = item.payload.entries ?? [{ ...item.payload, entry_id: singleId }];
  const waiting = (await timekeeperDb.syncQueue.where('id').above(item.id).toArray()).filter(
    isUnsent,
  );
  for (const entry of entries) {
    const entryId = Number(entry.entry_id);
    if (waiting.some((row) => carriesTimeOf(row, entryId))) continue;
    const sentFields = TIME_FIELDS.filter((field) => field in entry);
    timesById.set(entryId, Object.fromEntries(sentFields.map((field) => [field, entry[field]])));
  }
  return timesById;
};

/** Čas, o kterém má rozhodnout obsluha (viz parkCompetingTimes). */
export const isCompetingTime = (row) =>
  [row.payload, ...(row.payload?.entries ?? [])].some(
    (item) => item?.base_revision === NEVER_MATCHING_REVISION,
  );

const withRevision = (payload, entryId, revision) =>
  Array.isArray(payload.entries)
    ? {
        ...payload,
        entries: payload.entries.map((entry) =>
          Number(entry?.entry_id) === entryId ? { ...entry, base_revision: revision } : entry,
        ),
      }
    : { ...payload, base_revision: revision };

/**
 * Závodník byl ve startovce dvakrát (řádek serveru i dočasný) a čas má u obou.
 * Který platí, ví jen obsluha - můžou to být i různá kola. Čekající časy
 * dočasného řádku proto server odmítne jako konflikt a rozhodne se v Sync
 * centru, místo aby ten na serveru tiše přepsaly.
 *
 * Když na řádek serveru čeká ještě novější zápis, pořadí fronty se nemění:
 * konflikt pak vznikne u něj, protože nese revizi, která mezitím přestala platit.
 *
 * Volá se před přepsáním dočasného id ve frontě.
 * @returns {Promise<boolean>} má na řádku zůstat čas ze serveru?
 */
const parkCompetingTimes = async (tempId, serverId, rowTimes) => {
  if (!rowTimes.some(hasTimes)) return false;
  const queued = (await timekeeperDb.syncQueue.orderBy('id').toArray()).filter(
    (row) => !FINISHED_STATUSES.has(row.status),
  );
  const tempWrites = queued.filter((row) => carriesTimeOf(row, tempId));
  const lastTempWriteId = tempWrites.at(-1)?.id;
  if (lastTempWriteId == null) return false;
  const isNewerWaiting = queued.some(
    (row) => row.id > lastTempWriteId && isUnsent(row) && carriesTimeOf(row, serverId),
  );
  if (isNewerWaiting) return false;
  for (const row of tempWrites) {
    await timekeeperDb.syncQueue.update(row.id, {
      payload: withRevision(row.payload, tempId, NEVER_MATCHING_REVISION),
    });
  }
  return true;
};

/**
 * Server přijal offline přidaného závodníka - dočasné id všude nahradit
 * serverovým. Lokálně zapsané časy a vyřazení zůstávají vidět (jejich zápisy
 * čekají ve frontě, už se serverovým id).
 *
 * @param {number} tempId
 * @param {object} serverEntry řádek startovky ze serveru (`entry` z odpovědi)
 * @param {boolean} [options.isReplay] server zopakoval starou odpověď, řádek
 *   v ní může být starší než ten, který už zařízení zná
 */
export const remapTempEntry = async (tempId, serverEntry, { isReplay = false } = {}) => {
  const serverId = Number(serverEntry?.id);
  if (!isTempEntryId(tempId) || !Number.isFinite(serverId) || serverId <= 0) return null;
  const map = { [String(tempId)]: serverId };
  await rememberMapping(tempId, serverId);
  const temp = await timekeeperDb.startList.get(Number(tempId));
  const local = await timekeeperDb.startList.get(serverId);
  const hasQueuedRowTime = (await timekeeperDb.syncQueue.toArray()).some(
    (row) => isUnsent(row) && carriesTimeOf(row, serverId),
  );
  const areTimesParked = await parkCompetingTimes(Number(tempId), serverId, [serverEntry, local]);

  // Fronta a zaparkované konflikty.
  const queueRows = await timekeeperDb.syncQueue.toArray();
  for (const row of queueRows) {
    if (FINISHED_STATUSES.has(row.status)) continue;
    const { endpoint, payload, changed } = resolveTempIds(row.endpoint, row.payload, map);
    if (changed)
      await timekeeperDb.syncQueue.update(row.id, { endpoint, payload, updated_at: nowIso() });
  }
  const conflicts = await timekeeperDb.conflicts.where('resolved').equals(0).toArray();
  for (const conflict of conflicts) {
    const { endpoint, payload, changed } = resolveTempIds(conflict.endpoint, conflict.payload, map);
    if (changed) await timekeeperDb.conflicts.update(conflict.id, { endpoint, payload });
  }

  // Snímek startovky: serverový řádek, přes něj lokálně zapsané časy a vyřazení.
  // Po pádu karty se přidání posílá znovu a dočasný řádek už tu není. Řádek se
  // serverovým id je pak novější než zopakovaná odpověď, ta by smazala časy.
  const isReplyOlder = isReplay && hasTimes(local) && !hasTimes(serverEntry);
  const known = !temp || isReplyOlder ? local : undefined;
  const raceId = Number(serverEntry.race_id ?? temp?.race_id);
  const [edited] = await withQueuedRowEdits([known ?? serverEntry]);
  const merged = { ...edited, race_id: raceId };
  const copyTimes = (source) => {
    TIME_FIELDS.forEach((field) => {
      merged[field] = source[field] ?? null;
    });
    merged.updated_local_only = true;
    merged.updated_local_at = source.updated_local_at ?? nowIso();
  };
  // Čas zapsaný na řádek serveru ještě čeká: odpověď o něm neví a prázdné pole
  // by ho při dalším uložení na serveru smazalo.
  const isRowTimeLast = areTimesParked || hasTimes(local) || !hasTimes(temp);
  const keepsRowTime = hasQueuedRowTime && local && isRowTimeLast;
  if (keepsRowTime) copyTimes(local);
  if (temp) {
    // Fronta je teprve pošle; zaparkované ne, dokud obsluha nerozhodne.
    if (hasTimes(temp) && !areTimesParked && !keepsRowTime) copyTimes(temp);
    if (temp.excluded) merged.excluded = true;
    await timekeeperDb.startList.delete(Number(tempId));
  }
  await timekeeperDb.startList.put(merged);
  await updateStartListCache(raceId, (data) => {
    if (!data.some((item) => Number(item?.id) === Number(tempId))) return data;
    // Bez řádku se serverovým id - pokud tam závodník už byl (spojení
    // s existujícím záznamem), zůstane jen jednou.
    return data
      .filter((item) => Number(item?.id) !== serverId)
      .map((item) => (Number(item?.id) === Number(tempId) ? merged : item));
  });
  await remapDrafts({ raceId, tempId, serverId, parkedOver: areTimesParked ? merged : null });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(ENTRY_REMAPPED_EVENT, {
        detail: { tempId: Number(tempId), serverId, entry: merged },
      }),
    );
  }
  return merged;
};

/**
 * Závodník ze startovky zmizel: obsluha ho odebrala, nebo v Sync centru
 * zahodila jeho offline přidání. Řádek zmizí ze snímku, z nakešované
 * startovky i z otevřených obrazovek (událost s `serverId: null`).
 *
 * Událost odejde i bez řádku ve snímku - obrazovka ho mohla načíst dřív.
 *
 * @param {number} entryId serverové i dočasné id
 */
export const removeLocalEntry = async (entryId) => {
  const id = Number(entryId);
  const row = await timekeeperDb.startList.get(id);
  if (row) {
    await timekeeperDb.startList.delete(id);
    await updateStartListCache(row.race_id, (data) => {
      const next = data.filter((item) => Number(item?.id) !== id);
      return next.length === data.length ? data : next;
    });
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(ENTRY_REMAPPED_EVENT, {
        detail: { tempId: id, serverId: null, entry: null },
      }),
    );
  }
  return row ?? null;
};

/**
 * Přemapuje id ve stavu obrazovky: řádek startovky i klíče map podle id.
 * @param {Array} entries
 * @param {{tempId: number, serverId: number|null, entry: object|null}} detail
 */
export const remapEntriesInState = (entries, { tempId, serverId, entry }) => {
  if (!Array.isArray(entries) || !entries.some((item) => Number(item?.id) === Number(tempId)))
    return entries;
  if (serverId == null) return entries.filter((item) => Number(item?.id) !== Number(tempId));
  const withoutDuplicate = entries.filter((item) => Number(item?.id) !== serverId);
  return withoutDuplicate.map((item) =>
    Number(item?.id) === Number(tempId) ? { ...item, ...entry } : item,
  );
};

export const renameKey = (object, fromId, toId) => {
  if (!object || !(String(fromId) in object)) return object;
  const next = { ...object };
  if (toId != null) next[String(toId)] = next[String(fromId)];
  delete next[String(fromId)];
  return next;
};
