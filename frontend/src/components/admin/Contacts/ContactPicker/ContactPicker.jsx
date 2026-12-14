import { useState } from 'react';
import { Button, Checkbox, Cluster, Input } from '../../../ms/index.js';
import { searchContacts, splitContacts } from '../contacts.js';
import styles from './ContactPicker.module.css';

const SECTIONS = [
  { key: 'officials', label: 'Soutěžní výbor' },
  { key: 'clubs', label: 'Kluby' },
  { key: 'others', label: 'Jen e-maily' },
];

/**
 * Výběr kontaktů zaškrtnutím, s hledáním. Hledání výběr nemění: kontakt
 * skrytý filtrem zůstává vybraný.
 * @param {number[]} selectedIds
 * @param {(ids: number[]) => void} onChange
 */
export function ContactPicker({ label, contacts, selectedIds, onChange }) {
  const [query, setQuery] = useState('');
  const shown = searchContacts(contacts, query);
  const sections = splitContacts(shown);

  const toggle = (id) =>
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter((selectedId) => selectedId !== id)
        : [...selectedIds, id],
    );

  return (
    <fieldset className={styles.picker}>
      <legend className={styles.legend}>{`${label} (${selectedIds.length})`}</legend>
      <Cluster gap={3} className={styles.tools}>
        <Input
          type="search"
          size="sm"
          aria-label="Hledat kontakt"
          placeholder="Hledat kontakt…"
          className={styles.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          // Enter v hledání nesmí odeslat okolní formulář (zkušební e-mail, skupinu).
          onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
        />
        <Button size="sm" disabled={selectedIds.length === 0} onClick={() => onChange([])}>
          Zrušit výběr
        </Button>
      </Cluster>
      <div className={styles.list}>
        {shown.length === 0 && <p className={styles.empty}>Žádný kontakt neodpovídá hledání</p>}
        {SECTIONS.filter(({ key }) => sections[key].length > 0).map(({ key, label: heading }) => (
          <div key={key}>
            <p className={styles.heading}>{heading}</p>
            <div className={styles.contacts}>
              {sections[key].map((contact) => (
                <Checkbox
                  key={contact.id}
                  label={contact.name}
                  description={[contact.position, contact.email].filter(Boolean).join(' · ')}
                  checked={selectedIds.includes(contact.id)}
                  onChange={() => toggle(contact.id)}
                  className={styles.contact}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
