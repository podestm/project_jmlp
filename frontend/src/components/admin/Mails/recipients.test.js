import { describe, expect, it } from 'vitest';
import {
  countRecipients,
  isGroupSelected,
  parseEmails,
  recipientGroups,
  toggleGroup,
} from './recipients.js';

const CONTACTS = [
  { id: 1, kind: 'official', name: 'Jan Vzorový', email: 'jan@example.com' },
  { id: 2, kind: 'club', name: 'Ski klub Alfa', email: 'JAN@example.com' },
  { id: 3, kind: 'club', name: 'Ski klub Beta', email: 'beta@test.cz' },
];
const GROUPS = [
  { id: 7, name: 'Pořadatelé', contact_ids: [1, 3] },
  { id: 8, name: 'Prázdná', contact_ids: [] },
];

describe('recipients', () => {
  it('offers built-in and custom groups that have members', () => {
    expect(recipientGroups(CONTACTS, GROUPS).map(({ label }) => label)).toEqual([
      'Všichni',
      'Soutěžní výbor',
      'Kluby',
      'Pořadatelé',
    ]);
  });

  it('adds the whole group and removes it again', () => {
    const clubs = { ids: [2, 3] };

    expect(toggleGroup(clubs, [1, 2])).toEqual([1, 2, 3]);
    expect(toggleGroup(clubs, [1, 2, 3])).toEqual([1]);
    expect(isGroupSelected(clubs, [1, 2])).toBe(false);
  });

  it('reads pasted addresses with any separator', () => {
    expect(parseEmails(' a@test.cz, b@test.cz c@test.cz\nd@test.cz ')).toHaveLength(4);
    expect(parseEmails('a@test.cz;b@test.cz')).toEqual(['a@test.cz', 'b@test.cz']);
    expect(parseEmails('  ')).toEqual([]);
  });

  it('takes only the address when names are pasted too', () => {
    const expected = ['jan@example.com', 'eva@test.cz'];

    expect(parseEmails('Jan Vzorový <jan@example.com>, eva@test.cz')).toEqual(expected);
    expect(parseEmails('Vzorový, Jan <jan@example.com>; Zkušební, Eva <eva@test.cz>')).toEqual(
      expected,
    );
  });

  it('keeps a typo so that the server can report it', () => {
    expect(parseEmails('jan.example.com')).toEqual(['jan.example.com']);
  });

  describe('countRecipients', () => {
    const FORM = {
      subject: 'Nová sezóna',
      body: 'Ahoj',
      replyTo: '',
      contactIds: [1, 2, 3],
      extraEmails: 'Beta@test.cz, host@example.com',
    };
    const SENT = {
      audience: 'contacts',
      status: 'sent',
      subject: 'Nová sezóna',
      body: 'Ahoj',
      recipients: ['jan@example.com', 'beta@test.cz'],
      refused: ['beta@test.cz'],
    };
    const count = (mail, mode = 'live') =>
      countRecipients(CONTACTS, FORM, { mode, mails: mail ? [mail] : [] });

    it('counts a shared address once', () => {
      expect(count()).toEqual({ selected: 3, remaining: 3 });
    });

    it('leaves out who already got the same mail, but not a refused address', () => {
      expect(count(SENT)).toEqual({ selected: 3, remaining: 2 });
      expect(count({ ...SENT, status: 'pending' }).remaining).toBe(2);
    });

    it('ignores other mails, tests, failures and dry runs', () => {
      expect(count({ ...SENT, body: 'Jiný' }).remaining).toBe(3);
      expect(count({ ...SENT, audience: 'test' }).remaining).toBe(3);
      expect(count({ ...SENT, status: 'failed' }).remaining).toBe(3);
      expect(count({ ...SENT, status: 'dry_run' }).remaining).toBe(3);
      expect(count({ ...SENT, status: 'dry_run' }, 'dry_run').remaining).toBe(2);
    });
  });
});
