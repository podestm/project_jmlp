import { describe, expect, it } from 'vitest';
import { audienceOptions, isTested, mailContent, mailStatus, recipientsDative } from './mails.js';

const FORM = {
  audience: 'all',
  subject: ' Nová  sezóna ',
  body: 'Dobrý den\r\nahoj\n',
  replyTo: ' ja@example.com ',
  email: '',
};
const TEST_MAIL = {
  audience: 'test',
  status: 'sent',
  subject: 'Nová sezóna',
  body: 'Dobrý den\nahoj',
  reply_to: 'ja@example.com',
};

describe('mails', () => {
  it('normalises the content the same way as the server', () => {
    expect(mailContent(FORM)).toEqual({
      subject: 'Nová sezóna',
      body: 'Dobrý den\nahoj',
      reply_to: 'ja@example.com',
    });
  });

  it('counts only a delivered test of exactly the same text', () => {
    const live = (mail) => ({ mode: 'live', mails: [{ ...TEST_MAIL, ...mail }] });

    expect(isTested(FORM, live())).toBe(true);
    expect(isTested({ ...FORM, body: 'Dobrý den' }, live())).toBe(false);
    expect(isTested({ ...FORM, replyTo: 'preklep@example.com' }, live())).toBe(false);
    expect(isTested(FORM, live({ status: 'failed' }))).toBe(false);
    expect(isTested(FORM, live({ audience: 'clubs' }))).toBe(false);
    expect(isTested(FORM, live({ status: 'dry_run' }))).toBe(false);
    expect(isTested(FORM, { ...live({ status: 'dry_run' }), mode: 'dry_run' })).toBe(true);
  });

  it('does not call a partly refused mail sent', () => {
    expect(mailStatus({ status: 'sent', refused: [] }).label).toBe('Odesláno');
    expect(mailStatus({ status: 'sent', refused: ['a@test.cz'] }).label).toBe('Odesláno jen části');
    expect(mailStatus({ status: 'pending', refused: [] }).label).toBe('Nepotvrzeno');
  });

  it('names the number of recipients', () => {
    expect(recipientsDative(1)).toBe('1 příjemci');
    expect(recipientsDative(27)).toBe('27 příjemcům');
    expect(audienceOptions({ all: 3, clubs: 2, officials: 1 })[1]).toEqual({
      value: 'clubs',
      label: 'Kluby (2)',
    });
  });
});
