// Výběr závodu časomíry (TkVyberZavodu): čisté funkce nad GET /api/timekeeper/races.
import { isPublished, raceDate, startOfToday } from '../../../utils/races.js';
import { seasonIdForDate } from '../../../utils/season.js';

/**
 * Závody, které výběr nabídne: publikované a z nepublikovaných jen ty, které
 * někdo už připravuje nebo měří (startovka, vybraný závod, data v notebooku).
 *
 * @param {object[]} races
 * @param {{selectedId: string, localRaceIds: Set<string>|null}} context
 *   localRaceIds null = lokální data nejdou přečíst, raději se neskryje nic
 */
export const visibleRaces = (races, { selectedId, localRaceIds }) =>
  races.filter(
    (race) =>
      isPublished(race) ||
      race.has_start_list ||
      String(race.id) === String(selectedId) ||
      localRaceIds === null ||
      localRaceIds.has(String(race.id)),
  );

/**
 * Nadcházející (od dneška včetně, nejbližší první) a proběhlé závody
 * (nejnovější první). Závod bez data patří mezi proběhlé.
 */
export const splitRaces = (races, today = startOfToday()) => {
  const upcoming = [];
  const past = [];
  races.forEach((race) => {
    const date = raceDate(race);
    (date && date >= today ? upcoming : past).push(race);
  });
  const byDate = (a, b) => raceDate(a) - raceDate(b);
  upcoming.sort(byDate);
  past.sort((a, b) => (raceDate(b) ?? 0) - (raceDate(a) ?? 0));
  return { upcoming, past };
};

/** Závod se jede dnes? */
export const isRaceToday = (race, today = startOfToday()) => {
  const date = raceDate(race);
  return Boolean(date) && date.getTime() === today.getTime();
};

/**
 * Proběhlé závody rozdělené na nedávné (aktuální a předchozí sezóna, závod
 * bez data) a starší, které se ukážou až na požádání – jinak by výběr
 * zavalilo přes sto závodů z minulých let. Pořadí zůstává.
 */
export const splitRecentPast = (past, currentSeasonId) => {
  const oldestShown = currentSeasonId - 1;
  const recent = [];
  const older = [];
  past.forEach((race) => {
    const date = raceDate(race);
    const season = race.season_id ?? (date ? seasonIdForDate(date) : null);
    (season == null || season >= oldestShown ? recent : older).push(race);
  });
  return { recent, older };
};
