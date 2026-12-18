import { normalizeForSearch } from '../../../utils/text.js';

const matchesWord = (entry, word) =>
  normalizeForSearch(entry.race_number_actual) === word ||
  normalizeForSearch(entry.race_number_display) === word ||
  [entry.racer_surname, entry.racer_name, entry.club_name].some((text) =>
    normalizeForSearch(text).includes(word),
  );

/**
 * Zúží listinu na hledaný text a kategorii. Kategorie bez nalezeného řádku
 * vypadne celá.
 *
 * Číslo se porovnává celé („1“ nenajde 10 ani 21), jméno a oddíl stačí zčásti
 * a bez diakritiky. Víc slov musí platit zároveň („malá brno“).
 *
 * @param {Array} groups [{ key, entries, … }] z useStartList
 * @param {Object} filter
 * @param {string} filter.query hledaný text
 * @param {string} filter.categoryKey `key` skupiny jako text, '' = všechny
 * @param {number|null} [filter.keepId] řádek, který zůstane vidět vždy – právě
 *   opravovaný, jinak by hledání schovalo rozepsanou opravu a ta by se ztratila
 */
export const filterStartList = (groups, { query, categoryKey, keepId = null }) => {
  const words = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  const isKept = (entry) => keepId !== null && entry.id === keepId;
  return groups
    .map((group) => ({
      ...group,
      entries: group.entries.filter(
        (entry) =>
          isKept(entry) ||
          ((!categoryKey || String(group.key) === categoryKey) &&
            words.every((word) => matchesWord(entry, word))),
      ),
    }))
    .filter((group) => group.entries.length > 0);
};
