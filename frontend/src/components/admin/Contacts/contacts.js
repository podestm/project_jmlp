// Čisté funkce správy kontaktů – bez Reactu, s testem.
import { czechPlural } from '../../../utils/races.js';

export const CONTACT_KINDS = [
  { value: 'official', label: 'Soutěžní výbor' },
  { value: 'club', label: 'Klub' },
];

/** Prázdný formulář nového kontaktu. */
export const emptyContactForm = () => ({ kind: 'club', name: '', position: '', email: '' });

/** Formulář úpravy podle uloženého kontaktu. */
export const contactForm = (contact) => ({
  kind: contact.kind,
  name: contact.name,
  position: contact.position ?? '',
  email: contact.email,
});

/** Tělo požadavku: funkci má jen člen výboru. */
export const contactPayload = (formData) => ({
  kind: formData.kind,
  name: formData.name,
  position: formData.kind === 'official' ? formData.position : null,
  email: formData.email,
});

/** Výbor v pořadí z webu, kluby abecedně (stejně je řadí stránka Kontakty). */
export const splitContacts = (contacts) => ({
  officials: contacts.filter((contact) => contact.kind === 'official'),
  clubs: contacts
    .filter((contact) => contact.kind === 'club')
    .sort((a, b) => a.name.localeCompare(b.name, 'cs')),
});

/** „3 ve výboru · 25 klubů“ */
export const contactsMeta = (contacts) => {
  const { officials, clubs } = splitContacts(contacts);
  return `${officials.length} ve výboru · ${clubs.length} ${czechPlural(clubs.length, ['klub', 'kluby', 'klubů'])}`;
};
