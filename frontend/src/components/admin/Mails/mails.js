// Pravidla obrazovky hromadných e-mailů (bez Reactu).
const STATUSES = {
  sent: { label: 'Odesláno', tone: 'open', icon: 'check' },
  pending: { label: 'Nepotvrzeno', tone: 'dry', icon: 'question' },
  failed: { label: 'Neodesláno', tone: 'closed', icon: 'close' },
  dry_run: { label: 'Nanečisto', tone: 'neutral', icon: 'pencil' },
};

/** Nový e-mail; zkouška i odpovědi jdou předem na adresu správce. */
export const emptyMail = ({ replyTo = '', email = '' } = {}) => ({
  contactIds: [],
  extraEmails: '',
  subject: '',
  body: '',
  replyTo,
  email,
});

/** Štítek stavu; část odmítnutých adres má přednost před „Odesláno“. */
export const mailStatus = ({ status, refused }) =>
  status === 'sent' && refused.length > 0
    ? { label: 'Odesláno jen části', tone: 'dry', icon: 'warning' }
    : STATUSES[status];

/** Obsah e-mailu tak, jak ho uloží server (schemas.MailContent) – jinak by zkouška nesouhlasila. */
export const mailContent = ({ subject, body, replyTo }) => ({
  subject: subject.trim().split(/\s+/).join(' '),
  body: body.replace(/\r\n/g, '\n').trim(),
  reply_to: replyTo.trim(),
});

/**
 * Přesně tenhle text se stejnou adresou pro odpovědi už někdo poslal jako
 * zkušební (server to kontroluje také).
 * Zkouška nanečisto platí jen tam, kde se nanečisto i odesílá.
 */
export const isTested = (form, { mode, mails }) => {
  const testedStatus = mode === 'dry_run' ? 'dry_run' : 'sent';
  const { subject, body, reply_to } = mailContent(form);
  return mails.some(
    (mail) =>
      mail.audience === 'test' &&
      mail.status === testedStatus &&
      mail.subject === subject &&
      mail.body === body &&
      mail.reply_to === reply_to,
  );
};
