// Výsledky v časomíře (TkVysledky): čisté funkce nad seřazenými řádky
// z rankEntriesByTime. Pořadí samo počítá utils/results.js.
import { formatDateLong } from '../../../utils/date.js';
import { isPublished } from '../../../utils/races.js';

/**
 * Upozornění, které závody v pořadí poháru chybí a proč; null = nechybí žádný.
 * Koncept výsledky má, jen se nepočítá, dokud ho admin nepublikuje – obsluha
 * by jinak hledala ztracené časy.
 */
export const missingRacesText = (missing) => {
  const list = (races) =>
    races
      .map((race) =>
        race.datum ? `${race.race_nr} (${formatDateLong(race.datum)})` : race.race_nr,
      )
      .join(', ');
  const drafts = missing.filter((race) => !isPublished(race));
  const withoutResults = missing.filter(isPublished);
  return (
    [
      withoutResults.length > 0 &&
        `V pořadí chybí závody bez výsledků v aplikaci: ${list(withoutResults)}.`,
      drafts.length > 0 && `V pořadí chybí nepublikované závody: ${list(drafts)}.`,
    ]
      .filter(Boolean)
      .join(' ') || null
  );
};

/** Ztráta na vítěze „+0.52“; vítěz „vítěz“, bez času pomlčka. */
export const formatLoss = (entry) => {
  if (entry.display_rank === 1) return 'vítěz';
  return entry.display_diff != null ? `+${entry.display_diff.toFixed(2)}` : '—';
};

/** Pořadí, která sdílí víc závodníků (stejný čas) – „Dělené 4. místo“. */
export const sharedRanks = (ranked) => {
  const counts = new Map();
  ranked.forEach((entry) => {
    if (entry.display_rank != null)
      counts.set(entry.display_rank, (counts.get(entry.display_rank) || 0) + 1);
  });
  return new Set([...counts].filter(([, n]) => n > 1).map(([rank]) => rank));
};

/** Má kategorie aspoň jeden zapsaný čas nebo příznak? */
export const hasAnyResult = (entries) =>
  entries.some(
    (entry) => entry.time1 != null || entry.time2 != null || entry.time_sum != null || entry.status,
  );
