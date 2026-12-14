// Výběr příjemců hromadného e-mailu (bez Reactu).
import { splitContacts } from '../Contacts/contacts.js';
import { czechPlural } from '../../../utils/races.js';
import { mailContent } from './mails.js';

const ids = (contacts) => contacts.map(({ id }) => id);

/** Skupiny k hromadnému zaškrtnutí: podle druhu kontaktu a vlastní. Prázdné se nenabízejí. */
export const recipientGroups = (contacts, groups) => {
  const { officials, clubs, others } = splitContacts(contacts);
  return [
    { key: 'all', label: 'Všichni', ids: ids(contacts) },
    { key: 'officials', label: 'Soutěžní výbor', ids: ids(officials) },
    { key: 'clubs', label: 'Kluby', ids: ids(clubs) },
    { key: 'others', label: 'Jen e-maily', ids: ids(others) },
    ...groups.map((group) => ({
      key: `group-${group.id}`,
      label: group.name,
      ids: group.contact_ids,
    })),
  ].filter((group) => group.ids.length > 0);
};

/** Skupina je zaškrtnutá, když jsou vybraní všichni její členové. */
export const isGroupSelected = (group, selectedIds) =>
  group.ids.every((id) => selectedIds.includes(id));

/** Zaškrtnutí přidá celou skupinu, odškrtnutí celou odebere. */
export const toggleGroup = (group, selectedIds) =>
  isGroupSelected(group, selectedIds)
    ? selectedIds.filter((id) => !group.ids.includes(id))
    : [...new Set([...selectedIds, ...group.ids])];

/**
 * Adresy z textu tak, jak je kopíruje Gmail („Jan Vzorový <jan@…>, …“) i Outlook
 * („Vzorový, Jan <jan@…>; …“), nebo jen oddělené čárkou či mezerou. Co není
 * adresa, projde dál a server to odmítne – překlep se nesmí tiše ztratit.
 */
export const parseEmails = (text) =>
  text
    .split(text.includes(';') ? /[;\n]/ : /[,\n]/)
    .flatMap((part) => part.match(/<([^<>\s]+)>/)?.[1] ?? part.split(/[\s,]+/))
    .filter(Boolean);

const normalized = (email) => email.trim().toLowerCase();

/**
 * Adresy, kterým stejný text odešel nebo mohl odejít. Stejně rozhoduje server;
 * ten zná celou historii, tady je jen posledních pár desítek e-mailů.
 */
const receivedEmails = (form, { mode, mails }) => {
  const { subject, body } = mailContent(form);
  return new Set(
    mails
      .filter(
        (mail) =>
          mail.audience !== 'test' &&
          mail.status !== 'failed' &&
          (mail.status !== 'dry_run' || mode === 'dry_run') &&
          mail.subject === subject &&
          mail.body === body,
      )
      .flatMap((mail) => mail.recipients.filter((email) => !mail.refused.includes(email)))
      .map(normalized),
  );
};

/**
 * Kolik adres je vybraných a kolika z nich e-mail opravdu odejde. Stejná
 * adresa u výboru i klubu se počítá jednou.
 * @returns {{selected: number, remaining: number}}
 */
export const countRecipients = (contacts, form, overview) => {
  const chosen = contacts.filter(({ id }) => form.contactIds.includes(id));
  const emails = new Set(
    [...chosen.map(({ email }) => email), ...parseEmails(form.extraEmails)].map(normalized),
  );
  const received = receivedEmails(form, overview);
  return {
    selected: emails.size,
    remaining: [...emails].filter((email) => !received.has(email)).length,
  };
};

/** „27 příjemců“ */
export const recipientsCount = (count) =>
  `${count} ${czechPlural(count, ['příjemce', 'příjemci', 'příjemců'])}`;

/** „27 příjemcům“ */
export const recipientsDative = (count) =>
  `${count} ${czechPlural(count, ['příjemci', 'příjemcům', 'příjemcům'])}`;

/** Kolik vybraných se vynechá; u nepotvrzeného odeslání není jisté, že e-mail dostali. */
export const skippedNote = (count) =>
  `Vynecháno: ${recipientsCount(count)}, stejný e-mail už jim odešel nebo mohl odejít.`;
