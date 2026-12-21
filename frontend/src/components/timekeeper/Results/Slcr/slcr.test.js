import { beforeEach, describe, expect, it } from 'vitest';
import {
  categoryState,
  chipMark,
  configProblems,
  createConfirm,
  createdMessage,
  missingCount,
  publishConfirm,
  racersText,
  formatSlcrDate,
  formatStartTime,
  planRow,
  planSummary,
  readSlcrChoice,
  sentMessage,
  slcrErrorText,
  storeSlcrChoice,
  publishAllConfirm,
  raceOptions,
  splitPublishable,
} from './slcr.js';

describe('slcr', () => {
  beforeEach(() => localStorage.clear());

  it('chyba bere detail z backendu', () => {
    expect(slcrErrorText({ detail: 'Akce neexistuje', message: 'API Error: 502' })).toBe(
      'Akce neexistuje',
    );
    expect(slcrErrorText(new Error('Vyžaduje připojení'))).toBe('Vyžaduje připojení');
    expect(slcrErrorText(null)).toBe('Neznámá chyba');
  });

  it('datum a čas startu česky', () => {
    expect(formatSlcrDate('2027-01-09')).toBe('9. 1. 2027');
    expect(formatSlcrDate('')).toBe('');
    expect(formatStartTime('09:30:00')).toBe('9:30');
    expect(formatStartTime(undefined)).toBe('');
  });

  it('řekne, co v nastavení chybí', () => {
    expect(configProblems(null)).toEqual([]);
    expect(configProblems({ token: true, login: true })).toEqual([]);
    expect(configProblems({ token: false, login: false })).toHaveLength(2);
    expect(configProblems({ token: true, login: false })[0]).toMatch(/SLCR_USERNAME/);
  });

  it('řádek náhledu u zakládaného závodu', () => {
    const row = planRow({
      category_id: 5,
      name: 'Žačky',
      action: 'create',
      input: { codex: '5', category: { manual: { sex: 'Female', yearFrom: 2012, yearTo: 2012 } } },
    });
    expect(row).toMatchObject({
      codex: '5',
      sex: 'Ženy',
      years: '2012',
      action: 'create',
      slcrName: '',
    });
  });

  it('řádek náhledu u existujícího závodu s jiným názvem', () => {
    const row = planRow({ category_id: 6, name: 'Žáci', action: 'codex', slcr_name: 'Žáci U14' });
    expect(row).toMatchObject({ codex: '6', sex: '', years: '', slcrName: 'Žáci U14' });
  });

  it('souhrn náhledu', () => {
    const summary = planSummary({
      event: { category_mode: 'Manual' },
      items: [
        { action: 'create', input: { startTime: '10:00:00' } },
        { action: 'codex' },
        { action: 'keep' },
      ],
    });
    expect(summary).toEqual({
      total: 3,
      toCreate: 1,
      toCodex: 1,
      toChoose: 0,
      kept: 1,
      skipped: 0,
      changes: 2,
      manual: true,
      startTime: '10:00',
    });
    expect(planSummary(null)).toMatchObject({ total: 0, changes: 0, manual: false });
  });

  it('hlášky po založení a odeslání', () => {
    expect(createdMessage({ created: 3, codex_filled: 1 })).toBe(
      'Hotovo: založeno 3 závodů, doplněn kodex u 1.',
    );
    expect(createdMessage({ created: 0, codex_filled: 0 })).toBe('Všechny závody už v akci jsou.');
    expect(sentMessage({ unfinished: 2 })).toMatch(/2 startujících bez času/);
    expect(sentMessage({ unfinished: 0 })).not.toMatch(/startujících/);
  });

  it('pamatuje si akci a disciplínu pro každý závod zvlášť', () => {
    storeSlcrChoice(7, { eventId: '123', discipline: '18' });
    expect(readSlcrChoice(7)).toEqual({ eventId: 123, discipline: 18 });
    expect(readSlcrChoice(8)).toEqual({});
    localStorage.setItem('slcr_event_9', '{rozbité');
    expect(readSlcrChoice(9)).toEqual({});
  });

  it('přeskočená kategorie se nepočítá do změn', () => {
    const summary = planSummary({
      items: [
        { category_id: 1, action: 'create' },
        { category_id: 2, action: 'skip', reason: 'Na startovní listině nikdo není' },
        { category_id: 3, action: 'keep' },
      ],
    });
    expect(summary).toMatchObject({ changes: 1, kept: 1, skipped: 1 });
    expect(
      planRow({ category_id: 2, name: 'Myšáci', action: 'skip', reason: 'Nikdo' }),
    ).toMatchObject({ action: 'skip', reason: 'Nikdo' });
  });

  it('zkušební režim je v potvrzení', () => {
    const ask = createConfirm(
      { event: { name: 'Akce' } },
      { toCreate: 2, toCodex: 0, dryRun: true },
    );
    expect(ask.message).toContain('Zkušební režim');
  });

  it('stav kategorie slovy', () => {
    expect(categoryState(null)).toMatchObject({ key: 'none', label: 'Neodesláno' });
    expect(categoryState({ slcr_state: 'Draft' }).label).toBe('V evidenci, nezveřejněno');
    const at = new Date(2026, 9, 12, 9, 7).toISOString();
    expect(categoryState({ slcr_state: 'Published', published_at: at }).label).toBe(
      'Zveřejněno v 9:07',
    );
    expect(categoryState({ slcr_state: 'Published' }).label).toBe('Zveřejněno');
  });

  it('připravenost a počty česky', () => {
    expect(
      missingCount([{ time_sum: 40 }, { time_sum: null, status: 'DNS' }, { time_sum: null }]),
    ).toBe(1);
    expect([1, 3, 5].map(racersText)).toEqual(['1 závodník', '3 závodníci', '5 závodníků']);
  });

  it('značka čipu a potvrzení opravy', () => {
    expect(chipMark({ slcr_state: 'Published' })).toMatchObject({ icon: 'check', tone: 'done' });
    expect(chipMark({ slcr_state: 'Checked' })).toMatchObject({ tone: 'pending' });
    expect(chipMark({ slcr_state: null })).toBeNull();
    const ask = publishConfirm({
      categoryName: 'Žáci',
      eventName: 'JMLP Hlubočky',
      correction: true,
    });
    expect(ask.title).toBe('Opravit výsledky kategorie Žáci v SLČR?');
    expect(ask.message).toContain('„JMLP Hlubočky“');
    expect(ask.message).toContain('nahradí');
  });
});

describe('publishing all categories', () => {
  const item = (name, id, extra) => ({ name, ready: true, slcr_race_id: id, ...extra });

  it('skips categories that share one evidence race', () => {
    const { todo, skipped } = splitPublishable([item('A', 1), item('B', 1), item('C', 2)]);
    expect(todo.map((c) => c.name)).toEqual(['C']);
    expect(skipped).toHaveLength(2);
  });

  it('treats replacing published results as destructive and names other targets', () => {
    const ask = publishAllConfirm({
      eventName: 'Akce',
      todo: [item('A', 1, { slcr_state: 'Published', slcr_race_name: 'Závod X' })],
      skipped: [],
    });
    expect(ask.danger).toBe(true);
    expect(ask.message).toContain('A → Závod X');
  });

  it('does not offer a race carrying the codex of another category', () => {
    const races = [
      { id: 1, codex: '0009' },
      { id: 2, codex: '8209' },
      { id: 3, codex: '' },
    ];
    const items = [{ category_id: 8 }, { category_id: 9 }];
    expect(raceOptions(races, 8, items).map((race) => race.id)).toEqual([2, 3]);
  });
});
