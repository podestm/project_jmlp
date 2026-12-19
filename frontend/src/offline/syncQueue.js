import { isNetworkErrorMessage } from './connectivity.js';
import { timekeeperDb } from './db.js';
import {
  createTempIdOf,
  isCompetingTime,
  removeLocalEntry,
  resolveTempIdsStored,
} from './offlineEntries.js';
import { settleRowEdit } from './localEdits.js';
import {
  deletedEntryId,
  excludedEntryId,
  getQueuedDeletedEntryIds,
  getQueuedMutationKeys,
  isAdditionHeldByRemoval,
  mutationKeys,
  stripSupersededRevisions,
} from './entryTargets.js';
import { editedRowId } from './rowEdits.js';

export const MAX_RETRIES = 8;
// Požadavek, který visí v 'processing' déle, osiřel po obnovení stránky nebo
// pádu karty. S rezervou nad nejpomalejším reálným požadavkem.
const PROCESSING_STALE_MS = 120000;

// Vysílá se při každé změně fronty, aby se odznak v UI aktualizoval bez
// častějšího dotazování.
export const SYNC_QUEUE_EVENT = 'timekeeper-sync-queue-changed';

const nowIso = () => new Date().toISOString();

export const notifyQueueChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_QUEUE_EVENT));
  }
};

export const generateOpId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const createQueueItem = (method, endpoint, payload = null, opId = null) => ({
  op_id: opId || generateOpId(),
  status: 'pending',
  retry_count: 0,
  last_error: null,
  created_at: nowIso(),
  updated_at: nowIso(),
  next_retry_at: null,
  method,
  endpoint,
  payload,
});

/**
 * @param {boolean} [options.wasSent] požadavek už odešel přímo a nevrátila se
 *   odpověď, takže na server dorazit mohl (`sent_at`, hasOtherAdditionOfRacer)
 */
export const enqueueMutation = async (
  method,
  endpoint,
  payload = null,
  opId = null,
  { wasSent = false } = {},
) => {
  const safePayload = await stripSupersededRevisions(endpoint, payload);
  // Dočasné id se překládá v jedné transakci se zařazením: kdyby server
  // závodníka přijal mezi tím, zápis by ve frontě zůstal pod starým id
  // a novější čas téhož závodníka by ho předběhl.
  const queued = await timekeeperDb.transaction(
    'rw',
    timekeeperDb.syncQueue,
    timekeeperDb.settings,
    async () => {
      const resolved = await resolveTempIdsStored(endpoint, safePayload);
      const item = {
        ...createQueueItem(method, resolved.endpoint, resolved.payload, opId),
        sent_at: wasSent ? nowIso() : null,
      };
      const id = await timekeeperDb.syncQueue.add(item);
      return { ...item, id };
    },
  );
  notifyQueueChanged();
  return queued;
};

/**
 * Má některý z dotčených řádků nevyřízený zápis ve frontě?
 *
 * Když ano, musí i tenhle zápis do fronty za něj. Poslaný rovnou by dorazil
 * první a starší přehrávka by pak novější naměřený čas přepsala.
 *
 * Porovnává se podle mutationKeys: čas čeká za časem, vyřazení za vyřazením.
 * Přidání závodníka navíc čeká na odebrání (isAdditionHeldByRemoval).
 */
export const hasUnsyncedMutationFor = async (method, endpoint, payload) => {
  const keys = mutationKeys(method, endpoint, payload);
  if (!keys.length) return false;
  const isCreate = createTempIdOf(method, endpoint, payload) != null;
  if (isCreate && (await isAdditionHeldByRemoval())) return true;

  const queuedKeys = await getQueuedMutationKeys();
  return queuedKeys.size ? keys.some((key) => queuedKeys.has(key)) : false;
};

/** Uzavře otevřené konflikty položky fronty, která už na server nepůjde. */
const closeConflictsOf = async (queueItemId, action) => {
  const open = await timekeeperDb.conflicts
    .where('queue_item_id')
    .equals(queueItemId)
    .filter((conflict) => !conflict.resolved)
    .toArray();
  await Promise.all(
    open.map((conflict) =>
      timekeeperDb.conflicts.update(conflict.id, {
        resolved: 1,
        resolved_at: nowIso(),
        resolution_action: action,
      }),
    ),
  );
};

/**
 * Označí zaparkované zápisy (konflikt / mrtvé) pro tytéž řádky za překonané.
 *
 * Bez toho by pozdější „Vynutit" v Centru synchronizace přehrálo starou dávku
 * rovnou přes hodnotu, která už je zapsaná.
 *
 * Překonává se jen stejný druh zápisu: čas, vyřazení ze startky a oprava řádku
 * téhož závodníka se navzájem neruší.
 * Odebrání závodníka ruší oba druhy, ale jen zápisy, které patří celé jemu -
 * zaparkované „Uložit vše“ nese i časy ostatních.
 *
 * @param {string|null} [createdBefore] parkovat jen zápisy starší než tenhle
 *   okamžik - při přehrávání fronty je to čas vzniku právě odeslané položky,
 *   aby se nesmazalo něco, co vzniklo až po ní.
 * @returns {number} kolik položek bylo označeno
 */
export const supersedeParkedOpsFor = async (method, endpoint, payload, createdBefore = null) => {
  const keys = mutationKeys(method, endpoint, payload);
  if (!keys.length) return 0;

  const targetKeys = new Set(keys);
  const isRemoval = deletedEntryId(method, endpoint) != null;
  const parked = await timekeeperDb.syncQueue.where('status').anyOf('conflict', 'dead').toArray();
  const cutoff = createdBefore ? Date.parse(createdBefore) : Number.POSITIVE_INFINITY;

  const superseded = parked.filter((row) => {
    const rowKeys = mutationKeys(row.method, row.endpoint, row.payload);
    const isTarget = (key) => targetKeys.has(key);
    // Čas a oprava řádku se nenahrazují: odmítnutá oprava jména nebo dresu by
    // po uložení času zmizela, aniž by o ní obsluha rozhodla.
    const isRowEdit = editedRowId(row.method, row.endpoint) != null;
    if (!isRemoval && isRowEdit !== (editedRowId(method, endpoint) != null)) return false;
    // Dva časy téhož závodníka: zmizet smí až rozhodnutím obsluhy, tedy když
    // vynutí novější z nich - starší by ho pak jinak přepsal zpátky.
    if (!isRemoval && isCompetingTime(row) && !isCompetingTime({ payload })) return false;
    if (!rowKeys.some(isTarget) || (isRemoval && !rowKeys.every(isTarget))) return false;
    if (!Number.isFinite(cutoff)) return true;
    const createdAt = Date.parse(row.created_at || '');
    return Number.isFinite(createdAt) && createdAt < cutoff;
  });

  if (!superseded.length) return 0;

  let reason = 'Nahrazeno novějším zápisem téhož času.';
  if (isRemoval) reason = 'Závodník byl ze startovky odebrán.';
  else if (excludedEntryId(method, endpoint) != null)
    reason = 'Nahrazeno novějším vyřazením či vrácením téhož závodníka.';

  await Promise.all(
    superseded.map(async (row) => {
      await timekeeperDb.syncQueue.update(row.id, {
        status: 'superseded',
        updated_at: nowIso(),
        last_error: reason,
      });

      await closeConflictsOf(row.id, 'superseded');
    }),
  );

  notifyQueueChanged();
  return superseded.length;
};

/**
 * Vrátí do fronty řádky opuštěné uprostřed odesílání (zavřená karta, reload).
 * Počet pokusů se schválně nenuluje, aby se opravdu selhávající položka pořád
 * dobrala stavu 'dead'. Přeposlat je bezpečné - každá nese klíč idempotence.
 */
export const recoverStaleProcessing = async () => {
  const cutoff = Date.now() - PROCESSING_STALE_MS;
  const rows = await timekeeperDb.syncQueue.where('status').equals('processing').toArray();
  const stale = rows.filter((row) => {
    const ts = Date.parse(row.updated_at || '');
    return Number.isNaN(ts) || ts <= cutoff;
  });

  await Promise.all(
    stale.map((row) =>
      timekeeperDb.syncQueue.update(row.id, {
        status: 'pending',
        next_retry_at: null,
        updated_at: nowIso(),
      }),
    ),
  );

  return stale.length;
};

/**
 * Vrátí do fronty zápisy, které skončily jako 'failed' / 'dead' JEN kvůli
 * výpadku spojení (last_error je síťová chyba bez odpovědi serveru).
 *
 * Dřív každý nedoručený požadavek na slabém signálu spálil pokus, takže se
 * zápis za pár minut zaparkoval mezi mrtvé, přestože ho server nikdy neviděl.
 * Teď výpadek pokusy nepálí; tohle opraví řádky z dřívějška. Počet pokusů se
 * nuluje, ostatní (payload, klíč idempotence, pořadí) zůstává. Cokoli jiného
 * - 5xx, konflikty, překonané - se nechává být.
 * @returns {number} kolik řádků se vrátilo do fronty
 */
export const reviveNetworkFailures = async () => {
  const rows = await timekeeperDb.syncQueue.where('status').anyOf('failed', 'dead').toArray();
  const stuck = rows.filter((row) => isNetworkErrorMessage(row.last_error));

  await Promise.all(
    stuck.map((row) =>
      timekeeperDb.syncQueue.update(row.id, {
        status: 'pending',
        retry_count: 0,
        next_retry_at: null,
        last_error: null,
        updated_at: nowIso(),
      }),
    ),
  );

  return stuck.length;
};

/**
 * Všechny nevyřízené zápisy v pořadí vzniku, každý s příznakem, jestli mu už
 * uplynul odklad.
 *
 * Schválně NEfiltrované. `stripSupersededRevisions` zahazuje base_revision
 * pozdějšího zápisu právě proto, že se fronta přehrává v pořadí vzniku - takže
 * to pořadí musí přehrávací smyčka opravdu dodržet. Vyhodit tady položky, na
 * které ještě nedošla řada, to tiše rozbilo: odložený zápis se přeskočil,
 * pozdější pro tentýž řádek šel první a když starší nakonec doběhl, přepsal
 * opravený čas a nebyla revize, která by ho zastavila.
 */
export const getQueueCandidates = async () => {
  const rows = await timekeeperDb.syncQueue
    .where('status')
    .anyOf('pending', 'failed')
    .sortBy('created_at');

  const currentTs = Date.now();
  return rows.map((row) => {
    let ready = true;
    if (row.next_retry_at) {
      const retryTs = Date.parse(row.next_retry_at);
      // Poškozené razítko → zkusit hned, ne ho navždy tiše přeskakovat.
      ready = Number.isNaN(retryTs) ? true : retryTs <= currentTs;
    }
    return { row, ready };
  });
};

export const saveConflict = async (queueItem, error, statusCode) => {
  // Server říká česky, co je špatně ("Číslo 12 už má ..."), to je pro
  // rozhodčího užitečnější než "API Error: 400".
  const detail = error?.detail;
  const readable =
    typeof detail === 'string'
      ? detail
      : typeof detail?.message === 'string'
        ? detail.message
        : null;
  await timekeeperDb.conflicts.add({
    queue_item_id: queueItem.id,
    op_id: queueItem.op_id,
    endpoint: queueItem.endpoint,
    method: queueItem.method,
    payload: queueItem.payload,
    status_code: statusCode,
    error_message: readable || error?.message || 'Conflict detected',
    conflict_detail: error?.detail || null,
    created_at: nowIso(),
    resolved: 0,
  });
};

export const getSyncQueueStats = async () => {
  const [pending, failed, processing, conflict, dead] = await Promise.all([
    timekeeperDb.syncQueue.where('status').equals('pending').count(),
    timekeeperDb.syncQueue.where('status').equals('failed').count(),
    timekeeperDb.syncQueue.where('status').equals('processing').count(),
    timekeeperDb.syncQueue.where('status').equals('conflict').count(),
    timekeeperDb.syncQueue.where('status').equals('dead').count(),
  ]);

  return {
    pending,
    failed,
    processing,
    conflict,
    dead,
    total: pending + failed + processing + conflict + dead,
  };
};

/**
 * Po novém přihlášení: zápisy, které fronta odložila kvůli vypršelému
 * přihlášení (401), se pošlou hned, ne až po minutovém odkladu.
 * @param {string} authMessage last_error, kterým je sync.js označuje
 */
export const releaseAuthParked = async (authMessage) => {
  const rows = await timekeeperDb.syncQueue.where('status').equals('pending').toArray();
  const parked = rows.filter((row) => row.last_error === authMessage);
  await Promise.all(
    parked.map((row) =>
      timekeeperDb.syncQueue.update(row.id, {
        next_retry_at: null,
        last_error: null,
        updated_at: nowIso(),
      }),
    ),
  );
  if (parked.length) notifyQueueChanged();
  return parked.length;
};

/** Kolik zápisů ještě nedorazilo na server (čeká, selhal, odesílá se, konflikt). */
export const countUnsyncedQueueItems = async () =>
  timekeeperDb.syncQueue
    .where('status')
    .anyOf('pending', 'failed', 'processing', 'conflict', 'dead')
    .count();

export const getRecentQueueItems = async (limit = 100) =>
  timekeeperDb.syncQueue.orderBy('created_at').reverse().limit(limit).toArray();

/** Úprava poslaná znovu je ve startovce zase vidět, zahozená ne. */
const settleRowEditOf = async (queueItemId) => {
  const item = await timekeeperDb.syncQueue.get(queueItemId);
  if (item) await settleRowEdit(item);
};

/**
 * Ruční „Zkusit znovu" z Centra synchronizace.
 *
 * Zaparkovaný zápis (dead / failed) se vrací do fronty s vynulovaným počtem
 * pokusů - jinak by ho přehrávací smyčka podle `MAX_RETRIES` okamžitě zase
 * odsoudila k 'dead' a tlačítko by nedělalo nic. Odklad i poslední chyba se
 * mažou, aby řádek nečekal na odklad z minulého kola.
 */
export const retryQueueItem = async (queueItemId) => {
  await timekeeperDb.syncQueue.update(queueItemId, {
    status: 'pending',
    retry_count: 0,
    next_retry_at: null,
    last_error: null,
    updated_at: nowIso(),
  });
  await settleRowEditOf(queueItemId);
  notifyQueueChanged();
};

export const getOpenConflicts = async () => {
  const rows = await timekeeperDb.conflicts.where('resolved').equals(0).toArray();
  return rows.sort((a, b) => {
    const aTs = Date.parse(a?.created_at || '') || 0;
    const bTs = Date.parse(b?.created_at || '') || 0;
    return bTs - aTs;
  });
};

/** Doplní `force_apply` tam, kde se konflikt řeší vynucením zápisu. */
const forcePayload = (payload, entryId) => {
  if (Array.isArray(payload.entries)) {
    return {
      ...payload,
      entries: payload.entries.map((entry) => {
        if (!entry || typeof entry !== 'object') return entry;
        if (entryId == null || Number(entry.entry_id) === Number(entryId)) {
          return { ...entry, force_apply: true };
        }
        return entry;
      }),
    };
  }
  return { ...payload, force_apply: true };
};

/**
 * Zahozené přidání offline závodníka: dočasný řádek zmizí ze startovky
 * a navazující zápisy (časy, vyřazení s jeho dočasným id) se zahodí taky -
 * bez řádku nemají kam dorazit. Rozhoduje o tom rozhodčí výslovně (Drop, nebo
 * odebrání závodníka). Z „Uložit vše“ vypadne jen jeho čas, ostatní zůstanou.
 */
export const dropWritesOfTempEntry = async (tempId) => {
  const keys = new Set([`entry:${tempId}`, `excluded:${tempId}`]);
  const rows = await timekeeperDb.syncQueue
    .where('status')
    .anyOf('pending', 'failed', 'conflict', 'dead')
    .toArray();
  for (const row of rows) {
    if (createTempIdOf(row.method, row.endpoint, row.payload) != null) continue;
    if (!mutationKeys(row.method, row.endpoint, row.payload).some((key) => keys.has(key))) continue;
    const otherEntries = (row.payload?.entries ?? []).filter(
      (entry) => Number(entry?.entry_id) !== tempId,
    );
    if (otherEntries.length) {
      await timekeeperDb.syncQueue.update(row.id, {
        payload: { ...row.payload, entries: otherEntries },
        updated_at: nowIso(),
      });
      continue;
    }
    await timekeeperDb.syncQueue.update(row.id, {
      status: 'dropped',
      updated_at: nowIso(),
      last_error: 'Zahozeno spolu s offline přidaným závodníkem.',
    });
    await closeConflictsOf(row.id, 'drop');
  }
  await removeLocalEntry(tempId);
};

export const resolveConflict = async (conflictId, action = 'drop') => {
  const conflict = await timekeeperDb.conflicts.get(conflictId);
  if (!conflict) return;

  const queueItemId = conflict.queue_item_id;
  if (queueItemId) {
    const requeue = {
      status: 'pending',
      retry_count: 0,
      next_retry_at: null,
      updated_at: nowIso(),
    };

    if (action === 'retry') {
      await timekeeperDb.syncQueue.update(queueItemId, requeue);
    } else if (action === 'force') {
      const queueItem = await timekeeperDb.syncQueue.get(queueItemId);
      if (
        queueItem &&
        createTempIdOf(queueItem.method, queueItem.endpoint, queueItem.payload) != null
      ) {
        // Přidání offline závodníka narazilo typicky na obsazené číslo:
        // "vynutit" = poslat bez čísla, server přidělí nejbližší volné.
        const { race_number_display, start_number, ...rest } = queueItem.payload || {};
        await timekeeperDb.syncQueue.update(queueItemId, { ...requeue, payload: rest });
      } else if (queueItem) {
        await timekeeperDb.syncQueue.update(queueItemId, {
          ...requeue,
          payload: forcePayload(queueItem.payload || {}, conflict?.conflict_detail?.entry_id),
        });
      }
    } else {
      await timekeeperDb.syncQueue.update(queueItemId, {
        status: 'dropped',
        updated_at: nowIso(),
      });
      const item = await timekeeperDb.syncQueue.get(queueItemId);
      const tempId = item ? createTempIdOf(item.method, item.endpoint, item.payload) : null;
      if (tempId != null) await dropWritesOfTempEntry(tempId);
    }
    await settleRowEditOf(queueItemId);
  }

  await timekeeperDb.conflicts.update(conflictId, {
    resolved: 1,
    resolved_at: nowIso(),
    resolution_action: action,
  });
  notifyQueueChanged();
};

/**
 * Zahodí odebrání řádku (obsluha závodníka mezitím přidala znovu). I zaparkované:
 * „Zkusit znovu“ v Sync centru by přidaného závodníka smazalo.
 */
export const dropQueuedRemovalOf = async (entryId) => {
  const rows = await timekeeperDb.syncQueue
    .where('status')
    .anyOf('pending', 'failed', 'conflict', 'dead')
    .toArray();
  for (const row of rows) {
    if (deletedEntryId(row.method, row.endpoint) !== entryId) continue;
    await timekeeperDb.syncQueue.update(row.id, {
      status: 'dropped',
      updated_at: nowIso(),
      last_error: 'Závodník byl na startovku přidán znovu.',
    });
    await closeConflictsOf(row.id, 'drop');
  }
};

// Přidání, které vyčerpalo pokusy, se kvůli odebrání zkouší dál jednou za minutu.
const REMOVED_CREATE_RETRY_MS = 60000;

/**
 * Dořeší zaparkovaná přidání závodníků, které obsluha mezitím odebrala.
 *
 * - Server přidání odmítl: není co řešit, přidání i odebrání se zahodí
 *   a v Sync centru nezůstane konflikt. Neplatí pro 404 - ta může přijít od
 *   proxy během nasazení a závodník na serveru být může.
 * - Přidání vyčerpalo pokusy na chybách serveru: závodník na něm být může
 *   i nemusí, takže se zkouší dál - až projde, odejde i odebrání.
 */
export const settleCreatesOfRemoved = async () => {
  const removedIds = await getQueuedDeletedEntryIds();
  if (!removedIds.size) return;
  const isRemoved = (row) =>
    removedIds.has(createTempIdOf(row.method, row.endpoint, row.payload) ?? undefined);

  for (const conflict of await getOpenConflicts()) {
    if (isRemoved(conflict) && conflict.status_code !== 404)
      await resolveConflict(conflict.id, 'drop');
  }
  const dead = await timekeeperDb.syncQueue.where('status').equals('dead').toArray();
  for (const row of dead.filter(isRemoved)) {
    await timekeeperDb.syncQueue.update(row.id, {
      status: 'failed',
      retry_count: MAX_RETRIES - 1,
      next_retry_at: new Date(Date.now() + REMOVED_CREATE_RETRY_MS).toISOString(),
      updated_at: nowIso(),
    });
  }
};
