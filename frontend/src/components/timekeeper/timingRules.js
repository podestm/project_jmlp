// Čistá pravidla zadávání časů - žádný React, žádné volání serveru.
//
// Vytaženo z TimingEntry.jsx: obrazovka měla přes 1900 řádků a tahle část se
// nedala testovat bez vykreslení celé tabulky, přestože je to obyčejná
// aritmetika a porovnávání.

import { renameKey } from '../../offline/offlineEntries.js';

/**
 * Čas z pole nebo ze serveru na číslo. Nula („0“, „0.0“, „0.00“) i záporný čas
 * je prázdné pole, ne naměřený čas - jinak by se nula sčítala do celkového času a řádek
 * by vypadal jako hotový.
 */
export const parseStoredTime = (value) => {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = parseFloat(value);
  return Number.isNaN(parsed) || parsed <= 0 ? null : parsed;
};

/** Nulové časy v rozepsaném řádku vyprázdní (pole pak ukáže jen nápovědu). */
export const clearZeroTimes = (data) => {
  if (!data) return data;
  const cleared = { ...data };
  ['time1', 'time2'].forEach((field) => {
    if (
      cleared[field] !== '' &&
      cleared[field] != null &&
      parseStoredTime(cleared[field]) == null
    ) {
      cleared[field] = '';
    }
  });
  return cleared;
};

/** Stejné pravidlo jako v backend/app/routers/timekeeper/timing.py. */
export const calculateTimeSum = (data) => {
  if (data.dnf || data.dns || data.dsq) return null;
  const time1 = parseStoredTime(data.time1);
  const time2 = parseStoredTime(data.time2);
  if (time1 != null && time2 != null) return time1 + time2;
  return time1 ?? time2 ?? null;
};

/** Tělo požadavku na uložení času jednoho řádku. */
export const buildTimeUpdate = (data) => ({
  base_revision: data.base_revision || null,
  force_apply: Boolean(data.force_apply) || false,
  time1: parseStoredTime(data.time1),
  time2: parseStoredTime(data.time2),
  dnf: data.dnf || false,
  dns: data.dns || false,
  dsq: data.dsq || false,
});

/** Hodnoty na společný tvar, aby '25.50' a 25.5 nebyly dvě různé věci. */
export const normalizeDraft = (data) => ({
  time1: parseStoredTime(data?.time1),
  time2: parseStoredTime(data?.time2),
  dnf: Boolean(data?.dnf),
  dns: Boolean(data?.dns),
  dsq: Boolean(data?.dsq),
});

export const isSameDraft = (a, b) => {
  const x = normalizeDraft(a);
  const y = normalizeDraft(b);
  return (
    x.time1 === y.time1 &&
    x.time2 === y.time2 &&
    x.dnf === y.dnf &&
    x.dns === y.dns &&
    x.dsq === y.dsq
  );
};

/** Hodnoty polí řádku podle startovky. */
export const draftOfEntry = (entry) => ({
  time1: entry.time1 != null ? String(entry.time1) : '',
  time2: entry.time2 != null ? String(entry.time2) : '',
  dnf: Boolean(entry.dnf),
  dns: Boolean(entry.dns),
  dsq: Boolean(entry.dsq),
});

const isUnsaved = (edited, original, entryId) =>
  entryId in edited && !isSameDraft(edited[entryId], original[entryId]);

/**
 * Pole zadávání časů poté, co offline přidaný závodník dostal serverové id.
 *
 * Uložená hodnota je vždycky ta ze spojeného řádku. Čas, který obsluha ještě
 * neuložila, se nezahazuje: přednost má ten z dočasného řádku, pak ten z řádku
 * serveru.
 *
 * @param {object} edited hodnoty polí podle id řádku
 * @param {object} original naposledy uložené hodnoty podle id řádku
 * @param {object} detail viz ENTRY_REMAPPED_EVENT
 */
export const remapTimeDrafts = (edited, original, { tempId, serverId, entry }) => {
  if (serverId == null || !(tempId in edited)) {
    return {
      edited: renameKey(edited, tempId, serverId),
      original: renameKey(original, tempId, serverId),
    };
  }
  const saved = draftOfEntry(entry);
  const unsavedId = [tempId, serverId].find((id) => isUnsaved(edited, original, id));
  return {
    edited: {
      ...renameKey(edited, tempId, null),
      [serverId]: unsavedId == null ? saved : edited[unsavedId],
    },
    original: { ...renameKey(original, tempId, null), [serverId]: saved },
  };
};

/**
 * Pole poté, co server přijal čas vynucený z konfliktu: ukážou ho, pokud v nich
 * obsluha nemá rozepsaný jiný.
 * @param {object} timesById id řádku -> přijaté časy a příznaky
 */
export const applyForcedTimes = (edited, original, timesById) => {
  const next = { edited: { ...edited }, original: { ...original } };
  for (const [entryId, times] of Object.entries(timesById)) {
    if (!(entryId in edited)) continue;
    const saved = draftOfEntry({ ...original[entryId], ...times });
    if (!isUnsaved(edited, original, entryId)) next.edited[entryId] = saved;
    next.original[entryId] = saved;
  }
  return next;
};

/**
 * Vrátí rozepsané časy z minulého běhu zpátky do formuláře.
 *
 * Draft se ponechá jen tehdy, když serverový řádek pořád nese přesně tu
 * hodnotu, proti které se psal (`base`). Když se mezitím změnila, vyhrává
 * server a draft se zahodí - jinak by starý rozepsaný čas přepsal novější
 * výsledek z jiné karty.
 *
 * @returns {{times: Object, restored: number, dropped: number}}
 */
export const mergeRestoredDrafts = (serverTimes, entriesById, drafts) => {
  const times = { ...serverTimes };
  let restored = 0;
  let dropped = 0;

  Object.entries(drafts || {}).forEach(([entryId, draft]) => {
    const serverDraft = serverTimes[entryId];
    const entry = entriesById[entryId];
    if (!serverDraft || !entry || !draft) return;

    if (draft.base && !isSameDraft(draft.base, serverDraft)) {
      dropped += 1;
      return;
    }
    if (isSameDraft(draft, serverDraft)) return;

    times[entryId] = {
      time1: draft.time1 ?? '',
      time2: draft.time2 ?? '',
      dnf: Boolean(draft.dnf),
      dns: Boolean(draft.dns),
      dsq: Boolean(draft.dsq),
    };
    restored += 1;
  });

  return { times, restored, dropped };
};

export const CONFLICT_FIELDS = [
  ['time1', 'Jízda 1'],
  ['time2', 'Jízda 2'],
  ['dnf', 'DNF'],
  ['dns', 'DNS'],
  ['dsq', 'DSQ'],
];

export const formatConflictValue = (value) => {
  if (value == null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Ano' : 'Ne';
  return String(value);
};

/**
 * Šipka nahoru/dolů při zadávání časů: index nejbližšího řádku ve směru
 * `direction` (-1 nahoru, +1 dolů), jehož políčko jde vyplnit. Řádky se
 * zamčeným políčkem (DNF/DNS/DSQ, zamčené kolo) se přeskočí. Za okrajem
 * seznamu zůstane fokus, kde je (null).
 */
export const findRowInDirection = (list, currentIndex, direction, isEnabled) => {
  for (
    let index = currentIndex + direction;
    index >= 0 && index < list.length;
    index += direction
  ) {
    if (isEnabled(list[index])) return index;
  }
  return null;
};
