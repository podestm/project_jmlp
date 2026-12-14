// Čisté funkce správy kontaktů – bez Reactu, s testem.
import { czechPlural } from '../../../utils/races.js';
import { normalizeForSearch } from '../../../utils/text.js';

export const CONTACT_KINDS = [
  { value: 'official', label: 'Soutěžní výbor' },
  { value: 'club', label: 'Klub' },
  // Na veřejné stránce Kontakty není, jen dostává hromadné e-maily.
  { value: 'other', label: 'Jen e-maily' },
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

/** Tělo požadavku: klub funkci nemá. */
export const contactPayload = (formData) => ({
  kind: formData.kind,
  name: formData.name,
  position: formData.kind === 'club' ? null : formData.position,
  email: formData.email,
});

const byName = (a, b) => a.name.localeCompare(b.name, 'cs');

/** Výbor v pořadí z webu, kluby abecedně (stejně je řadí stránka Kontakty); ostatní abecedně. */
export const splitContacts = (contacts) => ({
  officials: contacts.filter((contact) => contact.kind === 'official'),
  clubs: contacts.filter((contact) => contact.kind === 'club').sort(byName),
  others: contacts.filter((contact) => contact.kind === 'other').sort(byName),
});

/** „3 ve výboru · 25 klubů“, případně i „· 2 jen e-maily“ */
export const contactsMeta = (contacts) => {
  const { officials, clubs, others } = splitContacts(contacts);
  const meta = `${officials.length} ve výboru · ${clubs.length} ${czechPlural(clubs.length, ['klub', 'kluby', 'klubů'])}`;
  return others.length > 0 ? `${meta} · ${others.length} jen e-maily` : meta;
};

/** Kontakty podle hledání ve jménu, funkci a e-mailu, bez ohledu na diakritiku. */
export const searchContacts = (contacts, query) => {
  const needle = normalizeForSearch(query);
  return contacts.filter(({ name, position, email }) =>
    normalizeForSearch(`${name} ${position ?? ''} ${email}`).includes(needle),
  );
};

/** „5 kontaktů“ */
export const contactCount = (count) =>
  `${count} ${czechPlural(count, ['kontakt', 'kontakty', 'kontaktů'])}`;
