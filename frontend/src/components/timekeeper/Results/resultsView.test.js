import { describe, expect, it } from 'vitest';
import { formatLoss, hasAnyResult, missingRacesText, sharedRanks } from './resultsView.js';

describe('missingRacesText', () => {
  it('is empty when no race is missing', () => {
    expect(missingRacesText([])).toBeNull();
  });

  it('names an unpublished race separately from a race without results', () => {
    const text = missingRacesText([
      { race_nr: 'JMLP2026-01', datum: '2026-10-03', published: true },
      { race_nr: 'JMLP2026-02', datum: null, published: false },
    ]);

    expect(text).toMatch(/bez výsledků v aplikaci: JMLP2026-01 \(.+\)\./);
    expect(text).toContain('V pořadí chybí nepublikované závody: JMLP2026-02.');
  });
});

describe('výsledky v časomíře', () => {
  it('ztráta: vítěz, plus na vítěze, bez času pomlčka', () => {
    expect(formatLoss({ display_rank: 1, display_diff: null })).toBe('vítěz');
    expect(formatLoss({ display_rank: 2, display_diff: 0.523 })).toBe('+0.52');
    expect(formatLoss({ display_rank: null, display_diff: null })).toBe('—');
  });

  it('dělená místa', () => {
    expect([
      ...sharedRanks([
        { display_rank: 1 },
        { display_rank: 4 },
        { display_rank: 4 },
        { display_rank: null },
        { display_rank: null },
      ]),
    ]).toEqual([4]);
  });

  it('kategorie bez jediného času', () => {
    expect(hasAnyResult([{ time1: null, time2: null, time_sum: null, status: null }])).toBe(false);
    expect(hasAnyResult([{ time1: 30.1 }])).toBe(true);
    expect(hasAnyResult([{ status: 'DNS' }])).toBe(true);
  });
});
