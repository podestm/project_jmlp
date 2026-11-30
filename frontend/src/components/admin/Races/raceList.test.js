import { describe, expect, it } from 'vitest';
import {
  isPublicationLocked,
  listSummary,
  orderLabel,
  seasonMeta,
  seasonOptionLabel,
} from './raceList.js';

describe('texty obrazovky Závody', () => {
  it('souhrn nad seznamem skloňuje', () => {
    expect(listSummary([{ registration: true }, { registration: false }])).toBe(
      '2 závody · 1 s otevřenou registrací',
    );
    expect(listSummary([])).toBe('0 závodů · 0 s otevřenou registrací');
    expect(listSummary([{ registration: false }])).toBe('1 závod · 0 s otevřenou registrací');
  });

  it('counts drafts apart and never as open for registration', () => {
    expect(
      listSummary([
        { registration: true, published: true },
        { registration: true, published: false },
      ]),
    ).toBe('2 závody · 1 s otevřenou registrací · 1 koncept');
  });

  it.each([
    ['a start list', { published: true, has_start_list: true }, true],
    ['results', { published: true, results_file_id: 3 }, true],
    ['only a race notice', { published: true, proposition_file_id: 5 }, false],
    ['nothing yet', { published: true, has_start_list: false }, false],
  ])('a published race with %s: locked for drafting = %j → %s', (_, race, locked) => {
    expect(isPublicationLocked(race)).toBe(locked);
  });

  it('never locks a draft or a new race', () => {
    expect(isPublicationLocked({ published: false, has_start_list: true })).toBe(false);
    expect(isPublicationLocked(null)).toBe(false);
  });

  it('sezóna a pořadí závodu', () => {
    expect(seasonOptionLabel(2026)).toBe('Sezóna 2026/27 — XX. ročník');
    expect(seasonMeta('')).toBe('všechny sezóny');
    expect(seasonMeta('2025')).toBe('sezóna 2025/26');
    expect(orderLabel('JMLP2026-03')).toBe('3. závod sezóny');
    expect(orderLabel('')).toBeNull();
  });
});
