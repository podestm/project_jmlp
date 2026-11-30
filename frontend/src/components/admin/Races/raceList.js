// Čisté funkce obrazovky Závody (texty řádků, souhrn nad seznamem).
import { czechPlural, isPublished, raceOrder, seasonLabel } from '../../../utils/races.js';
import { formatSeasonShort } from '../../../utils/season.js';

export const registrationsWord = (count) =>
  czechPlural(count, ['přihláška', 'přihlášky', 'přihlášek']);

/** „2 závody · 1 s otevřenou registrací · 1 koncept“ (koncepty jen když nějaké jsou) */
export const listSummary = (races) => {
  const open = races.filter((race) => race.registration && isPublished(race)).length;
  const drafts = races.filter((race) => !isPublished(race)).length;
  const summary = `${races.length} ${czechPlural(races.length, ['závod', 'závody', 'závodů'])} · ${open} s otevřenou registrací`;
  if (drafts === 0) return summary;
  return `${summary} · ${drafts} ${czechPlural(drafts, ['koncept', 'koncepty', 'konceptů'])}`;
};

/**
 * Publikovaný závod se startovkou nebo výsledky už do konceptu nejde. Server to
 * hlídá také (409): startovka mohla přibýt, až když byl formulář otevřený.
 */
export const isPublicationLocked = (race) =>
  Boolean(race) && isPublished(race) && Boolean(race.has_start_list || race.results_file_id);

/** Volba filtru: „Sezóna 2026/27 — XX. ročník“ */
export const seasonOptionLabel = (seasonId) => `Sezóna ${seasonLabel(seasonId)}`;

/** Text vedle H1: vybraná sezóna, nebo „všechny sezóny“. */
export const seasonMeta = (seasonFilter) =>
  seasonFilter ? `sezóna ${formatSeasonShort(Number(seasonFilter))}` : 'všechny sezóny';

/** „JMLP2026-01“ → „1. závod sezóny“ (null bez čísla). */
export const orderLabel = (raceNr) => {
  const order = raceOrder({ race_nr: raceNr });
  return order ? `${order}. závod sezóny` : null;
};
