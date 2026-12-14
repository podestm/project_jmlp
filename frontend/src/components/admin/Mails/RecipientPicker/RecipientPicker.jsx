import { Checkbox, Field, Input } from '../../../ms/index.js';
import { ContactPicker } from '../../Contacts/ContactPicker/ContactPicker.jsx';
import { isGroupSelected, recipientGroups, toggleGroup } from '../recipients.js';
import styles from './RecipientPicker.module.css';

/** Příjemci e-mailu: celé skupiny, jednotlivé kontakty a jednorázové adresy. */
export function RecipientPicker({
  contacts,
  groups,
  contactIds,
  extraEmails,
  onContactsChange,
  onExtraEmailsChange,
}) {
  return (
    <div className={styles.recipients}>
      <fieldset className={styles.groups}>
        <legend className={styles.legend}>Příjemci</legend>
        {recipientGroups(contacts, groups).map((group) => (
          <Checkbox
            key={group.key}
            label={`${group.label} (${group.ids.length})`}
            checked={isGroupSelected(group, contactIds)}
            onChange={() => onContactsChange(toggleGroup(group, contactIds))}
          />
        ))}
      </fieldset>
      <ContactPicker
        label="Vybrané kontakty"
        contacts={contacts}
        selectedIds={contactIds}
        onChange={onContactsChange}
      />
      <Field label="Další adresy">
        <Input
          size="sm"
          placeholder="jan@example.com, eva@example.com"
          value={extraEmails}
          onChange={(event) => onExtraEmailsChange(event.target.value)}
        />
      </Field>
    </div>
  );
}
