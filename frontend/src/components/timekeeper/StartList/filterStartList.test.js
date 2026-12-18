import { describe, expect, it } from 'vitest';
import { filterStartList } from './filterStartList.js';

const entry = (number, racer_surname, racer_name, club_name) => ({
  id: number,
  race_number_actual: number,
  race_number_display: `B${number}`,
  racer_surname,
  racer_name,
  club_name,
});

const GROUPS = [
  { key: 1, entries: [entry(1, 'Hrušková', 'Ema', 'Vzorov'), entry(10, 'Lipová', 'Nela', null)] },
  { key: 'none-', entries: [entry(21, 'Habr', 'Matěj', 'Vzorov')] },
];

const foundIds = (filter) =>
  filterStartList(GROUPS, { query: '', categoryKey: '', ...filter }).flatMap((group) =>
    group.entries.map(({ id }) => id),
  );

describe('filterStartList', () => {
  it('returns the whole list without a filter', () => {
    expect(filterStartList(GROUPS, { query: ' ', categoryKey: '' })).toEqual(GROUPS);
  });

  it('finds a name or a club regardless of case and diacritics', () => {
    expect(foundIds({ query: 'hrusk' })).toEqual([1]);
    expect(foundIds({ query: 'VZOROV' })).toEqual([1, 21]);
  });

  it('requires every word to match', () => {
    expect(foundIds({ query: 'matej vzorov' })).toEqual([21]);
    expect(foundIds({ query: 'nela vzorov' })).toEqual([]);
  });

  it('matches a bib number or a system code only as a whole', () => {
    expect(foundIds({ query: '1' })).toEqual([1]);
    expect(foundIds({ query: 'b10' })).toEqual([10]);
  });

  it('keeps the edited row visible whatever the filter says', () => {
    expect(foundIds({ query: 'habr', keepId: 10 })).toEqual([10, 21]);
    expect(foundIds({ categoryKey: 'none-', keepId: 10 })).toEqual([10, 21]);
  });

  it('narrows the list to one category and drops empty ones', () => {
    expect(foundIds({ categoryKey: '1' })).toEqual([1, 10]);
    expect(filterStartList(GROUPS, { query: 'habr', categoryKey: '' })).toHaveLength(1);
    expect(foundIds({ query: 'habr', categoryKey: '1' })).toEqual([]);
  });
});
