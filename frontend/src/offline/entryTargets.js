import { timekeeperDb } from './db.js';
import { createTempIdOf } from './offlineEntries.js';
import { editedRowId } from './rowEdits.js';

/**
 * Které řádky startovky daná mutace mění.
 *
 * Odpověď na tuhle otázku potřebuje skoro celá offline vrstva: čí zápis stojí
 * ve frontě, který zaparkovaný konflikt už je překonaný, kterou revizi zapsat
 * po synchronizaci. Proto je to jedno místo a ne čtyři podobné regexy.
 */
// `-?`: offline přidaný závodník má dočasné záporné id (offlineEntries.js).
const SINGLE_ENTRY_ENDPOINT = /^\/api\/timekeeper\/start-list\/(-?\d+)(?:\/time)?$/;
const BATCH_TIMES_ENDPOINT = /^\/api\/timekeeper\/races\/(\d+)\/times$/;

/**
 * @returns {{ids: number[], batch: boolean}} `batch` odlišuje hromadný zápis
 *   časů - u něj server vrací revize po jednotlivých řádcích, takže jedna
 *   společná revize by byla přiřazena špatně.
 */
export const affectedEntryIds = (method, endpoint = '', payload = null) => {
  if (method === 'PUT') {
    const match = endpoint.match(SINGLE_ENTRY_ENDPOINT);
    if (match) return { ids: [Number(match[1])], batch: false };
  }

  if (method === 'POST' && BATCH_TIMES_ENDPOINT.test(endpoint) && Array.isArray(payload?.entries)) {
    return {
      // `!== 0` schválně: Number(null) je 0, takže položka s prázdným entry_id
      // by jinak prošla jako fantomový řádek 0 a blokovala frontu pro id,
      // které neexistuje. Záporné id je offline přidaný závodník.
      ids: payload.entries
        .map((entry) => Number(entry?.entry_id))
        .filter((id) => Number.isFinite(id) && id !== 0),
      batch: true,
    };
  }

  return { ids: [], batch: false };
};

const EXCLUDED_ENDPOINT = /^\/api\/timekeeper\/start-list\/(-?\d+)\/excluded$/;

/**
 * Řádek, kterému zápis mění vyřazení ze startky, jinak null.
 *
 * Vyřazení je samostatná řada zápisů, a proto ho affectedEntryIds nevrací:
 * časy nemění a revizi řádku server neposouvá (viz start_list.py), takže se
 * se zápisy časů navzájem nečekají, nepřekonávají a po přehrání se do snímku
 * nezapisuje revize - ta z odpovědi na vyřazení nepatří k časům, které
 * zařízení zná. Mezi sebou ale pořadí držet musí: "Vyřadit" přehrané až po
 * "Vrátit" by závodníka vyřadilo natrvalo.
 */
export const excludedEntryId = (method, endpoint = '') => {
  if ((method || '').toUpperCase() !== 'PUT') return null;
  const match = (endpoint || '').match(EXCLUDED_ENDPOINT);
  return match ? Number(match[1]) : null;
};

const ENTRY_ENDPOINT = /^\/api\/timekeeper\/start-list\/(-?\d+)$/;

/** Řádek, který zápis odebírá ze startovky, jinak null. */
export const deletedEntryId = (method, endpoint = '') => {
  if ((method || '').toUpperCase() !== 'DELETE') return null;
  const match = (endpoint || '').match(ENTRY_ENDPOINT);
  return match ? Number(match[1]) : null;
};

/**
 * Klíče, podle kterých se zápisy řadí za sebe a navzájem překonávají.
 *
 * Časy (i úprava řádku) jednoho řádku sdílejí klíč `entry:<id>`, vyřazení
 * má vlastní `excluded:<id>` - viz excludedEntryId. Odebrání řádku drží obě
 * řady: předběhnout nesmí přidání, čas ani vyřazení téhož závodníka.
 */
export const mutationKeys = (method, endpoint = '', payload = null) => {
  // Přidání offline závodníka drží obě řady jeho dočasného id: časy
  // i vyřazení musí počkat, až server řádek založí (offlineEntries.js).
  const tempId = createTempIdOf(method, endpoint, payload);
  if (tempId != null) return [`entry:${tempId}`, `excluded:${tempId}`];
  const deletedId = deletedEntryId(method, endpoint);
  if (deletedId != null) return [`entry:${deletedId}`, `excluded:${deletedId}`];
  const excludedId = excludedEntryId(method, endpoint);
  if (excludedId != null) return [`excluded:${excludedId}`];
  return affectedEntryIds((method || '').toUpperCase(), endpoint || '', payload).ids.map(
    (id) => `entry:${id}`,
  );
};

// 'processing' patří mezi nesynchronizované záměrně: požadavek je sice na cestě,
// ale ještě nedoběhl, takže jeho revize na serveru zatím neplatí.
const UNSYNCED_STATUSES = ['pending', 'failed', 'processing'];

const getUnsyncedRows = () =>
  timekeeperDb.syncQueue.where('status').anyOf(UNSYNCED_STATUSES).toArray();

const keysOfRows = (rows) =>
  new Set(rows.flatMap((row) => mutationKeys(row.method, row.endpoint, row.payload)));

/**
 * Přidání offline závodníka zaparkovaná v Sync centru. Server jejich řádek
 * nezná, takže nic s tím dočasným id nesmí odejít, dokud se přidání nevyřeší.
 */
const getParkedCreates = () =>
  timekeeperDb.syncQueue
    .where('status')
    .anyOf('conflict', 'dead')
    .filter((row) => createTempIdOf(row.method, row.endpoint, row.payload) != null)
    .toArray();

/**
 * Klíče (viz mutationKeys) všech zápisů, které ve frontě ještě čekají, a
 * přidání závodníků zaparkovaných v Sync centru.
 */
export const getQueuedMutationKeys = async () =>
  keysOfRows([...(await getUnsyncedRows()), ...(await getParkedCreates())]);

/**
 * Klíče, které průchod frontou nesmí pustit od začátku: zápis je právě na
 * cestě (nebo po něm zbyla nedokončená položka), nebo čeká zaparkované
 * přidání závodníka. Ani jedno není mezi položkami k odeslání.
 */
export const getHeldMutationKeys = async () => {
  const processing = await timekeeperDb.syncQueue.where('status').equals('processing').toArray();
  return keysOfRows([...processing, ...(await getParkedCreates())]);
};

/** Je na cestě odebrání závodníka, nebo přidání, na které už odebrání čeká? */
export const isRemovalInFlight = async () => {
  const deletedIds = await getQueuedDeletedEntryIds();
  if (!deletedIds.size) return false;
  const processing = await timekeeperDb.syncQueue.where('status').equals('processing').toArray();
  return processing.some(
    (row) =>
      deletedEntryId(row.method, row.endpoint) > 0 ||
      deletedIds.has(createTempIdOf(row.method, row.endpoint, row.payload) ?? undefined),
  );
};

/**
 * Musí nové přidání závodníka do fronty, protože v ní čeká nějaké odebrání?
 *
 * Server by znovu přidávaného závodníka spojil s jeho starým řádkem a ten by
 * pak odebrání smazalo i s novými časy. Platí i pro odebrání s dočasným id:
 * jeho přidání mohlo na server dorazit, i když se odpověď ztratila. Ve frontě
 * už pořadí hlídá processSyncQueue, takže trvale odmítané přidání ostatní
 * nezastaví.
 */
export const isAdditionHeldByRemoval = async () => (await getQueuedDeletedEntryIds()).size > 0;

const isSameText = (a, b) =>
  String(a ?? '').localeCompare(String(b ?? ''), 'cs', { sensitivity: 'base' }) === 0;

/** Stejná pravidla jako backend (_get_or_create_manual_racer). */
const isSameRacer = (a, b) => {
  if (a.racer_id && b.racer_id) return Number(a.racer_id) === Number(b.racer_id);
  return (
    Boolean(a.racer_surname) &&
    isSameText(a.racer_surname, b.racer_surname) &&
    isSameText(a.racer_name, b.racer_name) &&
    Number(a.racer_year) === Number(b.racer_year) &&
    Number(a.racer_sex) === Number(b.racer_sex)
  );
};

/**
 * Čeká ve frontě (i zaparkované) další přidání téhož závodníka, které obsluha
 * neodebrala, a mohlo už na server dorazit a spojit se s tímtéž řádkem?
 *
 * Ještě neodeslané se nepočítá: obsluha nejspíš opravuje třeba číslo dresu,
 * takže starý řádek má zmizet a server založí nový s opravenými údaji.
 *
 * @param {object} create položka fronty s přidáním závodníka
 */
export const hasOtherAdditionOfRacer = async (create) => {
  const deletedIds = await getQueuedDeletedEntryIds();
  const rows = [...(await getUnsyncedRows()), ...(await getParkedCreates())];
  return rows.some((row) => {
    const tempId = createTempIdOf(row.method, row.endpoint, row.payload);
    return (
      tempId != null &&
      row.id !== create.id &&
      row.endpoint === create.endpoint &&
      !deletedIds.has(tempId) &&
      Boolean(row.sent_at || row.retry_count) &&
      isSameRacer(row.payload, create.payload)
    );
  });
};

/** Řádky, jejichž odebrání ve frontě ještě čeká - server je zatím vrací. */
export const getQueuedDeletedEntryIds = async () =>
  new Set(
    (await getUnsyncedRows())
      .map((row) => deletedEntryId(row.method, row.endpoint))
      .filter((id) => id != null),
  );

/**
 * Řádky, jejichž vyřazení nebo vrácení ve frontě ještě čeká. Čerstvá
 * odpověď serveru o nich zatím neví, takže platí lokální stav.
 */
export const getQueuedExcludedEntryIds = async () => {
  const ids = new Set();
  for (const row of await getUnsyncedRows()) {
    const id = excludedEntryId(row.method, row.endpoint);
    if (id != null) ids.add(id);
  }
  return ids;
};

/** Řádky s nevyřízeným zápisem ČASU; jen u nich platí časy ze zařízení. */
export const getQueuedTimeEntryIds = async () =>
  new Set(
    (await getUnsyncedRows())
      .filter((row) => editedRowId(row.method, row.endpoint) == null)
      .flatMap((row) => affectedEntryIds(row.method, row.endpoint, row.payload).ids),
  );

/**
 * Řádky, které mají ve frontě nevyřízený zápis.
 *
 * Další úprava téhož řádku je vlastní oprava, ne souběžný zápis z jiného
 * zařízení, takže nesmí nést zastaralou `base_revision` - server by ji odmítl
 * s 409 a novější hodnota by čekala na ruční vyřešení konfliktu.
 */
export const getQueuedEntryIds = async () => {
  const rows = await timekeeperDb.syncQueue.where('status').anyOf(UNSYNCED_STATUSES).toArray();

  const ids = new Set();
  for (const row of rows) {
    const { ids: rowIds } = affectedEntryIds(
      (row.method || '').toUpperCase(),
      row.endpoint || '',
      row.payload,
    );
    rowIds.forEach((id) => ids.add(id));
  }
  return ids;
};

/**
 * Odstraní `base_revision` u řádků, které už mají zápis ve frontě.
 *
 * Fronta se přehrává v pořadí vzniku, takže tenhle zápis půjde až za tím
 * čekajícím - jeho představa o výchozí revizi je proto z definice zastaralá.
 */
export const stripSupersededRevisions = async (endpoint, payload) => {
  if (!payload || typeof payload !== 'object') return payload;

  const queuedIds = await getQueuedEntryIds();
  if (!queuedIds.size) return payload;

  if (Array.isArray(payload.entries)) {
    return {
      ...payload,
      entries: payload.entries.map((entry) => {
        if (entry?.entry_id != null && queuedIds.has(Number(entry.entry_id))) {
          const { base_revision, ...rest } = entry;
          return rest;
        }
        return entry;
      }),
    };
  }

  const singleMatch = endpoint.match(SINGLE_ENTRY_ENDPOINT);
  if (singleMatch && queuedIds.has(Number(singleMatch[1]))) {
    const { base_revision, ...rest } = payload;
    return rest;
  }

  return payload;
};
