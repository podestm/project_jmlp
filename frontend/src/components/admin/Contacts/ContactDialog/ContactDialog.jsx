import { Button, Field, Input, Modal, RadioTiles } from '../../../ms/index.js';
import { CONTACT_KINDS } from '../contacts.js';
import styles from './ContactDialog.module.css';

/** Nový kontakt, nebo úprava existujícího. Funkci má jen člen výboru. */
export default function ContactDialog({
  editing,
  formData,
  setFormData,
  saving,
  onSubmit,
  onClose,
}) {
  const set = (name, value) => setFormData({ ...formData, [name]: value });
  const formId = 'kontakt-formular';
  const isOfficial = formData.kind === 'official';

  return (
    <Modal
      open
      size="sm"
      title={editing ? `Upravit kontakt ${editing.name}` : 'Nový kontakt'}
      onClose={onClose}
      footer={
        <>
          <Button data-cancel onClick={onClose}>
            Zrušit
          </Button>
          <Button type="submit" form={formId} variant="primary" icon="check" busy={saving}>
            {editing ? 'Uložit změny' : 'Přidat kontakt'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={onSubmit}>
        <RadioTiles
          label="Patří do"
          options={CONTACT_KINDS}
          value={formData.kind}
          onChange={(value) => set('kind', value)}
        />
        <Field label={isOfficial ? 'Jméno' : 'Název klubu'} required>
          <Input
            size="sm"
            required
            value={formData.name}
            onChange={(event) => set('name', event.target.value)}
          />
        </Field>
        {isOfficial && (
          <Field label="Funkce">
            <Input
              size="sm"
              value={formData.position}
              onChange={(event) => set('position', event.target.value)}
            />
          </Field>
        )}
        <Field label="E-mail" required>
          <Input
            type="email"
            size="sm"
            required
            value={formData.email}
            onChange={(event) => set('email', event.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
