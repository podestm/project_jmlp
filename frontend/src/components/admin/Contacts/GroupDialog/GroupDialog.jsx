import { useState } from 'react';
import { Alert, Button, Field, Input, Modal } from '../../../ms/index.js';
import { ContactPicker } from '../ContactPicker/ContactPicker.jsx';
import styles from './GroupDialog.module.css';

const FORM_ID = 'skupina-formular';

/**
 * Nová skupina kontaktů, nebo úprava existující.
 * @param {object|null} group - null = nová skupina
 * @param {(group: {name: string, contact_ids: number[]}) => void} onSave
 */
export function GroupDialog({ group, error, contacts, saving, onSave, onClose }) {
  const [name, setName] = useState(group?.name ?? '');
  const [contactIds, setContactIds] = useState(group?.contact_ids ?? []);

  const handleSubmit = (event) => {
    event.preventDefault();
    onSave({ name, contact_ids: contactIds });
  };

  return (
    <Modal
      open
      title={group ? `Upravit skupinu ${group.name}` : 'Nová skupina'}
      onClose={onClose}
      footer={
        <>
          <Button data-cancel onClick={onClose}>
            Zrušit
          </Button>
          <Button type="submit" form={FORM_ID} variant="primary" icon="check" busy={saving}>
            Uložit skupinu
          </Button>
        </>
      }
    >
      <form id={FORM_ID} className={styles.form} onSubmit={handleSubmit}>
        {error && <Alert type="danger" compact title={error} />}
        <Field label="Název skupiny" required>
          <Input
            size="sm"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <ContactPicker
          label="Členové"
          contacts={contacts}
          selectedIds={contactIds}
          onChange={setContactIds}
        />
      </form>
    </Modal>
  );
}
