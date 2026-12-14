import { formatDateTimeShort } from '../../../../utils/date.js';
import { formatText } from '../../../../utils/text.js';
import { Alert, Button, Modal } from '../../../ms/index.js';
import { recipientsCount } from '../recipients.js';
import styles from './MailDetail.module.css';

/** Jeden e-mail z historie: text, kdo a kdy ho poslal a na které adresy. */
export function MailDetail({ mail, onReuse, onClose }) {
  const sent = [formatDateTimeShort(mail.created_at), mail.sent_by].filter(Boolean).join(' · ');
  return (
    <Modal
      open
      title={mail.subject}
      eyebrow={sent}
      onClose={onClose}
      footer={
        <Button icon="repeat" onClick={onReuse}>
          Použít znovu
        </Button>
      }
    >
      <div className={styles.detail}>
        {mail.error && <Alert type="warning" compact title={mail.error} />}
        {mail.refused.length > 0 && (
          <Alert type="warning" compact title="Server odmítl tyto adresy">
            {mail.refused.join(', ')}
          </Alert>
        )}
        {/* formatText obsah escapuje a přidá jen <strong>, <em> a <br>. */}
        <p className={styles.body} dangerouslySetInnerHTML={{ __html: formatText(mail.body) }} />
        <section className={styles.recipients}>
          <h3 className={styles.heading}>
            {mail.audience === 'test' ? 'Zkušební' : recipientsCount(mail.recipients.length)}
          </h3>
          <p>{mail.recipients.join(', ')}</p>
          {mail.reply_to && <p>{`Odpovědi na adresu ${mail.reply_to}`}</p>}
        </section>
      </div>
    </Modal>
  );
}
