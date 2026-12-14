import { Button, Field, Input, Paska, RadioTiles, Textarea, Tooltip } from '../../../ms/index.js';
import { audienceOptions, isTested, recipientsDative } from '../mails.js';
import styles from './MailForm.module.css';

/**
 * Nový hromadný e-mail. Odeslání formuláře (i Enter) pošle jen zkušební
 * e-mail; kontaktům jde až samostatným tlačítkem, které se odemkne po
 * zkoušce stejného textu.
 */
export function MailForm({ overview, form, setForm, sending, onSendTest, onSendToContacts }) {
  const set = (name, value) => setForm({ ...form, [name]: value });
  const count = overview.audience_counts[form.audience];
  const disabled = overview.mode === 'off' || sending !== null;
  const tested = isTested(form, overview);

  return (
    <form className={styles.form} onSubmit={onSendTest} aria-label="Nový e-mail">
      <Paska>Nový e-mail</Paska>
      <RadioTiles
        label="Příjemci"
        options={audienceOptions(overview.audience_counts)}
        value={form.audience}
        onChange={(value) => set('audience', value)}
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
        <Tooltip text={tested ? null : 'Nejdřív pošlete zkušební e-mail'}>
          <Button
            variant="primary"
            size="sm"
            icon="mail"
            busy={sending === 'contacts'}
            disabled={disabled || !tested || count === 0}
            onClick={onSendToContacts}
          >
            {`Odeslat ${recipientsDative(count)}`}
          </Button>
        </Tooltip>
      </div>
    </form>
  );
}
