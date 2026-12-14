import { Button, Field, Input, Paska, Textarea, Tooltip } from '../../../ms/index.js';
import { isTested } from '../mails.js';
import { RecipientPicker } from '../RecipientPicker/RecipientPicker.jsx';
import { countRecipients, recipientsDative } from '../recipients.js';
import styles from './MailForm.module.css';

/**
 * Nový hromadný e-mail. Odeslání formuláře (i Enter) pošle jen zkušební
 * e-mail; kontaktům jde až samostatným tlačítkem, které se odemkne po
 * zkoušce stejného textu.
 */
export function MailForm({
  overview,
  contacts,
  groups,
  form,
  setForm,
  sending,
  onSendTest,
  onSendToContacts,
}) {
  const set = (name, value) => setForm({ ...form, [name]: value });
  const { selected, remaining } = countRecipients(contacts, form, overview);
  const disabled = overview.mode === 'off' || sending !== null;
  const tested = isTested(form, overview);
  const missing =
    selected === 0
      ? 'Vyberte příjemce'
      : remaining === 0
        ? 'Všem vybraným už odešel'
        : tested
          ? null
          : 'Nejdřív pošlete zkušební e-mail';

  return (
    <form className={styles.form} onSubmit={onSendTest} aria-label="Nový e-mail">
      {/* Během odesílání nejde psát: po úspěchu se formulář vyprázdní. */}
      <fieldset className={styles.fields} disabled={sending !== null}>
        <Paska>Nový e-mail</Paska>
        <RecipientPicker
          contacts={contacts}
          groups={groups}
          contactIds={form.contactIds}
          extraEmails={form.extraEmails}
          onContactsChange={(value) => set('contactIds', value)}
          onExtraEmailsChange={(value) => set('extraEmails', value)}
        />
        <Field label="Předmět" required>
          <Input
            size="sm"
            maxLength={160}
            value={form.subject}
            onChange={(event) => set('subject', event.target.value)}
          />
        </Field>
        <Field label="Text" required hint="**tučně**, *kurzíva*">
          <Textarea
            rows={12}
            value={form.body}
            onChange={(event) => set('body', event.target.value)}
          />
        </Field>
        <Field label="Odpovědi na adresu" required>
          <Input
            type="email"
            size="sm"
            value={form.replyTo}
            onChange={(event) => set('replyTo', event.target.value)}
          />
        </Field>
        <div className={styles.footer}>
          <div className={styles.test}>
            <Field label="Zkušební e-mail na adresu" required className={styles.address}>
              <Input
                type="email"
                size="sm"
                value={form.email}
                onChange={(event) => set('email', event.target.value)}
              />
            </Field>
            <Button type="submit" size="sm" busy={sending === 'test'} disabled={disabled}>
              Poslat zkušební
            </Button>
          </div>
          <Tooltip text={missing}>
            <Button
              variant="primary"
              size="sm"
              icon="mail"
              busy={sending === 'contacts'}
              disabled={disabled || missing !== null}
              onClick={onSendToContacts}
            >
              {`Odeslat ${recipientsDative(remaining)}`}
            </Button>
          </Tooltip>
        </div>
      </fieldset>
    </form>
  );
}
