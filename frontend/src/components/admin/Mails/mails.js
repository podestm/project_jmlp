// Pravidla obrazovky hromadných e-mailů (bez Reactu).
import { czechPlural } from '../../../utils/races.js';

export const AUDIENCE_LABELS = {
  all: 'Všichni',
  clubs: 'Kluby',
  // Krátce: dlouhý název se na mobilu do dlaždice výběru nevejde.
  officials: 'Výbor',
  test: 'Zkušební',
};

const STATUSES = {
  sent: { label: 'Odesláno', tone: 'open', icon: 'check' },
  pending: { label: 'Nepotvrzeno', tone: 'dry', icon: 'question' },
  failed: { label: 'Neodesláno', tone: 'closed', icon: 'close' },
  dry_run: { label: 'Nanečisto', tone: 'neutral', icon: 'pencil' },
};

export const emptyMail = (email = '') => ({ audience: 'all', subject: '', body: '', email });

/** Štítek stavu; část odmítnutých adres má přednost před „Odesláno“. */
export const mailStatus = ({ status, refused }) =>
  status === 'sent' && refused.length > 0
    ? { label: 'Odesláno jen části', tone: 'dry', icon: 'warning' }
    : STATUSES[status];

/** Předmět a text tak, jak je uloží server (schemas.MailContent) – jinak by zkouška nesouhlasila. */
export const mailContent = ({ subject, body }) => ({
  subject: subject.trim().split(/\s+/).join(' '),
  body: body.replace(/\r\n/g, '\n').trim(),
});

/**
 * Přesně tenhle text už někdo poslal jako zkušební (server to kontroluje také).
 * Zkouška nanečisto platí jen tam, kde se nanečisto i odesílá.
 */
export const isTested = (form, { mode, mails }) => {
  const testedStatus = mode === 'dry_run' ? 'dry_run' : 'sent';
  const { subject, body } = mailContent(form);
  return mails.some(
    (mail) =>
      mail.audience === 'test' &&
      mail.status === testedStatus &&
      mail.subject === subject &&
      mail.body === body,
  );
};

/** „27 příjemcům“ */
export const recipientsDative = (count) =>
  `${count} ${czechPlural(count, ['příjemci', 'příjemcům', 'příjemcům'])}`;

/** Skupiny příjemců pro výběr: „Kluby (25)“. */
export const audienceOptions = (counts) =>
  ['all', 'clubs', 'officials'].map((value) => ({
    value,
    label: `${AUDIENCE_LABELS[value]} (${counts[value]})`,
  }));
