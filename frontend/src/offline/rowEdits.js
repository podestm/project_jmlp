// Úprava řádku startovky (jméno, oddíl, ročník, startovní číslo, dres) čekající
// ve frontě: co z ní uvidí obrazovky, než ji server potvrdí.
import { normalizeRaceNumberCode } from '../utils/raceNumbers.js';
import { timekeeperDb } from './db.js';

const ROW_ENDPOINT = /^\/api\/timekeeper\/start-list\/(-?\d+)$/;
const OPTIONS_ENDPOINT = '/api/timekeeper/race-number-options';
const UNSYNCED_STATUSES = ['pending', 'failed', 'processing'];
const ROW_FIELDS = [
  'start_number',
  'racer_name',
  'racer_surname',
  'racer_year',
  'racer_sex',
  'club_name',
];

// Co úpravou vzniká odvozeně: dres podle systémového čísla, kategorie podle ročníku.
const DERIVED_FIELDS = [
  'race_number_display',
  'race_number_id',
  'race_number_actual',
  'set_color',
  'set_number',
  'category_id',
  'category_name',
  'category_display_name',
  'category_sex',
  'category_rank',
];

/** Údaje řádku, které úprava mění - bez časů, vyřazení a revize. */
export const rowFieldsOf = (row) =>
  Object.fromEntries(
    [...ROW_FIELDS, ...DERIVED_FIELDS].filter((field) => field in row).map((f) => [f, row[f]]),
  );

/**
 * Údaje, které naposledy platily na serveru. U řádku s čekající úpravou je drží
 * `confirmed_row`, aby se po odmítnutí měl kam vrátit.
 */
export const confirmedRowOf = (row) => row.confirmed_row ?? rowFieldsOf(row);

/** Řádek, který zápis upravuje (ne jeho čas ani vyřazení), jinak null. */
export const editedRowId = (method, endpoint = '') => {
  if ((method || '').toUpperCase() !== 'PUT') return null;
  const match = (endpoint || '').match(ROW_ENDPOINT);
  return match ? Number(match[1]) : null;
};

const getRaceNumberOptions = async () => {
  const rows = await timekeeperDb.cache.where('key').startsWith(OPTIONS_ENDPOINT).toArray();
  return rows.find((row) => Array.isArray(row.data))?.data ?? [];
};

/**
 * Pole řádku po úpravě. Se systémovým číslem se mění i dres a barva sady;
 * kategorii podle nového ročníku dopočítá až server.
 */
export const rowEditChanges = async (payload) => {
  const changes = {};
  for (const field of ROW_FIELDS) {
    if (payload && field in payload) changes[field] = payload[field];
  }
  if (!payload || !('race_number_display' in payload)) return changes;

  const code = normalizeRaceNumberCode(payload.race_number_display) || null;
  const option = code
    ? (await getRaceNumberOptions()).find(
        (item) => normalizeRaceNumberCode(item.display_number) === code,
      )
    : null;
  changes.race_number_display = code;
  changes.race_number_id = option?.id ?? null;
  // Bez číselníku v zařízení se dres pozná z označení: B12 je dres 12.
  changes.race_number_actual = option?.actual_number ?? (code ? Number(code.slice(1)) : null);
  if (option || !code) {
    changes.set_color = option?.set_color ?? null;
    changes.set_number = option?.set_number ?? null;
  }
  return changes;
};

const getUnsentInOrder = () =>
  timekeeperDb.syncQueue.where('status').anyOf(UNSYNCED_STATUSES).sortBy('created_at');

export const hasQueuedRowEdit = async (entryId) =>
  (await getUnsentInOrder()).some((item) => editedRowId(item.method, item.endpoint) === entryId);

/** Doplní do řádků ze serveru úpravy, které ve frontě teprve čekají. */
export const withQueuedRowEdits = async (rows) => {
  const queued = await getUnsentInOrder();
  const changesById = new Map();
  for (const item of queued) {
    const id = editedRowId(item.method, item.endpoint);
    if (id == null) continue;
    changesById.set(id, { ...changesById.get(id), ...(await rowEditChanges(item.payload)) });
  }
  if (!changesById.size) return rows;
  return rows.map((row) => {
    const changes = changesById.get(Number(row?.id));
    return changes ? { ...row, ...changes, confirmed_row: confirmedRowOf(row) } : row;
  });
};
