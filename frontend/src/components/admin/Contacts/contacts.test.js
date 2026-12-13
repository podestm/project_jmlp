import { describe, expect, it } from 'vitest';
import { contactPayload, contactsMeta, splitContacts } from './contacts.js';

const CONTACTS = [
  { id: 1, kind: 'club', name: 'Ski klub Beta', position: null, email: 'b@test.cz' },
  { id: 2, kind: 'official', name: 'Jan Vzorový', position: 'Komisař', email: 'j@example.com' },
  { id: 3, kind: 'club', name: 'Ski klub Alfa', position: null, email: 'a@test.cz' },
];

describe('contacts', () => {
  it('keeps the committee order and sorts clubs alphabetically', () => {
    const { officials, clubs } = splitContacts(CONTACTS);

    expect(officials.map((contact) => contact.id)).toEqual([2]);
    expect(clubs.map((contact) => contact.name)).toEqual(['Ski klub Alfa', 'Ski klub Beta']);
  });

  it('summarises the committee and clubs', () => {
    expect(contactsMeta(CONTACTS)).toBe('1 ve výboru · 2 kluby');
  });

  it('sends a position only for a committee member', () => {
    const club = { kind: 'club', name: 'X', position: 'zbytek', email: 'x@test.cz' };

    expect(contactPayload(club).position).toBeNull();
    expect(contactPayload({ ...club, kind: 'official' }).position).toBe('zbytek');
  });
});
